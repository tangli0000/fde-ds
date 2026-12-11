import type {
  AgentBriefStat,
  ConversationParticipant,
  AgentMessage,
  ChatAttachment,
  BottleneckPoint,
  KanbanStage,
  PersonProfile,
  SupervisionCardMessage,
  WorkbenchOverviewPayload,
  WorkflowDetailResponse,
  WorkflowItem,
  WorkflowMember,
  WorkflowQueryResponse,
  WorkflowStep,
  WorkflowSummaryItem,
  LegalContract,
} from '../types/workflow.ts';
import { deriveEngineState } from './engine.ts';
import { isStepVisibleForRole } from '../utils/roleScope';
import { createTobeWorkflows } from './litigationTobe';
import { buildIntakeBlueprint, wan } from './legal';

const LIN_AVATAR = '/src/assets/images/avatar_executor_1795499320946.jpg';

export type DemoUserRole = 'manager' | 'executor' | 'approver';

// 演示身份与种子数据保持一致：林知远是本案的执行人，顾明远负责财务/核销类节点，
// 因此执行者演示身份必须是 emp-lin（林知远），管理者用 emp-gu（顾明远）。
const DEMO_USERS: Record<DemoUserRole, PersonProfile> = {
  manager: {
    id: 'emp-gu',
    name: '顾明远',
    role: '企业风控与交付运营中心负责人',
    department: '企业风控与交付运营中心',
    avatarUrl: '/src/assets/images/avatar_finance_1795499322058.jpg',
  },
  executor: {
    id: 'emp-lin',
    name: '林知远',
    role: '法务与交付协同专员',
    department: '企业风控与交付运营中心',
    avatarUrl: LIN_AVATAR,
  },
  approver: {
    id: 'emp-chen',
    name: '陈岚',
    role: '法务审批负责人',
    department: '企业风控与交付运营中心',
    avatarUrl: '/src/assets/images/avatar_director_1795499322119.jpg',
  },
};

let activeDemoRole: DemoUserRole = 'manager';

function readStoredDemoRole(): DemoUserRole {
  if (typeof window === 'undefined') return 'manager';
  try {
    const value = window.localStorage.getItem('flowpulse_demo_role');
    return value === 'executor' || value === 'approver' ? value : 'manager';
  } catch {
    return 'manager';
  }
}

activeDemoRole = readStoredDemoRole();

export function getCurrentUser(): PersonProfile {
  return DEMO_USERS[activeDemoRole];
}

export function getDemoUser(role: DemoUserRole): PersonProfile {
  return DEMO_USERS[role];
}

/** The participants of a case conversation, keyed by the role that speaks for them. */
export function getConversationParticipants(): ConversationParticipant[] {
  return (Object.keys(DEMO_USERS) as DemoUserRole[]).map((role) => ({
    role,
    name: DEMO_USERS[role].name,
    roleLabel: DEMO_USERS[role].role,
    avatarUrl: DEMO_USERS[role].avatarUrl,
  }));
}

const PERSON_DIRECTORY: PersonProfile[] = [
  DEMO_USERS.manager,
  DEMO_USERS.executor,
  DEMO_USERS.approver,
  {
    id: 'emp-sun',
    name: '孙悦',
    role: '大客户销售经理',
    department: '商业拓展部',
    avatarUrl: '',
  },
  {
    id: 'ext-zhou',
    name: '周衡',
    role: '合作律所主办律师',
    department: '江苏世纪天合律师事务所',
    avatarUrl: '',
  },
  {
    id: 'emp-wang',
    name: '王蕾',
    role: '资金与回款出纳',
    department: '财务结算中心',
    avatarUrl: '',
  },
  {
    id: 'emp-zhoum',
    name: '周敏',
    role: '基础架构立项负责人',
    department: '基础架构部',
    avatarUrl: '',
  },
  {
    id: 'emp-li',
    name: '李昶',
    role: '门店商务专员',
    department: '区域运营部',
    avatarUrl: '',
  },
  {
    id: 'emp-shen',
    name: '沈清川',
    role: '高级法务合规顾问',
    department: '总部法务合规部',
    avatarUrl: '',
  },
  {
    id: 'emp-lu',
    name: '陆远',
    role: '资产保全与清收专员',
    department: '资产清收组',
    avatarUrl: '',
  },
  {
    id: 'emp-xu',
    name: '许诺',
    role: '合同档案与用印管理员',
    department: '法务运营支持组',
    avatarUrl: '',
  },
  {
    id: 'ext-zhao',
    name: '赵明哲',
    role: '外聘执行协办律师',
    department: '特邀律所协作团队',
    avatarUrl: '',
  },
];

const MEMBER_NAME_ALIASES: Record<string, string> = {
  周律师: '周衡',
};

const NON_PERSON_TOKENS = ['人民法院', '法院财务', '法务中心'];

function extractStepHumanNames(step: WorkflowStep): string[] {
  if (step.nodeType === 'AI') return [];
  return step.assigneeName
    .split(/[+/、]/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      if (/AI|引擎|探针/i.test(part)) return false;
      return !NON_PERSON_TOKENS.some((org) => part.includes(org));
    })
    .map((part) => MEMBER_NAME_ALIASES[part] ?? part);
}

function findDirectoryPersonByName(name: string): PersonProfile | undefined {
  return PERSON_DIRECTORY.find((p) => p.name === name);
}

export function getWorkflowMembers(workflow: WorkflowItem): WorkflowMember[] {
  const byId = new Map<string, WorkflowMember>();
  const agentSteps: WorkflowMember['steps'] = [];

  for (const step of workflow.steps) {
    if (step.nodeType === 'AI' || step.nodeType === 'AI_HUMAN') {
      agentSteps.push({
        stepId: step.id,
        index: step.index,
        title: step.title,
        status: step.status,
      });
    }
    const names = extractStepHumanNames(step);
    for (const rawName of names) {
      const dir = findDirectoryPersonByName(rawName);
      const id = dir?.id ?? (step.ownerUserId && names.length === 1 ? step.ownerUserId : `step-${rawName}`);
      const existing = byId.get(id);
      const stepRef = {
        stepId: step.id,
        index: step.index,
        title: step.title,
        status: step.status,
      };
      if (existing) {
        if (!existing.steps?.some((s) => s.stepId === step.id)) {
          existing.steps = [...(existing.steps ?? []), stepRef];
        }
        if (!existing.avatarUrl && step.assigneeAvatar) {
          existing.avatarUrl = step.assigneeAvatar;
        }
      } else {
        byId.set(id, {
          id,
          name: dir?.name ?? rawName,
          role: dir?.role ?? step.assigneeRole,
          department: dir?.department,
          avatarUrl: dir?.avatarUrl || step.assigneeAvatar || undefined,
          kind: 'human',
          source: 'step',
          steps: [stepRef],
        });
      }
    }
  }

  for (const added of workflow.addedMembers ?? []) {
    if (!byId.has(added.id)) {
      byId.set(added.id, { ...added, kind: added.kind ?? 'human', source: 'added' });
    }
  }

  const agentMember: WorkflowMember = {
    id: workflow.superAgent.agentId,
    name: workflow.superAgent.name,
    role: workflow.superAgent.title,
    department: `${workflow.superAgent.processType} · AI 智能体`,
    kind: 'agent',
    agentId: workflow.superAgent.agentId,
    source: 'step',
    steps: agentSteps,
  };

  return [agentMember, ...Array.from(byId.values())];
}

export function getAvailableWorkflowMembers(workflow: WorkflowItem): PersonProfile[] {
  const currentIds = new Set(getWorkflowMembers(workflow).map((m) => m.id));
  const currentNames = new Set(getWorkflowMembers(workflow).map((m) => m.name));
  return PERSON_DIRECTORY.filter((p) => !currentIds.has(p.id) && !currentNames.has(p.name));
}

