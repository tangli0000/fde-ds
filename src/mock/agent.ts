import type {
  AgentActionType,
  AgentBriefStat,
  AgentMessage,
  AttachmentGroupCategory,
  AttachmentGroupItem,
  ChannelType,
  ChatAttachment,
  ChatCardKind,
  WorkbenchRole,
  WorkflowItem,
} from '../types/workflow';
import { LITIGATION_PENDING_CONFIG } from './litigationRules';

export interface AgentTurnResult {
  reply: string;
  action: AgentActionType;
  suggestedCard?: ChatCardKind | 'none';
  actionSummary?: string;
  deliverableNote?: string;
  anomalyTitle?: string;
  anomalyDetail?: string;
  targetChannel?: ChannelType;
}

export interface DraftIntakeTurnResult {
  reply: string;
  readyToLaunch: boolean;
  suggestedTitle?: string;
  suggestedPriority?: '高优' | '紧急' | '常规';
  extractedFields: Array<{ key: string; value: string }>;
}

export interface AttachmentClassifyInput {
  attachmentKey: string;
  name: string;
  kind?: 'image' | 'file';
  mimeType?: string;
  sizeLabel?: string;
  textSnippet?: string;
  dataUrl?: string;
}

const ACTIVE_MY_STEP_STATUSES = new Set<WorkflowItem['steps'][number]['status']>([
  'active',
  'blocked',
  'stalled',
  'paused',
  'rolled_back',
]);

function findMyStep(workflow: WorkflowItem) {
  return (
    workflow.steps.find((s) => s.isMyStep && ACTIVE_MY_STEP_STATUSES.has(s.status)) ||
    workflow.steps.find((s) => s.isMyStep)
  );
}

/**
 * 确定性诉讼流程规则知识问答（对齐《法务诉讼流程 · 规则说明》）：
 * 仅在识别为规则咨询/边界确认时触发，返回 action='NONE'，不劫持推进/暂停/督办等流程引擎动作。
 */
