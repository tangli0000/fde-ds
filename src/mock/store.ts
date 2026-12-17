import type {
  AgentBriefStat,
  ConversationParticipant,
  AgentMessage,
  ChatAttachment,
  BottleneckPoint,
  GroupBrowserScope,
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
  LinkedContractDebt,
  LitigationEntry,
  LitigationTrack,
} from '../types/workflow.ts';
import { deriveEngineState, evaluateLitigationTriage } from './engine.ts';
import { sumMergedDeductedArrears } from './litigationRules';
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

function buildWorkflowMembersRaw(workflow: WorkflowItem): WorkflowMember[] {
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

export function getWorkflowMembers(workflow: WorkflowItem): WorkflowMember[] {
  const removed = new Set(workflow.removedMemberIds ?? []);
  return buildWorkflowMembersRaw(workflow).filter((m) => !removed.has(m.id));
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

  const nowStr = formatNowTime();

  // Support restoring the workflow's default Agent if previously removed
  if (payload.memberId && payload.memberId === wf.superAgent.agentId) {
    wf.removedMemberIds = (wf.removedMemberIds ?? []).filter((id) => id !== payload.memberId);
    const restored = getWorkflowMembers(wf).find((m) => m.id === payload.memberId);
    if (restored) {
      touchedWorkflowIds.add(wf.id);
      wf.updatedAt = `今天 ${nowStr}`;
      wf.autoReminderLog.push(
        `${nowStr} · ${getCurrentUser().name} 将「${restored.name}」恢复为群组 Agent 成员。`
      );
      return restored;
    }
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

  // If the member existed in step definitions and was previously removed, un-remove them cleanly
  const rawMatch = buildWorkflowMembersRaw(wf).find(
    (m) => (dirMatch && m.id === dirMatch.id) || m.name === memberName
  );
  if (rawMatch && wf.removedMemberIds?.includes(rawMatch.id)) {
    wf.removedMemberIds = wf.removedMemberIds.filter((id) => id !== rawMatch.id);
    touchedWorkflowIds.add(wf.id);
    wf.updatedAt = `今天 ${nowStr}`;
    wf.autoReminderLog.push(
      `${nowStr} · ${getCurrentUser().name} 将「${rawMatch.name}（${rawMatch.role}）」加回本群组。`
    );
    return rawMatch;
  }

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
  touchedWorkflowIds.add(wf.id);
  wf.updatedAt = `今天 ${nowStr}`;
  wf.autoReminderLog.push(
    `${nowStr} · ${getCurrentUser().name} 将「${member.name}（${member.role}）」添加为本合同流程成员。`
  );
  return member;
}

export function removeWorkflowMember(workflowId: string, memberId: string): boolean {
  const wf = getWorkflowById(workflowId);
  if (!wf) return false;

  const addedTarget = wf.addedMembers?.find((m) => m.id === memberId);
  if (addedTarget) {
    wf.addedMembers = wf.addedMembers!.filter((m) => m.id !== memberId);
    const nowStr = formatNowTime();
    touchedWorkflowIds.add(wf.id);
    wf.updatedAt = `今天 ${nowStr}`;
    wf.autoReminderLog.push(
      `${nowStr} · ${getCurrentUser().name} 移除了群组成员「${addedTarget.name}」。`
    );
    return true;
  }

  const activeTarget = getWorkflowMembers(wf).find((m) => m.id === memberId);
  if (!activeTarget) return false;

  wf.removedMemberIds = Array.from(new Set([...(wf.removedMemberIds ?? []), memberId]));
  const nowStr = formatNowTime();
  touchedWorkflowIds.add(wf.id);
  wf.updatedAt = `今天 ${nowStr}`;
  wf.autoReminderLog.push(
    `${nowStr} · ${getCurrentUser().name} 移除了群组成员「${activeTarget.name}」。`
  );
  return true;
}

export function updateWorkflowGroupSettings(
  workflowId: string,
  payload: {
    title?: string;
    tagline?: string;
    instruction?: string;
    browserScope?: GroupBrowserScope;
  }
): WorkflowItem | null {
  const wf = getWorkflowById(workflowId);
  if (!wf) return null;

  if (typeof payload.title === 'string' && payload.title.trim()) {
    wf.title = payload.title.trim();
  }

  wf.groupSettings = {
    tagline:
      typeof payload.tagline === 'string'
        ? payload.tagline
        : wf.groupSettings?.tagline,
    instruction:
      typeof payload.instruction === 'string'
        ? payload.instruction
        : wf.groupSettings?.instruction,
    browserScope:
      payload.browserScope === 'all' ||
      payload.browserScope === 'human' ||
      payload.browserScope === 'agent'
        ? payload.browserScope
        : wf.groupSettings?.browserScope ?? 'all',
  };

  const nowStr = formatNowTime();
  wf.updatedAt = `今天 ${nowStr}`;
  touchedWorkflowIds.add(wf.id);
  return wf;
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

const CLOCK_AGENT_META = {
  agentId: 'agent-clock',
  name: '小钟',
  title: '期限与提醒 SuperAgent',
  processType: '诉讼时效与期限预警流程',
  persona:
    '专注诉讼时效、保全查封窗口、开庭排期与停滞阈值监控的流程 SuperAgent。实时紧盯每条节点倒计时并自动触发逾期督办。',
  quickPrompts: [
    '总结本案当前整体进展、期限卡点与剩余风险',
    'AI 节点查出的工行尾款户线索与保全时限如何？',
    '我已核验完毕并确认追加查封，请推进到陈岚审批调解底线',
  ],
};

const COUNSEL_AGENT_META = {
  agentId: 'agent-counsel',
  name: '小律',
  title: '律所筛选与派单 SuperAgent',
  processType: '律所筛选与代理派单流程',
  persona:
    '专注律所库匹配、利益冲突排查、代理费红线校验与派单接收追踪的流程 SuperAgent。',
  quickPrompts: [
    '为什么触发了代理报价与利益冲突拦截？',
    '帮我在钉钉和微信群同时发一条律所派单督办卡',
    '按预算红线重派或核减报价后推进财务终审',
  ],
};

const SEAL_AGENT_META = {
  agentId: 'agent-seal',
  name: '小印',
  title: '用印与档案借阅 SuperAgent',
  processType: '用印与档案借阅流程',
  persona:
    '专注诉讼文书用印申请、合同档案原件借阅、用印起算 60 天立案红线追踪的流程 SuperAgent。',
  quickPrompts: [
    '本案当前用印与档案借阅还缺哪些材料？',
    '用印起算已过去多少天，距立案底线还有多久？',
    '帮我在群内确认用印类型并自动创建借阅单',
  ],
};

const EXPENSE_AGENT_META = {
  agentId: 'agent-expense',
  name: '小财',
  title: '缴费与报销 SuperAgent',
  processType: '诉讼缴费与报销核销流程',
  persona:
    '专注诉讼受理费/保全费垫缴、多余诉讼费退费核对、外聘律师费报销与财务核销打款的流程 SuperAgent。',
  quickPrompts: [
    '汇总本案诉讼费缴纳、退费与律师费报销明细',
    '查看财务审核与银行回单拆账情况',
    '在微信群发一条催办财务核销的卡片',
  ],
};

const PROGRESS_AGENT_META = {
  agentId: 'agent-progress',
  name: '小程',
  title: '阶段核验与更新 SuperAgent',
  processType: '阶段核验与进度更新流程',
  persona:
    '专注立案、审理、执行、终本各里程碑阶段核验与状态实时同步的流程 SuperAgent。',
  quickPrompts: [
    '汇报本案当前阶段节点与强制执行推进条件',
    '执行立案后还需要同步更新哪些案件状态？',
    '生成阶段更新通报卡推送到项目协同群',
  ],
};

const LEDGER_AGENT_META = {
  agentId: 'agent-ledger',
  name: '小账',
  title: '营收调整依据 SuperAgent',
  processType: '回款台账与营收调整流程',
  persona:
    '专注法院回款池对账、结案状态判定（结清/未结清/终本）及月度营收调整依据生成的流程 SuperAgent。',
  quickPrompts: [
    '汇报当前回款池拆账差额与营收调整依据',
    '我已核对回款明细，请推进到陈岚复核',
    '向微信群发送回款台账核对督办卡片',
  ],
};

const STORE_AGENT_META = {
  agentId: 'agent-store',
  name: '小铺',
  title: '门店诉讼助手 SuperAgent',
  processType: '门店诉讼协助流程',
  persona:
    '专注门店欠款起诉立案、门店商务用印协同、自助缴费报销与总部法务兜底的流程 SuperAgent。',
  quickPrompts: [
    '门店诉讼当前停靠在哪一站，需要门店商务做什么？',
    '帮我核对门店用印资料与欠款合同领款进度',
    '在群内提醒门店商务尽快提交材料',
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
        '本案经第 3 站并行分叉（A 线立案保全 + B 线 AI 财产穿透）并汇合至第 6/10 站。当前第 6 站已停靠 36h（超均值 24h，触发停滞预警），第 5 站小钟 AI 穿透发现被告新增 ¥210 万工行尾款账户，待林知远确认追加查封或回退补正。',
      superAgent: CLOCK_AGENT_META,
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
          assigneeName: '小钟 AI 引擎',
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
          assigneeName: '小律 AI + 周律师',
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
          assigneeName: '小钟 AI 引擎',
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
          assigneeName: '小钟 AI + 林知远',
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
          assigneeName: '小程 AI + 周律师/林知远',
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
          assigneeName: '小账 AI 引擎',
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
          '当前首轮保全仅冻结 ¥190 万，尚有 ¥196.4 万敞口。第 5 站小钟 AI 穿透发现被告 11-20 新中标项目即将回款至工行苏州分行（****8831），须在资金划转前确认追加保全。',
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
        '21:10 · 并行 B 线小钟 AI 发现被告新增工行回款账户（¥210 万），双线汇合至第 6 站。',
        '21:55 · [流程引擎] 第 6 站已停留 36h（超均值 24h），系统自动触发停滞预警。',
      ],
    },
    {
      id: 'wf-0945',
      code: 'CASE-2026-0945',
      title: '宏远建材 142 万诉讼回款核销与退费闭环案',
      category: '诉讼追偿',
      stage: 'awaiting_approval',
      priority: '常规',
      slaRemainingText: '等待财务终审回款与退费',
      slaState: 'normal',
      currentStageDwellHours: 8,
      avgExpectedStageHours: 16,
      updatedAt: '今天 20:50',
      instanceSummary:
        '本案由「小财」统筹回款拆账与退还诉讼费闭环，已完成一审调解、强制执行及第 9 站 AI 银行回单自动认领（全额 ¥1,420,000 含退还诉讼费 ¥14,000 到账），当前停靠第 10 站等待审批核销归档。',
      superAgent: EXPENSE_AGENT_META,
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
          assigneeName: '小财 AI 引擎',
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
          assigneeName: '小律 AI + 周律师',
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
          assigneeName: '小钟 AI 引擎',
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
          assigneeName: '小程 AI + 林知远',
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
          assigneeName: '小程 AI + 林知远',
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
          assigneeName: '小财 AI 引擎',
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
        '20:45 · 第 9 站小财 AI 自动完成回单与退费拆账并推送至第 10 站终审。',
      ],
    },
    {
      id: 'wf-1042',
      code: 'CASE-2026-1042',
      title: '华东大区季度诉讼回款台账与营收调整依据核对',
      category: '营收调整依据',
      stage: 'pending_action',
      priority: '高优',
      slaRemainingText: '距月度关账剩余 1.8 小时',
      slaState: 'warning',
      currentStageDwellHours: 18.5,
      avgExpectedStageHours: 12,
      updatedAt: '今天 21:30',
      instanceSummary:
        '本单停靠在第 3 站（AI+人协同节点）。第 2 站小账 AI 比对法院回款池、ERP 欠款合同与结案状态发现 2 笔「结案未结清」营收调整差额（¥128,000），当前等待林知远确认调整依据并推送复核。',
      superAgent: LEDGER_AGENT_META,
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '始发站',
          title: '同步案件结案状态与回款池数据',
          nodeType: 'HUMAN',
          assigneeName: '周敏',
          assigneeRole: '法务运营专员',
          isMyStep: false,
          status: 'completed',
          completedAt: '11-22 16:40',
          durationLabel: '耗时 0.5 天',
          routeKind: 'serial',
          humanTask: '汇总本月结案结清、结案未结清及终本案件清单',
          outputSummary: '已同步 18 宗结案案件，回款池待调整总额 ¥1,280,000',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '第 2 站 · 分叉点',
          title: '回款池拆账与营收调整依据自动比对',
          nodeType: 'AI',
          assigneeName: '小账 AI 引擎',
          assigneeRole: '自动化台账核验节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 20:45',
          durationLabel: '自动耗时 1 分钟',
          routeKind: 'parallel_fork',
          branchGroupId: 'proc-fork-1',
          aiRoleTask: 'AI 自动比对判决本金、违约金、实际回款及应收冲回凭证',
          aiOutput: '匹配 16 宗无差异，识别 2 宗「结案未结清」涉差额 ¥128,000，已生成调整依据明细表并并行核对薪资关联项。',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '并行 A 线',
          title: '营收调整依据核对与差异确认',
          nodeType: 'AI_HUMAN',
          assigneeName: '小账 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 预警差额 / 专员确认依据',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'active',
          slaHint: '需在 23:30 关账前完成核对提交',
          durationLabel: '运行中 · 4 小时',
          dwellHours: 4,
          expectedHours: 12,
          routeKind: 'parallel_branch',
          branchGroupId: 'proc-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 调整依据确认',
          rollbackToStepId: 's1',
          rollbackLabel: '结案状态有误退回重拉台账',
          humanTask: '核对 2 宗未结清案件的裁定书与银行回单，确认先按已回款部分挂账调整营收',
          aiRoleTask: 'AI 测算本月应收冲回金额与下月待核销挂账比例',
          aiOutput: '建议按实际到位 ¥1,152,000 生成本期营收调整依据，差额 ¥128,000 挂账追踪。',
        },
        {
          id: 's3b',
          index: 4,
          stageTag: '并行 B 线 · 暂停',
          title: '员工薪资提成关联流程校验',
          nodeType: 'AI',
          assigneeName: '小账 AI 薪资探针',
          assigneeRole: '挂起节点（待依据确认）',
          isMyStep: false,
          status: 'paused',
          pauseReason: '待 A 线确认未结清案件营收调整比例后，自动触发薪资提成重算',
          durationLabel: '引擎暂停 · 等依据',
          dwellHours: 6,
          expectedHours: 12,
          routeKind: 'parallel_branch',
          branchGroupId: 'proc-fork-1',
          lane: 1,
          branchLabel: 'B 线 · 薪资关联校验',
          aiRoleTask: 'AI 校验案件结清状态是否触发销售/商务绩效扣减或补发',
          aiOutput: '已锁定 2 名经办人绩效关联单，等待 A 线调整依据落定。',
        },
        {
          id: 's4',
          index: 5,
          stageTag: '汇合站',
          title: '法务风控总监复核调整依据',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'pending',
          slaHint: 'A/B 并行线确认后自动合并进入复核',
          routeKind: 'merge_join',
          branchGroupId: 'proc-fork-1',
          rollbackToStepId: 's3',
          rollbackLabel: '依据不足退回重新核算',
          humanTask: '复核未结清案件营收调整依据与法律文书匹配度',
        },
        {
          id: 's5',
          index: 6,
          stageTag: '终点站',
          title: '财务营收账务调整归档',
          nodeType: 'AI_HUMAN',
          assigneeName: '小账 AI + 顾明远',
          ownerUserId: 'emp-gu',
          assigneeRole: 'AI 生成凭证 / 财务入账',
          assigneeAvatar: FINANCE_AVATAR,
          isMyStep: false,
          status: 'pending',
          routeKind: 'serial',
          humanTask: '审核营收调整凭证并完成财务系统过账归档',
          aiRoleTask: 'AI 自动生成应收账款调整分录并关联判决/裁定附件',
        },
      ],
      metrics: [
        { label: '本期台账总额', value: '¥1,280,000', highlight: 'normal' },
        { label: '结案未结清差额', value: '¥128,000 (2 宗)', highlight: 'warning' },
        { label: '台账核验覆盖', value: '16 / 18 宗', highlight: 'normal' },
        { label: '关联台账编号', value: 'TZ-20261120-08', highlight: 'normal' },
      ],
      anomaly: {
        active: true,
        severity: 'warning',
        title: '营收调整差额预警：2 宗结案未结清案件差额 ¥128,000 待定',
        detail:
          '法院回款池实际到账较调解书少 ¥128,000，需确认是否先按实际回款生成营收调整依据，差额转入下期应收追踪。',
        detectedAt: '20:45',
        suggestedAction: '建议核实回单后采用「按实收生成调整依据并挂账差额」，确保月度关账准时完成。',
      },
      h5Fields: [
        {
          key: 'verifiedCases',
          label: '已核对结案台账宗数 (宗)',
          type: 'number',
          required: true,
          defaultValue: '18',
          placeholder: '请输入核对宗数',
        },
        {
          key: 'adjustmentPlan',
          label: '营收调整依据处理方案',
          type: 'select',
          required: true,
          options: [
            '按实收生成调整依据并挂账差额（推荐）',
            '暂缓本月调整待余款到账',
            '按终本裁定申请全额坏账核销',
          ],
          defaultValue: '按实收生成调整依据并挂账差额（推荐）',
        },
        {
          key: 'verificationNote',
          label: '营收调整依据核对备注',
          type: 'textarea',
          required: true,
          defaultValue:
            '已核对 18 宗结案案件回款池回单，2 宗未结清差额 ¥128,000 已附裁定说明，申请流转陈岚复核。',
          placeholder: '填写调整依据或差异备注...',
        },
      ],
      autoReminderLog: [
        '20:45 · 第 2 站小账 AI 检测到 2 宗未结清差额 ¥128,000，已自动流转至第 3 站通知林知远确认。',
      ],
    },
    {
      id: 'wf-1105',
      code: 'CASE-2026-1105',
      title: '华东重点诉讼案件律所筛选与利益冲突派单',
      category: '律所筛选与派单',
      stage: 'blocked',
      priority: '紧急',
      slaRemainingText: '派单已逾期 35 分钟',
      slaState: 'overdue',
      currentStageDwellHours: 28.6,
      avgExpectedStageHours: 8,
      updatedAt: '今天 21:42',
      instanceSummary:
        '本单因第 2 站小律 AI 检出首选律所存在关联方利益冲突且代理费报价超预算红线（¥28.5 万 > 上限 ¥22 万）触发自动拦截，目前阻塞在第 3 站，SLA 已逾期 35 分钟，亟需林知远重派备选律所或核减报价。',
      superAgent: COUNSEL_AGENT_META,
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '始发站',
          title: '诉讼派单需求立项',
          nodeType: 'HUMAN',
          assigneeName: '孙悦',
          assigneeRole: '大客户业务经理',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 14:10',
          routeKind: 'serial',
          humanTask: '提交管辖法院、案由标的信息与律所专长要求',
          outputSummary: '发起 ¥2,450,000 货款纠纷外聘律所筛选派单',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '第 2 站 · 分叉点',
          title: '律所库筛选、报价红线与利冲校验',
          nodeType: 'AI',
          assigneeName: '小律 AI 引擎',
          assigneeRole: '自动化筛选拦截节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 21:05',
          routeKind: 'parallel_fork',
          branchGroupId: 'biz-fork-1',
          aiRoleTask: 'AI 自动匹配地域胜诉率、律所负载、利益冲突库与代理费阶梯报价',
          aiOutput: '首选律所存在被告子公司顾问利冲且报价 ¥28.5 万（红线 ≤¥22 万），已触发派单拦截。',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '并行 A 线 · 阻塞',
          title: '备选律所比选与代理费重议处置',
          nodeType: 'AI_HUMAN',
          assigneeName: '小律 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 推荐备选律所 / 专员拍板派单',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'blocked',
          slaHint: 'SLA 已超时 35 分钟，存在派单阻塞（停留 28.6h / 均值 8h）',
          dwellHours: 28.6,
          expectedHours: 8,
          routeKind: 'parallel_branch',
          branchGroupId: 'biz-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 重派与议价处置',
          rollbackToStepId: 's1',
          rollbackLabel: '退回业务补充案件管辖信息',
          humanTask: '评估备选律所胜诉率与阶梯代理方案并确定最终派单对象',
          aiRoleTask: 'AI 实时筛选无利冲且符合报价红线的备选律所 Top 3',
          aiOutput: '推荐改派「苏州天衡联律所」，无利益冲突且全风险分段报价仅 ¥19.5 万（低于预算红线）。',
        },
        {
          id: 's3b',
          index: 4,
          stageTag: '并行 B 线',
          title: '律所授权范围与风险代理条款预审',
          nodeType: 'AI',
          assigneeName: '小律 AI 审单探针',
          assigneeRole: '并行条款预审节点',
          isMyStep: false,
          status: 'completed',
          completedAt: '今天 21:12',
          routeKind: 'parallel_branch',
          branchGroupId: 'biz-fork-1',
          lane: 1,
          branchLabel: 'B 线 · 代理条款预审',
          aiRoleTask: 'AI 自动校验授权委托书权限与风险代理回款分成比例',
          aiOutput: '授权条款与风控红线一致已放行，等待 A 线重派汇合。',
        },
        {
          id: 's4',
          index: 5,
          stageTag: '汇合站',
          title: '代理费预算合规终审',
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
          rollbackLabel: '代理费超限退回重选律所',
          humanTask: '审核外聘律所代理费预算与分段付款节点',
        },
        {
          id: 's5',
          index: 6,
          stageTag: '终点站',
          title: '正式派单电子签约归档',
          nodeType: 'AI_HUMAN',
          assigneeName: '小律 AI + 法务中心',
          assigneeRole: 'AI 校验文本 / 派单发出',
          isMyStep: false,
          status: 'pending',
          routeKind: 'serial',
          humanTask: '签发律所委派函并同步案件材料包',
          aiRoleTask: 'AI 自动向主办律师群发送案件需求卡片并跟踪接收回执',
        },
      ],
      metrics: [
        { label: '诉讼标的额', value: '¥2,450,000', highlight: 'normal' },
        { label: '原律所报价', value: '¥285,000 (红线 ¥220,000)', highlight: 'critical' },
        { label: '利冲排查状态', value: '发现关联顾问冲突', highlight: 'critical' },
        { label: 'AI 备选推荐', value: '天衡联 ¥195,000 (达标)', highlight: 'normal' },
      ],
      anomaly: {
        active: true,
        severity: 'critical',
        title: '派单阻塞：首选律所存在利益冲突且报价超出 ¥22 万红线',
        detail:
          '首选律所曾任被告关联方常年顾问，且固定代理费报价 ¥28.5 万高于预算标准，小律已自动拦截派单并筛选出备选方案。',
        detectedAt: '21:05',
        suggestedAction:
          '建议改派备选律所「苏州天衡联律所」（报价 ¥19.5 万、无利冲），或提交特别说明申请预算特批。',
      },
      h5Fields: [
        {
          key: 'counselFeeLimit',
          label: '核定代理费上限 (元)',
          type: 'number',
          required: true,
          defaultValue: '195000',
        },
        {
          key: 'dispatchStrategy',
          label: '律所筛选与重派处置方案',
          type: 'select',
          required: true,
          options: [
            '改派无利冲备选律所（天衡联 ¥19.5 万，推荐）',
            '维持原律所但要求剥离利冲团队并降价至 ¥22 万',
            '退回业务部门补充管辖及紧急度说明',
          ],
          defaultValue: '改派无利冲备选律所（天衡联 ¥19.5 万，推荐）',
        },
        {
          key: 'riskComment',
          label: '律所筛选派单评估结论',
          type: 'textarea',
          required: true,
          defaultValue:
            '已完成利益冲突复核，建议改派苏州天衡联律所周衡团队主办，全风险分段代理费控制在 ¥19.5 万以内。',
        },
      ],
      autoReminderLog: [
        '21:05 · 第 2 站小律 AI 拦截利益冲突及代理费超限（¥28.5 万 > ¥22 万），阻塞流转至第 3 站等待林知远处置。',
        '21:42 · SLA 超时 35 分钟，已同步推送预警提示。',
      ],
    },
    {
      id: 'wf-1120',
      code: 'CASE-2026-1120',
      title: '华东诉讼案件受理费垫缴与律师费报销核销流程',
      category: '缴费与报销',
      stage: 'awaiting_approval',
      priority: '常规',
      slaRemainingText: '等待财务报销审批',
      slaState: 'normal',
      currentStageDwellHours: 5.5,
      avgExpectedStageHours: 12,
      updatedAt: '今天 21:20',
      instanceSummary:
        '本单运行正常，第 3 站小财 AI 缴费凭证验真与林知远复核均已完成（¥184,600，含诉讼受理费、保全费及首期律师费），现停靠第 4 站等待财务顾明远核销打款。',
      superAgent: EXPENSE_AGENT_META,
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '始发站 · 分叉点',
          title: '发起诉讼缴费与报销申请',
          nodeType: 'HUMAN',
          assigneeName: '林知远',
          assigneeRole: '总部诉讼专员',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '11-21 10:15',
          routeKind: 'parallel_fork',
          branchGroupId: 'cloud-fork-1',
          humanTask: '上传法院缴费通知书、电子票据及律所首期代理费发票',
          outputSummary: '提交 3 案合并诉讼费与律师费报销申请 ¥184,600',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '并行 A 线',
          title: '法务总监费用合规初审',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '法务风控总监',
          assigneeAvatar: DIRECTOR_AVATAR,
          isMyStep: false,
          status: 'completed',
          completedAt: '11-22 15:30',
          routeKind: 'parallel_branch',
          branchGroupId: 'cloud-fork-1',
          lane: 0,
          branchLabel: 'A 线 · 费用预算初审',
          humanTask: '审批诉讼费比例与代理合同付款里程碑一致',
          outputSummary: '同意报销，费用归属 Q4 华东诉讼专项预算',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '并行 B 线',
          title: '缴费回执与发票三单核验',
          nodeType: 'AI_HUMAN',
          assigneeName: '小财 AI + 林知远',
          ownerUserId: 'emp-lin',
          assigneeRole: 'AI 自动验真 / 专员复核',
          assigneeAvatar: LIN_AVATAR,
          isMyStep: true,
          status: 'completed',
          completedAt: '今天 21:20',
          routeKind: 'parallel_branch',
          branchGroupId: 'cloud-fork-1',
          lane: 1,
          branchLabel: 'B 线 · AI 票据三单核验',
          humanTask: '确认法院非税电子票据与律所增值税专票抬头一致',
          aiRoleTask: 'AI 自动核验法院案号、缴费回执短信、发票真伪及是否存在重复报销',
          outputSummary: '已核验 11 月诉讼缴费与律所专票明细 ¥184,600，零重复项',
          aiOutput: '所有票据真伪校验通过，可安全进入财务打款归档。',
        },
        {
          id: 's4',
          index: 4,
          stageTag: '汇合终点 · 待审批',
          title: '财务报销核销打款',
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
          rollbackLabel: '票据明细存疑退回核对',
          humanTask: '审批报销核销单并完成对公付款打款',
        },
      ],
      metrics: [
        { label: '本次报销总额', value: '¥184,600', highlight: 'normal' },
        { label: '受理与保全费', value: '¥64,600 (3 案)', highlight: 'normal' },
        { label: '外聘律师费', value: '¥120,000 (首期)', highlight: 'normal' },
        { label: '票据验真率', value: '100% 通过', highlight: 'normal' },
      ],
      anomaly: null,
      h5Fields: [
        {
          key: 'billAmount',
          label: '核销报销金额 (元)',
          type: 'number',
          required: true,
          defaultValue: '184600',
        },
        {
          key: 'auditNote',
          label: '财务复核说明',
          type: 'textarea',
          required: true,
          defaultValue: '法院电子票据与律所专票一致，无重复垫缴项。',
        },
      ],
      autoReminderLog: [
        '21:20 · 第 3 站林知远与小财 AI 完成票据验真复核，看板已流转至「待下游审批」。',
        '21:20 · 系统已自动向顾明远（财务部）推送待审批提醒卡片。',
      ],
    },
    // Modelled on 法务诉讼流程重塑图（To-Be）: see src/mock/litigationTobe.ts.
    ...createTobeWorkflows({
      clockAgent: CLOCK_AGENT_META,
      counselAgent: COUNSEL_AGENT_META,
      sealAgent: SEAL_AGENT_META,
      progressAgent: PROGRESS_AGENT_META,
      storeAgent: STORE_AGENT_META,
    }),
  ];
}