export function addWorkflowMember(
  workflowId: string,
  payload: { memberId?: string; name?: string; role?: string; department?: string }
): WorkflowMember {
  const wf = getWorkflowById(workflowId);
  if (!wf) {
    throw new Error('未找到指定合同流程。');
  }

  const trimmedName = payload.name?.trim() ?? '';
  const dirMatch =
    (payload.memberId ? PERSON_DIRECTORY.find((p) => p.id === payload.memberId) : undefined) ||
    (trimmedName ? findDirectoryPersonByName(trimmedName) : undefined);

  const memberName = dirMatch?.name ?? trimmedName;
  if (!memberName) {
    throw new Error('请选择成员或输入人员姓名。');
  }

  const existing = getWorkflowMembers(wf);
  if (existing.some((m) => (dirMatch && m.id === dirMatch.id) || m.name === memberName)) {
    throw new Error(`「${memberName}」已在当前合同流程成员中。`);
  }

  const nowStr = formatNowTime();
  const member: WorkflowMember = {
    id: dirMatch?.id ?? `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: memberName,
    role: payload.role?.trim() || dirMatch?.role || '协同成员',
    department: payload.department?.trim() || dirMatch?.department || '协作团队',
    avatarUrl: dirMatch?.avatarUrl || undefined,
    kind: 'human',
    source: 'added',
    addedAt: `今天 ${nowStr}`,
    addedBy: getCurrentUser().name,
  };

  wf.addedMembers = [...(wf.addedMembers ?? []), member];
  wf.updatedAt = `今天 ${nowStr}`;
  wf.autoReminderLog.push(
    `${nowStr} · ${getCurrentUser().name} 将「${member.name}（${member.role}）」添加为本合同流程成员。`
  );
  return member;
}

export function removeWorkflowMember(workflowId: string, memberId: string): boolean {
  const wf = getWorkflowById(workflowId);
  if (!wf || !wf.addedMembers?.length) return false;
  const target = wf.addedMembers.find((m) => m.id === memberId);
  if (!target) return false;
  wf.addedMembers = wf.addedMembers.filter((m) => m.id !== memberId);
  const nowStr = formatNowTime();
  wf.updatedAt = `今天 ${nowStr}`;
  wf.autoReminderLog.push(
    `${nowStr} · ${getCurrentUser().name} 移除了协同成员「${target.name}」。`
  );
  return true;
}

/** Station ownership is stored as a person id; conversations are addressed by demo role. */
export function roleOfOwner(ownerUserId?: string): DemoUserRole {
  if (ownerUserId === 'emp-chen') return 'approver';
  if (ownerUserId === 'emp-gu') return 'manager';
  return 'executor';
}

export function getCurrentRole(): DemoUserRole {
  return activeDemoRole;
}

export function switchDemoRole(role: DemoUserRole): PersonProfile {
  activeDemoRole = role;
  try {
    window.localStorage.setItem('flowpulse_demo_role', role);
  } catch {
    // Storage can be unavailable in private browsing.
  }
  applyStepOwnership();
  return getCurrentUser();
}

export function getRecommendedWorkflowId(role: DemoUserRole): string {
  const preferred = role === 'approver' ? 'wf-0945' : 'wf-0918';
  const candidates = workflowsStore.filter((wf) => isWorkflowVisibleFor(wf, role));
  const roleMatch = candidates.find((workflow) => {
    if (role === 'approver') return workflow.steps.some((step) => step.status === 'awaiting_approval');
    if (role === 'executor') return workflow.steps.some((step) => step.isMyStep && step.status !== 'completed');
    return workflow.stage !== 'completed';
  });
  return candidates.some((workflow) => workflow.id === preferred)
    ? preferred
    : roleMatch?.id || candidates.find((workflow) => workflow.stage !== 'completed')?.id || candidates[0]?.id || workflowsStore[0].id;
}

const DIRECTOR_AVATAR = '/src/assets/images/avatar_director_1795499322119.jpg';
const FINANCE_AVATAR = '/src/assets/images/avatar_finance_1795499322058.jpg';

const FAMAI_AGENT_META = {
  agentId: 'agent-famai',
  name: '法脉',
  title: '诉讼追偿 SuperAgent',
  processType: '商事诉讼追偿流程',
  persona:
    '精通商事诉讼全生命周期（发起立项、AI证据核验、保全立案、AI线索穿透、庭前决策、调解审批、强执催收、AI回单认领与财务核销）的流程 SuperAgent。同一 SuperAgent 通过独立会话分别管控多起诉讼案件实例。',
  quickPrompts: [
    '总结本案当前整体进展、卡点与剩余风险',
    'AI 节点查出的工行尾款户线索具体情况是什么？',
    '我已核验完毕并确认追加查封，请推进到陈岚审批调解底线',
  ],
};

function createInitialWorkflows(): WorkflowItem[] {
  return [
    {
      id: 'wf-0918',
      code: 'CASE-2026-0918',
      title: '华东精密机械 386 万货款逾期诉讼追偿案',
      category: '诉讼追偿',
      stage: 'pending_action',
      engineState: 'stalled',
      priority: '紧急',
      slaRemainingText: '停滞预警 · 剩余 3.2 小时',
      slaState: 'warning',
      currentStageDwellHours: 36,
      avgExpectedStageHours: 24,
      updatedAt: '今天 21:55',
      instanceSummary:
        '本案经第 3 站并行分叉（A 线立案保全 + B 线 AI 财产穿透）并汇合至第 6/10 站。当前第 6 站已停靠 36h（超均值 24h，触发停滞预警），第 5 站法脉 AI 穿透发现被告新增 ¥210 万工行尾款账户，待林知远确认追加查封或回退补正。',
      superAgent: FAMAI_AGENT_META,
      steps: [
        {
          id: 'lit-s1',
          index: 1,
          stageTag: '始发站',
          title: '发起诉讼立项',
          nodeType: 'HUMAN',
          assigneeName: '孙悦',
          assigneeRole: '大客户销售经理',
          isMyStep: false,
          status: 'completed',
          completedAt: '11-08 10:20',
          durationLabel: '耗时 0.5 天',
          dwellHours: 4,
          expectedHours: 6,
          routeKind: 'serial',
          humanTask: '业务方提交客户逾期说明、催款函回执及诉讼追偿诉求',
          outputSummary: '确认应收逾期货款并提交诉讼立项申请',
          externalAction: {
            label: '打开诉讼助手',
            systemName: '法务诉讼系统',
            url: 'https://admin.prod.dahuangf.com/finance/lawCenter/litigationManagement/storeLitigation/litigationAssistant?id=49238&prosecuteType=2',
          },
        },
        {
          id: 'lit-s2',
          index: 2,
          stageTag: '第 2 站',
          title: '账龄违约金测算与四流校验',
          nodeType: 'AI',
          assigneeName: '法脉 AI 引擎',
          assigneeRole: '自动化合规节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '11-08 10:22',
          durationLabel: '自动耗时 2 分钟',
          dwellHours: 0.1,
          expectedHours: 0.2,
          routeKind: 'serial',
          aiRoleTask: 'AI 自动抓取 ERP 应收账龄、合同、出库单、发票做四流合一交叉校验',
          aiOutput:
            '核定本金 ¥3,600,000 + 违约金 ¥264,000；识别 2025-09 批次缺纸质签收单，已自动调取电子物流回单补齐。',
        },
        {
          id: 'lit-s3',
          index: 3,
          stageTag: '第 3 站 · 分叉点',
          title: '诉讼策略与代理预算审批',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '11-11 17:45',
          durationLabel: '耗时 3 天',
          dwellHours: 14,
          expectedHours: 16,
          routeKind: 'parallel_fork',
          branchGroupId: 'lit-fork-1',
          rollbackToStepId: 'lit-s1',
          rollbackLabel: '策略退回立项调整',
          humanTask: '审批「先诉前保全后立案」诉讼策略及外聘律所代理费预算，触发双轨并行执行',
          outputSummary: '批准启动诉前保全，并行开启立案保全线与 AI 线索穿透线',
        },
        {
          id: 'lit-s4',
          index: 4,
          stageTag: '并行 A 线',
          title: '网上立案与首轮保全执行',
          nodeType: 'AI_HUMAN',
          assigneeName: '法脉 AI + 周律师',
          assigneeRole: 'AI 生成文书 / 主办律师递交',
          isMyStep: false,
          status: 'completed',
          completedAt: '11-16 14:30',
          durationLabel: '耗时 5 天',
          dwellHours: 22,
          expectedHours: 24,
          routeKind: 'parallel_branch',
          branchGroupId: 'lit-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 法院立案与首轮保全',
          rollbackToStepId: 'lit-s3',
          rollbackLabel: '诉讼请求退回总监重审',
          humanTask: '律师复核诉讼请求、网上立案缴费并办理保全保函',
          aiRoleTask: 'AI 生成起诉状/保全申请书初稿并匹配管辖法院同类判例胜诉率',
          outputSummary: '苏州工业园区法院立案 (2026)苏0591民初4128号，首轮冻结 ¥190 万',
          aiOutput: '检索近 3 年同院同案由判例 42 份，事实支持率评估 91.5%。',
          externalAction: {
            label: '打开立案保全页',
            systemName: '法务诉讼系统',
            url: 'https://admin.prod.dahuangf.com/finance/lawCenter/litigationManagement/storeLitigation/litigationAssistant?id=49238&prosecuteType=2',
          },
        },
        {
          id: 'lit-s5',
          index: 5,
          stageTag: '并行 B 线',
          title: '新增可执行财产线索穿透',
          nodeType: 'AI',
          assigneeName: '法脉 AI 引擎',
          assigneeRole: '自动化财产查控节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 21:10',
          durationLabel: '自动巡检',
          dwellHours: 1.5,
          expectedHours: 2,
          routeKind: 'parallel_branch',
          branchGroupId: 'lit-fork-1',
          lane: 1,
          branchLabel: 'B 线 · AI 财产线索查控',
          aiRoleTask: 'AI 实时穿透工商股权与招投标公示，监测被告新中标回款账户',
          aiOutput:
            '预警：被告 11-20 新中标某国企项目，尾款户为工行苏州分行 ****8831（预计回款 ¥210 万），可补足 ¥196.4 万敞口！',
        },
        {
          id: 'lit-s6',
          index: 6,
          stageTag: '汇合站 · 停滞预警',
          title: '庭前举证与追加查封决策',
          nodeType: 'AI_HUMAN',
          assigneeName: '法脉 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 备齐证据 / 执行人核验决策',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'stalled',
          slaHint: '已停留 36h（超均值 50%），需今天 24:00 前确认追加查封或暂停补材',
          durationLabel: '停滞中 · 36h / 均值 24h',
          dwellHours: 36,
          expectedHours: 24,
          routeKind: 'merge_join',
          branchGroupId: 'lit-fork-1',
          rollbackToStepId: 'lit-s4',
          rollbackLabel: '举证不足退回立案保全线补证',
          humanTask: '林知远核验 18 份举证目录并拍板是否追加冻结工行 ****8831 尾款账户',
          aiRoleTask: 'AI 自动整理证据目录页码索引并预填追加财产保全申请表',
          aiOutput: '已合并 A/B 双线成果，封装追加保全申请附件包（18 份核心证据待确认）。',
          externalAction: {
            label: '在系统办理查封',
            systemName: '法务诉讼系统',
            url: 'https://admin.prod.dahuangf.com/finance/lawCenter/litigationManagement/storeLitigation/litigationAssistant?id=49238&prosecuteType=2',
          },
        },
        {
          id: 'lit-s7',
          index: 7,
          stageTag: '第 7 站',
          title: '开庭答辩与调解底线审批',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'pending',
          slaHint: '林知远提交后将自动提醒陈岚审批',
          durationLabel: '预计 7 天',
          expectedHours: 16,
          routeKind: 'serial',
          rollbackToStepId: 'lit-s6',
          rollbackLabel: '调解底线未达标退回补充举证',
          humanTask: '审定庭中调解最低让步底线（回款比例及分期期限）与出庭授权',
        },
        {
          id: 'lit-s8',
          index: 8,
          stageTag: '第 8 站',
          title: '裁判解析与强制执行推进',
          nodeType: 'AI_HUMAN',
          assigneeName: '法脉 AI + 周律师/林知远',
          assigneeRole: 'AI 抽取主文 / 人工联动法院强执',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: false,
          status: 'pending',
          durationLabel: '预计 14 天',
          expectedHours: 24,
          routeKind: 'serial',
          rollbackToStepId: 'lit-s7',
          rollbackLabel: '执行异议退回策略复核',
          humanTask: '签收生效文书后递交强执，对接执行法官推进冻结账户扣划',
          aiRoleTask: 'AI 抽取判决主文履行金额与迟延利息，实时比对分期履约日历并群督办',
        },
        {
          id: 'lit-s9',
          index: 9,
          stageTag: '第 9 站',
          title: '银行回单自动认领与拆分',
          nodeType: 'AI',
          assigneeName: '法脉 AI 引擎',
          assigneeRole: '自动化资金认领节点',
          isMyStep: false,
          status: 'pending',
          durationLabel: '自动触发',
          expectedHours: 1,
          routeKind: 'serial',
          aiRoleTask: 'AI 识别法院执行款/调解款银行流水，自动按案号拆分本金、违约金与退费',
        },
        {
          id: 'lit-s10',
          index: 10,
          stageTag: '终点站 · 回款',
          title: '回款核销入账与结案归档',
          nodeType: 'HUMAN',
          assigneeName: '顾明远',
          ownerUserId: 'emp-gu',
          assigneeRole: '财务高级复核',
          assigneeAvatar: FINANCE_AVATAR,
          isMyStep: false,
          status: 'pending',
          durationLabel: '预计 2 天',
          expectedHours: 12,
          routeKind: 'serial',
          rollbackToStepId: 'lit-s9',
          rollbackLabel: '流水金额偏差退回重新拆账',
          humanTask: '确认执行回款银行到账、完成应收账款核销与坏账准备冲回归档',
        },
      ],
      edges: [
        { id: 'e-rb-7-6', fromStepId: 'lit-s7', toStepId: 'lit-s6', kind: 'rollback', label: '调解驳回补证' },
        { id: 'e-rb-6-4', fromStepId: 'lit-s6', toStepId: 'lit-s4', kind: 'rollback', label: '保全材料补正' },
      ],
      metrics: [
        { label: '诉讼标的额', value: '¥3,864,000', highlight: 'normal' },
        { label: '法院案号', value: '(2026)苏0591民初4128号', highlight: 'normal' },
        { label: '首轮已冻结资产', value: '¥1,900,000 (49.2%)', highlight: 'warning' },
        { label: 'AI 发现可追加线索', value: '¥2,100,000 (工行尾款户)', highlight: 'warning' },
      ],
      anomaly: {
        active: true,
        severity: 'warning',
        title: '资产覆盖缺口 & 节点停滞预警：第 6 站已停留 36h（超均值 50%）',
        detail:
          '当前首轮保全仅冻结 ¥190 万，尚有 ¥196.4 万敞口。第 5 站法脉 AI 穿透发现被告 11-20 新中标项目即将回款至工行苏州分行（****8831），须在资金划转前确认追加保全。',
        detectedAt: '21:10',
        suggestedAction:
          '建议在当前第 6 站（汇合节点）确认追加查封工行 ****8831 账户，推进至第 7 站陈岚审批调解底线。',
      },
      h5Fields: [
        {
          key: 'preserveDecision',
          label: '新增可执行财产线索处置决定',
          type: 'select',
          required: true,
          options: [
            '立即向法院提交追加查封工行 ****8831 账户申请（推荐）',
            '暂不追加查封，仅按首轮 ¥190 万资产进入开庭',
            '同步发函要求对方 48 小时内提供等额担保',
          ],
          defaultValue: '立即向法院提交追加查封工行 ****8831 账户申请（推荐）',
        },
        {
          key: 'evidenceCount',
          label: '已核验举证目录份数 (份)',
          type: 'number',
          required: true,
          defaultValue: '18',
        },
        {
          key: 'litigationNote',
          label: '庭前举证与保全核验说明',
          type: 'textarea',
          required: true,
          defaultValue:
            '已完成 18 份核心证据交叉核验，采纳 AI 发现的工行尾款户线索追加查封，申请推进至陈岚审批调解底线。',
        },
      ],
      autoReminderLog: [
        '11-16 14:30 · 并行 A 线网上立案与首轮保全完成，冻结 ¥190 万。',
        '21:10 · 并行 B 线法脉 AI 发现被告新增工行回款账户（¥210 万），双线汇合至第 6 站。',
        '21:55 · [流程引擎] 第 6 站已停留 36h（超均值 24h），系统自动触发停滞预警。',
      ],
    },
    {
      id: 'wf-0945',
      code: 'CASE-2026-0945',
      title: '宏远建材 142 万供货违约诉讼与回款案',
      category: '诉讼追偿',
      stage: 'awaiting_approval',
      priority: '常规',
      slaRemainingText: '等待财务终审回款',
      slaState: 'normal',
      currentStageDwellHours: 8,
      avgExpectedStageHours: 16,
      updatedAt: '今天 20:50',
      instanceSummary:
        '本案为「法脉」管理的另一宗诉讼实例，已完成一审调解、强制执行及第 9 站 AI 银行回单自动认领（全额 ¥1,420,000 已到法院监管专户划转），当前停靠第 10 站等待财务顾明远核销归档。',
      superAgent: {
        ...FAMAI_AGENT_META,
        quickPrompts: [
          '汇总本案从立案到回款的历时与费用明细',
          '查看第 9 站 AI 自动认领的银行回单拆分结果',
          '向微信群发一条催办顾明远完成回款核销的卡片',
        ],
      },
      steps: [
        {
          id: 'lit2-s1',
          index: 1,
          stageTag: '始发站',
          title: '发起诉讼立项',
          nodeType: 'HUMAN',
          assigneeName: '孙悦',
          assigneeRole: '大客户销售经理',
          isMyStep: false,
          status: 'completed',
          completedAt: '09-12 09:30',
          humanTask: '提交供货违约诉讼申请',
          outputSummary: '确认追偿金额 ¥1,420,000',
          externalAction: {
            label: '打开诉讼助手',
            systemName: '法务诉讼系统',
            url: 'https://admin.prod.dahuangf.com/finance/lawCenter/litigationManagement/storeLitigation/litigationAssistant?id=49238&prosecuteType=2',
          },
        },
        {
          id: 'lit2-s2',
          index: 2,
          stageTag: '第 2 站',
          title: '账龄违约金测算与四流校验',
          nodeType: 'AI',
          assigneeName: '法脉 AI 引擎',
          assigneeRole: '自动化合规节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '09-12 09:32',
          aiRoleTask: 'AI 校验合同、发票与签收单完整性',
          aiOutput: '四流合一 100% 匹配，无缺失凭证。',
        },
        {
          id: 'lit2-s3',
          index: 3,
          stageTag: '第 3 站',
          title: '诉讼策略与预算审批',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '09-14 14:00',
          humanTask: '批准立案及代理费预算',
          outputSummary: '审批通过',
        },
        {
          id: 'lit2-s4',
          index: 4,
          stageTag: '第 4 站',
          title: '网上立案与保全执行',
          nodeType: 'AI_HUMAN',
          assigneeName: '法脉 AI + 周律师',
          assigneeRole: 'AI 生成文书 / 律师递交',
          isMyStep: false,
          status: 'completed',
          completedAt: '09-20 11:15',
          humanTask: '法院立案与全额账户冻结',
          aiRoleTask: 'AI 生成诉讼文书',
          outputSummary: '足额冻结 ¥1,450,000',
          externalAction: {
            label: '打开立案保全页',
            systemName: '法务诉讼系统',
            url: 'https://admin.prod.dahuangf.com/finance/lawCenter/litigationManagement/storeLitigation/litigationAssistant?id=49238&prosecuteType=2',
          },
        },
        {
          id: 'lit2-s5',
          index: 5,
          stageTag: '第 5 站',
          title: '可执行财产线索穿透',
          nodeType: 'AI',
          assigneeName: '法脉 AI 引擎',
          assigneeRole: '自动化查控节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '09-22 10:00',
          aiRoleTask: 'AI 核验冻结账户流动性',
          aiOutput: '冻结账户余额充足，无轮候查封冲突。',
        },
        {
          id: 'lit2-s6',
          index: 6,
          stageTag: '第 6 站',
          title: '庭前举证核验',
          nodeType: 'AI_HUMAN',
          assigneeName: '法脉 AI + 林知远',
          assigneeRole: 'AI 整理 / 执行人确认',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '10-08 16:20',
          humanTask: '完成 12 份证据目录确认',
          aiRoleTask: 'AI 封装举证索引',
          outputSummary: '举证完成并进入庭前调解',
        },
        {
          id: 'lit2-s7',
          index: 7,
          stageTag: '第 7 站 · 分叉点',
          title: '调解底线审批',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '10-15 11:00',
          routeKind: 'parallel_fork',
          branchGroupId: 'lit2-fork-1',
          humanTask: '审批庭中全额本金+半额违约金调解方案',
          outputSummary: '双方签署民事调解书',
        },
        {
          id: 'lit2-s8',
          index: 8,
          stageTag: '并行 A 线',
          title: '执行扣划跟进',
          nodeType: 'AI_HUMAN',
          assigneeName: '法脉 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 履约监控 / 执行人跟进',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'completed',
          completedAt: '今天 19:40',
          routeKind: 'parallel_branch',
          branchGroupId: 'lit2-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 执行扣划',
          humanTask: '跟进法院扣划执行款到公司基本户',
          aiRoleTask: 'AI 追踪履约到期日并提醒扣划',
          outputSummary: '法院已扣划 ¥1,420,000 至公司招行基本户',
        },
        {
          id: 'lit2-s9',
          index: 9,
          stageTag: '并行 B 线',
          title: '银行回单自动认领与拆分',
          nodeType: 'AI',
          assigneeName: '法脉 AI 引擎',
          assigneeRole: '自动化资金认领节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 20:45',
          routeKind: 'parallel_branch',
          branchGroupId: 'lit2-fork-1',
          lane: 1,
          branchLabel: 'B 线 · AI 银行回单拆账',
          aiRoleTask: 'AI 自动认领招行进账回单并拆分本金、违约金与退费',
          aiOutput: '已拆账：本金 ¥1,320,000 + 违约金 ¥86,000 + 退还诉讼费 ¥14,000。',
        },
        {
          id: 'lit2-s10',
          index: 10,
          stageTag: '汇合终点 · 待核销',
          title: '回款核销确认与结案归档',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'awaiting_approval',
          slaHint: '已自动推送财务核销审批卡片',
          durationLabel: '待终审 · 8h',
          dwellHours: 8,
          expectedHours: 16,
          routeKind: 'merge_join',
          branchGroupId: 'lit2-fork-1',
          rollbackToStepId: 'lit2-s8',
          rollbackLabel: '回款金额偏差退回执行重核',
          humanTask: '复核 AI 拆分明细并确认应收账款核销归档',
        },
      ],
      metrics: [
        { label: '诉讼标的额', value: '¥1,420,000', highlight: 'normal' },
        { label: '实际到账回款', value: '¥1,420,000 (100%)', highlight: 'normal' },
        { label: '退还诉讼费', value: '¥14,000', highlight: 'normal' },
        { label: '全案历时', value: '72 天', highlight: 'normal' },
      ],
      anomaly: null,
      h5Fields: [
        {
          key: 'collectionConfirm',
          label: '实际核对回款金额 (元)',
          type: 'number',
          required: true,
          defaultValue: '1420000',
        },
        {
          key: 'archiveNote',
          label: '执行回款复核备注',
          type: 'textarea',
          required: true,
          defaultValue: '法院划拨款已全额到账，AI 拆账无误，待财务核销结案。',
        },
      ],
      autoReminderLog: [
        '19:40 · 第 8 站林知远确认法院执行款全额到账。',
        '20:45 · 第 9 站法脉 AI 自动完成回单拆账并推送至第 10 站财务顾明远终审。',
      ],
    },
    {
      id: 'wf-1042',
      code: 'PROC-2026-1042',
      title: '华东区 Q4 服务器集采履约与验收流程',
      category: '采购履约',
      stage: 'pending_action',
      priority: '高优',
      slaRemainingText: '剩余 1.8 小时',
      slaState: 'warning',
      currentStageDwellHours: 18.5,
      avgExpectedStageHours: 12,
      updatedAt: '今天 21:30',
      instanceSummary:
        '本单停靠在第 3 站（AI+人协同节点）。第 2 站磐石 AI 比对送货单与质检报告发现缺少 2 台电源模块质检单，已关联供应商补发顺丰单号，当前等待林知远确认是否采用部分验收挂账推进。',
      superAgent: {
        agentId: 'agent-panshi',
        name: '磐石',
        title: '采购履约 SuperAgent',
        processType: '供应链集采履约流程',
        persona: '专注硬件集采履约、ERP入库对账、缺件风控与供应链时效管控的流程 SuperAgent。',
        quickPrompts: [
          '汇报当前卡点与实收明细',
          '我已确认先部分验收，请推进到陈岚审批',
          '向钉钉群发送缺件督办卡片',
        ],
      },
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '始发站',
          title: '采购申请立项',
          nodeType: 'HUMAN',
          assigneeName: '周敏',
          assigneeRole: '基础架构部',
          isMyStep: false,
          status: 'completed',
          completedAt: '11-22 16:40',
          durationLabel: '耗时 0.5 天',
          routeKind: 'serial',
          humanTask: '提交服务器规格配置与机房上架排期',
          outputSummary: 'ERP 订单 PO-20261120-08 已生成，采购 48 台机架组件',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '第 2 站 · 分叉点',
          title: '到货质检单与 ERP 自动比对',
          nodeType: 'AI',
          assigneeName: '磐石 AI 引擎',
          assigneeRole: '自动化核验节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 20:45',
          durationLabel: '自动耗时 1 分钟',
          routeKind: 'parallel_fork',
          branchGroupId: 'proc-fork-1',
          aiRoleTask: 'AI 自动比对送货单、ERP 请购单与出厂质检单',
          aiOutput: '实收 46/48 件，缺少 2 台电源冗余模块质检单；已匹配顺丰补发单 SF14928374，并行启动现场清点与补发追踪。',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '并行 A 线',
          title: '现场清点与缺件处置确认',
          nodeType: 'AI_HUMAN',
          assigneeName: '磐石 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 预警缺件 / 执行人现场拍板',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'active',
          slaHint: '需在 23:30 前完成核验提交',
          durationLabel: '运行中 · 4 小时',
          dwellHours: 4,
          expectedHours: 12,
          routeKind: 'parallel_branch',
          branchGroupId: 'proc-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 现场验收确认',
          rollbackToStepId: 's1',
          rollbackLabel: '配置不符退回采购立项变更',
          humanTask: '现场清点实收硬件数量并确定部分验收挂账或整单暂缓方案',
          aiRoleTask: 'AI 核算挂账金额与机房上架排期影响',
          aiOutput: '建议采用部分验收挂账推进，可保障核心机柜按时上架。',
        },
        {
          id: 's3b',
          index: 4,
          stageTag: '并行 B 线 · 暂停',
          title: '补发电源模块在途签收追踪',
          nodeType: 'AI',
          assigneeName: '磐石 AI 物流探针',
          assigneeRole: '在途节点（等待签收）',
          isMyStep: false,
          status: 'paused',
          pauseReason: '顺丰 SF14928374 预计次日 10:00 送达，补发支线已按规则挂起等待签收',
          durationLabel: '引擎暂停 · 等物流',
          dwellHours: 6,
          expectedHours: 12,
          routeKind: 'parallel_branch',
          branchGroupId: 'proc-fork-1',
          lane: 1,
          branchLabel: 'B 线 · 补发物流追踪',
          aiRoleTask: 'AI 定时轮询顺丰物流节点并在签收后自动解锁合并',
          aiOutput: '已过苏州分拨中心，预计次日 10:00 送达机房库房。',
        },
        {
          id: 's4',
          index: 5,
          stageTag: '汇合站',
          title: '供应链总监复核',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '供应链总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'pending',
          slaHint: 'A/B 并行线推进或手动恢复后自动合并进入复核',
          routeKind: 'merge_join',
          branchGroupId: 'proc-fork-1',
          rollbackToStepId: 's3',
          rollbackLabel: '清点差异退回重新验收',
          humanTask: '复核部分验收风险与供应商违约条款',
        },
        {
          id: 's5',
          index: 6,
          stageTag: '终点站',
          title: '三单匹配与财务付款归档',
          nodeType: 'AI_HUMAN',
          assigneeName: '磐石 AI + 顾明远',
          ownerUserId: 'emp-gu',
          assigneeRole: 'AI 验真入账 / 财务放款',
          assigneeAvatar: FINANCE_AVATAR,
          isMyStep: false,
          status: 'pending',
          routeKind: 'serial',
          humanTask: '核对增值税专票并安排首期 80% 货款支付',
          aiRoleTask: 'AI 自动完成发票验真与三单匹配入账',
        },
      ],
      metrics: [
        { label: '合同总额', value: '¥1,280,000', highlight: 'normal' },
        { label: '供应商', value: '锐捷精密科技', highlight: 'normal' },
        { label: '到货清点进度', value: '46 / 48 件', highlight: 'warning' },
        { label: 'ERP 关联单号', value: 'PO-20261120-08', highlight: 'normal' },
      ],
      anomaly: {
        active: true,
        severity: 'warning',
        title: '缺件预警：缺少 2 台电源冗余模块质检单',
        detail:
          '批次号 S24-09 实收 46 件，供应商反馈 2 台冗余模块已顺丰补发（预计次日 10:00 达），可选择部分验收挂账推进或整单暂缓。',
        detectedAt: '20:45',
        suggestedAction: '建议核实单号后采用「部分验收并挂账补发」，避免耽误机房上架排期。',
      },
      h5Fields: [
        {
          key: 'receivedCount',
          label: '实收设备清点数量 (台)',
          type: 'number',
          required: true,
          defaultValue: '46',
          placeholder: '请输入实际清点台数',
        },
        {
          key: 'shortagePlan',
          label: '缺件处理方案确认',
          type: 'select',
          required: true,
          options: [
            '先部分验收并挂账补发（推荐）',
            '整单暂缓入库等待补齐',
            '触发供应商延迟交付扣款',
          ],
          defaultValue: '先部分验收并挂账补发（推荐）',
        },
        {
          key: 'verificationNote',
          label: '核验结论与补发物流备注',
          type: 'textarea',
          required: true,
          defaultValue:
            '已完成 46 台主机外观及序列号核验，2 台电源模块顺丰单号 SF14928374 已登记，申请流转陈岚复核。',
          placeholder: '填写验货说明或异常备注...',
        },
      ],
      autoReminderLog: [
        '20:45 · 第 2 站磐石 AI 检测到批次 S24-09 实收少 2 件，已自动流转至第 3 站通知林知远确认。',
      ],
    },
    {
      id: 'wf-1105',
      code: 'PROC-2026-1105',
      title: '头部新能源车企年度 SaaS 续约特批流程',
      category: '商机特批',
      stage: 'blocked',
      priority: '紧急',
      slaRemainingText: '已逾期 35 分钟',
      slaState: 'overdue',
      currentStageDwellHours: 28.6,
      avgExpectedStageHours: 8,
      updatedAt: '今天 21:42',
      instanceSummary:
        '本单因第 2 站衡准 AI 测算毛利率仅 41.2%（低于 50% 公司红线）触发自动拦截，目前阻塞在第 3 站（AI+人协同评估），SLA 已逾期 35 分钟，亟需林知远核减免费人天或退回重报价。',
      superAgent: {
        agentId: 'agent-hengzhun',
        name: '衡准',
        title: '商机合规 SuperAgent',
        processType: '大客户报价特批流程',
        persona: '专注企业级大客户折扣红线、定制人天成本核算、毛利率合规校验及风控督办的流程 SuperAgent。',
        quickPrompts: [
          '为什么触发了毛利率红线预警？',
          '帮我在钉钉和微信群同时发一条紧急督办卡',
          '按缩减至 15 人天定制推进到财务终审',
        ],
      },
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '始发站',
          title: '客户续约方案发起',
          nodeType: 'HUMAN',
          assigneeName: '孙悦',
          assigneeRole: '大客户销售部',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 14:10',
          routeKind: 'serial',
          humanTask: '录入三年续约报价与客户定制需求清单',
          outputSummary: '提交三年续约意向书，总价 ¥2,450,000',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '第 2 站 · 分叉点',
          title: '折扣红线与毛利率测算',
          nodeType: 'AI',
          assigneeName: '衡准 AI 引擎',
          assigneeRole: '自动化合规拦截节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 21:05',
          routeKind: 'parallel_fork',
          branchGroupId: 'biz-fork-1',
          aiRoleTask: 'AI 自动匹配 SKU 成本并核算项目综合毛利率',
          aiOutput: '折扣 68% + 45 人天免费定制导致毛利率降至 41.2%（红线 ≥50%），已触发风控预警。',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '并行 A 线 · 阻塞',
          title: '定制工作量评估与风控处置',
          nodeType: 'AI_HUMAN',
          assigneeName: '衡准 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 测算替代方案 / 执行人决策',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'blocked',
          slaHint: 'SLA 已超时 35 分钟，存在利润率阻塞（停留 28.6h / 均值 8h）',
          dwellHours: 28.6,
          expectedHours: 8,
          routeKind: 'parallel_branch',
          branchGroupId: 'biz-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 成本核减处置',
          rollbackToStepId: 's1',
          rollbackLabel: '退回销售部重新报价',
          humanTask: '评估 45 人天定制交付成本并确定核减或退回方案',
          aiRoleTask: 'AI 实时反算达标人天阈值',
          aiOutput: '测算显示若核减免费定制至 15 人天以内，毛利率可回升至 51.4%。',
        },
        {
          id: 's3b',
          index: 4,
          stageTag: '并行 B 线',
          title: '标准法务条款与 SLA 预审',
          nodeType: 'AI',
          assigneeName: '衡准 AI 法审探针',
          assigneeRole: '并行条款预审节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 21:12',
          routeKind: 'parallel_branch',
          branchGroupId: 'biz-fork-1',
          lane: 1,
          branchLabel: 'B 线 · 法务条款预审',
          aiRoleTask: 'AI 自动扫描客户补充协议中的违约赔付上限',
          aiOutput: '违约赔付封顶 100% 年费，条款合规已放行，等待 A 线汇合。',
        },
        {
          id: 's4',
          index: 5,
          stageTag: '汇合站',
          title: '财务毛利合规终审',
          nodeType: 'HUMAN',
          assigneeName: '顾明远',
          ownerUserId: 'emp-gu',
          assigneeRole: '财务高级复核',
          assigneeAvatar: FINANCE_AVATAR,
          isMyStep: false,
          status: 'pending',
          slaHint: '解除阻塞并完成并行汇合后立即提醒财务',
          routeKind: 'merge_join',
          branchGroupId: 'biz-fork-1',
          rollbackToStepId: 's3',
          rollbackLabel: '毛利未达标退回重算',
          humanTask: '审核特批毛利测算表与回款账期',
        },
        {
          id: 's5',
          index: 6,
          stageTag: '终点站',
          title: '法务电子签章归档',
          nodeType: 'AI_HUMAN',
          assigneeName: '衡准 AI + 法务中心',
          assigneeRole: 'AI 差异比对 / 电子用印',
          isMyStep: false,
          status: 'pending',
          routeKind: 'serial',
          humanTask: '加盖电子骑缝章并归档',
          aiRoleTask: 'AI 自动比对用印文本与审批终版差异',
        },
      ],
      metrics: [
        { label: '合同总金额', value: '¥2,450,000', highlight: 'normal' },
        { label: '当前报价折扣', value: '68% (红线 75%)', highlight: 'critical' },
        { label: '承诺免费定制', value: '45 人天', highlight: 'critical' },
        { label: '测算综合毛利率', value: '41.2% (标准 ≥50%)', highlight: 'critical' },
      ],
      anomaly: {
        active: true,
        severity: 'critical',
        title: '合规阻塞：折扣率跌破 75% 红线且含超额免费定制',
        detail:
          '销售方案包含 45 人天免费驻场开发（折合交付成本 ¥18.9 万），导致项目测算毛利率降至 41.2%，低于公司 50% 最低标准。',
        detectedAt: '21:05',
        suggestedAction:
          '建议核减免费定制人天至 15 人天以内（毛利率可回升至 51.4%），或明确注明原因后转财务 VP 特批。',
      },
      h5Fields: [
        {
          key: 'actualMandays',
          label: '交付评估实际投入人天',
          type: 'number',
          required: true,
          defaultValue: '15',
        },
        {
          key: 'marginStrategy',
          label: '毛利偏低风控处置方案',
          type: 'select',
          required: true,
          options: [
            '核减免费定制至 15 人天以内（毛利达标）',
            '保留 45 人天但附带战略客户特批说明',
            '退回销售部门重新核算商务报价',
          ],
          defaultValue: '核减免费定制至 15 人天以内（毛利达标）',
        },
        {
          key: 'riskComment',
          label: '交付工作量评估结论',
          type: 'textarea',
          required: true,
          defaultValue:
            '已与交付架构师对齐，建议标准接口复用仅赠送 15 人天，其余按人天单价计费，确保毛利率回到 51% 以上。',
        },
      ],
      autoReminderLog: [
        '21:05 · 第 2 站衡准 AI 拦截毛利率异常（41.2% < 50%），阻塞流转至第 3 站等待林知远处置。',
        '21:42 · SLA 超时 35 分钟，已同步推送预警提示。',
      ],
    },
    {
      id: 'wf-1120',
      code: 'PROC-2026-1120',
      title: 'Q4 产研云资源增容预算核销流程',
      category: '预算核销',
      stage: 'awaiting_approval',
      priority: '常规',
      slaRemainingText: '等待财务审批',
      slaState: 'normal',
      currentStageDwellHours: 5.5,
      avgExpectedStageHours: 12,
      updatedAt: '今天 21:20',
      instanceSummary:
        '本单运行正常，第 3 站司南 AI 账单核对与林知远复核均已完成（¥184,600，利用率 89.4%），现停靠第 4 站等待财务顾明远核销打款。',
      superAgent: {
        agentId: 'agent-sinan',
        name: '司南',
        title: '预算风控 SuperAgent',
        processType: '产研云资源核销流程',
        persona: '专注算力资源利用率核查、云账单对账及财务审批进度跟踪督办的流程 SuperAgent。',
        quickPrompts: [
          '顾明远什么时候能审完？帮我催办一下',
          '查看本次扩容的 GPU 利用率明细',
          '在微信群发一条财务审批催办卡片',
        ],
      },
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '始发站 · 分叉点',
          title: '集群扩容申请',
          nodeType: 'HUMAN',
          assigneeName: '林知远',
          assigneeRole: '交付运营专员',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '11-21 10:15',
          routeKind: 'parallel_fork',
          branchGroupId: 'cloud-fork-1',
          humanTask: '提交推理集群 8 台 A100 节点扩容申请',
          outputSummary: '申请 8 台 A100 推理节点增容，并行送审技术与账单核对',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '并行 A 线',
          title: '技术负责人初审',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '研发总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '11-22 15:30',
          routeKind: 'parallel_branch',
          branchGroupId: 'cloud-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 技术规格审批',
          humanTask: '审批节点规格与算力专项预算归属',
          outputSummary: '同意扩容，纳入 Q4 模型推理专项预算',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '并行 B 线',
          title: '算力账单明细与利用率核对',
          nodeType: 'AI_HUMAN',
          assigneeName: '司南 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 自动对账 / 执行人复核',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'completed',
          completedAt: '今天 21:20',
          routeKind: 'parallel_branch',
          branchGroupId: 'cloud-fork-1',
          lane: 1,
          branchLabel: 'B 线 · AI 账单利用率核对',
          humanTask: '确认云厂商账单周期与发票抬头信息',
          aiRoleTask: 'AI 自动核对按小时计费账单明细并检验节点利用率',
          outputSummary: '已核对 11 月云账单明细 ¥184,600，利用率 89.4%',
          aiOutput: '无闲置浪费节点，费用环比 +12.3% 处于预期区间。',
        },
        {
          id: 's4',
          index: 4,
          stageTag: '汇合终点 · 待审批',
          title: '财务核销打款',
          nodeType: 'HUMAN',
          assigneeName: '顾明远',
          ownerUserId: 'emp-gu',
          assigneeRole: '财务高级复核',
          assigneeAvatar: FINANCE_AVATAR,
          isMyStep: false,
          status: 'awaiting_approval',
          slaHint: '系统已于 21:20 自动发送审批提醒',
          dwellHours: 5.5,
          expectedHours: 12,
          routeKind: 'merge_join',
          branchGroupId: 'cloud-fork-1',
          rollbackToStepId: 's3',
          rollbackLabel: '账单明细存疑退回核对',
          humanTask: '审批核销单并完成对公付款打款',
        },
      ],
      metrics: [
        { label: '本次核销金额', value: '¥184,600', highlight: 'normal' },
        { label: 'GPU 节点规模', value: '8x A100-80G', highlight: 'normal' },
        { label: '峰值算力利用率', value: '89.4%', highlight: 'normal' },
        { label: '环比费用变动', value: '+12.3%', highlight: 'normal' },
      ],
      anomaly: null,
      h5Fields: [
        {
          key: 'billAmount',
          label: '核销账单金额 (元)',
          type: 'number',
          required: true,
          defaultValue: '184600',
        },
        {
          key: 'auditNote',
          label: '财务复核说明',
          type: 'textarea',
          required: true,
          defaultValue: '账单明细与云厂商发票一致，无超额闲置节点。',
        },
      ],
      autoReminderLog: [
        '21:20 · 第 3 站林知远与司南 AI 完成账单复核，看板已流转至「待下游审批」。',
        '21:20 · 系统已自动向顾明远（财务部）推送待审批提醒卡片。',
      ],
    },
    // Modelled on 法务诉讼流程重塑图（To-Be）: see src/mock/litigationTobe.ts.
    ...createTobeWorkflows(FAMAI_AGENT_META),
  ];
}

function createInitialChats(): Record<string, AgentMessage[]> {
  // A case is one conversation shared by everyone who touches it: the approver who clears
  // the strategy, the manager who watches the money, the executor who submits, and 法脉.
  return {
    'wf-0918': [
      {
        id: 'm-0918-1',
        role: 'user',
        ownerRole: 'approver',
        timestamp: '20:41',
        content: '第 3 站策略我批了：先保全后立案，代理费按 18 万执行，不要再追加预算。',
      },
      {
        id: 'm-0918-2',
        role: 'agent',
        ownerRole: 'approver',
        timestamp: '20:42',
        content:
          '已归档第 3 站「诉讼策略与代理预算审批」，A 线网上立案与 B 线财产线索穿透同时开启，代理预算锁定 ¥180,000。',
      },
      {
        id: 'm-0918-3',
        role: 'user',
        ownerRole: 'manager',
        timestamp: '20:58',
        content: '首轮冻结到 ¥190 万了，工行那个尾款户要不要一起冻？',
      },
      {
        id: 'm-0918-4',
        role: 'agent',
        ownerRole: 'manager',
        timestamp: '20:59',
        content:
          'B 线穿透到工行尾款户 ****8831，余额 ¥210 万，是被告 11-20 中标后的回款账户。建议在第 6 站一并追加查封，冻结覆盖率可从 49.2% 提到 103%。',
      },
      {
        id: 'm-0918-5',
        role: 'user',
        ownerRole: 'executor',
        timestamp: '21:11',
        content: '18 份举证目录和追加查封申请书我准备好了，现在就提交吗？',
      },
      {
        id: 'm-0918-6',
        role: 'agent',
        ownerRole: 'executor',
        targetStepId: 'lit-s6',
        timestamp: '21:12',
        content:
          '提交吧，林知远。上传补充查封文书并确认后，第 6 站过站，第 7 站「开庭答辩与调解底线审批」会自动推到陈岚的审批台。',
      },
    ],
    'wf-0945': [
      {
        id: 'm-0945-1',
        role: 'user',
        ownerRole: 'manager',
        timestamp: '20:30',
        content: '宏远建材这 142 万已经全额到账，流程可以收口了吗？',
      },
      {
        id: 'm-0945-2',
        role: 'agent',
        ownerRole: 'manager',
        timestamp: '20:31',
        content:
          '第 9 站 AI 银行回单已自动拆账认领：本金 ¥1,300,000 + 违约金 ¥120,000。收口还差第 10 站核销确认与结案归档。',
      },
      {
        id: 'm-0945-3',
        role: 'user',
        ownerRole: 'executor',
        timestamp: '20:38',
        content: '法院裁定送达回证和执行结案材料我刚传上去了。',
      },
      {
        id: 'm-0945-4',
        role: 'agent',
        ownerRole: 'executor',
        timestamp: '20:39',
        content:
          '已归档到第 8 站「法院裁定送达与执行跟进」。第 10 站已推送到陈岚的审批台，等她的核销结论。',
      },
      {
        id: 'm-0945-5',
        role: 'user',
        ownerRole: 'approver',
        timestamp: '20:45',
        content: '违约金科目对齐一下，一致我就签核销。',
      },
      {
        id: 'm-0945-6',
        role: 'agent',
        ownerRole: 'approver',
        targetStepId: 'lit2-s10',
        timestamp: '20:46',
        content:
          '已核对：¥120,000 违约金与判决主文一致，拆账凭证齐全。第 10 站「回款核销确认与结案归档」等你终审。',
      },
    ],
  };
}

function createInitialGroupMessages(): SupervisionCardMessage[] {
  return [
    {
      id: 'g-0918',
      channel: 'dingtalk',
      groupName: '重大诉讼追偿与回款专案群',
      workflowId: 'wf-0918',
      workflowCode: 'CASE-2026-0918',
      workflowTitle: '华东精密机械 386 万货款逾期诉讼追偿案',
      senderAgentName: '法脉 · SuperAgent',
      cardType: 'anomaly_alert',
      headline: '诉讼第 6 站线索确认 · AI 发现被告新增工行尾款账户 ¥210 万',
      summary:
        '首轮保全仅覆盖 49.2% 标的。第 5 站 AI 节点穿透招投标发现对方即将回款至工行 ****8831，请执行人核验后确认追加查封并流转陈岚审批调解底线。',
      currentStepTitle: '第 6 站 · 庭前举证与追加查封决策',
      assigneeMention: '@林知远',
      slaText: '剩余 3.2 小时',
      severity: 'warning',
      h5ActionLabel: '在微信群推进卡确认查封',
      timestamp: '21:11',
      webhookDelivered: false,
      webhookStatusText: '群内模拟卡片已送达（可配置真实企微/钉钉 Webhook）',
    },
    {
      id: 'g-1',
      channel: 'dingtalk',
      groupName: '华东交付与供应链督办群',
      workflowId: 'wf-1042',
      workflowCode: 'PROC-2026-1042',
      workflowTitle: '华东区 Q4 服务器集采履约与验收流程',
      senderAgentName: '磐石 · SuperAgent',
      cardType: 'anomaly_alert',
      headline: '缺件预警待核验 · 批次 S24-09 少 2 台电源模块',
      summary:
        '实收 46/48 件，供应商已顺丰补发。请执行人确认是否采用部分验收挂账推进，以免影响机房上架 SLA。',
      currentStepTitle: '现场清点与缺件处置确认',
      assigneeMention: '@林知远',
      slaText: '剩余 1.8 小时',
      severity: 'warning',
      h5ActionLabel: '在微信群推进卡完成核验',
      timestamp: '20:46',
      webhookDelivered: false,
      webhookStatusText: '群内模拟卡片已送达（可配置真实企微/钉钉 Webhook）',
    },
    {
      id: 'g-2',
      channel: 'wechat',
      groupName: '产研财务协同审批群',
      workflowId: 'wf-1120',
      workflowCode: 'PROC-2026-1120',
      workflowTitle: 'Q4 产研云资源增容预算核销流程',
      senderAgentName: '司南 · SuperAgent',
      cardType: 'approval_reminder',
      headline: '下游审批自动提醒 · 请财务部复核核销单',
      summary:
        '林知远已完成算力账单明细复核（¥184,600，利用率 89.4%），流程已自动流转至下一审批环节。',
      currentStepTitle: '财务核销打款',
      assigneeMention: '@顾明远',
      slaText: '待审批中',
      severity: 'normal',
      h5ActionLabel: '打开微信群审批推进卡',
      timestamp: '21:20',
      webhookDelivered: false,
      webhookStatusText: '群内模拟卡片已送达（可配置真实企微 Webhook）',
    },
  ];
}

const COUNTERPARTIES = [
  '华东精密机械',
  '宏远建材科技',
  '苏州智造装备',
  '宁波海天物流',
  '杭州云栖算力',
  '无锡恒星半导体',
  '南京瑞达电子',
  '常州新能动力',
  '合肥晶合光电',
  '上海嘉定汽配',
  '嘉兴盛世化工',
  '昆山立讯部件',
];

function generateScaleWorkflows(): WorkflowItem[] {
  const flagships = createInitialWorkflows();
  const totalTarget = 1280;
  const result: WorkflowItem[] = [...flagships];

  const templates = [flagships[0], flagships[2], flagships[3], flagships[4]];
  const stagePool: KanbanStage[] = [
    'pending_action',
    'pending_action',
    'pending_action',
    'awaiting_approval',
    'awaiting_approval',
    'awaiting_approval',
    'awaiting_approval',
    'completed',
    'completed',
    'blocked',
  ];

  for (let i = flagships.length; i < totalTarget; i++) {
    const tpl = templates[i % templates.length];
    const stage = stagePool[i % stagePool.length];
    const company = COUNTERPARTIES[i % COUNTERPARTIES.length];
    const seq = 2000 + i;
    const prefix = tpl.code.startsWith('CASE') ? 'CASE' : 'PROC';
    const code = `${prefix}-2026-${seq}`;
    const id = `wf-gen-${seq}`;

    const amountWan = 45 + ((i * 37) % 420);
    const priority: WorkflowItem['priority'] =
      stage === 'blocked'
        ? '紧急'
        : i % 5 === 0
        ? '高优'
        : '常规';

    const expectedHours = tpl.avgExpectedStageHours || 12;
    const dwellHours =
      stage === 'completed'
        ? 0
        : stage === 'blocked'
        ? Number((expectedHours * 1.4 + ((i * 7) % 18)).toFixed(1))
        : stage === 'pending_action'
        ? Number((2 + ((i * 11) % (expectedHours + 8))).toFixed(1))
        : Number((1 + ((i * 5) % expectedHours)).toFixed(1));

    const slaState: WorkflowItem['slaState'] =
      stage === 'completed'
        ? 'normal'
        : dwellHours >= expectedHours * 1.5 || stage === 'blocked'
        ? 'overdue'
        : dwellHours > expectedHours
        ? 'warning'
        : 'normal';

    const slaRemainingText =
      stage === 'completed'
        ? '已按期归档'
        : slaState === 'overdue'
        ? `已逾期 ${Math.max(1, Math.round((dwellHours - expectedHours) * 60))} 分钟`
        : slaState === 'warning'
        ? `剩余 ${(1.2 + (i % 4) * 0.6).toFixed(1)} 小时`
        : stage === 'awaiting_approval'
        ? '等待下游审批'
        : `剩余 ${3 + (i % 18)} 小时`;

    const myIdx = Math.max(
      0,
      tpl.steps.findIndex((s) => s.isMyStep)
    );
    const activeTargetIdx =
      stage === 'completed'
        ? tpl.steps.length
        : stage === 'awaiting_approval'
        ? Math.min(tpl.steps.length - 1, myIdx + 1)
        : myIdx;

    const clonedSteps = tpl.steps.map((s, idx) => ({
      ...s,
      id: `${id}-s${idx + 1}`,
      status:
        stage === 'completed' || idx < activeTargetIdx
          ? ('completed' as const)
          : idx === activeTargetIdx
          ? stage === 'blocked'
            ? ('blocked' as const)
            : stage === 'awaiting_approval'
            ? ('awaiting_approval' as const)
            : ('active' as const)
          : ('pending' as const),
    }));

    const hh = String(8 + (i % 13)).padStart(2, '0');
    const mm = String((i * 13) % 60).padStart(2, '0');

    result.push({
      ...tpl,
      id,
      code,
      title: `${company} ${amountWan} 万${tpl.category}协同实例`,
      stage,
      priority,
      slaRemainingText,
      slaState,
      currentStageDwellHours: dwellHours,
      avgExpectedStageHours: expectedHours,
      updatedAt: `今天 ${hh}:${mm}`,
      instanceSummary: `由「${tpl.superAgent.name}」托管的批量队列实例（${code}），涉及金额 ¥${(amountWan * 10000).toLocaleString()}，当前处于${
        stage === 'blocked'
          ? '异常阻塞处置阶段'
          : stage === 'pending_action'
          ? '待执行人核验推进阶段'
          : stage === 'awaiting_approval'
          ? '下游审批流转阶段'
          : '已归档完成阶段'
      }。`,
      steps: clonedSteps,
      metrics: [
        { label: '关联金额', value: `¥${(amountWan * 10000).toLocaleString()}`, highlight: 'normal' },
        { label: '对手方', value: company, highlight: 'normal' },
        {
          label: '当前阶段停留',
          value: `${dwellHours} h`,
          highlight: slaState === 'overdue' ? 'critical' : slaState === 'warning' ? 'warning' : 'normal',
        },
        { label: '历史均值耗时', value: `${expectedHours} h`, highlight: 'normal' },
      ],
      anomaly:
        stage === 'blocked'
          ? {
              active: true,
              severity: i % 2 === 0 ? 'critical' : 'warning',
              title: `${company} 实例触发风控校验偏差，等待人工复核确认`,
              detail: `当前节点已停留 ${dwellHours} 小时（超出历史均值 ${expectedHours} 小时），请核对交付/合规参数后放行。`,
              detectedAt: `${hh}:${mm}`,
              suggestedAction: '建议核验关键数值后通过 SuperAgent 对话或微信群推进卡片一键推进至下一环。',
            }
          : null,
      autoReminderLog: [
        `${hh}:${mm} · 实例 ${code} 已接入「${tpl.superAgent.name}」队列监控，当前停留 ${dwellHours}h。`,
      ],
    });
  }

  return result;
}

const COMPANY_DAILY_THROUGHPUT = 12480;

let workflowsStore: WorkflowItem[] = generateScaleWorkflows();

/** 按当前 Mock 用户重算 isMyStep：有归属的节点按归属判断，无归属节点不属于任何人工角色。 */
function applyStepOwnership(): void {
  const uid = getCurrentUser().id;
  for (const workflow of workflowsStore) {
    for (const step of workflow.steps) {
      step.isMyStep = step.ownerUserId === uid;
    }
  }
}
applyStepOwnership();
let chatsStore: Record<string, AgentMessage[]> = createInitialChats();
let groupMessagesStore: SupervisionCardMessage[] = createInitialGroupMessages();

/* ---- 演示状态持久化：仅保存被改动过的流程 + 全部聊天/群消息，刷新后恢复 ---- */
const DEMO_STATE_KEY = 'flowpulse_demo_state';
/** 仅恢复当前版本以及有明确迁移路径的旧版本。 */
export const DEMO_STATE_VERSION = 3;
const touchedWorkflowIds = new Set<string>();

interface PersistedDemoState {
  version: number;
  workflows: WorkflowItem[];
  chats: Record<string, AgentMessage[]>;
  groups: SupervisionCardMessage[];
}

/**
 * 旧版在上传后把文件名拼进正文，附件 chip 已经展示同样的信息。
 * 只替换逐字匹配的历史模板，用户自己输入的内容不动。
 */
function migratedUserPrompt(content: string, attachments: ChatAttachment[]): string | null {
  const count = attachments.length;
  const names = attachments.map((attachment) => attachment.name).join('、');
  const templates: Array<[string, string]> = [
    [`已上传 ${count} 个附件（${names}），请帮我核验分析。`, `请核验这 ${count} 份材料。`],
    [`已上传 ${count} 份附件（${names}），请帮我识别并预填发起流程字段。`, `请识别这 ${count} 份附件并预填发起流程字段。`],
  ];
  if (attachments.every((attachment) => attachment.kind === 'image')) {
    templates.push([`已上传 ${count} 张图片，请结合当前流程帮我识别并分析。`, `请结合当前流程分析这 ${count} 张图片。`]);
  }
  return templates.find(([legacy]) => content === legacy)?.[1] ?? null;
}

/**
 * 旧回执先列文件名，再复述用户原话，最后接节点提示。
 * 复述用的智能体名称和原文都可能与当前记录有出入，所以从连接词直接切到节点提示。
 */
function migratedAgentReply(content: string, user: AgentMessage): string {
  const count = user.attachments?.length ?? 0;
  const names = user.attachments?.map((attachment) => attachment.name).join('、') ?? '';
  const receipt = `已收到附件：${names}。`;
  const hasReceipt = content.startsWith(receipt);
  let reply = hasReceipt ? content.slice(receipt.length) : content;
  const marker = '已收到你的消息：';
  const markerAt = reply.indexOf(marker);
  if (markerAt >= 0 && markerAt <= 40) {
    const nodeAt = reply.indexOf('当前节点为「', markerAt + marker.length);
    if (nodeAt >= 0) reply = reply.slice(nodeAt);
  }
  return (hasReceipt ? `已收到 ${count} 个附件。` : '') + reply;
}

function migrateV2Chat(messages: AgentMessage[]): AgentMessage[] {
  return messages.map((message, index) => {
    const user = message.role === 'user' ? message : messages[index - 1];
    if (user?.role !== 'user' || !user.attachments?.length) return message;

    let { content } = message;
    if (message.role === 'user') {
      content = migratedUserPrompt(content, user.attachments) ?? content;
    } else if (message.ownerRole === user.ownerRole) {
      content = migratedAgentReply(content, user);
    }
    return content === message.content ? message : { ...message, content };
  });
}

function restoreDemoState(): void {
  let saved: PersistedDemoState | null = null;
  try {
    const raw = window.localStorage.getItem(DEMO_STATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as PersistedDemoState) : null;
    saved = parsed && (parsed.version === DEMO_STATE_VERSION || parsed.version === 2) ? parsed : null;
  } catch {
    saved = null;
  }
  if (!saved) return;

  const baseIds = new Set(workflowsStore.map((w) => w.id));
  const created: WorkflowItem[] = [];
  for (const wf of saved.workflows) {
    touchedWorkflowIds.add(wf.id);
    if (baseIds.has(wf.id)) {
      workflowsStore = workflowsStore.map((w) => (w.id === wf.id ? wf : w));
    } else {
      created.push(wf);
    }
  }
  workflowsStore = [...created, ...workflowsStore];
  chatsStore = saved.chats;
  groupMessagesStore = saved.groups;

  if (saved.version === 2) {
    chatsStore = Object.fromEntries(
      Object.entries(chatsStore).map(([id, messages]) => [id, migrateV2Chat(messages)])
    );
    writeDemoState({ ...saved, version: DEMO_STATE_VERSION, chats: chatsStore });
  }
}

/**
 * 附件 dataUrl 只用于当前页面内预览，不能整段写进 localStorage：
 * 一个 3MB 的 PDF 或图片就会把 5MB 配额撑爆，刷新后反而丢掉最新消息。
 * 持久化时保留名称/类型/大小/文本片段，重载后仍以附件 chip 和文本预览出现。
 */
function chatsWithoutAttachmentPayloads(chats: Record<string, AgentMessage[]>): Record<string, AgentMessage[]> {
  const next: Record<string, AgentMessage[]> = {};
  for (const [workflowId, messages] of Object.entries(chats)) {
    next[workflowId] = messages.map((message) =>
      message.attachments?.length
        ? {
            ...message,
            attachments: message.attachments.map((attachment) => ({
              ...attachment,
              dataUrl: undefined,
            })),
          }
        : message
    );
  }
  return next;
}

function writeDemoState(state: PersistedDemoState): void {
  try {
    window.localStorage.setItem(DEMO_STATE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('演示状态保存失败（可能超出 localStorage 容量）', err);
  }
}

/** 在每次变更类请求后调用：写入改动流程、聊天与群消息。 */
export function persistDemoState(): void {
  writeDemoState({
    version: DEMO_STATE_VERSION,
    workflows: workflowsStore.filter((w) => touchedWorkflowIds.has(w.id)),
    chats: chatsWithoutAttachmentPayloads(chatsStore),
    groups: groupMessagesStore,
  });
}

restoreDemoState();
applyStepOwnership();

export function toWorkflowSummary(wf: WorkflowItem): WorkflowSummaryItem {
  const totalSteps = Math.max(1, wf.steps.length);
  const completedSteps = wf.steps.filter((s) => s.status === 'completed').length;
  const progressPercent = Math.round((completedSteps / totalSteps) * 100);
  const allPending =
    wf.steps.length > 0 && wf.steps.every((s) => s.status === 'pending');
  const activeStep =
    wf.steps.find(
      (s) =>
        s.status === 'active' ||
        s.status === 'blocked' ||
        s.status === 'awaiting_approval' ||
        s.status === 'stalled' ||
        s.status === 'paused' ||
        s.status === 'rolled_back'
    ) || (allPending ? wf.steps[0] : wf.steps[wf.steps.length - 1]);

  return {
    id: wf.id,
    code: wf.code,
    title: wf.title,
    category: wf.category,
    stage: wf.stage,
    priority: wf.priority,
    slaRemainingText: wf.slaRemainingText,
    slaState: wf.slaState,
    currentStageDwellHours: wf.currentStageDwellHours,
    avgExpectedStageHours: wf.avgExpectedStageHours,
    updatedAt: wf.updatedAt,
    agentId: wf.superAgent.agentId,
    agentName: wf.superAgent.name,
    totalSteps,
    completedSteps,
    progressPercent,
    currentStepIndex: activeStep ? activeStep.index : totalSteps,
    currentStepTitle: activeStep ? activeStep.title : '全流程节点',
    currentStepOwner: activeStep ? activeStep.assigneeName : '系统归档',
    currentStepAvatar: activeStep?.assigneeAvatar,
    anomalyTitle: wf.anomaly?.active ? wf.anomaly.title : null,
  };
}

function hydrateWorkflowEngineState(wf: WorkflowItem): WorkflowItem {
  return {
    ...wf,
    engineState: deriveEngineState(wf),
  };
}

export function getAgentQueueStats(): AgentBriefStat[] {
  const map = new Map<
    string,
    {
      meta: WorkflowItem['superAgent'];
      templateWorkflowId: string;
      totalCount: number;
      blockedCount: number;
      dwellSum: number;
      expectedSum: number;
      activeCount: number;
    }
  >();

  for (const wf of workflowsStore) {
    let entry = map.get(wf.superAgent.agentId);
    if (!entry) {
      entry = {
        meta: wf.superAgent,
        templateWorkflowId: wf.id,
        totalCount: 0,
        blockedCount: 0,
        dwellSum: 0,
        expectedSum: 0,
        activeCount: 0,
      };
      map.set(wf.superAgent.agentId, entry);
    }

    entry.totalCount += 1;
    if (wf.stage === 'blocked') entry.blockedCount += 1;

    if (wf.stage !== 'completed') {
      entry.dwellSum += wf.currentStageDwellHours;
      entry.expectedSum += wf.avgExpectedStageHours;
      entry.activeCount += 1;
    }
  }

  return Array.from(map.values()).map((e) => ({
    agentId: e.meta.agentId,
    name: e.meta.name,
    title: e.meta.title,
    processType: e.meta.processType,
    totalCount: e.totalCount,
    blockedCount: e.blockedCount,
    avgDwellHours:
      e.activeCount > 0 ? Number((e.dwellSum / e.activeCount).toFixed(1)) : 0,
    avgExpectedHours:
      e.activeCount > 0 ? Number((e.expectedSum / e.activeCount).toFixed(1)) : 0,
    templateWorkflowId: e.templateWorkflowId,
  }));
}

/** 流程对某角色可见：至少有一个对该角色可见的节点（管理者可见全部）。 */
function isWorkflowVisibleFor(wf: WorkflowItem, role: DemoUserRole): boolean {
  if (role === 'manager') return true;
  // 执行者只看到仍有未完成本人节点的流程；审批人沿用节点可见规则。
  if (role === 'executor') return wf.steps.some((s) => s.isMyStep && s.status !== 'completed');
  // 审批人只看到仍有未完成审批节点的流程。
  return wf.steps.some((s) => isStepVisibleForRole(s, role, wf) && s.status !== 'completed');
}

function visibleWorkflows(): WorkflowItem[] {
  const role = getCurrentRole();
  return role === 'manager' ? workflowsStore : workflowsStore.filter((wf) => isWorkflowVisibleFor(wf, role));
}

export function getWorkbenchOverview(): WorkbenchOverviewPayload {
  let pendingCount = 0;
  let blockedCount = 0;
  const pinnedByAgent: Record<string, WorkflowSummaryItem[]> = {};
  const visible = visibleWorkflows();

  for (const wf of visible) {
    if (wf.stage === 'pending_action') pendingCount += 1;
    else if (wf.stage === 'blocked') blockedCount += 1;

    // Five per agent keeps the curated queue plus the To-Be cases visible without pagination.
    const bucket = (pinnedByAgent[wf.superAgent.agentId] ||= []);
    if (bucket.length < 5) {
      bucket.push(toWorkflowSummary(wf));
    }
  }

  // Pick top 8 bottlenecks without cloning or returning bulky WorkflowItem blobs
  const topBottlenecks: BottleneckPoint[] = visible
    .filter((w) => w.stage !== 'completed' && w.avgExpectedStageHours > 0)
    .sort(
      (a, b) =>
        b.currentStageDwellHours -
        b.avgExpectedStageHours -
        (a.currentStageDwellHours - a.avgExpectedStageHours)
    )
    .slice(0, 8)
    .map((wf) => {
      const allPending =
        wf.steps.length > 0 && wf.steps.every((s) => s.status === 'pending');
      const currentStep =
        wf.steps.find(
          (s) =>
            s.status === 'active' ||
            s.status === 'blocked' ||
            s.status === 'awaiting_approval' ||
            s.status === 'stalled' ||
            s.status === 'paused' ||
            s.status === 'rolled_back'
        ) || (allPending ? wf.steps[0] : wf.steps[wf.steps.length - 1]);
      return {
        id: wf.id,
        code: wf.code,
        title: wf.title,
        agentName: wf.superAgent.name,
        currentStageTitle: currentStep
          ? `${currentStep.index}. ${currentStep.title}`
          : '已归档',
        dwellHours: wf.currentStageDwellHours,
        expectedHours: wf.avgExpectedStageHours,
        isSevere:
          wf.stage === 'blocked' ||
          wf.currentStageDwellHours >= wf.avgExpectedStageHours * 1.5,
      };
    });

  return {
    currentUser: getCurrentUser(),
    recommendedWorkflowId: getRecommendedWorkflowId(getCurrentRole()),
    companyDailyTotal: COMPANY_DAILY_THROUGHPUT + (workflowsStore.length - 1280),
    myTotalCount: visible.length,
    pendingCount,
    blockedCount,
    agents: getAgentQueueStats(),
    pinnedByAgent,
    topBottlenecks,
    groupMessages: groupMessagesStore.slice(0, 20),
  };
}

export function queryWorkflows(params: {
  agentId?: string;
  stage?: KanbanStage | 'all';
  priority?: string;
  slaState?: string;
  q?: string;
  sortBy?: 'urgency' | 'dwell' | 'recent';
  page?: number;
  pageSize?: number;
}): WorkflowQueryResponse {
  const qLower = (params.q || '').trim().toLowerCase();

  const filtered = visibleWorkflows().filter((wf) => {
    if (params.stage && params.stage !== 'all' && wf.stage !== params.stage) {
      return false;
    }
    if (params.agentId && params.agentId !== 'all' && wf.superAgent.agentId !== params.agentId) {
      return false;
    }
    if (params.priority && params.priority !== 'all' && wf.priority !== params.priority) {
      return false;
    }
    if (params.slaState && params.slaState !== 'all' && wf.slaState !== params.slaState) {
      return false;
    }
    if (qLower) {
      const hay = `${wf.code} ${wf.title} ${wf.category} ${wf.superAgent.name}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const sortBy = params.sortBy || 'urgency';
  const sorted = [...filtered].sort((a, b) => {
    const aFlag = !a.id.startsWith('wf-gen-') ? 1 : 0;
    const bFlag = !b.id.startsWith('wf-gen-') ? 1 : 0;

    if (sortBy === 'dwell') {
      return b.currentStageDwellHours - a.currentStageDwellHours;
    }
    if (sortBy === 'recent') {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    if (aFlag !== bFlag) return bFlag - aFlag;
    const slaRank = (s: WorkflowItem['slaState']) =>
      s === 'overdue' ? 3 : s === 'warning' ? 2 : 1;
    const diff = slaRank(b.slaState) - slaRank(a.slaState);
    if (diff !== 0) return diff;
    return b.currentStageDwellHours - a.currentStageDwellHours;
  });

  const pageSize = Math.max(1, Math.min(500, params.pageSize || 20));
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, params.page || 1));
  const start = (page - 1) * pageSize;

  return {
    items: sorted.slice(start, start + pageSize).map(toWorkflowSummary),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export function getWorkflowDetail(id: string): WorkflowDetailResponse | null {
  const wf = visibleWorkflows().find((w) => w.id === id);
  if (!wf) return null;
  if (!chatsStore[id]) {
    const pendingStep =
      wf.steps.find((step) => step.nodeType === 'HUMAN' && step.status !== 'completed') ||
      wf.steps.find((step) => step.status !== 'completed') ||
      wf.steps[0];
    // Only a demo identity can speak as "我"; a station held by someone outside the demo
    // (法院, 律所, 门店商务, 出纳) gets a plain briefing instead of a fabricated question.
    const askerRole = pendingStep.ownerUserId ? roleOfOwner(pendingStep.ownerUserId) : null;
    const asker = askerRole ? DEMO_USERS[askerRole] : null;
    const nextStep = wf.steps.find((step) => step.index === pendingStep.index + 1);
    const nowStr = formatNowTime();
    const taskText = pendingStep.humanTask || '核对材料并确认推进';
    const handoffText = nextStep
      ? `完成后系统会把第 ${nextStep.index} 站「${nextStep.title}」推给${nextStep.assigneeName}。`
      : '';
    chatsStore[id] = [
      {
        id: `m-${id}-1`,
        role: 'agent',
        ownerRole: 'manager',
        timestamp: nowStr,
        content: `【全局调度播报】本案（${wf.code} · ${wf.title}）共 ${wf.steps.length} 站，当前停靠第 ${pendingStep.index} 站「${pendingStep.title}」。`,
      },
      ...(asker
        ? [
            {
              id: `m-${id}-2`,
              role: 'user' as const,
              ownerRole: askerRole!,
              timestamp: nowStr,
              content: `第 ${pendingStep.index} 站需要我做什么？`,
            },
            {
              id: `m-${id}-3`,
              role: 'agent' as const,
              ownerRole: askerRole!,
              targetStepId: pendingStep.id,
              timestamp: nowStr,
              content: `${asker.name}，第 ${pendingStep.index} 站要做的是：${taskText}。${handoffText}`,
            },
          ]
        : [
            {
              id: `m-${id}-2`,
              role: 'agent' as const,
              ownerRole: 'manager' as const,
              targetStepId: pendingStep.id,
              timestamp: nowStr,
              content: `第 ${pendingStep.index} 站当前由${pendingStep.assigneeName}（${pendingStep.assigneeRole}）处理：${taskText}${handoffText ? `。${handoffText}` : '。'}`,
            },
          ]),
    ];
  }
  return {
    workflow: hydrateWorkflowEngineState(wf),
    messages: chatsStore[id],
    participants: getConversationParticipants(),
    members: getWorkflowMembers(wf),
    availableMembers: getAvailableWorkflowMembers(wf),
  };
}

export function setStepPreReview(
  workflowId: string,
  stepId: string,
  note: string
): WorkflowStep | undefined {
  const step = workflowsStore.find((wf) => wf.id === workflowId)?.steps.find((s) => s.id === stepId);
  if (!step) return undefined;
  step.preReview = { note, byName: getCurrentUser().name, at: formatNowTime() };
  return step;
}

export function getWorkflowById(id: string): WorkflowItem | undefined {
  const wf = workflowsStore.find((w) => w.id === id);
  if (wf) touchedWorkflowIds.add(id);
  return wf;
}

export function getChatHistory(workflowId: string): AgentMessage[] {
  if (!chatsStore[workflowId]) {
    const wf = getWorkflowById(workflowId);
    if (wf) {
      getWorkflowDetail(workflowId);
    }
  }
  return chatsStore[workflowId] ?? [];
}

export function appendChatMessage(workflowId: string, msg: AgentMessage): void {
  if (!chatsStore[workflowId]) {
    chatsStore[workflowId] = [];
  }
  chatsStore[workflowId].push(msg);
}

export function appendGroupMessage(msg: SupervisionCardMessage): void {
  groupMessagesStore = [msg, ...groupMessagesStore];
}

export interface CreateInstanceOptions {
  title?: string;
  priority?: '高优' | '紧急' | '常规';
  formData?: Record<string, string>;
  attachments?: Array<{ name: string; sizeLabel: string }>;
  draftMessages?: AgentMessage[];
}

export function createNewInstanceForAgent(
  templateWorkflowId: string,
  customTitleOrOptions?: string | CreateInstanceOptions
): WorkflowItem | null {
  const template = workflowsStore.find((w) => w.id === templateWorkflowId);
  if (!template) return null;

  const opts: CreateInstanceOptions =
    typeof customTitleOrOptions === 'string'
      ? { title: customTitleOrOptions }
      : customTitleOrOptions || {};

  const nowStr = formatNowTime();
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  const prefix = template.code.startsWith('CASE') ? 'CASE' : 'PROC';
  const newCode = `${prefix}-2026-${suffix}`;
  const newId = `wf-${suffix}`;

  const hasIntakePayload =
    Boolean(opts.formData && Object.values(opts.formData).some((v) => String(v).trim().length > 0)) ||
    Boolean(opts.attachments && opts.attachments.length > 0);

  const normalizedAttachments = (opts.attachments || []).map((f) => ({
    name: f.name,
    sizeLabel: f.sizeLabel || '附件',
    stepTitle: template.steps[0]?.title || '发起立项',
    uploadedAt: nowStr,
  }));

  const intakeNote = opts.formData
    ? Object.values(opts.formData)
        .map((v) => String(v).trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(' · ')
    : '';

  const clonedSteps = template.steps.map((s, idx) => {
    if (hasIntakePayload && template.steps.length > 1) {
      if (idx === 0) {
        return {
          ...s,
          id: `${newId}-s1`,
          status: 'completed' as const,
          completedAt: `今天 ${nowStr}`,
          outputSummary: intakeNote || `${getCurrentUser().name} 通过临时引导对话确认发起立项`,
          aiOutput: s.aiOutput,
          attachments: normalizedAttachments.length > 0 ? normalizedAttachments : undefined,
        };
      }
      if (idx === 1) {
        return {
          ...s,
          id: `${newId}-s2`,
          status: s.nodeType === 'HUMAN' && !s.isMyStep ? ('awaiting_approval' as const) : ('active' as const),
          completedAt: undefined,
          outputSummary: undefined,
          aiOutput: undefined,
          isMyStep: s.isMyStep || s.nodeType !== 'HUMAN',
        };
      }
    }
    return {
      ...s,
      id: `${newId}-s${idx + 1}`,
      status: idx === 0 ? ('active' as const) : ('pending' as const),
      completedAt: undefined,
      outputSummary: undefined,
      aiOutput: idx === 0 ? s.aiOutput : undefined,
      isMyStep: idx === 0 ? true : s.isMyStep,
    };
  });

  const activeFrontier =
    clonedSteps.find((s) => s.status === 'active' || s.status === 'awaiting_approval') ||
    clonedSteps[0];

  const newInstance: WorkflowItem = {
    ...template,
    id: newId,
    code: newCode,
    title: opts.title?.trim() || `${template.superAgent.processType}新实例 (${newCode})`,
    stage: activeFrontier?.status === 'awaiting_approval' ? 'awaiting_approval' : 'pending_action',
    priority: opts.priority || '高优',
    slaRemainingText: hasIntakePayload
      ? `第 ${activeFrontier.index} 站推进中 · 剩余 24 小时`
      : '刚刚发起 · 剩余 24 小时',
    slaState: 'normal',
    currentStageDwellHours: 0.2,
    avgExpectedStageHours: 12,
    updatedAt: `今天 ${nowStr}`,
    instanceSummary: hasIntakePayload
      ? `由「${template.superAgent.name}」引导发起的新流程实例（${newCode}），已完成第 1 站「${clonedSteps[0]?.title}」，当前停靠第 ${activeFrontier.index} 站「${activeFrontier.title}」。`
      : `由「${template.superAgent.name}」新开启的独立流程实例会话（${newCode}），当前停靠第 1 站，待发起核验并推进后续 AI 与人工节点。`,
    steps: clonedSteps,
    anomaly: null,
    h5SubmittedData: opts.formData,
    uploadedFiles: normalizedAttachments,
    autoReminderLog: [
      `${nowStr} · 由 ${getCurrentUser().name} 通过临时引导对话正式发起「${template.superAgent.name}」实例 ${newCode}。`,
    ],
  };

  workflowsStore = [newInstance, ...workflowsStore];
  touchedWorkflowIds.add(newInstance.id);

  const carriedMessages: AgentMessage[] = Array.isArray(opts.draftMessages)
    ? opts.draftMessages.map((m, idx) => ({
        ...m,
        id: `m-${newId}-draft-${idx}`,
        ownerRole: m.ownerRole || 'executor',
      }))
    : [];

  const launchConfirmMsg: AgentMessage = {
    id: `m-${newId}-launch`,
    role: 'agent',
    ownerRole: 'executor',
    targetStepId: activeFrontier?.id,
    timestamp: nowStr,
    content: hasIntakePayload
      ? `已基于临时引导对话正式发起流程实例「${newCode} · ${newInstance.title}」。第 1 站「${clonedSteps[0]?.title}」已完成立项，列车现已停靠第 ${activeFrontier.index} 站「${activeFrontier.title}」（${activeFrontier.assigneeName}）。`
      : `你好 ${getCurrentUser().name}，我是「${template.superAgent.name} · ${template.superAgent.title}」。已为你开启新的独立实例会话（${newCode}：${newInstance.title}），当前停靠第 1 站，请通过下方操作卡提交交付件或随时向我咨询。`,
    actionReceipt: hasIntakePayload
      ? {
          action: 'ADVANCE_STEP',
          summary: `正式发起 ${newCode} · 已推进至第 ${activeFrontier.index} 站「${activeFrontier.title}」`,
          timestamp: nowStr,
          notifiedTarget: activeFrontier.assigneeName,
        }
      : undefined,
  };

  if (template.superAgent.agentId === 'agent-famai' || template.category.includes('诉讼')) {
    const firstAprStep =
      clonedSteps.find((s) => /审批|核销|终审/.test(s.title)) ||
      clonedSteps[clonedSteps.length - 1];
    chatsStore[newId] = [
      {
        id: `m-${newId}-mgr`,
        role: 'agent',
        ownerRole: 'manager',
        timestamp: nowStr,
        content: `【全局调度播报】已开启诉讼追偿快线新实例（${newCode}：${newInstance.title}），全线共 ${clonedSteps.length} 站，当前停靠第 ${activeFrontier.index} 站「${activeFrontier.title}」。`,
      },
      ...carriedMessages,
      launchConfirmMsg,
      {
        id: `m-${newId}-apr`,
        role: 'agent',
        ownerRole: 'approver',
        targetStepId: firstAprStep.id,
        timestamp: nowStr,
        content: `你好 ${firstAprStep.assigneeName}，新实例（${newCode}：${newInstance.title}）已由临时对话引导发起。待执行链路推进至第 ${firstAprStep.index} 站「${firstAprStep.title}」时，系统将推送至你的审批台，目前可随时查询前置材料。`,
      },
    ];
  } else {
    chatsStore[newId] = [...carriedMessages, launchConfirmMsg];
  }

  return newInstance;
}

export function resetWorkbenchStore(): WorkbenchOverviewPayload {
  touchedWorkflowIds.clear();
  try {
    window.localStorage.removeItem(DEMO_STATE_KEY);
  } catch {
    // Storage unavailable; nothing persisted to clear.
  }
  workflowsStore = generateScaleWorkflows();
  applyStepOwnership();
  chatsStore = createInitialChats();
  groupMessagesStore = createInitialGroupMessages();
  return getWorkbenchOverview();
}

export function formatNowTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function listWorkflows(): WorkflowItem[] {
  return workflowsStore;
}

/** 法务驾驶舱：总监批准起诉后，由合同直接生成一条在办诉讼案件实例。 */
export function createCaseFromContract(contract: LegalContract): WorkflowItem {
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  const id = `wf-${suffix}`;
  const code = `CASE-2026-${suffix}`;
  const nowStr = formatNowTime();
  const instance = buildIntakeBlueprint({ contract, id, code });
  instance.updatedAt = `今天 ${nowStr}`;

  workflowsStore = [...workflowsStore, instance];
  touchedWorkflowIds.add(id);
  applyStepOwnership();

  chatsStore[id] = [
    {
      id: `m-${id}-launch`,
      role: 'agent',
      ownerRole: 'executor',
      targetStepId: instance.steps[1]?.id,
      timestamp: nowStr,
      content: `合同 ${contract.code}（${contract.customer}）经总监批准起诉，已自动成案 ${code}：标的 ${wan(contract.principal)} 万，管辖 ${contract.jurisdiction}。第 1 站诉前评估完成，现停靠第 2 站「立案申请与用印」。`,
      actionReceipt: {
        action: 'ADVANCE_STEP',
        summary: `正式成案 ${code}`,
        timestamp: nowStr,
        notifiedTarget: '林知远',
      },
    },
  ];

  return instance;
}
