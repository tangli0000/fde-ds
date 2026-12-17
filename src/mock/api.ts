import {
  getCurrentRole,
  getCurrentUser,
  getRecommendedWorkflowId,
  switchDemoRole,
  appendChatMessage,
  appendGroupMessage,
  createCaseFromContract,
  createNewInstanceForAgent,
  formatNowTime,
  listWorkflows,
  getAgentQueueStats,
  getChatHistory,
  getWorkbenchOverview,
  getWorkflowById,
  getWorkflowDetail,
  queryWorkflows,
  resetWorkbenchStore,
  persistDemoState,
  setStepPreReview,
  addWorkflowMember,
  removeWorkflowMember,
  updateWorkflowGroupSettings,
} from './store';
import { executeEngineTransition, simulateWorkflowStep } from './engine';
import {
  attachCase,
  decideCaseItem,
  decideContract,
  getContract,
  getLegalCases,
  getDecisionLedger,
  getLegalCollections,
  getLegalFirms,
  getLegalOverview,
  getLegalRetro,
  listContracts,
  resetLegalState,
  updateClauseFixStatus,
} from './legal';
import { isApproverStation } from '../utils/roleScope';
import {
  classifyAttachmentsWithAI,
  runDraftIntakeTurn,
  runSuperAgentTurn,
  type AttachmentClassifyInput,
} from './agent';
import {
  evaluateCourtReview011,
  evaluateFilingGates010,
  evaluateFirmDispatchR7,
  evaluateLitigationSla,
  getSupplementGuidance008,
  validateSupplementFeedback007,
  type FirmCandidateChoice,
} from './litigationRules';
import type {
  AgentMessage,
  ChannelType,
  ChatActionReceipt,
  ChatAttachment,
  CourtReviewOutcome,
  EngineTransitionAction,
  GroupBrowserScope,
  KanbanStage,
  LegalDecisionAction,
  LinkedContractDebt,
  LitigationEntry,
  LitigationTrack,
  SupervisionCardMessage,
  SupplementMissingType,
  WorkbenchRole,
  WorkflowItem,
} from '../types/workflow';

const ROLE_LABEL: Record<WorkbenchRole, string> = {
  manager: '管理者',
  executor: '执行者',
  approver: '审批人',
};

/** 流程引擎操作的角色授权矩阵（服务端以当前会话角色为准，不信任请求体 role）。 */
const ENGINE_ACTION_ROLES: Record<EngineTransitionAction, WorkbenchRole[]> = {
  advance: ['manager', 'executor'],
  pause: ['manager'],
  resume: ['manager', 'executor'],
  rollback: ['manager', 'approver'],
  approve: ['approver'],
  reject: ['approver'],
  pre_sign: ['approver'],
  post_sign: ['approver'],
};

function normalizeChatAttachments(raw: unknown[]): ChatAttachment[] {
  const attachments: ChatAttachment[] = [];
  for (let i = 0; i < Math.min(raw.length, 6); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 180) : '';
    if (!name) continue;
    const mimeType =
      typeof rec.mimeType === 'string' && rec.mimeType.trim()
        ? rec.mimeType.trim().slice(0, 120)
        : 'application/octet-stream';
    const kind: 'image' | 'file' =
      rec.kind === 'image' || mimeType.startsWith('image/') ? 'image' : 'file';
    const sizeLabel =
      typeof rec.sizeLabel === 'string' && rec.sizeLabel.trim()
        ? rec.sizeLabel.trim().slice(0, 40)
        : '未知大小';
    const dataUrl =
      typeof rec.dataUrl === 'string' &&
      rec.dataUrl.startsWith('data:') &&
      rec.dataUrl.length <= 7_000_000
        ? rec.dataUrl
        : undefined;
    const textSnippet =
      typeof rec.textSnippet === 'string' && rec.textSnippet.trim()
        ? rec.textSnippet.slice(0, 4000)
        : undefined;
    attachments.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `att-${Date.now()}-${i}`,
      name,
      kind,
      mimeType,
      sizeLabel,
      dataUrl,
      textSnippet,
    });
  }
  return attachments;
}

function normalizeClassifyAttachments(raw: unknown[]): AttachmentClassifyInput[] {
  const normalized: AttachmentClassifyInput[] = [];
  for (let i = 0; i < Math.min(raw.length, 24); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 180) : '';
    if (!name) continue;
    const attachmentKey =
      typeof rec.attachmentKey === 'string' && rec.attachmentKey.trim()
        ? rec.attachmentKey.trim().slice(0, 160)
        : `${i}-${name}`;
    normalized.push({
      attachmentKey,
      name,
      kind: rec.kind === 'image' || rec.kind === 'file' ? rec.kind : undefined,
      mimeType:
        typeof rec.mimeType === 'string' && rec.mimeType.trim()
          ? rec.mimeType.trim().slice(0, 120)
          : undefined,
      sizeLabel:
        typeof rec.sizeLabel === 'string' && rec.sizeLabel.trim()
          ? rec.sizeLabel.trim().slice(0, 40)
          : undefined,
      textSnippet:
        typeof rec.textSnippet === 'string' && rec.textSnippet.trim()
          ? rec.textSnippet.slice(0, 1500)
          : undefined,
      dataUrl:
        typeof rec.dataUrl === 'string' &&
        rec.dataUrl.startsWith('data:') &&
        rec.dataUrl.length <= 3_500_000
          ? rec.dataUrl
          : undefined,
    });
  }
  return normalized;
}

function advanceWorkflowMyStep(
  workflow: WorkflowItem,
  note: string,
  submittedData?: Record<string, string>,
  attachments?: Array<{ name: string; sizeLabel: string }>
): { nextApproverName: string; nextStepTitle: string; card: SupervisionCardMessage | null } {
  const nowStr = formatNowTime();
  const activeMyIndex = workflow.steps.findIndex(
    (s) =>
      s.isMyStep &&
      (s.status === 'active' ||
        s.status === 'blocked' ||
        s.status === 'stalled' ||
        s.status === 'paused' ||
        s.status === 'rolled_back')
  );
  const myIndex =
    activeMyIndex !== -1
      ? activeMyIndex
      : workflow.steps.findIndex((s) => s.isMyStep && s.status !== 'completed');
  if (myIndex === -1) {
    return { nextApproverName: '归档中心', nextStepTitle: '已归档', card: null };
  }

  if (submittedData) {
    workflow.h5SubmittedData = submittedData;
  }

  const targetStep = workflow.steps[myIndex];
  const completedTitle = targetStep.title;

  if (attachments && attachments.length > 0) {
    const normalized = attachments.map((f) => ({
      name: f.name,
      sizeLabel: f.sizeLabel,
      stepTitle: completedTitle,
      uploadedAt: nowStr,
    }));
    targetStep.attachments = [...(targetStep.attachments || []), ...normalized];
    workflow.uploadedFiles = [...(workflow.uploadedFiles || []), ...normalized];
  }

  const engineOut = executeEngineTransition(workflow, {
    action: 'advance',
    stepId: targetStep.id,
    reason: note || '执行人已确认提交交付件',
    actorName: getCurrentUser().name,
    nowStr,
  });

  const nextActive = workflow.steps.find(
    (s) => s.status === 'awaiting_approval' || s.status === 'active'
  );
  const nextApproverName =
    engineOut.notifiedTarget || nextActive?.assigneeName || '系统自动归档';
  const nextStepTitle = nextActive?.title || '流程完结归档';
  let card: SupervisionCardMessage | null = null;

  if (nextActive) {
    card = {
      id: `g-${Date.now()}`,
      channel: 'dingtalk',
      groupName: '华东交付与供应链督办群',
      workflowId: workflow.id,
      workflowCode: workflow.code,
      workflowTitle: workflow.title,
      senderAgentName: `${workflow.superAgent.name} · SuperAgent`,
      cardType: 'approval_reminder',
      headline: `自动流转提醒 · 请 ${nextActive.assigneeName} 处理`,
      summary: `${getCurrentUser().name} 已完成「${completedTitle}」（${note}），引擎已流转至「${nextActive.title}」。`,
      currentStepTitle: nextActive.title,
      assigneeMention: `@${nextActive.assigneeName}`,
      slaText: workflow.slaRemainingText,
      severity: 'normal',
      h5ActionLabel: '打开微信群推进卡审批',
      timestamp: nowStr,
      webhookDelivered: false,
      webhookStatusText: '系统自动生成审批提醒卡片',
    };
    appendGroupMessage(card);
  }

  return { nextApproverName, nextStepTitle, card };
}