export function answerLitigationRuleQuery(
  message: string,
  workflow: WorkflowItem
): string | null {
  const q = message.trim();
  if (!q) return null;

  // 若是显式引擎控制指令，交由下方引擎动作分支执行，不拦截
  const isExplicitActionCmd =
    /^(确认完成|完成当前|暂停|挂起|恢复|继续|回退|退回|驳回|解除异常|解除阻塞|催办|发督办|推送督办)/.test(
      q
    );
  if (isExplicitActionCmd) return null;

  // 1. 微信群边界规则
  if (
    /(微信群|群聊|群里|拉群)/.test(q) &&
    /(边界|存资料|发资料|口头|算不算|能不能|可以发|规则|规定|留痕|事实|怎么用|用途)/.test(q)
  ) {
    return [
      '【微信群协同边界规则（已定）】',
      '1. 微信群只做提醒与轻量跳转，**不存正式资料**，群内口头回复一律**不算正式事实或凭证**。',
      '2. 任何立案材料、补件凭证、用印申请、回款认领及结案反馈，必须回到「擎天智流」或法务系统完成结构化提交与留痕。',
      '3. 在群内收到督办卡片后，点击卡片进入系统表单提交，系统才会自动同步台账与地铁轨道图。',
    ].join('\n');
  }

  // 2. 全局例外与人机边界（撤诉 / 随时回款 / 111 报销退费 / 009 多场景用印）
  if (/(全局例外|撤诉|谁提交|人机边界|多余诉讼费|退费.*回款|回款.*退费|T04)/.test(q)) {
    const exCount = workflow.globalExceptions?.length ?? 0;
    return [
      '【全局例外与人机边界规则（已定）】',
      '1. 撤诉、随时回款、111 报销/退费、009 多场景用印属于「全局例外」，任意节点随时可插单，不作为主干分支。',
      '2. **人机分工**：所有全局例外均由**当前登录人本人发起提交**；Agent 只负责规则校验、风险提示、留痕归档与通知相关方，绝不替人决定撤诉。',
      '3. **撤诉规则**：未开庭可直接申请撤诉；**已开庭须先取得律师同意且涉律师费**。现行系统撤诉后案件直接变「完结」不可再跟进（T04 回款撤诉合并结清方案尚待确认）。',
      '4. **退费口径**：法院退回的多余诉讼费严格记为「退费」，**不是合同回款**，不得冲减客户欠款。',
      exCount > 0 ? `当前案件已登记 ${exCount} 条全局例外记录，可点击顶栏「全局例外」按钮查看明细。` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  // 3. 8 项待确认事项隔离清单
  if (/(待确认|未定规则|还没定|哪些.*待定|8\s*项)/.test(q)) {
    return [
      '【8 项待确认事项（严格隔离，不写成既定规则）】',
      `1. 001 发起原因文案：按钮已定，具体选项文案待确认（当前占位：${LITIGATION_PENDING_CONFIG.reasonOptions001.options.join(' / ')}）。`,
      `2. 279/281 催收池逾期阈值：默认 ${LITIGATION_PENDING_CONFIG.collectionPoolOverdueThresholdDays281.defaultDays} 天，具体天数待确认。`,
      '3. 279/282 重大设备事故：暂留接口，未定是否经审批后触发。',
      '4. 003 律所四维评分权重：0.5 / 0.3 / 0.2 为当前建议值，可调。',
      '5. 030 门店轨诉讼费垫付人：法务轨由律所垫付，门店轨无律所，垫付归属待厘清。',
      '6. 121 败诉 502 责任分摊比例：暂无自动计算规则，一律人工推送单据审批。',
      '7. 撤诉回款合并结清（T04）：回款触发撤诉后的结案结清合并口径待确认。',
      '8. 193 员工薪资联动：暂沿用现行制度，不随 025 自动调账改写。',
    ].join('\n');
  }

  // 4. 入口、6000 分诊、910 天与 002 极简审批
  if (/(6000|分诊|910|两年半|退场单|001|002|店长审批|作废)/.test(q)) {
    return [
      '【入口、6000 分诊、910 天与 002 审批规则（已定）】',
      '1. **双入口**：入口一为 001 人工发起（仅选原因 + 勾选多合同，不要求上传文件，不走 AI 预检）；入口二为 279/280 满 **910 自然日**自动触发，严格从同案「最后一笔退场单签署日」起算，发律师函/催收动作一律不重算。',
      '2. **6000 阈值**：按同一案件「减免后欠款合计」判定。入口一法务 <6,000 须总部法务加签（不通过直接作废，不自动转门店）；入口二 <6,000 转门店自诉+002 店长审批，≥6,000 直连 003 派所。',
      '3. **002 店长极简审批**：仅展示原因与合同金额，**严禁向店长展示 6000 阈值与 AI 评分**；无审批时效约束；通过免填意见，不通过必填原因并直接作废申请（不退回修改）。',
    ].join('\n');
  }

  // 5. 003/005 派所与 R7 顺延
  if (/(003|005|派所|律所|R7|利益冲突|超时未回|履行地)/.test(q)) {
    return [
      '【003/005 派所与 R7 顺延规则（已定）】',
      '1. 区域内四维评分（效果 = 产出×0.5 + 效率×0.3 + 风险×0.2，负荷仅看忙碌度不计入好坏）+ 第一志愿轮转；回款不可算时用积压反向替代并标「口径降级」。',
      '2. **R7 顺延**：仅当律所「明确拒接」或「发现利益冲突」时顺延下一志愿；**超时未回复仅提醒诉讼专员催办，绝不自动改派**。若该区域仅主责律所无备选，则在主责排队等待。',
      '3. 合同履行地与归属门店不一致时，按合同履行地选所并交总部诉讼专员人工确认。',
    ].join('\n');
  }

  // 6. 007-013 补件 / 用印 60 天 / 立案 G03+G04 / 法院审核 / 缴费 / 传票
  if (/(007|008|补件|资料不全|009|用印|60\s*天|010|G03|G04|011|管辖|095|100|012|缴费|013|传票)/.test(q)) {
    return [
      '【007–013 立案前与受理门禁规则（已定）】',
      '1. **007–008 补件**：须逐条写清缺哪份文件/哪页/哪个章，**禁填「资料不全」**；累计补件次数自动计入复盘。',
      '2. **009 用印 60 天 SLA**：用印申请须写文件名+份数，原件借阅须填合同号/被告；**60 天立案时效自「用印完成寄出日」起算**，不含盖章排队时间。',
      '3. **010 立案强门禁**：G03 必备 5 文书（起诉状/委托合同/授权委托书/证据目录/主体材料）齐全；G04 起诉金额与合同/无减免结算单一致。',
      '4. **011 法院审核**：凭网上截图更新「已建案待受理」（不另设节点）；资料不符（100）原案重提，管辖不符（095）关闭原案新建。',
      '5. **012 缴费校验**：律师费与诉讼费分开走 111 审批；缴费前若系统欠款已归零（≤0），立即停缴并提醒审批人与负责律师。',
      '6. **013 接收传票**：仅以附件上传留存，**不设手填开庭时间字段**。',
    ].join('\n');
  }

  // 7. 014 判决 / 调解 / 121 败诉
  if (/(014|判决|调解|20\s*天|3\s*天|缓冲|121|败诉|500|502|裁判未支持|部分胜诉)/.test(q)) {
    return [
      '【014 审理分流与 121 败诉规则（已定）】',
      '1. 判决书与调解书在系统内同记 014 阶段，但事后强执计时严格分开：判决按「文书载明日期」起算 **20 天**提醒强执；调解按「约定还款日 + 3 天缓冲」计时，到期前足额还款即截断提醒。',
      '2. **部分胜诉**：裁判未支持的金额**保留债权**并标「裁判未支持」，严禁直接结清。',
      '3. **121 败诉**：仅向财务/销管推送 500 减免与 502 分摊单据及金额，**系统不做比例计算、一律人工审批**，口径按结案未结清。',
    ].join('\n');
  }

  // 8. 017-020 法院回款池与老合同优先拆账
  if (/(017|018|019|020|回款池|拆账|老合同|待认领|唯一键|金额守恒)/.test(q)) {
    return [
      '【017–020 法院回款池与跨合同拆账规则（已定）】',
      '1. 原始银行流水以「流水号|金额|到账日」为唯一键防重，登记后**锁定不可修改**，防止同一流水重复认领。',
      '2. 一单多合同时严格按「**老合同优先（签署日升序）**」核销，确保金额守恒；超出全部合同欠款合计的差额挂「**待认领**」。',
      '3. 拆账方案必须经**财务在 020 确认后**才正式入账冲减欠款，并同步推送本案负责律师。',
    ].join('\n');
  }

  // 9. 023-025 终本 / 结案直写 / 负欠款自动调账与回滚
  if (/(023|024|025|终本|501|悬赏池|律师先说|结案|经营结清|负欠款|违约金|调账|回滚)/.test(q)) {
    return [
      '【023–025 终本、结案写回与营收调账规则（已定）】',
      '1. **024 结案红线**：严格遵循「**律师先说、系统再动**」，严禁以系统欠款归零自动结案；结案状态**直接写回**（不再生成阶段更新申请单），且状态标签与账务分支严格解耦。',
      '2. **023 终本**：直接流入 **501 悬赏池**，停止周期监控（有新线索再介入），余额、法律状态与费用完整保留，**严禁标记经营结清**。',
      '3. **025 营收自动调账**：仅当监测到「**系统欠款 < 0（负值）**」时触发（=0 不触发），Agent 后台直接将多出部分全额转违约金并调平归零，免事前审批，全程留痕且支持**按案回滚**。',
    ].join('\n');
  }

  return null;
}

/**
 * 确定性 SuperAgent 对话（浏览器 mock）：无外部模型调用，
 * 按自然语言关键词判定意图并映射到流程引擎动作，行为可复现。
 */
export async function runSuperAgentTurn(
  workflow: WorkflowItem,
  _history: AgentMessage[],
  message: string,
  currentUserName: string,
  _stat?: AgentBriefStat,
  role: WorkbenchRole = 'manager',
  _attachments: ChatAttachment[] = []
): Promise<AgentTurnResult> {
  const step = findMyStep(workflow);
  const stepLabel = step?.title || '当前节点';
  const text = message.toLowerCase();

  const stationMatch = message.match(/第\s*(\d+)\s*站/);
  const isApprovalCheck =
    Boolean(stationMatch) &&
    message.includes('审批风险研判');
  const isPureStationInquiry =
    Boolean(stationMatch) &&
    /(解读|办理详情|对当前进度的影响|产出详情|说明|介绍|情况|进展)/.test(message) &&
    !/(驳回|退回|回退|暂停|挂起|恢复|继续|催|提醒|督办|解除|异常|卡点|审批风险研判)/.test(message);

  if (isApprovalCheck && stationMatch) {
    const targetIdx = Number(stationMatch[1]);
    const targetStep = workflow.steps.find((s) => s.index === targetIdx) ?? step;
    const evidenceCount = workflow.steps.reduce(
      (sum, s) => sum + (s.attachments?.length ?? 0),
      0
    );
    return {
      reply: [
        `已完成第 ${targetStep?.index ?? ''} 站「${targetStep?.title ?? stepLabel}」审批风险研判：`,
        `1. 前置依据：已完成上游 ${workflow.steps.filter((s) => s.status === 'completed').length}/${workflow.steps.length} 个站点核验，累计归集 ${evidenceCount} 份关联材料，关键金额与四流校验一致。`,
        `2. 风险结论：${workflow.anomaly?.active ? `当前存在「${workflow.anomaly.title}」提示，建议核对后再决定通过或退回补件。` : '未发现阻断性合规冲突，建议核对交付摘要后在下方操作卡完成审批决策。'}`,
      ].join('\n'),
      action: 'NONE',
      suggestedCard: 'approver_decision',
    };
  }

  if (isPureStationInquiry && stationMatch) {
    const targetIdx = Number(stationMatch[1]);
    const targetStep = workflow.steps.find((s) => s.index === targetIdx);
    if (targetStep) {
      const statusText =
        targetStep.status === 'completed'
          ? `已过站${targetStep.completedAt ? `（${targetStep.completedAt}）` : ''}`
          : targetStep.status === 'awaiting_approval'
          ? '站台待审'
          : targetStep.status === 'blocked'
          ? '区间阻断'
          : targetStep.status === 'stalled'
          ? '停滞预警'
          : targetStep.status === 'paused'
          ? '暂缓临停'
          : targetStep.status === 'rolled_back'
          ? '折返重审'
          : targetStep.status === 'active'
          ? '正在推进'
          : '前方未达';

      const taskParts: string[] = [];
      if (targetStep.humanTask) taskParts.push(`人工办理：${targetStep.humanTask}`);
      if (targetStep.aiRoleTask) taskParts.push(`AI 协同：${targetStep.aiRoleTask}`);
      const outputParts: string[] = [];
      if (targetStep.outputSummary) outputParts.push(targetStep.outputSummary);
      if (targetStep.aiOutput) outputParts.push(targetStep.aiOutput);
      if (targetStep.pauseReason) outputParts.push(`挂起原因：${targetStep.pauseReason}`);
      if (targetStep.attachments && targetStep.attachments.length > 0) {
        outputParts.push(
          `关联材料：${targetStep.attachments.map((a) => a.name).join('、')}`
        );
      }

      const activeNow =
        workflow.steps.find(
          (s) =>
            s.status === 'awaiting_approval' ||
            s.status === 'active' ||
            s.status === 'blocked' ||
            s.status === 'stalled' ||
            s.status === 'paused' ||
            s.status === 'rolled_back'
        ) ?? step;

      const bridgeText =
        activeNow && activeNow.id !== targetStep.id
          ? `当前流程已推进至第 ${activeNow.index} 站「${activeNow.title}」（${activeNow.assigneeName}），本节点${
              targetStep.status === 'completed'
                ? '作为上游前置依据已完成闭环并同步至当前站台。'
                : '将在当前节点流转完成后依次激活。'
            }`
          : '本节点正是当前流程推进焦点，可直接在下方操作卡或对话中处理。';

      const detailLines = [
        `第 ${targetStep.index} 站「${targetStep.title}」当前状态为「${statusText}」，由 ${targetStep.assigneeName}（${targetStep.assigneeRole}）负责。`,
        taskParts.length > 0 ? taskParts.join('；') + '。' : '',
        outputParts.length > 0
          ? `产出与核验依据：${outputParts.join('；')}。`
          : '当前暂未产生额外产出文件，节点推进至此环节后将实时归档。',
        bridgeText,
      ].filter(Boolean);

      return {
        reply: detailLines.join('\n'),
        action: 'NONE',
      };
    }
  }

  // 优先响应诉讼规则咨询与微信群边界问答（不拦截上面的单站解读/审批研判与显式引擎命令）
  const ruleAnswer = answerLitigationRuleQuery(message, workflow);
  if (ruleAnswer) {
    return {
      reply: ruleAnswer,
      action: 'NONE',
    };
  }

  if (text.includes('解除') && (text.includes('异常') || text.includes('阻塞'))) {
    return {
      reply: '已确认异常/阻塞解除，流程恢复正常执行状态。',
      action: 'RESOLVE_ANOMALY',
      actionSummary: '解除异常阻塞，恢复待执行状态',
    };
  }
  if (text.includes('暂停') || text.includes('挂起')) {
    return {
      reply: `已识别暂停诉求：${stepLabel}将暂时挂起。`,
      action: 'PAUSE_STEP',
      actionSummary: '按对话请求暂停当前节点',
    };
  }
  if (text.includes('恢复') || text.includes('继续')) {
    return {
      reply: `已准备恢复${stepLabel}的流程运行。`,
      action: 'RESUME_STEP',
      actionSummary: '恢复当前节点流转',
    };
  }
  if (text.includes('回退') || text.includes('退回') || text.includes('驳回')) {
    return {
      reply: '已准备沿回退轨道退回上游节点复核。',
      action: 'ROLLBACK_STEP',
      actionSummary: '触发流程引擎回退',
      deliverableNote: message,
    };
  }
  if (text.includes('异常') || text.includes('风险') || text.includes('卡点')) {
    return {
      reply: '已标记当前流程异常并提醒相关负责人。',
      action: 'FLAG_ANOMALY',
      anomalyTitle: '对话识别的流程风险',
      anomalyDetail: message,
      actionSummary: '标记流程异常预警',
    };
  }
  if (text.includes('催') || text.includes('提醒')) {
    return {
      reply: '已生成审批催办卡片并通知下一审批人。',
      action: 'REMIND_NEXT_APPROVER',
      actionSummary: '向下游审批人发送催办提醒',
      suggestedCard: role === 'approver' ? 'approver_decision' : 'executor_task',
    };
  }
  if (text.includes('群') || text.includes('钉钉') || text.includes('微信')) {
    const both = text.includes('同时') || text.includes('两') || text.includes('双');
    return {
      reply:
        '已向协同群发送督办推进卡片（提示：微信群仅作提醒与跳转，不存正式资料，群内口头确认不算事实，请相关方回到系统完成提交留痕）。',
      action: 'SEND_SUPERVISION_CARD',
      actionSummary: '推送群督办推进卡片（仅提醒·正式凭证须回系统留痕）',
      targetChannel: both ? 'both' : text.includes('微信') ? 'wechat' : 'dingtalk',
    };
  }
  if (text.includes('完成') || text.includes('确认') || text.includes('提交') || text.includes('推进')) {
    return {
      reply: `${currentUserName}，已确认完成${stepLabel}，流程将自动流转。`,
      action: 'ADVANCE_STEP',
      actionSummary: '对话确认完成当前执行环节',
      deliverableNote: message,
    };
  }
  // 不逐字复述用户原话，尤其不要在带附件时把文件名再念一遍。
  const attachmentNote = _attachments.length > 0 ? '材料已纳入本轮上下文。' : '';
  return {
    reply: `${attachmentNote}当前节点为「${stepLabel}」，可回复“确认完成/暂停/恢复/回退/催办”执行操作，或直接咨询 6000 分诊、910 天、R7 派所、014 判决/调解、020 拆账、025 调账及微信群边界规则。`,
    action: 'NONE',
  };
}

/**
 * 确定性草稿引导对话（浏览器 mock）：按关键词判断是否发起，
 * 并做轻量的金额/标题确定性字段抽取。
 */
export async function runDraftIntakeTurn(
  template: WorkflowItem,
  _history: AgentMessage[],
  userMessage: string,
  _currentUserName: string,
  _draftTitle: string,
  _draftFormData: Record<string, string>,
  _attachments: ChatAttachment[] = []
): Promise<DraftIntakeTurnResult> {
  const text = userMessage.trim();
  const wantLaunch = /确认发起|立即发起|帮我创建|提交发起|发起正式|现在就发起|开始发起/.test(
    text
  );

  const suggestedPriority: '高优' | '紧急' | '常规' = /紧急|加急/.test(text)
    ? '紧急'
    : /高优|优先/.test(text)
    ? '高优'
    : '常规';

  const extractedFields: Array<{ key: string; value: string }> = [];
  const amount = text.match(/(\d+(?:\.\d+)?)\s*(万|万元|元|亿)/);
  if (amount) {
    const moneyField = template.h5Fields.find((f) =>
      /金额|货款|标的|欠款|总额|涉案|回款|费用/.test(f.label)
    );
    if (moneyField) {
      extractedFields.push({ key: moneyField.key, value: amount[0].replace(/\s+/g, '') });
    }
  }

  const reply = wantLaunch
    ? '信息已齐备，即将为你发起正式流程实例。'
    : '已记录你的补充信息，请在下方引导卡核对后点击「确认发起」。';

  return {
    reply,
    readyToLaunch: wantLaunch,
    suggestedTitle: text.slice(0, 40).replace(/[，。！？,.!?]+$/, '') || undefined,
    suggestedPriority,
    extractedFields,
  };
}

function classifyAttachment(
  name: string,
  mimeType?: string,
  textSnippet?: string
): { category: AttachmentGroupCategory; reason: string } {
  const hay = `${name || ''} ${mimeType || ''} ${textSnippet || ''}`.toLowerCase();
  if (/合同|协议|采购|销售|服务|补充|保密|框架|agreement|contract/.test(hay)) {
    return { category: '合同', reason: '识别为合同/协议类文件' };
  }
  if (/发票|收据|对账|账单|回单|结算|付款|invoice|receipt|voucher/.test(hay)) {
    return { category: '发票', reason: '识别为票据/资金凭据' };
  }
  if (/立案|起诉|判决|裁定|签收|验收|证明|证照|资质|保函|催款函|通知书|文书|营业执照|身份/.test(hay)) {
    return { category: '证明', reason: '识别为证明/佐证材料' };
  }
  return { category: '其他', reason: '归入辅助参考附件' };
}

/**
 * 确定性附件分组（浏览器 mock）：按文件名/MIME/文本摘录关键词归类。
 */
export async function classifyAttachmentsWithAI(
  attachments: AttachmentClassifyInput[],
  _workflowContext?: { code?: string; title?: string; category?: string }
): Promise<AttachmentGroupItem[]> {
  return attachments.map((att) => {
    const { category, reason } = classifyAttachment(att.name, att.mimeType, att.textSnippet);
    return {
      attachmentKey: att.attachmentKey,
      name: att.name,
      category,
      reason,
    };
  });
}