function createInitialChats(): Record<string, AgentMessage[]> {
  // A case is one conversation shared by everyone who touches it: the approver who clears
  // the strategy, the manager who watches the money, the executor who submits, and the SuperAgent.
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
      senderAgentName: '小钟 · SuperAgent',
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
      groupName: '法务与财务回款台账协同群',
      workflowId: 'wf-1042',
      workflowCode: 'CASE-2026-1042',
      workflowTitle: '华东大区季度诉讼回款台账与营收调整依据核对',
      senderAgentName: '小账 · SuperAgent',
      cardType: 'anomaly_alert',
      headline: '营收调整差额待核对 · 2 宗未结清案件涉差额 ¥128,000',
      summary:
        '回款池实收与调解书存在差额。请执行人确认是否按实收生成营收调整依据，以免影响月度关账 SLA。',
      currentStepTitle: '营收调整依据核对与差异确认',
      assigneeMention: '@林知远',
      slaText: '剩余 1.8 小时',
      severity: 'warning',
      h5ActionLabel: '在微信群推进卡完成核对',
      timestamp: '20:46',
      webhookDelivered: false,
      webhookStatusText: '群内模拟卡片已送达（可配置真实企微/钉钉 Webhook）',
    },
    {
      id: 'g-2',
      channel: 'wechat',
      groupName: '诉讼缴费与报销审批协同群',
      workflowId: 'wf-1120',
      workflowCode: 'CASE-2026-1120',
      workflowTitle: '华东诉讼案件受理费垫缴与律师费报销核销流程',
      senderAgentName: '小财 · SuperAgent',
      cardType: 'approval_reminder',
      headline: '下游审批自动提醒 · 请财务部复核缴费与律师费报销单',
      summary:
        '林知远已完成法院电子票据与律所专票核验（¥184,600），流程已自动流转至财务核销打款环节。',
      currentStepTitle: '财务报销核销打款',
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

  const templates = [
    flagships[0], // agent-clock (小钟)
    flagships[3], // agent-counsel (小律)
    flagships[5], // agent-seal (小印)
    flagships[4], // agent-expense (小财)
    flagships[6], // agent-progress (小程)
    flagships[2], // agent-ledger (小账)
    flagships[7], // agent-store (小铺)
  ];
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

  const LEGACY_AGENT_IDS = new Set(['agent-famai', 'agent-panshi', 'agent-hengzhun', 'agent-sinan']);
  if (saved.workflows.some((w) => LEGACY_AGENT_IDS.has(w.superAgent?.agentId))) {
    return;
  }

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

  const AGENT_DISPLAY_ORDER = [
    'agent-clock',
    'agent-counsel',
    'agent-seal',
    'agent-expense',
    'agent-progress',
    'agent-ledger',
    'agent-store',
  ];

  return Array.from(map.values())
    .sort((a, b) => {
      const idxA = AGENT_DISPLAY_ORDER.indexOf(a.meta.agentId);
      const idxB = AGENT_DISPLAY_ORDER.indexOf(b.meta.agentId);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    })
    .map((e) => ({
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
  litigationEntry?: LitigationEntry;
  litigationTrack?: LitigationTrack;
  linkedContracts?: LinkedContractDebt[];
  reason001?: string;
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

  const isManual001 = opts.litigationEntry === 'entry_1_manual';
  const effectiveTrack: LitigationTrack | undefined =
    opts.litigationTrack ?? (isManual001 ? (template.superAgent.agentId === 'agent-store' ? 'store' : 'legal') : template.litigationTrack);
  const linkedContracts =
    Array.isArray(opts.linkedContracts) && opts.linkedContracts.length > 0
      ? opts.linkedContracts
      : undefined;
  const mergedArrears = linkedContracts
    ? sumMergedDeductedArrears(linkedContracts)
    : template.deductedArrearsAmount;
  const triageDecision =
    isManual001 && typeof mergedArrears === 'number'
      ? evaluateLitigationTriage({
          entry: 'entry_1_manual',
          track: effectiveTrack ?? 'legal',
          deductedArrearsAmount: mergedArrears,
        })
      : template.triageDecision;

  const hasIntakePayload =
    isManual001 ||
    Boolean(opts.formData && Object.values(opts.formData).some((v) => String(v).trim().length > 0)) ||
    Boolean(opts.attachments && opts.attachments.length > 0);

  // 001 阶段隐藏并禁止上传附件（避免业务误传，材料由律所 006 自取或 007/008 补件）
  const normalizedAttachments = isManual001
    ? []
    : (opts.attachments || []).map((f) => ({
        name: f.name,
        sizeLabel: f.sizeLabel || '附件',
        stepTitle: template.steps[0]?.title || '发起立项',
        uploadedAt: nowStr,
      }));

  const intakeNote = isManual001
    ? [
        effectiveTrack === 'store' ? '001 独立入口·发起门店自诉' : '001 独立入口·发起法务诉讼',
        opts.reason001?.trim() ? `原因：${opts.reason001.trim()}` : undefined,
        linkedContracts
          ? `合并 ${linkedContracts.length} 份合同（${linkedContracts.map((c) => c.contractCode).join('、')}），减免后欠款合计 ¥${(mergedArrears ?? 0).toLocaleString()}`
          : undefined,
      ]
        .filter(Boolean)
        .join(' · ')
    : opts.formData
    ? Object.values(opts.formData)
        .map((v) => String(v).trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(' · ')
    : '';

  const clonedSteps = template.steps.map((s, idx) => {
    if (isManual001 && template.steps.length > 1) {
      if (idx === 0) {
        return {
          ...s,
          id: `${newId}-s1`,
          stageTag:
            effectiveTrack === 'store'
              ? '001 · 入口一·门店自诉独立入口'
              : '001 · 入口一·法务诉讼独立入口',
          title: effectiveTrack === 'store' ? '发起门店自诉申请' : '发起法务诉讼申请',
          status: 'completed' as const,
          completedAt: `今天 ${nowStr}`,
          outputSummary: intakeNote || `${getCurrentUser().name} 通过 001 独立入口完成发起`,
          attachments: undefined,
        };
      }
      if (idx === 1) {
        return {
          ...s,
          id: `${newId}-s2`,
          stageTag: '002 · 店长极简审批·无SLA',
          title: '门店店长审批诉讼申请',
          nodeType: 'HUMAN' as const,
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '门店店长（002 审批）',
          status: 'awaiting_approval' as const,
          completedAt: undefined,
          outputSummary: undefined,
          aiOutput: undefined,
          isMyStep: false,
          onRejectBehavior: 'void_application' as const,
          triageGate: '6000_threshold' as const,
          humanTask:
            '仅审业务必要性：不展示案件评分与 6000 门槛，通过免填意见，不通过须填原因（本次申请作废并退回发起前）。',
        };
      }
    } else if (hasIntakePayload && template.steps.length > 1) {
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

  const newMetrics =
    isManual001 && linkedContracts
      ? [
          {
            label: '减免后欠款合计',
            value: `¥${(mergedArrears ?? 0).toLocaleString()}`,
            highlight: (mergedArrears ?? 0) >= 6000 ? ('warning' as const) : undefined,
          },
          {
            label: '合并合同数',
            value: `${linkedContracts.length} 份`,
          },
          {
            label: '发起入口',
            value: effectiveTrack === 'store' ? '门店自诉（001）' : '法务诉讼（001）',
          },
        ]
      : template.metrics;

  const newInstance: WorkflowItem = {
    ...template,
    id: newId,
    code: newCode,
    title: opts.title?.trim() || `${template.superAgent.processType}新实例 (${newCode})`,
    stage: activeFrontier?.status === 'awaiting_approval' ? 'awaiting_approval' : 'pending_action',
    priority: opts.priority || '高优',
    slaRemainingText: isManual001
      ? '002 店长审批中（无审批 SLA）'
      : hasIntakePayload
      ? `第 ${activeFrontier.index} 站推进中 · 剩余 24 小时`
      : '刚刚发起 · 剩余 24 小时',
    slaState: 'normal',
    currentStageDwellHours: 0.2,
    avgExpectedStageHours: 12,
    updatedAt: `今天 ${nowStr}`,
    instanceSummary: isManual001
      ? `${intakeNote}。现停靠第 2 站「门店店长审批诉讼申请」（无审批时效约束，不展示评分与 6000 门槛，通过免填意见，不通过作废退回）。`
      : hasIntakePayload
      ? `由「${template.superAgent.name}」引导发起的新流程实例（${newCode}），已完成第 1 站「${clonedSteps[0]?.title}」，当前停靠第 ${activeFrontier.index} 站「${activeFrontier.title}」。`
      : `由「${template.superAgent.name}」新开启的独立流程实例会话（${newCode}），当前停靠第 1 站，待发起核验并推进后续 AI 与人工节点。`,
    steps: clonedSteps,
    metrics: newMetrics,
    anomaly: null,
    h5SubmittedData: opts.formData,
    uploadedFiles: normalizedAttachments,
    litigationEntry: opts.litigationEntry ?? template.litigationEntry,
    litigationTrack: effectiveTrack,
    triggerSource: isManual001 ? undefined : template.triggerSource,
    linkedContracts: linkedContracts ?? template.linkedContracts,
    deductedArrearsAmount: mergedArrears,
    triageDecision,
    supplementCount: isManual001 ? 0 : template.supplementCount,
    autoReminderLog: [
      `${nowStr} · 由 ${getCurrentUser().name} ${isManual001 ? `经 001 独立入口（${effectiveTrack === 'store' ? '门店自诉' : '法务诉讼'}）` : '通过临时引导对话'}正式发起「${template.superAgent.name}」实例 ${newCode}。`,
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

  if (
    template.superAgent.agentId.startsWith('agent-') ||
    template.category.includes('诉讼')
  ) {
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