function createSupervisionCard(
  workflow: WorkflowItem,
  channel: 'dingtalk' | 'wechat',
  customNote?: string,
  cardType: SupervisionCardMessage['cardType'] = 'supervision'
): SupervisionCardMessage {
  const nowStr = formatNowTime();
  const activeStep =
    workflow.steps.find(
      (s) => s.status === 'active' || s.status === 'blocked' || s.status === 'awaiting_approval'
    ) || workflow.steps[workflow.steps.length - 1];

  const isAnomaly = Boolean(workflow.anomaly?.active);
  const headline =
    cardType === 'approval_reminder'
      ? `审批催办提醒 · 请 @${activeStep.assigneeName} 处理`
      : isAnomaly
      ? `流程异常督办 · ${workflow.anomaly?.title || '存在阻塞风险'}`
      : `任务进度督办 · 请 @${activeStep.assigneeName} 推进环节`;

  return {
    id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    channel,
    groupName: channel === 'dingtalk' ? '华东交付与供应链督办群' : '产研财务协同审批群',
    workflowId: workflow.id,
    workflowCode: workflow.code,
    workflowTitle: workflow.title,
    senderAgentName: `${workflow.superAgent.name} · SuperAgent`,
    cardType: isAnomaly && cardType === 'supervision' ? 'anomaly_alert' : cardType,
    headline,
    summary:
      customNote?.trim() ||
      (isAnomaly
        ? workflow.anomaly?.detail || '流程存在异常处理项，请在微信群推进卡片完成处置。'
        : `当前处于「${activeStep.title}」，请直接在微信群推进卡片核对数据并一键流转。`),
    currentStepTitle: activeStep.title,
    assigneeMention: `@${activeStep.assigneeName}`,
    slaText: workflow.slaRemainingText,
    severity:
      workflow.slaState === 'overdue' || workflow.anomaly?.severity === 'critical'
        ? 'critical'
        : workflow.slaState === 'warning' || isAnomaly
        ? 'warning'
        : 'normal',
    h5ActionLabel:
      activeStep.status === 'awaiting_approval' ? '打开微信群推进卡审批' : '打开微信群推进卡办理',
    timestamp: nowStr,
    webhookDelivered: false,
    webhookStatusText: '群内交互式功能卡片已派发',
  };
}

function json<T>(data: T): Promise<T> {
  return Promise.resolve(data);
}

function badRequest(message: string): never {
  throw new Error(message);
}

export async function mockApi<T>(input: RequestInfo | URL, init: RequestInit | undefined): Promise<T> {
  const result = await dispatchMockRequest<T>(input, init);
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const isReset = url.endsWith('/api/workflows/reset');
  if ((init?.method || 'GET').toUpperCase() !== 'GET' && !isReset) persistDemoState();
  // The mock store is a mutable singleton. Hand callers a snapshot so React sees new
  // identities: memos keyed on `workflow.steps` or `messages` would otherwise stay stale
  // after a mutation that edits those arrays in place.
  return structuredClone(result);
}

