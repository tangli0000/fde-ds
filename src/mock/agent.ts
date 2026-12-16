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
      reply: '已向协同群发送督办推进卡片。',
      action: 'SEND_SUPERVISION_CARD',
      actionSummary: '推送群督办推进卡片',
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
    reply: `${attachmentNote}当前节点为「${stepLabel}」，可回复“确认完成/暂停/恢复/回退/催办”执行操作。`,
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