async function dispatchMockRequest<T>(input: RequestInfo | URL, init: RequestInit | undefined): Promise<T> {
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const u = new URL(url, window.location.origin);
  const path = u.pathname;
  const method = (init?.method || 'GET').toUpperCase();

  let body: Record<string, unknown> = {};
  try {
    body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }

  // Mock session: role switching changes the active demo principal, not just a UI filter.
  if (method === 'POST' && path === '/api/session/switch-role') {
    const nextRole = body.role;
    if (nextRole !== 'manager' && nextRole !== 'executor' && nextRole !== 'approver') {
      return badRequest('无效的演示角色。');
    }
    const currentUser = switchDemoRole(nextRole);
    return json({
      currentUser,
      role: getCurrentRole(),
      recommendedWorkflowId: getRecommendedWorkflowId(nextRole),
      overview: getWorkbenchOverview(),
    } as T);
  }

  // Read
  if (method === 'GET' && path === '/api/overview') {
    return json(getWorkbenchOverview() as T);
  }

  if (method === 'GET' && path === '/api/workflows/query') {
    const stageParam = u.searchParams.get('stage') || 'all';
    const validStages = ['all', 'pending_action', 'blocked', 'awaiting_approval', 'completed'];
    const stage = validStages.includes(stageParam) ? (stageParam as KanbanStage | 'all') : 'all';
    const sortParam = u.searchParams.get('sortBy') || 'urgency';
    const sortBy: 'urgency' | 'dwell' | 'recent' =
      sortParam === 'dwell' || sortParam === 'recent' ? sortParam : 'urgency';

    return json(
      queryWorkflows({
        agentId: u.searchParams.get('agentId') || 'all',
        stage,
        priority: u.searchParams.get('priority') || 'all',
        slaState: u.searchParams.get('slaState') || 'all',
        q: u.searchParams.get('q') || '',
        sortBy,
        page: Number(u.searchParams.get('page') || 1),
        pageSize: Number(u.searchParams.get('pageSize') || 20),
      }) as T
    );
  }

  // ---- 法务驾驶舱 ----
  if (method === 'GET' && path === '/api/legal/overview') {
    const workflows = listWorkflows();
    return json({
      overview: getLegalOverview(workflows),
      cases: getLegalCases(workflows),
      contracts: listContracts('all'),
      collections: getLegalCollections(workflows),
      firms: getLegalFirms(workflows),
      retro: getLegalRetro(),
      ledger: getDecisionLedger(),
    } as T);
  }

  if (method === 'POST' && path === '/api/legal/decide') {
    if (getCurrentRole() !== 'approver') return badRequest('仅法务总监可执行起诉、暂缓与核销决策。');
    const contractId = typeof body.contractId === 'string' ? body.contractId : '';
    const action = body.action as LegalDecisionAction;
    if (action !== 'sue' && action !== 'defer' && action !== 'settle' && action !== 'write_off') {
      return badRequest('未知的决策动作。');
    }
    try {
      const contract = decideContract(contractId, action, typeof body.note === 'string' ? body.note : undefined, getCurrentUser().name);
      let workflowId: string | undefined;
      if (action === 'sue') {
        const instance = createCaseFromContract(contract);
        attachCase(contractId, instance.id);
        workflowId = instance.id;
      }
      return json({ contract: getContract(contractId), workflowId } as T);
    } catch (error) {
      return badRequest(error instanceof Error ? error.message : '决策提交失败。');
    }
  }

  if (method === 'POST' && path === '/api/legal/decision') {
    if (getCurrentRole() !== 'approver') return badRequest('仅法务总监可审批待决策事项。');
    try {
      decideCaseItem(
        typeof body.id === 'string' ? body.id : '',
        body.approve === true,
        typeof body.note === 'string' ? body.note : undefined,
        getCurrentUser().name
      );
      return json({ ok: true } as T);
    } catch (error) {
      return badRequest(error instanceof Error ? error.message : '审批提交失败。');
    }
  }

  if (method === 'POST' && path === '/api/legal/clause-fix') {
    const role = getCurrentRole();
    if (role !== 'approver' && role !== 'manager') {
      return badRequest('仅法务总监或主管可推进条款修订状态。');
    }
    const clause = typeof body.clause === 'string' ? body.clause : '';
    const status = body.status;
    if (status !== '待修订' && status !== '修订中' && status !== '已修订') {
      return badRequest('无效的条款修订状态。');
    }
    try {
      return json({ clauseFix: updateClauseFixStatus(clause, status) } as T);
    } catch (error) {
      return badRequest(error instanceof Error ? error.message : '条款状态更新失败。');
    }
  }
  const detailMatch = path.match(/^\/api\/workflows\/([^/]+)$/);
  if (method === 'GET' && detailMatch) {
    const detail = getWorkflowDetail(detailMatch[1]);
    if (!detail) return badRequest('未找到指定流程实例。');
    return json(detail as T);
  }

  // Reset
  if (method === 'POST' && path === '/api/workflows/reset') {
    resetLegalState();
    return json({ overview: resetWorkbenchStore() } as T);
  }

  // Attachment classification
  if (method === 'POST' && path === '/api/attachments/classify-groups') {
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    const normalized = normalizeClassifyAttachments(rawAttachments);
    if (normalized.length === 0) return badRequest('缺少待分组的附件清单。');
    const rawCtx =
      body.workflowContext && typeof body.workflowContext === 'object'
        ? (body.workflowContext as Record<string, unknown>)
        : undefined;
    const workflowContext = rawCtx
      ? {
          code: typeof rawCtx.workflowCode === 'string' ? rawCtx.workflowCode : undefined,
          title: typeof rawCtx.workflowTitle === 'string' ? rawCtx.workflowTitle : undefined,
          category:
            typeof rawCtx.workflowCategory === 'string' ? rawCtx.workflowCategory : undefined,
        }
      : undefined;
    const groups = await classifyAttachmentsWithAI(normalized, workflowContext);
    return json({ groups } as T);
  }

  // Draft chat
  if (method === 'POST' && path === '/api/workflows/draft-chat') {
    const templateWorkflowId =
      typeof body.templateWorkflowId === 'string' ? body.templateWorkflowId : '';
    const template = getWorkflowById(templateWorkflowId);
    if (!template) return badRequest('未找到对应的流程模板或 SuperAgent。');

    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    const attachments = normalizeChatAttachments(rawAttachments);

    if (!rawMessage && attachments.length === 0) {
      return badRequest('请输入流程诉求或上传参考附件。');
    }

    const message =
      rawMessage ||
      `已上传 ${attachments.length} 份附件（${attachments.map((a) => a.name).join('、')}），请帮我识别并预填发起流程字段。`;

    const history = Array.isArray(body.history) ? (body.history as AgentMessage[]) : [];
    const draftTitle = typeof body.draftTitle === 'string' ? body.draftTitle : '';
    const draftFormData =
      body.draftFormData && typeof body.draftFormData === 'object'
        ? (body.draftFormData as Record<string, string>)
        : {};

    const turn = await runDraftIntakeTurn(
      template,
      history,
      message,
      getCurrentUser().name,
      draftTitle,
      draftFormData,
      attachments
    );
    const nowStr = formatNowTime();
    const replyMessage: AgentMessage = {
      id: `a-draft-${Date.now()}`,
      role: 'agent',
      ownerRole: 'executor',
      timestamp: nowStr,
      content: turn.reply,
    };
    return json({
      replyMessage,
      readyToLaunch: turn.readyToLaunch,
      suggestedTitle: turn.suggestedTitle,
      suggestedPriority: turn.suggestedPriority,
      extractedFields: turn.extractedFields,
    } as T);
  }

  // Create instance
  if (method === 'POST' && path === '/api/workflows/create-instance') {
    const templateWorkflowId =
      typeof body.templateWorkflowId === 'string' ? body.templateWorkflowId : '';
    const customTitle = typeof body.title === 'string' ? body.title : undefined;
    const priority =
      body.priority === '紧急' || body.priority === '高优' || body.priority === '常规'
        ? (body.priority as '高优' | '紧急' | '常规')
        : undefined;
    const formData =
      body.formData && typeof body.formData === 'object'
        ? (body.formData as Record<string, string>)
        : undefined;
    const attachments = Array.isArray(body.attachments)
      ? (body.attachments as Array<{ name: string; sizeLabel: string }>)
      : undefined;
    const draftMessages = Array.isArray(body.draftMessages)
      ? (body.draftMessages as AgentMessage[])
      : undefined;
    const litigationEntry: LitigationEntry | undefined =
      body.litigationEntry === 'entry_1_manual' || body.litigationEntry === 'entry_2_auto_910d'
        ? body.litigationEntry
        : undefined;
    const litigationTrack: LitigationTrack | undefined =
      body.litigationTrack === 'legal' || body.litigationTrack === 'store'
        ? body.litigationTrack
        : undefined;
    const linkedContracts = Array.isArray(body.linkedContracts)
      ? (body.linkedContracts as LinkedContractDebt[])
      : undefined;
    const reason001 = typeof body.reason001 === 'string' ? body.reason001.trim() : undefined;

    if (litigationEntry === 'entry_1_manual') {
      if (!reason001) {
        return badRequest('001 发起申请必须选择或填写发起原因。');
      }
      if (!linkedContracts || linkedContracts.length === 0) {
        return badRequest('001 发起申请请至少勾选 1 份关联欠款合同。');
      }
    }

    const created = createNewInstanceForAgent(templateWorkflowId, {
      title: customTitle,
      priority,
      formData,
      attachments,
      draftMessages,
      litigationEntry,
      litigationTrack,
      linkedContracts,
      reason001,
    });
    if (!created) return badRequest('未找到对应的流程模板或 SuperAgent。');
    return json({
      createdId: created.id,
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(created.id),
    } as T);
  }

  // Batch action
  if (method === 'POST' && path === '/api/workflows/batch-action') {
    const ids = Array.isArray(body.workflowIds)
      ? (body.workflowIds.filter((x: unknown) => typeof x === 'string') as string[])
      : [];
    const actionType: 'batch_supervise' | 'batch_remind_approvers' | 'batch_complete_pending' =
      body.actionType === 'batch_supervise' ||
      body.actionType === 'batch_remind_approvers' ||
      body.actionType === 'batch_complete_pending'
        ? body.actionType
        : 'batch_supervise';

    if (ids.length === 0) return badRequest('请至少选择一条流程实例。');

    const nowStr = formatNowTime();
    let processedCount = 0;

    for (const id of ids.slice(0, 50)) {
      const wf = getWorkflowById(id);
      if (!wf) continue;
      processedCount += 1;

      if (
        actionType === 'batch_complete_pending' &&
        (wf.stage === 'pending_action' || wf.stage === 'blocked')
      ) {
        advanceWorkflowMyStep(wf, '批量队列确认推进');
      } else if (actionType === 'batch_remind_approvers') {
        wf.autoReminderLog.push(`${nowStr} · 批量催办：已向当前审批/执行环节发送催办通知。`);
      } else {
        wf.autoReminderLog.push(`${nowStr} · 批量督办：已纳入群督办汇总卡片。`);
      }
    }

    const firstWf = getWorkflowById(ids[0]);
    if (firstWf) {
      appendGroupMessage({
        id: `g-batch-${Date.now()}`,
        channel: actionType === 'batch_remind_approvers' ? 'wechat' : 'dingtalk',
        groupName:
          actionType === 'batch_remind_approvers'
            ? '产研财务协同审批群'
            : '全流程批量督办协同群',
        workflowId: firstWf.id,
        workflowCode: `批量 ${processedCount} 单`,
        workflowTitle: `${firstWf.title} 等 ${processedCount} 条流程实例批量处理`,
        senderAgentName: '擎天智流调度中心',
        cardType: actionType === 'batch_remind_approvers' ? 'approval_reminder' : 'supervision',
        headline:
          actionType === 'batch_complete_pending'
            ? `批量推进完成 · 共 ${processedCount} 条已流转下游审批`
            : actionType === 'batch_remind_approvers'
            ? `批量审批催办 · 已集中提醒 ${processedCount} 项待审节点`
            : `批量督办卡片 · 涉及 ${processedCount} 条滞留/重点实例`,
        summary: `已由执行人${getCurrentUser().name}在队列中批量处理 ${processedCount} 条流程实例（包含 ${firstWf.code} 等），点击微信群推进卡片可逐一核对处理。`,
        currentStepTitle: `批量协同 (${processedCount} 项)`,
        assigneeMention: '@相关审批人',
        slaText: '批量已触达',
        severity: 'warning',
        h5ActionLabel: '打开微信群推进卡处理',
        timestamp: nowStr,
        webhookStatusText: '群内批量汇总功能卡片已送达',
      });
    }

    return json({
      processedCount,
      overview: getWorkbenchOverview(),
    } as T);
  }

  // Pre-review: the approver may read the case and record an opinion on an approval
  // station that has not reached her yet. It never changes the station's status.
  const preReviewMatch = path.match(/^\/api\/workflows\/([^/]+)\/pre-review$/);
  if (method === 'POST' && preReviewMatch) {
    if (getCurrentRole() !== 'approver') {
      return badRequest('只有审批人可以留下预审意见，请切换为审批人。');
    }
    const workflow = getWorkflowById(preReviewMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');
    const stepId = typeof body.stepId === 'string' ? body.stepId : '';
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    const step = workflow.steps.find((s) => s.id === stepId);
    if (!step) return badRequest('未找到指定节点。');
    if (!note) return badRequest('请填写预审意见。');
    if (step.status === 'completed' || step.status === 'awaiting_approval') {
      return badRequest('该节点已在审批流程中或已完成，无需预审。');
    }
    if (!isApproverStation(step)) return badRequest('该节点不是审批站点，无法预审。');
    setStepPreReview(workflow.id, step.id, note);
    appendChatMessage(workflow.id, {
      id: `u-${Date.now()}`,
      role: 'user',
      ownerRole: 'approver',
      content: `预审意见（第 ${step.index} 站「${step.title}」）：${note}`,
      timestamp: formatNowTime(),
    });
    return json({ detail: getWorkflowDetail(workflow.id) } as T);
  }

  // Chat
  const chatMatch = path.match(/^\/api\/workflows\/([^/]+)\/chat$/);
  if (method === 'POST' && chatMatch) {
    const workflow = getWorkflowById(chatMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');

    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    const attachments = normalizeChatAttachments(rawAttachments);

    if (!rawMessage && attachments.length === 0) {
      return badRequest('请输入对话内容或上传至少一个文件/图片。');
    }

    // 文件名只放在附件的结构化字段里，正文不再拼一遍，避免气泡里同一个名字反复出现。
    const message =
      rawMessage ||
      (attachments.every((a) => a.kind === 'image')
        ? `请结合当前流程分析这 ${attachments.length} 张图片。`
        : `请核验这 ${attachments.length} 份材料。`);

    const roleInput: WorkbenchRole = getCurrentRole();

    // The whole case conversation is context: the agent must know what the other people said.
    const history = getChatHistory(workflow.id);
    const nowStr = formatNowTime();
    const agentStat = getAgentQueueStats().find(
      (s) => s.agentId === workflow.superAgent.agentId
    );

    // 先把用户消息落库，再执行 Agent。Agent 抛错时，消息和附件仍留在对话里，
    // 不会出现“已经发出去了，但对话里什么都没有”的情况。
    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      ownerRole: roleInput,
      content: message,
      timestamp: nowStr,
      attachments: attachments.length > 0 ? attachments : undefined,
    };
    appendChatMessage(workflow.id, userMsg);

    if (attachments.length > 0) {
      const activeStepTitle =
        workflow.steps.find(
          (s) =>
            s.status === 'active' ||
            s.status === 'blocked' ||
            s.status === 'stalled' ||
            s.status === 'awaiting_approval'
        )?.title || '对话上传';
      const archived = attachments.map((a) => ({
        name: a.name,
        sizeLabel: a.sizeLabel,
        stepTitle: activeStepTitle,
        uploadedAt: nowStr,
      }));
      workflow.uploadedFiles = [...(workflow.uploadedFiles || []), ...archived];
    }

    const turn = await runSuperAgentTurn(
      workflow,
      history,
      message,
      getCurrentUser().name,
      agentStat,
      roleInput,
      attachments
    );

    let actionReceipt: ChatActionReceipt | undefined;

    if (turn.action === 'ADVANCE_STEP') {
      const result = advanceWorkflowMyStep(
        workflow,
        turn.deliverableNote || '通过 SuperAgent 对话确认完成当前执行环节'
      );
      actionReceipt = {
        action: 'ADVANCE_STEP',
        summary:
          turn.actionSummary ||
          `已将我的环节标记完成，看板已实时更新，并自动向「${result.nextApproverName}」发送审批提醒。`,
        timestamp: nowStr,
        notifiedTarget: result.nextApproverName,
      };
    } else if (turn.action === 'PAUSE_STEP') {
      const engineOut = executeEngineTransition(workflow, {
        action: 'pause',
        reason: turn.deliverableNote || turn.actionSummary,
        actorName: getCurrentUser().name,
        nowStr,
      });
      actionReceipt = {
        action: 'PAUSE_STEP',
        summary: turn.actionSummary || engineOut.message,
        timestamp: nowStr,
      };
    } else if (turn.action === 'RESUME_STEP') {
      const engineOut = executeEngineTransition(workflow, {
        action: 'resume',
        reason: turn.deliverableNote || turn.actionSummary,
        actorName: getCurrentUser().name,
        nowStr,
      });
      actionReceipt = {
        action: 'RESUME_STEP',
        summary: turn.actionSummary || engineOut.message,
        timestamp: nowStr,
      };
    } else if (turn.action === 'ROLLBACK_STEP') {
      const engineOut = executeEngineTransition(workflow, {
        action: 'rollback',
        reason: turn.deliverableNote || turn.actionSummary,
        actorName: getCurrentUser().name,
        nowStr,
      });
      if (engineOut.card) {
        appendGroupMessage(engineOut.card);
      }
      actionReceipt = {
        action: 'ROLLBACK_STEP',
        summary: turn.actionSummary || engineOut.message,
        timestamp: nowStr,
        notifiedTarget: engineOut.notifiedTarget,
      };
    } else if (turn.action === 'FLAG_ANOMALY') {
      workflow.stage = 'blocked';
      workflow.slaState = 'warning';
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.anomaly = {
        active: true,
        severity: 'warning',
        title: turn.anomalyTitle || '人工对话标记异常预警',
        detail: turn.anomalyDetail || message,
        detectedAt: nowStr,
        suggestedAction: '请通过 SuperAgent 或微信群推进卡片补充核验说明后解除阻塞。',
      };
      const myStep = workflow.steps.find((s) => s.isMyStep);
      if (myStep && myStep.status !== 'completed') {
        myStep.status = 'blocked';
      }
      workflow.autoReminderLog.push(
        `${nowStr} · ${workflow.superAgent.name} 已标记异常预警：${workflow.anomaly.title}`
      );
      actionReceipt = {
        action: 'FLAG_ANOMALY',
        summary: turn.actionSummary || `已触发异常预警并同步至看板：${workflow.anomaly.title}`,
        timestamp: nowStr,
      };
    } else if (turn.action === 'RESOLVE_ANOMALY') {
      if (workflow.anomaly) {
        workflow.anomaly.active = false;
      }
      const myStep = workflow.steps.find((s) => s.isMyStep);
      if (myStep && myStep.status === 'blocked') {
        myStep.status = 'active';
      }
      if (workflow.stage === 'blocked') {
        workflow.stage = 'pending_action';
      }
      workflow.slaState = 'normal';
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(`${nowStr} · 异常预警已解除，恢复正常执行状态。`);
      actionReceipt = {
        action: 'RESOLVE_ANOMALY',
        summary: turn.actionSummary || '已解除流程异常阻塞，看板状态已恢复为待执行。',
        timestamp: nowStr,
      };
    } else if (turn.action === 'SEND_SUPERVISION_CARD') {
      const ch: ChannelType = turn.targetChannel || 'dingtalk';
      const channels: Array<'dingtalk' | 'wechat'> =
        ch === 'both' ? ['dingtalk', 'wechat'] : [ch];
      for (const c of channels) {
        const card = createSupervisionCard(workflow, c, turn.actionSummary, 'supervision');
        appendGroupMessage(card);
      }
      workflow.autoReminderLog.push(
        `${nowStr} · ${workflow.superAgent.name} 已向${ch === 'both' ? '钉钉与微信群' : ch === 'dingtalk' ? '钉钉群' : '企业微信群'}推送微信群推进卡片。`
      );
      actionReceipt = {
        action: 'SEND_SUPERVISION_CARD',
        summary:
          turn.actionSummary ||
          `已推送「微信群推进卡片」至${ch === 'both' ? '钉钉 & 微信群' : ch === 'dingtalk' ? '钉钉督办群' : '企业微信群'}。`,
        timestamp: nowStr,
        channel: ch,
      };
    } else if (turn.action === 'REMIND_NEXT_APPROVER') {
      const card = createSupervisionCard(
        workflow,
        'wechat',
        '执行人发起下游审批催办，请审批人直接在微信群推进卡片快速确认。',
        'approval_reminder'
      );
      appendGroupMessage(card);
      workflow.autoReminderLog.push(
        `${nowStr} · 已向 ${card.assigneeMention} 发送二次审批催办提醒。`
      );
      actionReceipt = {
        action: 'REMIND_NEXT_APPROVER',
        summary: turn.actionSummary || `已向 ${card.assigneeMention} 发送审批催办卡片。`,
        timestamp: nowStr,
        notifiedTarget: card.assigneeMention,
      };
    }

    const allowedSuggestedCard =
      turn.suggestedCard && turn.suggestedCard !== 'none'
        ? roleInput === 'executor'
          ? 'executor_task'
          : roleInput === 'approver'
          ? 'approver_decision'
          : turn.suggestedCard
        : undefined;

    // Agent 的回复统一带上附件回执，让用户看到文件确实进入了这一轮对话。
    const attachmentReceipt =
      attachments.length > 0 ? `已收到 ${attachments.length} 个附件。` : '';
    const agentMsg: AgentMessage = {
      id: `a-${Date.now()}`,
      role: 'agent',
      ownerRole: roleInput,
      content: `${attachmentReceipt}${turn.reply}`,
      timestamp: nowStr,
      actionReceipt,
      interactiveCard: allowedSuggestedCard,
    };
    appendChatMessage(workflow.id, agentMsg);

    return json({
      replyMessage: agentMsg,
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(workflow.id),
    } as T);
  }

  // Complete step (H5)
  const completeMatch = path.match(/^\/api\/workflows\/([^/]+)\/complete-step$/);
  if (method === 'POST' && completeMatch) {
    const workflow = getWorkflowById(completeMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');
    if (getCurrentRole() !== 'executor') return badRequest('当前演示身份无权提交执行节点，请切换为执行者。');
    const actionableStep = workflow.steps.find(
      (s) =>
        s.isMyStep &&
        s.status !== 'completed' &&
        (s.status === 'active' ||
          s.status === 'blocked' ||
          s.status === 'stalled' ||
          s.status === 'paused' ||
          s.status === 'rolled_back')
    );
    if (!actionableStep) return badRequest('当前没有待你交付的节点，可能已经提交过了。');

    const formData =
      body.formData && typeof body.formData === 'object'
        ? (body.formData as Record<string, string>)
        : {};
    const attachmentsRaw = Array.isArray(body.attachments) ? body.attachments : [];
    const attachments = attachmentsRaw
      .filter(
        (item: unknown): item is { name: string; sizeLabel?: string } =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as { name?: unknown }).name === 'string'
          )
      )
      .map((item: { name: string; sizeLabel?: string }) => ({
        name: item.name.trim(),
        sizeLabel:
          typeof item.sizeLabel === 'string' && item.sizeLabel ? item.sizeLabel : 'PDF 文档',
      }))
      .filter((item: { name: string }) => item.name.length > 0);

    const summaryText =
      Object.entries(formData)
        .filter(([, val]) => String(val).trim().length > 0)
        .map(([k, v]) => `${k}: ${String(v).trim()}`)
        .join('；') || '通过执行工作台完成核验提交';

    const noteParts = Object.values(formData)
      .map((v) => String(v).trim())
      .filter(Boolean);
    const fileLabel =
      attachments.length > 0
        ? `附件：${attachments.map((a: { name: string }) => a.name).join('、')}`
        : '';
    const conciseNote =
      [noteParts.slice(0, 2).join(' · '), fileLabel].filter(Boolean).join(' | ') || summaryText;

    const result = advanceWorkflowMyStep(workflow, conciseNote, formData, attachments);

    const nowStr = formatNowTime();
    appendChatMessage(workflow.id, {
      id: `a-h5-${Date.now()}`,
      role: 'agent',
      ownerRole: 'executor',
      timestamp: nowStr,
      content: `已收到交付提交（${conciseNote}）。流程已推进至下一节点，并同步通知 ${result.nextApproverName}。`,
      actionReceipt: {
        action: 'ADVANCE_STEP',
        summary: `交付件提交成功 · 已通知 ${result.nextApproverName}`,
        timestamp: nowStr,
        notifiedTarget: result.nextApproverName,
      },
    });

    return json({
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(workflow.id),
      nextApproverName: result.nextApproverName,
    } as T);
  }

  // Approve next
  const approveMatch = path.match(/^\/api\/workflows\/([^/]+)\/approve-next$/);
  if (method === 'POST' && approveMatch) {
    const workflow = getWorkflowById(approveMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');
    if (getCurrentRole() !== 'approver') return badRequest('当前演示身份无权审批节点，请切换为审批人。');

    const nowStr = formatNowTime();
    const awaitingIndex = workflow.steps.findIndex((s) => s.status === 'awaiting_approval');
    if (awaitingIndex === -1) {
      return badRequest('当前流程没有处于待审批状态的节点。');
    }

    const approverNote =
      typeof body.comment === 'string' && body.comment.trim()
        ? body.comment.trim()
        : '同意通过，按标准排期推进';

    const currentApprovalStep = workflow.steps[awaitingIndex];
    currentApprovalStep.status = 'completed';
    currentApprovalStep.completedAt = `今天 ${nowStr}`;
    currentApprovalStep.outputSummary = `${getCurrentUser().name} 已审批通过：${approverNote}`;

    const nextIdx = awaitingIndex + 1;
    if (nextIdx < workflow.steps.length) {
      const nextStep = workflow.steps[nextIdx];
      // Only an approval station opens for approval. Anything else is work for its owner,
      // otherwise approving once would hand the approver the whole remaining line.
      const nextNeedsApproval = isApproverStation(nextStep);
      nextStep.status = nextNeedsApproval ? 'awaiting_approval' : 'active';
      workflow.stage = nextNeedsApproval ? 'awaiting_approval' : 'pending_action';
      workflow.instanceSummary = `${getCurrentUser().name} 已审批通过「${currentApprovalStep.title}」，实例列车现停靠第 ${nextStep.index}/${workflow.steps.length} 站「${nextStep.title}」，等待 ${nextStep.assigneeName} 处理。`;
      workflow.autoReminderLog.push(
        `${nowStr} · ${currentApprovalStep.assigneeName} 通过微信群推进卡片同意放行，已自动提醒下一环 ${nextStep.assigneeName}。`
      );
      appendGroupMessage({
        id: `g-apr-${Date.now()}`,
        channel: 'dingtalk',
        groupName: '华东交付与供应链督办群',
        workflowId: workflow.id,
        workflowCode: workflow.code,
        workflowTitle: workflow.title,
        senderAgentName: `${workflow.superAgent.name} · SuperAgent`,
        cardType: 'approval_reminder',
        headline: `审批接力提醒 · ${currentApprovalStep.assigneeName} 已通过，请 @${nextStep.assigneeName} 处理`,
        summary: `审批意见：${approverNote}。请下一环负责人在微信群推进卡片接续确认。`,
        currentStepTitle: nextStep.title,
        assigneeMention: `@${nextStep.assigneeName}`,
        slaText: '流转推进中',
        severity: 'normal',
        h5ActionLabel: '在微信群推进卡接续审批',
        timestamp: nowStr,
      });
    } else {
      workflow.stage = 'completed';
      workflow.slaRemainingText = '全流程已归档';
      workflow.slaState = 'normal';
      workflow.currentStageDwellHours = 0;
      workflow.avgExpectedStageHours = 0;
      workflow.instanceSummary = `本流程实例全 ${workflow.steps.length} 站（含 AI 节点与人工审批节点）已全部顺利通过并完成闭环归档。`;
      workflow.autoReminderLog.push(
        `${nowStr} · ${currentApprovalStep.assigneeName} 完成终审，流程已全部完成并自动归档。`
      );
      appendGroupMessage({
        id: `g-done-${Date.now()}`,
        channel: 'wechat',
        groupName: '产研财务协同审批群',
        workflowId: workflow.id,
        workflowCode: workflow.code,
        workflowTitle: workflow.title,
        senderAgentName: `${workflow.superAgent.name} · SuperAgent`,
        cardType: 'completion_sync',
        headline: `流程完结归档通知 · ${workflow.code}`,
        summary: `${currentApprovalStep.assigneeName} 已完成最终节点确认，全流程闭环归档。`,
        currentStepTitle: '已归档完成',
        assigneeMention: `@${getCurrentUser().name}`,
        slaText: '已闭环',
        severity: 'normal',
        h5ActionLabel: '查看微信群归档回执',
        timestamp: nowStr,
      });
    }

    workflow.updatedAt = `今天 ${nowStr}`;
    return json({
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(workflow.id),
    } as T);
  }

  // Engine transition
  const engineMatch = path.match(/^\/api\/workflows\/([^/]+)\/engine-transition$/);
  if (method === 'POST' && engineMatch) {
    const workflow = getWorkflowById(engineMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');

    const actionRaw = body.action;
    const validEngineActions: EngineTransitionAction[] = [
      'advance',
      'pause',
      'resume',
      'rollback',
      'approve',
      'reject',
      'pre_sign',
      'post_sign',
    ];
    if (!validEngineActions.includes(actionRaw as EngineTransitionAction)) {
      return badRequest('不支持的流程引擎操作类型。');
    }
    const allowedRoles = ENGINE_ACTION_ROLES[actionRaw as EngineTransitionAction];
    if (!allowedRoles.includes(getCurrentRole())) {
      return badRequest(`当前演示身份无权执行「${actionRaw}」操作，请切换为${allowedRoles.map((r) => ROLE_LABEL[r]).join('或')}。`);
    }

    const targetStepForGuard =
      (typeof body.stepId === 'string'
        ? workflow.steps.find((s) => s.id === body.stepId)
        : undefined) || workflow.steps.find((s) => s.status === 'awaiting_approval');
    if (
      actionRaw === 'reject' &&
      targetStepForGuard?.onRejectBehavior === 'void_application' &&
      !(typeof body.reason === 'string' && body.reason.trim().length > 0)
    ) {
      return badRequest('002 审批不通过必须填写不通过原因（作废退回发起前需留痕）。');
    }

    const nowStr = formatNowTime();
    const result = executeEngineTransition(workflow, {
      action: actionRaw as EngineTransitionAction,
      stepId: typeof body.stepId === 'string' ? body.stepId : undefined,
      targetStepId: typeof body.targetStepId === 'string' ? body.targetStepId : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      signPersonName: typeof body.signPersonName === 'string' ? body.signPersonName : undefined,
      actorName: getCurrentUser().name,
      nowStr,
    });

    if (!result.ok) {
      return badRequest(result.error || result.message);
    }

    if (result.card) {
      appendGroupMessage(result.card);
    }

    const roleInput: WorkbenchRole = getCurrentRole();

    appendChatMessage(workflow.id, {
      id: `a-eng-${Date.now()}`,
      role: 'agent',
      ownerRole: roleInput,
      timestamp: nowStr,
      content: `【流程引擎同步】${result.message}`,
      actionReceipt: {
        action:
          actionRaw === 'pause'
            ? 'PAUSE_STEP'
            : actionRaw === 'resume'
            ? 'RESUME_STEP'
            : actionRaw === 'rollback'
            ? 'ROLLBACK_STEP'
            : actionRaw === 'reject'
            ? 'FLAG_ANOMALY'
            : 'ADVANCE_STEP',
        summary: result.message,
        timestamp: nowStr,
        notifiedTarget: result.notifiedTarget,
      },
    });

    return json({
      message: result.message,
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(workflow.id),
    } as T);
  }

  // Simulate step
  const simulateMatch = path.match(/^\/api\/workflows\/([^/]+)\/simulate-step$/);
  if (method === 'POST' && simulateMatch) {
    const workflow = getWorkflowById(simulateMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');

    const modeRaw = body.mode;
    const mode: 'reset_zero' | 'next' | 'jump' =
      modeRaw === 'reset_zero' || modeRaw === 'jump' ? modeRaw : 'next';
    const targetStep = typeof body.targetStep === 'number' ? body.targetStep : undefined;
    if (getCurrentRole() !== 'manager') return badRequest('推演仅限管理者身份，请切换为管理者。');

    const nowStr = formatNowTime();
    const result = simulateWorkflowStep(
      workflow,
      mode,
      targetStep,
      getCurrentUser().name,
      nowStr
    );

    // 推演是演算，不是案件里有人说了话：结果只留在时间线与引擎日志，
    // 不往多人共享的对话线程里追加“系统播报”。
    return json({
      stepIndex: result.stepIndex,
      totalSteps: result.totalSteps,
      parkedAtHuman: Boolean(result.parkedAtHuman),
      notice: result.messageContent,
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(workflow.id),
    } as T);
  }

  // Supervise
  const superviseMatch = path.match(/^\/api\/workflows\/([^/]+)\/supervise$/);
  if (method === 'POST' && superviseMatch) {
    const workflow = getWorkflowById(superviseMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');

    const channelInput: ChannelType =
      body.channel === 'wechat' || body.channel === 'both' ? body.channel : 'dingtalk';
    const customNote = typeof body.customNote === 'string' ? body.customNote : '';
    const cardType: SupervisionCardMessage['cardType'] =
      body.cardType === 'approval_reminder' || body.cardType === 'anomaly_alert'
        ? body.cardType
        : 'supervision';

    const targets: Array<'dingtalk' | 'wechat'> =
      channelInput === 'both' ? ['dingtalk', 'wechat'] : [channelInput];

    const createdCards: SupervisionCardMessage[] = [];
    for (const ch of targets) {
      const card = createSupervisionCard(workflow, ch, customNote, cardType);
      appendGroupMessage(card);
      createdCards.push(card);
    }

    const nowStr = formatNowTime();
    workflow.autoReminderLog.push(
      `${nowStr} · 已向${channelInput === 'both' ? '钉钉与微信群' : channelInput === 'dingtalk' ? '钉钉群' : '企业微信群'}推送微信群推进卡片。`
    );

    return json({
      cards: createdCards,
      overview: getWorkbenchOverview(),
      detail: getWorkflowDetail(workflow.id),
    } as T);
  }

  // Workflow members: add collaborator
  const addMemberMatch = path.match(/^\/api\/workflows\/([^/]+)\/members$/);
  if (method === 'POST' && addMemberMatch) {
    const workflow = getWorkflowById(addMemberMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');
    try {
      const member = addWorkflowMember(workflow.id, {
        memberId: typeof body.memberId === 'string' ? body.memberId : undefined,
        name: typeof body.name === 'string' ? body.name : undefined,
        role: typeof body.role === 'string' ? body.role : undefined,
        department: typeof body.department === 'string' ? body.department : undefined,
      });
      return json({
        member,
        detail: getWorkflowDetail(workflow.id),
      } as T);
    } catch (error) {
      return badRequest(error instanceof Error ? error.message : '添加流程成员失败。');
    }
  }

  // Workflow members: remove member (agent or human)
  const removeMemberMatch = path.match(/^\/api\/workflows\/([^/]+)\/members\/([^/]+)$/);
  if (method === 'DELETE' && removeMemberMatch) {
    const workflow = getWorkflowById(removeMemberMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');
    const removed = removeWorkflowMember(workflow.id, decodeURIComponent(removeMemberMatch[2]));
    if (!removed) {
      return badRequest('未找到待移除的群组成员。');
    }
    return json({
      detail: getWorkflowDetail(workflow.id),
    } as T);
  }

  // Workflow group settings: update name, tagline, instruction, and browser scope
  const groupSettingsMatch = path.match(/^\/api\/workflows\/([^/]+)\/group-settings$/);
  if (method === 'PATCH' && groupSettingsMatch) {
    const workflow = getWorkflowById(groupSettingsMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');
    const updated = updateWorkflowGroupSettings(workflow.id, {
      title: typeof body.title === 'string' ? body.title : undefined,
      tagline: typeof body.tagline === 'string' ? body.tagline : undefined,
      instruction: typeof body.instruction === 'string' ? body.instruction : undefined,
      browserScope:
        body.browserScope === 'all' ||
        body.browserScope === 'human' ||
        body.browserScope === 'agent'
          ? (body.browserScope as GroupBrowserScope)
          : undefined,
    });
    if (!updated) return badRequest('更新群组设置失败。');
    return json({
      detail: getWorkflowDetail(updated.id),
      overview: getWorkbenchOverview(),
    } as T);
  }

  // P1 Litigation node rule gates (005 / 007-008 / 009 / 010 / 011 / 013)
  const litActionMatch = path.match(/^\/api\/workflows\/([^/]+)\/litigation-action$/);
  if (method === 'POST' && litActionMatch) {
    const workflow = getWorkflowById(litActionMatch[1]);
    if (!workflow) return badRequest('未找到指定流程。');

    const action = typeof body.action === 'string' ? body.action : '';
    const nowStr = formatNowTime();
    const actorName = getCurrentUser().name;
    const todayIso = new Date().toISOString().slice(0, 10);

    if (action === 'dispatch_005_event') {
      const event = body.event;
      if (
        event !== 'confirm_accept' &&
        event !== 'explicit_reject' &&
        event !== 'conflict_found' &&
        event !== 'timeout_no_reply'
      ) {
        return badRequest('不支持的 005 派单确认事件。');
      }
      const step005 =
        workflow.steps.find(
          (s) => s.stageTag?.startsWith('005') || s.title.includes('确认案件需求')
        ) || workflow.steps[0];
      const fulfillmentCity =
        typeof body.fulfillmentCity === 'string' && body.fulfillmentCity.trim()
          ? body.fulfillmentCity.trim()
          : '苏州';
      const storeCity =
        typeof body.storeCity === 'string' && body.storeCity.trim()
          ? body.storeCity.trim()
          : '苏州';
      const solePrimaryOnly = body.solePrimaryOnly === true;

      if (event === 'confirm_accept') {
        if (step005) {
          step005.status = 'completed';
          step005.completedAt = `今天 ${nowStr}`;
          step005.outputSummary = `律所已确认接案且完成利益冲突排查（履行地：${fulfillmentCity}），可进入 006 擎天取证。`;
          const idx005 = workflow.steps.indexOf(step005);
          const nextStep = idx005 >= 0 ? workflow.steps[idx005 + 1] : undefined;
          if (nextStep && nextStep.status === 'pending') {
            nextStep.status = 'active';
          }
        }
        workflow.stage = 'pending_action';
        workflow.updatedAt = `今天 ${nowStr}`;
        workflow.autoReminderLog.push(
          `${nowStr} · [005 确认接案] ${actorName} 确认律所无利益冲突并已接案，流转至 006 擎天取证。`
        );
        appendChatMessage(workflow.id, {
          id: `a-005-${Date.now()}`,
          role: 'agent',
          ownerRole: getCurrentRole(),
          timestamp: nowStr,
          content: `【005 确认接案】律所已完成利益冲突排查并确认接案，已流转至 006 擎天取证阶段。`,
        });
        return json({
          ok: true,
          message: '律所已确认接案并完成利冲排查，已流转至 006 擎天取证。',
          overview: getWorkbenchOverview(),
          detail: getWorkflowDetail(workflow.id),
        } as T);
      }

      const defaultPool: FirmCandidateChoice[] = solePrimaryOnly
        ? [
            {
              firmName: '国浩律师（华东）事务所',
              region: fulfillmentCity,
              firstChoiceOrder: 1,
              effectScore: 88,
              quadrant: 'core_main',
            },
          ]
        : [
            {
              firmName: '国浩律师（华东）事务所',
              region: fulfillmentCity,
              firstChoiceOrder: 1,
              effectScore: 88,
              quadrant: 'core_main',
            },
            {
              firmName: '锦天城律师事务所',
              region: fulfillmentCity,
              firstChoiceOrder: 2,
              effectScore: 82,
              quadrant: 'efficient_idle',
            },
            {
              firmName: '君合律师事务所',
              region: fulfillmentCity,
              firstChoiceOrder: 3,
              effectScore: 79,
              quadrant: 'core_main',
            },
          ];

      const prevCascadeCount = workflow.autoReminderLog.filter((l) =>
        l.includes('[005 R7 顺延]')
      ).length;
      const r7Result = evaluateFirmDispatchR7({
        fulfillmentCity,
        storeCity,
        candidatesInRegion: defaultPool,
        currentChoiceIndex: Math.min(prevCascadeCount, defaultPool.length - 1),
        event,
      });

      if (step005) {
        step005.outputSummary = r7Result.reason;
      }
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(
        `${nowStr} · [${event === 'timeout_no_reply' ? '005 超时催办' : '005 R7 顺延'}] ${r7Result.reason}`
      );
      if (event === 'timeout_no_reply') {
        appendGroupMessage({
          id: `g-005-${Date.now()}`,
          channel: 'wechat',
          groupName: '总部诉讼专员跟进群',
          workflowId: workflow.id,
          workflowCode: workflow.code,
          workflowTitle: workflow.title,
          senderAgentName: `${workflow.superAgent.name} · 005 规则提醒`,
          cardType: 'supervision',
          headline: `005 律所超时未回复 · 仅提醒专员催办（不自动改派）`,
          summary: r7Result.reason,
          currentStepTitle: step005?.title || '005 确认案件需求',
          assigneeMention: '@总部诉讼专员',
          slaText: '超时不自动改派',
          severity: 'warning',
          h5ActionLabel: '查看派单详情',
          timestamp: nowStr,
        });
      }
      appendChatMessage(workflow.id, {
        id: `a-005-${Date.now()}`,
        role: 'agent',
        ownerRole: getCurrentRole(),
        timestamp: nowStr,
        content: `【${r7Result.routeTag}】${r7Result.reason}`,
      });
      return json({
        ok: true,
        r7Result,
        message: r7Result.reason,
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    if (action === 'supplement_007_request') {
      const missingType = body.missingType as SupplementMissingType;
      const validTypes: SupplementMissingType[] = [
        'id_card',
        'contract_seal',
        'exit_sheet_unsigned',
        'damage_sheet_unsigned',
        'other',
      ];
      if (!validTypes.includes(missingType)) {
        return badRequest('请选择具体的缺项类型。');
      }
      const detail = typeof body.detail === 'string' ? body.detail.trim() : '';
      const validation = validateSupplementFeedback007(detail);
      if (!validation.ok) {
        return badRequest(validation.error || '请具体写明缺哪份文件、哪页或哪个章。');
      }
      const guidance = getSupplementGuidance008(missingType);
      const item = {
        id: `sup-${Date.now()}`,
        missingType,
        detail,
        requiredMaterial: guidance.requiredMaterial,
        ownerChain: guidance.ownerChain,
        resolved: false,
        reportedAt: `今天 ${nowStr}`,
      };
      workflow.supplementItems = [item, ...(workflow.supplementItems ?? [])];
      workflow.supplementCount = (workflow.supplementCount ?? 0) + 1;
      const step008 = workflow.steps.find(
        (s) => s.stageTag?.startsWith('008') || s.title.includes('补充对应资料')
      );
      if (step008) {
        step008.outputSummary = `累计补件 ${workflow.supplementCount} 次 · 最新缺项：${guidance.label}（${detail}）→ 责任链：${guidance.ownerChain}`;
      }
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(
        `${nowStr} · [007/008 补件登记 #${workflow.supplementCount}] ${guidance.label}：${detail}（需补：${guidance.requiredMaterial}；责任链：${guidance.ownerChain}）。`
      );
      appendChatMessage(workflow.id, {
        id: `a-007-${Date.now()}`,
        role: 'agent',
        ownerRole: getCurrentRole(),
        timestamp: nowStr,
        content: `【007/008 补件工单 #${workflow.supplementCount}】已登记「${guidance.label}」：${detail}。\n建议补齐：${guidance.requiredMaterial}\n责任链：${guidance.ownerChain}`,
      });
      return json({
        ok: true,
        item,
        supplementCount: workflow.supplementCount,
        message: `已登记第 ${workflow.supplementCount} 次补件需求，并路由至「${guidance.ownerChain}」。`,
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    if (action === 'supplement_008_resolve') {
      const itemId = typeof body.itemId === 'string' ? body.itemId : '';
      const target = (workflow.supplementItems ?? []).find((x) => x.id === itemId);
      if (!target) return badRequest('未找到指定的补件工单项。');
      target.resolved = true;
      target.resolvedAt = `今天 ${nowStr}`;
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(
        `${nowStr} · [008 补件闭环] ${actorName} 已补齐「${target.detail}」，补件次数保留记录（${workflow.supplementCount ?? 1} 次）供复盘统计。`
      );
      return json({
        ok: true,
        message: `已完成补件「${target.detail}」，历史补件次数继续计入复盘统计。`,
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    if (action === 'seal_009_ship') {
      const requestKind = body.requestKind === 'borrow' ? 'borrow' : 'seal';
      const docName = typeof body.docName === 'string' ? body.docName.trim() : '';
      const copies = typeof body.copies === 'number' ? body.copies : Number(body.copies);
      const contractCode = typeof body.contractCode === 'string' ? body.contractCode.trim() : '';
      const defendantName = typeof body.defendantName === 'string' ? body.defendantName.trim() : '';
      const shippedDate = typeof body.shippedDate === 'string' ? body.shippedDate.trim() : '';

      if (requestKind === 'seal') {
        if (!docName || !Number.isFinite(copies) || copies < 1) {
          return badRequest('009 用印申请必须写明「文件名称」与「盖章份数（≥1）」。');
        }
      } else {
        if (!contractCode && !defendantName) {
          return badRequest('009 原件借阅必须写明「合同编号」或「被告名称」。');
        }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(shippedDate)) {
        return badRequest('请填写有效的用印完成寄出日（YYYY-MM-DD），60 天立案 SLA 严格自寄出日起算。');
      }

      const slaEval = evaluateLitigationSla({
        key: 'seal_to_filing_60d',
        startDate: shippedDate,
        referenceDate: todayIso,
      });
      const existingEvals = (workflow.slaEvaluations ?? []).filter(
        (ev) => ev.key !== 'seal_to_filing_60d'
      );
      workflow.slaEvaluations = [slaEval, ...existingEvals];
      workflow.slaState =
        slaEval.tier === 'overdue_escalate'
          ? 'overdue'
          : slaEval.tier === 'escalate_7d' || slaEval.tier === 'warn_15d'
          ? 'warning'
          : 'normal';
      workflow.slaRemainingText =
        slaEval.remainingDays <= 0
          ? `60天立案SLA已超期 ${Math.abs(slaEval.remainingDays)} 天（自寄出日 ${shippedDate} 起算）`
          : `用印寄出起算已 ${slaEval.elapsedDays} 天 · 距60天立案剩 ${slaEval.remainingDays} 天`;

      const step009 = workflow.steps.find(
        (s) => s.stageTag?.startsWith('009') || s.title.includes('用印')
      );
      const reqSummary =
        requestKind === 'seal'
          ? `用印：${docName}（${copies} 份）`
          : `借阅原件：${[contractCode, defendantName].filter(Boolean).join(' / ')}`;
      if (step009) {
        step009.outputSummary = `${reqSummary} · 寄出日 ${shippedDate}（60天 SLA 起点，不含排队时间；已过 ${slaEval.elapsedDays} 天，剩 ${slaEval.remainingDays} 天）。`;
      }
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(
        `${nowStr} · [009 用印寄出计时] ${reqSummary}，寄出日 ${shippedDate} 正式起算 60 天立案 SLA（已 ${slaEval.elapsedDays} 天，剩 ${slaEval.remainingDays} 天）。`
      );
      appendChatMessage(workflow.id, {
        id: `a-009-${Date.now()}`,
        role: 'agent',
        ownerRole: getCurrentRole(),
        timestamp: nowStr,
        content: `【009 用印/借阅确认】${reqSummary}。\n60 天立案 SLA 已按用印完成寄出日（${shippedDate}）正式起算，不含申请到盖章的排队时间：已过 ${slaEval.elapsedDays} 天，剩余 ${slaEval.remainingDays} 天。`,
      });
      return json({
        ok: true,
        slaEval,
        message: `已登记寄出日 ${shippedDate} 并启动 60 天立案 SLA（剩余 ${slaEval.remainingDays} 天）。`,
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    if (action === 'filing_010_check') {
      const submittedDocs = Array.isArray(body.submittedDocs)
        ? body.submittedDocs.filter((x): x is string => typeof x === 'string')
        : [];
      const filingClaimAmount = Number(body.filingClaimAmount);
      const contractSettlementAmount = Number(body.contractSettlementAmount);
      if (!Number.isFinite(filingClaimAmount) || !Number.isFinite(contractSettlementAmount)) {
        return badRequest('请输入有效的起诉金额与合同/无减免结算单金额。');
      }
      const gateResult = evaluateFilingGates010({
        submittedDocs,
        filingClaimAmount,
        contractSettlementAmount,
      });
      const step010 = workflow.steps.find(
        (s) => s.stageTag?.startsWith('010') || s.title.includes('发起立案申请')
      );
      workflow.updatedAt = `今天 ${nowStr}`;
      if (!gateResult.passed) {
        const reasons: string[] = [];
        if (!gateResult.g03Passed) {
          reasons.push(`G03 缺必备文书：${gateResult.missingMandatoryDocs.join('、')}`);
        }
        if (!gateResult.g04Passed && gateResult.amountMismatchReason) {
          reasons.push(gateResult.amountMismatchReason);
        }
        const summary = reasons.join('；');
        workflow.anomaly = {
          active: true,
          severity: 'warning',
          title: '010 立案门禁 G03/G04 拦截',
          detail: summary,
          detectedAt: nowStr,
          suggestedAction: '请补齐 5 类必备立案文书并核对起诉金额与合同/无减免结算单一致后再提交。',
        };
        if (step010) {
          step010.outputSummary = `门禁拦截：${summary}`;
        }
        workflow.autoReminderLog.push(`${nowStr} · [010 G03/G04 拦截] ${summary}`);
        return json({
          ok: false,
          gateResult,
          message: summary,
          overview: getWorkbenchOverview(),
          detail: getWorkflowDetail(workflow.id),
        } as T);
      }

      if (workflow.anomaly?.title.includes('G03/G04')) {
        workflow.anomaly.active = false;
      }
      if (step010) {
        step010.status = 'completed';
        step010.completedAt = `今天 ${nowStr}`;
        step010.outputSummary = `G03 五项必备文书齐全，G04 金额核对一致（¥${filingClaimAmount.toLocaleString()}），已提交法院立案。`;
        const idx010 = workflow.steps.indexOf(step010);
        const step011 = idx010 >= 0 ? workflow.steps[idx010 + 1] : undefined;
        if (step011 && step011.status === 'pending') {
          step011.status = 'active';
        }
      }
      workflow.autoReminderLog.push(
        `${nowStr} · [010 门禁放行] G03 五项文书齐全、G04 金额一致（¥${filingClaimAmount.toLocaleString()}），已流转至 011 法院审核。`
      );
      appendChatMessage(workflow.id, {
        id: `a-010-${Date.now()}`,
        role: 'agent',
        ownerRole: getCurrentRole(),
        timestamp: nowStr,
        content: `【010 立案门禁通过】G03（起诉状/委托合同/授权委托书/证据目录/主体材料）与 G04（起诉金额 ¥${filingClaimAmount.toLocaleString()} 与无减免结算单一致）校验均通过，已提交法院立案审核。`,
      });
      return json({
        ok: true,
        gateResult,
        message: 'G03/G04 立案门禁全部通过，已流转至 011 法院审核。',
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    if (action === 'court_review_011') {
      const outcome = body.outcome as CourtReviewOutcome;
      if (
        outcome !== 'accepted_pending_notice' &&
        outcome !== 'accepted' &&
        outcome !== 'rejected_material' &&
        outcome !== 'rejected_jurisdiction'
      ) {
        return badRequest('不支持的 011 法院审核结果。');
      }
      const screenshotName =
        typeof body.screenshotName === 'string' && body.screenshotName.trim()
          ? body.screenshotName.trim()
          : undefined;
      const newCourtName =
        typeof body.newCourtName === 'string' && body.newCourtName.trim()
          ? body.newCourtName.trim()
          : undefined;

      const reviewResult = evaluateCourtReview011({
        outcome,
        track: workflow.litigationTrack ?? 'legal',
      });
      const step011 = workflow.steps.find(
        (s) => s.stageTag?.startsWith('011') || s.title.includes('审核案件申请')
      );

      if (screenshotName) {
        const archived = {
          name: screenshotName,
          sizeLabel: '246 KB',
          stepTitle: step011?.title || '011 法院立案审查',
          uploadedAt: nowStr,
        };
        workflow.uploadedFiles = [...(workflow.uploadedFiles ?? []), archived];
        if (step011) {
          step011.attachments = [...(step011.attachments ?? []), archived];
        }
      }

      if (outcome === 'accepted_pending_notice') {
        if (step011) {
          step011.status = 'active';
          step011.outputSummary = `${reviewResult.caseStatusLabel}${screenshotName ? `（截图：${screenshotName}）` : ''} · 约 10 天后后补正式受理通知书（不另设节点）。`;
        }
        workflow.slaRemainingText = '已建案待受理 · 待后补受理通知书';
      } else if (outcome === 'accepted') {
        if (step011) {
          step011.status = 'completed';
          step011.completedAt = `今天 ${nowStr}`;
          step011.outputSummary = reviewResult.summary;
          const idx011 = workflow.steps.indexOf(step011);
          const nextStep = idx011 >= 0 ? workflow.steps[idx011 + 1] : undefined;
          if (nextStep && nextStep.status === 'pending') {
            nextStep.status = 'active';
          }
        }
        workflow.slaRemainingText = `法院已受理 · 推进至 ${reviewResult.nextNodeCode}`;
      } else if (outcome === 'rejected_material') {
        const step008 = workflow.steps.find(
          (s) => s.stageTag?.startsWith('008') || s.title.includes('补充对应资料')
        );
        if (step011) {
          step011.status = 'rolled_back';
          step011.outputSummary = reviewResult.summary;
        }
        if (step008) {
          step008.status = 'active';
        }
        workflow.stage = 'pending_action';
        workflow.slaRemainingText = '资料不符退回 · 原案重提（延续案号）';
      } else {
        if (step011) {
          step011.status = 'blocked';
          step011.outputSummary = `${reviewResult.summary}${newCourtName ? `（新管辖法院：${newCourtName}）` : ''}`;
        }
        workflow.stage = 'blocked';
        workflow.slaState = 'overdue';
        workflow.slaRemainingText = '管辖不符 · 原案关闭需新建案';
        workflow.anomaly = {
          active: true,
          severity: 'critical',
          title: '011 法院退回：不在管辖内（095）· 原案关闭',
          detail: `${reviewResult.summary}${newCourtName ? ` 请按新管辖法院「${newCourtName}」新建案件重走。` : ''}`,
          detectedAt: nowStr,
          suggestedAction: '关闭原案，按新管辖法院新建案件重新走立案流程。',
        };
      }

      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(
        `${nowStr} · [011 法院审核·${reviewResult.caseStatusLabel}] ${reviewResult.summary}`
      );
      appendChatMessage(workflow.id, {
        id: `a-011-${Date.now()}`,
        role: 'agent',
        ownerRole: getCurrentRole(),
        timestamp: nowStr,
        content: `【011 法院审核 · ${reviewResult.caseStatusLabel}】${reviewResult.summary}`,
      });
      return json({
        ok: true,
        reviewResult,
        message: reviewResult.summary,
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    if (action === 'subpoena_013_upload') {
      const attachmentName =
        typeof body.attachmentName === 'string' ? body.attachmentName.trim() : '';
      if (!attachmentName) {
        return badRequest('请上传或选择传票附件（013 仅以附件留存，系统不手填开庭时间）。');
      }
      const sizeLabel =
        typeof body.sizeLabel === 'string' && body.sizeLabel.trim()
          ? body.sizeLabel.trim()
          : '312 KB';
      const step013 = workflow.steps.find(
        (s) => s.stageTag?.startsWith('013') || s.title.includes('传票')
      );
      const archived = {
        name: attachmentName,
        sizeLabel,
        stepTitle: step013?.title || '013 接收传票（附件留存）',
        uploadedAt: nowStr,
      };
      workflow.uploadedFiles = [...(workflow.uploadedFiles ?? []), archived];
      if (step013) {
        step013.attachments = [...(step013.attachments ?? []), archived];
        step013.status = 'completed';
        step013.completedAt = `今天 ${nowStr}`;
        step013.outputSummary = `已归档传票附件「${attachmentName}」（按 013 规则不手填开庭时间，由律师或跟进人查阅）。`;
      }
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.autoReminderLog.push(
        `${nowStr} · [013 传票附件] ${actorName} 上传传票附件「${attachmentName}」（仅附件留存，不手填开庭时间）。`
      );
      appendChatMessage(workflow.id, {
        id: `a-013-${Date.now()}`,
        role: 'agent',
        ownerRole: getCurrentRole(),
        timestamp: nowStr,
        content: `【013 传票附件已留存】已归档「${attachmentName}」。按 013 已定规则，系统不手填开庭时间，律师与跟进人可直接查阅传票原件。`,
      });
      return json({
        ok: true,
        message: `传票附件「${attachmentName}」已留存（不手填开庭时间）。`,
        overview: getWorkbenchOverview(),
        detail: getWorkflowDetail(workflow.id),
      } as T);
    }

    return badRequest(`不支持的诉讼规则动作: ${action}`);
  }

  return badRequest(`API 接口不存在: ${method} ${path}`);
}
