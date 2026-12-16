import type {
  EngineState,
  EngineTransitionAction,
  LitigationEntry,
  LitigationTrack,
  LitigationTriageResult,
  PostJudgmentChainEvaluation,
  PostJudgmentDocType,
  StepSimulationMeta,
  SupervisionCardMessage,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow.ts';

export const LITIGATION_TRIAGE_THRESHOLD_YUAN = 6000;
export const AUTO_TRIGGER_CONTRACT_DAYS = 910;

export interface LitigationTriageInput {
  entry: LitigationEntry;
  track?: LitigationTrack;
  /** 同一案件下所有合并合同的「减免后系统欠款」（元），不看单个合同金额。 */
  contractArrears?: number[];
  /** 若未传分合同数组，则直接传案件减免后系统欠款合计（元）。 */
  deductedArrearsAmount?: number;
}

/**
 * 阶段二 6000 分诊与入口二（910 自然日到期）分流规则（已定口径）：
 * - 取数口径：同一案件下所有合同「减免后系统欠款」合计；
 * - 入口一（001 主动发起）+ 法务诉讼：>=6000 直连 003；<6000 拦截转总部法务加签；
 * - 入口一（001 主动发起）+ 门店诉讼：不看 6000 门槛，过 002 店长审批后进 026 门店快轨；
 * - 入口二（279 两年半 910 天到期）：>=6000 跳过 001/002/加签直连 003；<6000 转门店自诉并接 002 店长审批（不走法务加签）。
 */
export function evaluateLitigationTriage(
  input: LitigationTriageInput
): LitigationTriageResult {
  const totalArrears = Array.isArray(input.contractArrears)
    ? input.contractArrears.reduce((sum, amt) => sum + Math.max(0, amt), 0)
    : Math.max(0, input.deductedArrearsAmount ?? 0);

  if (input.entry === 'entry_2_auto_910d') {
    if (totalArrears >= LITIGATION_TRIAGE_THRESHOLD_YUAN) {
      return {
        entry: input.entry,
        track: 'legal',
        thresholdYuan: LITIGATION_TRIAGE_THRESHOLD_YUAN,
        deductedArrearsAmount: totalArrears,
        outcome: 'direct_assign',
        requiresLegalAddSign: false,
        needsStoreManagerApproval: false,
        reason: `入口二（910 自然日到期）减免后欠款合计 ¥${totalArrears.toLocaleString()} ≥ ¥6,000，跳过 001/002/法务加签直连 003 自动分配律所。`,
      };
    }
    return {
      entry: input.entry,
      track: 'store',
      thresholdYuan: LITIGATION_TRIAGE_THRESHOLD_YUAN,
      deductedArrearsAmount: totalArrears,
      outcome: 'auto_store_approve',
      requiresLegalAddSign: false,
      needsStoreManagerApproval: true,
      reason: `入口二（910 自然日到期）减免后欠款合计 ¥${totalArrears.toLocaleString()} < ¥6,000，发起门店自诉并转 002 门店店长审批（不走法务加签）。`,
    };
  }

  const effectiveTrack: LitigationTrack = input.track ?? 'legal';
  if (effectiveTrack === 'store') {
    return {
      entry: input.entry,
      track: 'store',
      thresholdYuan: LITIGATION_TRIAGE_THRESHOLD_YUAN,
      deductedArrearsAmount: totalArrears,
      outcome: 'store_track',
      requiresLegalAddSign: false,
      needsStoreManagerApproval: true,
      reason: '入口一【门店自诉】不看 6000 分诊门槛，经 002 门店店长审批通过后直接进入 026 门店快轨。',
    };
  }

  if (totalArrears >= LITIGATION_TRIAGE_THRESHOLD_YUAN) {
    return {
      entry: input.entry,
      track: 'legal',
      thresholdYuan: LITIGATION_TRIAGE_THRESHOLD_YUAN,
      deductedArrearsAmount: totalArrears,
      outcome: 'direct_assign',
      requiresLegalAddSign: false,
      needsStoreManagerApproval: true,
      reason: `入口一【法务诉讼】减免后欠款合计 ¥${totalArrears.toLocaleString()} ≥ ¥6,000，002 店长审批通过后直连 003 自动分配律所。`,
    };
  }

  return {
    entry: input.entry,
    track: 'legal',
    thresholdYuan: LITIGATION_TRIAGE_THRESHOLD_YUAN,
    deductedArrearsAmount: totalArrears,
    outcome: 'legal_add_sign',
    requiresLegalAddSign: true,
    needsStoreManagerApproval: true,
    reason: `入口一【法务诉讼】减免后欠款合计 ¥${totalArrears.toLocaleString()} < ¥6,000，系统拦截并转总部法务专员加签评估。`,
  };
}

export interface PostJudgmentChainInput {
  docType: PostJudgmentDocType;
  /** 判决书/调解书载明日期（非系统阶段更新时间）。 */
  docDate: string;
  /** 调解书约定的还款日。 */
  repaymentDueDate?: string;
  paidBeforeDeadline?: boolean;
  systemArrears?: number;
}

/** 阶段六 判决后双时间链（判决 20 天执行 vs 调解书约定还款日 + 3 天缓冲，已还款/归零即截断）。 */
export function evaluatePostJudgmentChain(
  input: PostJudgmentChainInput
): PostJudgmentChainEvaluation {
  const truncatedByZero = typeof input.systemArrears === 'number' && input.systemArrears <= 0;
  if (input.paidBeforeDeadline || truncatedByZero) {
    const truncatedReason = input.paidBeforeDeadline
      ? '倒计时到期前客户已还款，时间线直接截断不触发强执提醒'
      : '案件系统欠款已归零/结案，时间线直接截断不触发强执提醒';
    return {
      docType: input.docType,
      startDate: input.docDate,
      executionThresholdDays: input.docType === 'judgment' ? 20 : 0,
      bufferDays: input.docType === 'mediation' ? 3 : 0,
      shouldTriggerExecutionReminder: false,
      truncatedReason,
      summary: truncatedReason,
    };
  }

  if (input.docType === 'mediation') {
    const startDate = input.repaymentDueDate || input.docDate;
    return {
      docType: 'mediation',
      startDate,
      executionThresholdDays: 0,
      bufferDays: 3,
      shouldTriggerExecutionReminder: true,
      summary: `调解书不走 20 天链路：以约定还款日 ${startDate} 另立倒计时，到期未还再给 3 天缓冲后提醒发起 021 强制执行。`,
    };
  }

  return {
    docType: 'judgment',
    startDate: input.docDate,
    executionThresholdDays: 20,
    bufferDays: 0,
    shouldTriggerExecutionReminder: true,
    summary: `判决书以载明日期 ${input.docDate} 起算，经送达与 15 日上诉期后按 20 天提醒发起 021 强制执行（不等口头分期）。`,
  };
}

export interface EngineTransitionInput {
  action: EngineTransitionAction;
  stepId?: string;
  targetStepId?: string;
  reason?: string;
  signPersonName?: string;
  actorName: string;
  nowStr: string;
}

export interface EngineTransitionOutput {
  ok: boolean;
  message: string;
  error?: string;
  notifiedTarget?: string;
  card?: SupervisionCardMessage;
}

const ACTIVE_STEP_STATUSES = new Set<WorkflowStep['status']>([
  'active',
  'blocked',
  'awaiting_approval',
  'paused',
  'stalled',
  'rolled_back',
]);

export function findCurrentEngineSteps(workflow: WorkflowItem): WorkflowStep[] {
  return workflow.steps.filter((s) => ACTIVE_STEP_STATUSES.has(s.status));
}

export function deriveEngineState(workflow: WorkflowItem): EngineState {
  if (workflow.steps.every((s) => s.status === 'completed')) {
    return 'completed';
  }
  if (workflow.steps.some((s) => s.status === 'blocked')) {
    return 'blocked';
  }
  if (workflow.steps.some((s) => s.status === 'paused')) {
    return 'paused';
  }
  if (
    workflow.steps.some((s) => s.status === 'stalled') ||
    (workflow.avgExpectedStageHours > 0 &&
      workflow.currentStageDwellHours >= workflow.avgExpectedStageHours * 1.4)
  ) {
    return 'stalled';
  }
  return 'running';
}

function isMyControllableStep(step: WorkflowStep): boolean {
  return step.isMyStep || step.nodeType === 'AI' || step.nodeType === 'AI_HUMAN';
}

function syncWorkflowStageFromSteps(workflow: WorkflowItem): void {
  const activeSteps = findCurrentEngineSteps(workflow);
  if (activeSteps.length === 0) {
    if (workflow.steps.every((s) => s.status === 'completed')) {
      workflow.stage = 'completed';
      workflow.engineState = 'completed';
      workflow.slaRemainingText = '全流程已归档';
      workflow.slaState = 'normal';
      workflow.currentStageDwellHours = 0;
    }
    return;
  }

  if (activeSteps.some((s) => s.status === 'blocked')) {
    workflow.stage = 'blocked';
    workflow.engineState = 'blocked';
    return;
  }

  if (activeSteps.some((s) => s.status === 'paused')) {
    workflow.stage = activeSteps.some((s) => s.isMyStep) ? 'pending_action' : 'awaiting_approval';
    workflow.engineState = 'paused';
    return;
  }

  if (activeSteps.some((s) => s.status === 'stalled')) {
    workflow.stage = activeSteps.some((s) => s.isMyStep) ? 'pending_action' : 'awaiting_approval';
    workflow.engineState = 'stalled';
    return;
  }

  if (activeSteps.some((s) => s.status === 'rolled_back' || s.status === 'active')) {
    workflow.stage = 'pending_action';
    workflow.engineState = deriveEngineState(workflow);
    return;
  }

  if (activeSteps.some((s) => s.status === 'awaiting_approval')) {
    workflow.stage = 'awaiting_approval';
    workflow.engineState = deriveEngineState(workflow);
    return;
  }

  workflow.stage = 'pending_action';
  workflow.engineState = deriveEngineState(workflow);
}

export function executeEngineTransition(
  workflow: WorkflowItem,
  input: EngineTransitionInput
): EngineTransitionOutput {
  const { action, stepId, targetStepId, reason, signPersonName, actorName, nowStr } = input;
  const activeSteps = findCurrentEngineSteps(workflow);
  const allPending =
    workflow.steps.length > 0 && workflow.steps.every((s) => s.status === 'pending');
  const currentStep =
    (stepId ? workflow.steps.find((s) => s.id === stepId) : undefined) ||
    activeSteps[0] ||
    (allPending ? workflow.steps[0] : workflow.steps[workflow.steps.length - 1]);

  if (!currentStep) {
    return { ok: false, message: '未找到可执行流程节点', error: '未找到可执行流程节点' };
  }

  if (action === 'reject') {
    const rejectNote = reason?.trim() || '材料或审批条件尚不符合要求，审批不通过';

    if (currentStep.onRejectBehavior === 'void_application') {
      for (const s of workflow.steps) {
        if (s.index > currentStep.index) {
          s.status = 'pending';
          s.completedAt = undefined;
          s.pauseReason = undefined;
        }
      }
      currentStep.status = 'rolled_back';
      currentStep.completedAt = undefined;
      currentStep.pauseReason = `本次申请作废（不通过）：${rejectNote}`;
      workflow.voidedApplication = {
        reason: rejectNote,
        by: actorName,
        at: nowStr,
        canReinitiate: true,
      };
      workflow.stage = 'blocked';
      workflow.engineState = 'paused';
      workflow.slaState = 'warning';
      workflow.slaRemainingText = '本次申请作废 · 可重新发起';
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.anomaly = {
        active: true,
        severity: 'warning',
        title: `第 ${currentStep.index} 站「${currentStep.title}」不通过 · 本次申请已作废`,
        detail: `${rejectNote}。按流程口径已退回发起诉讼申请之前的状态，合同可再次发起新申请，不转回自行催收、不自动改道门店快轨。`,
        detectedAt: nowStr,
        suggestedAction: '业务经理如需继续追偿，请在手机擎天合同页重新发起新申请（不限制重发次数）。',
      };
      workflow.instanceSummary = `审批人 ${actorName} 在第 ${currentStep.index} 站「${currentStep.title}」作出不通过决定（${rejectNote}），本次申请作废并退回发起前状态（可再次发起，不转回催收，不自动改道门店快轨）。`;
      workflow.autoReminderLog.push(
        `${nowStr} · [申请作废] ${actorName} 在第 ${currentStep.index} 站「${currentStep.title}」不通过（${rejectNote}），本次申请作废并退回发起前状态。`
      );

      const card: SupervisionCardMessage = {
        id: `g-void-${Date.now()}`,
        channel: 'wechat',
        groupName: '擎天诉讼发起告知群',
        workflowId: workflow.id,
        workflowCode: workflow.code,
        workflowTitle: workflow.title,
        senderAgentName: `${workflow.superAgent.name} · 审批中心`,
        cardType: 'anomaly_alert',
        headline: `本次申请作废 · 「${currentStep.title}」审批不通过`,
        summary: `不通过原因：${rejectNote}。已退回发起前状态，合同未被锁死可再次新发起（不转回自行催收）。`,
        currentStepTitle: currentStep.title,
        assigneeMention: '@业务经理',
        slaText: '申请已作废',
        severity: 'warning',
        h5ActionLabel: '查看作废说明',
        timestamp: nowStr,
        webhookStatusText: '申请作废告知已同步',
      };

      return {
        ok: true,
        message: `第 ${currentStep.index} 站「${currentStep.title}」审批不通过：本次申请已作废并退回发起前状态（可再次新发起，不转回自行催收）。`,
        notifiedTarget: '原申请人',
        card,
      };
    }

    currentStep.status = 'blocked';
    currentStep.pauseReason = `审批不通过：${rejectNote}`;
    workflow.stage = 'blocked';
    workflow.engineState = 'blocked';
    workflow.slaState = 'overdue';
    workflow.slaRemainingText = '审批不通过 · 已阻塞';
    workflow.updatedAt = `今天 ${nowStr}`;
    workflow.anomaly = {
      active: true,
      severity: 'critical',
      title: `第 ${currentStep.index} 站「${currentStep.title}」审批不通过`,
      detail: rejectNote,
      detectedAt: nowStr,
      suggestedAction: '请执行人根据不通过说明整改补齐材料，或联系负责人执行回退重审。',
    };
    workflow.instanceSummary = `审批人 ${actorName} 在第 ${currentStep.index} 站「${currentStep.title}」作出「不通过」决定（原因：${rejectNote}），当前节点已进入阻塞态。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [审批决策] ${actorName} 审批不通过第 ${currentStep.index} 站「${currentStep.title}」：${rejectNote}`
    );

    const card: SupervisionCardMessage = {
      id: `g-rej-${Date.now()}`,
      channel: 'dingtalk',
      groupName: '华东交付与供应链督办群',
      workflowId: workflow.id,
      workflowCode: workflow.code,
      workflowTitle: workflow.title,
      senderAgentName: `${workflow.superAgent.name} · 审批中心`,
      cardType: 'anomaly_alert',
      headline: `审批不通过 · 第 ${currentStep.index} 站「${currentStep.title}」已阻塞`,
      summary: `审批说明：${rejectNote}。请相关执行人核实整改或重新发起提报。`,
      currentStepTitle: currentStep.title,
      assigneeMention: `@${currentStep.assigneeName}`,
      slaText: '审批不通过',
      severity: 'critical',
      h5ActionLabel: '查看阻塞原因并整改',
      timestamp: nowStr,
      webhookStatusText: '审批不通过告警卡片已派发',
    };

    return {
      ok: true,
      message: `已将第 ${currentStep.index} 站「${currentStep.title}」标记为审批不通过（阻塞）。`,
      notifiedTarget: currentStep.assigneeName,
      card,
    };
  }

  if (action === 'pre_sign' || action === 'post_sign') {
    const signer = signPersonName?.trim() || (action === 'pre_sign' ? '王法务复核' : '顾明远');
    const signReason =
      reason?.trim() ||
      (action === 'pre_sign'
        ? `在「${currentStep.title}」审批前增加「${signer}」前置加签会审`
        : `在「${currentStep.title}」后增加「${signer}」后置加签复核`);

    const insertIdx = workflow.steps.findIndex((s) => s.id === currentStep.id);
    if (insertIdx === -1) {
      return { ok: false, message: '未找到目标审批节点', error: '未找到目标审批节点' };
    }

    const newStep: WorkflowStep = {
      id: `${workflow.id}-${action}-${Date.now()}`,
      index: currentStep.index,
      stageTag: action === 'pre_sign' ? '前加签' : '后加签',
      title: `${signer} · ${action === 'pre_sign' ? '前加签审批' : '后加签复核'}`,
      nodeType: 'HUMAN',
      assigneeName: signer,
      assigneeRole: action === 'pre_sign' ? '前加签审批人' : '后加签复核人',
      isMyStep: false,
      status: action === 'pre_sign' ? 'awaiting_approval' : 'pending',
      durationLabel: '加签节点 · 待处理',
      expectedHours: 8,
      routeKind: 'serial',
      rollbackToStepId:
        action === 'pre_sign' ? currentStep.rollbackToStepId : currentStep.id,
      rollbackLabel: `加签退回重核`,
      humanTask: signReason,
      isAddedSign: action === 'pre_sign' ? 'pre' : 'post',
    };

    if (action === 'pre_sign') {
      currentStep.status = 'pending';
      workflow.steps.splice(insertIdx, 0, newStep);
    } else {
      workflow.steps.splice(insertIdx + 1, 0, newStep);
    }

    workflow.steps.forEach((s, i) => {
      s.index = i + 1;
    });

    workflow.updatedAt = `今天 ${nowStr}`;
    workflow.slaRemainingText =
      action === 'pre_sign' ? `前加签待「${signer}」审批` : `已配置后加签「${signer}」`;
    workflow.instanceSummary =
      action === 'pre_sign'
        ? `已在第 ${insertIdx + 2} 站「${currentStep.title}」之前插入前加签站（${signer}），当前优先等待 ${signer} 审批后回归原节点。`
        : `已在第 ${currentStep.index} 站「${currentStep.title}」之后插入后加签复核站（${signer}），本节点通过后将自动流转至 ${signer}。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [审批加签] ${actorName} 在「${currentStep.title}」${
        action === 'pre_sign' ? '前' : '后'
      }加签 ${signer}：${signReason}`
    );
    syncWorkflowStageFromSteps(workflow);

    const card: SupervisionCardMessage | undefined =
      action === 'pre_sign'
        ? {
            id: `g-sign-${Date.now()}`,
            channel: 'wechat',
            groupName: '产研财务协同审批群',
            workflowId: workflow.id,
            workflowCode: workflow.code,
            workflowTitle: workflow.title,
            senderAgentName: `${workflow.superAgent.name} · 审批加签`,
            cardType: 'approval_reminder',
            headline: `前加签审批邀请 · 请 @${signer} 先行审核`,
            summary: `因「${signReason}」，已在「${currentStep.title}」前发起前加签，请点击卡片完成前置审批。`,
            currentStepTitle: newStep.title,
            assigneeMention: `@${signer}`,
            slaText: '前加签待处理',
            severity: 'normal',
            h5ActionLabel: '在微信群推进卡完成加签',
            timestamp: nowStr,
            webhookStatusText: '前加签通知卡片已派发',
          }
        : undefined;

    return {
      ok: true,
      message:
        action === 'pre_sign'
          ? `已在「${currentStep.title}」前成功加签「${signer}」，流程已先行流转至前加签节点。`
          : `已在「${currentStep.title}」后成功追加后加签节点「${signer}」。`,
      notifiedTarget: signer,
      card,
    };
  }

  if (action === 'pause') {
    if (currentStep.status === 'completed' || currentStep.status === 'pending') {
      return {
        ok: false,
        message: '仅运行中或待审批节点支持暂停挂起。',
        error: '仅运行中或待审批节点支持暂停挂起。',
      };
    }
    const pauseNote = reason?.trim() || '等待外部补充材料，由流程引擎临时挂起';
    currentStep.status = 'paused';
    currentStep.pauseReason = pauseNote;
    workflow.engineState = 'paused';
    workflow.slaRemainingText = '引擎已暂停 · 等待恢复';
    workflow.updatedAt = `今天 ${nowStr}`;
    workflow.instanceSummary = `第 ${currentStep.index} 站「${currentStep.title}」已触发流程暂停（原因：${pauseNote}）。列车当前在该站挂起，恢复运行后将继续流转。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [流程引擎] ${actorName} 暂停第 ${currentStep.index} 站「${currentStep.title}」：${pauseNote}`
    );
    syncWorkflowStageFromSteps(workflow);
    return {
      ok: true,
      message: `已暂停第 ${currentStep.index} 站「${currentStep.title}」，轨道已切换为挂起态。`,
    };
  }

  if (action === 'resume') {
    const pausedStep =
      (stepId ? workflow.steps.find((s) => s.id === stepId) : undefined) ||
      workflow.steps.find(
        (s) =>
          s.status === 'paused' ||
          s.status === 'stalled' ||
          s.status === 'blocked' ||
          s.status === 'awaiting_approval'
      );
    if (!pausedStep) {
      return {
        ok: false,
        message: '当前没有处于暂停、停滞、阻塞或待审批状态的节点。',
        error: '当前没有处于暂停、停滞、阻塞或待审批状态的节点。',
      };
    }
    const prevStatus = pausedStep.status;
    pausedStep.pauseReason = undefined;
    if (prevStatus === 'blocked') {
      if (workflow.anomaly?.active) {
        workflow.anomaly.active = false;
      }
      pausedStep.status = 'active';
    } else if (prevStatus === 'awaiting_approval') {
      pausedStep.status = 'active';
    } else {
      pausedStep.status = isMyControllableStep(pausedStep) ? 'active' : 'awaiting_approval';
    }
    workflow.slaState = 'normal';
    workflow.slaRemainingText =
      pausedStep.status === 'awaiting_approval'
        ? '恢复流转 · 待审批'
        : prevStatus === 'blocked'
        ? '已解除阻塞 · 进行中'
        : prevStatus === 'awaiting_approval'
        ? '已签收办理 · 进行中'
        : '恢复运行 · 推进中';
    workflow.updatedAt = `今天 ${nowStr}`;
    workflow.instanceSummary =
      prevStatus === 'blocked'
        ? `第 ${pausedStep.index} 站「${pausedStep.title}」已解除异常阻塞并切换为进行中，轨道重新恢复流转。`
        : prevStatus === 'awaiting_approval'
        ? `第 ${pausedStep.index} 站「${pausedStep.title}」已由待审批签收进入进行中状态，正在加紧处理。`
        : `第 ${pausedStep.index} 站「${pausedStep.title}」已由流程引擎恢复运行，轨道重新通车并继续实时追踪 SLA。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [流程引擎] ${actorName} 将第 ${pausedStep.index} 站「${pausedStep.title}」${
        prevStatus === 'blocked'
          ? '从阻塞解除并转为进行中'
          : prevStatus === 'awaiting_approval'
          ? '从待审批转为进行中'
          : '恢复继续运行'
      }。`
    );
    syncWorkflowStageFromSteps(workflow);
    return {
      ok: true,
      message:
        prevStatus === 'blocked'
          ? `已解除第 ${pausedStep.index} 站「${pausedStep.title}」阻塞并转为进行中。`
          : prevStatus === 'awaiting_approval'
          ? `第 ${pausedStep.index} 站「${pausedStep.title}」已转为进行中。`
          : `已恢复第 ${pausedStep.index} 站「${pausedStep.title}」运行。`,
    };
  }

  if (action === 'rollback') {
    const fallbackUpstream =
      workflow.steps
        .slice(0, Math.max(0, workflow.steps.indexOf(currentStep)))
        .reverse()
        .find((s) => s.status === 'completed') || workflow.steps[0];
    const resolvedTargetId =
      targetStepId || currentStep.rollbackToStepId || fallbackUpstream?.id;
    const targetStep = workflow.steps.find((s) => s.id === resolvedTargetId);

    if (!targetStep || targetStep.index >= currentStep.index) {
      return {
        ok: false,
        message: '未找到有效的上游回退站点。',
        error: '未找到有效的上游回退站点。',
      };
    }

    const rollbackReason =
      reason?.trim() || currentStep.rollbackLabel || '材料/参数需复核补正，触发引擎回退';

    for (const s of workflow.steps) {
      if (s.index > targetStep.index) {
        s.status = 'pending';
        s.completedAt = undefined;
        s.pauseReason = undefined;
      }
    }
    targetStep.status = 'rolled_back';
    targetStep.completedAt = undefined;
    targetStep.pauseReason = `回退原因：${rollbackReason}`;
    if (workflow.anomaly?.active) {
      workflow.anomaly.active = false;
    }

    workflow.currentStageDwellHours = 0.5;
    workflow.slaState = 'warning';
    workflow.slaRemainingText = `回退重审 · 第 ${targetStep.index} 站`;
    workflow.updatedAt = `今天 ${nowStr}`;
    workflow.instanceSummary = `流程引擎已将实例从第 ${currentStep.index} 站「${currentStep.title}」回退至第 ${targetStep.index} 站「${targetStep.title}」（原因：${rollbackReason}），请 ${targetStep.assigneeName} 复核补正后重新推进。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [流程引擎] 从第 ${currentStep.index} 站回退至第 ${targetStep.index} 站「${targetStep.title}」：${rollbackReason}`
    );
    syncWorkflowStageFromSteps(workflow);

    const card: SupervisionCardMessage = {
      id: `g-rb-${Date.now()}`,
      channel: 'dingtalk',
      groupName: '华东交付与供应链督办群',
      workflowId: workflow.id,
      workflowCode: workflow.code,
      workflowTitle: workflow.title,
      senderAgentName: `${workflow.superAgent.name} · 流程引擎`,
      cardType: 'anomaly_alert',
      headline: `流程回退通知 · 已退回第 ${targetStep.index} 站「${targetStep.title}」`,
      summary: `回退说明：${rollbackReason}。请 @${targetStep.assigneeName} 在微信群推进卡片补充核验后重新发起流转。`,
      currentStepTitle: targetStep.title,
      assigneeMention: `@${targetStep.assigneeName}`,
      slaText: `回退至第 ${targetStep.index} 站`,
      severity: 'warning',
      h5ActionLabel: '在微信群推进卡补正重提',
      timestamp: nowStr,
      webhookStatusText: '流程引擎回退通知卡片已派发',
    };

    return {
      ok: true,
      message: `已沿回退轨道退回至第 ${targetStep.index} 站「${targetStep.title}」，并同步提醒 ${targetStep.assigneeName}。`,
      notifiedTarget: targetStep.assigneeName,
      card,
    };
  }

  // action === 'advance' or 'approve' (supports parallel fork, branch join, and serial steps)
  if (currentStep.status === 'completed') {
    return {
      ok: false,
      message: `第 ${currentStep.index} 站已完成。`,
      error: `第 ${currentStep.index} 站已完成。`,
    };
  }

  currentStep.status = 'completed';
  currentStep.completedAt = `今天 ${nowStr}`;
  currentStep.pauseReason = undefined;
  currentStep.outputSummary =
    reason?.trim() ||
    currentStep.outputSummary ||
    (action === 'approve' ? `${actorName} 已审批通过` : `${actorName} 已确认通过并推进`);
  workflow.voidedApplication = undefined;

  if (workflow.anomaly?.active) {
    workflow.anomaly.active = false;
  }

  // 002 审批通过后触发 6000 分诊（仅入口一法务诉讼生效，入口二直连或转门店快轨不走法务加签）
  if (currentStep.triageGate === '6000_threshold' && workflow.litigationEntry) {
    const triage = evaluateLitigationTriage({
      entry: workflow.litigationEntry,
      track: workflow.litigationTrack,
      deductedArrearsAmount: workflow.deductedArrearsAmount,
    });
    workflow.triageDecision = triage;
    const curStepIdx = workflow.steps.findIndex((s) => s.id === currentStep.id);
    const immediateNext = curStepIdx >= 0 ? workflow.steps[curStepIdx + 1] : undefined;

    if (triage.requiresLegalAddSign) {
      const hasAddSignNext =
        immediateNext?.onRejectBehavior === 'void_application' &&
        immediateNext.isAddedSign === 'pre';
      if (!hasAddSignNext && curStepIdx >= 0) {
        const addSignStep: WorkflowStep = {
          id: `${workflow.id}-triage-sign-${Date.now()}`,
          index: currentStep.index + 1,
          stageTag: '6000 分诊 · 法务加签',
          title: '法务专员加签复核',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          ownerUserId: 'emp-chen',
          assigneeRole: '总部法务专员（<6000 加签把关）',
          isMyStep: false,
          status: 'awaiting_approval',
          durationLabel: '加签把关 · 待处理',
          expectedHours: 8,
          routeKind: 'serial',
          isAddedSign: 'pre',
          onRejectBehavior: 'void_application',
          humanTask:
            '案件减免后系统欠款合计 < ¥6,000，评估是否值得投入律师费走法务诉讼；通过后进 003 自动分配律所，不通过则本次申请作废（不自动改道门店快轨）。',
        };
        workflow.steps.splice(curStepIdx + 1, 0, addSignStep);
        workflow.steps.forEach((s, idx) => {
          s.index = idx + 1;
        });
        workflow.currentStageDwellHours = 0.2;
        workflow.slaState = 'warning';
        workflow.slaRemainingText = '6000 分诊拦截 · 待法务加签';
        workflow.updatedAt = `今天 ${nowStr}`;
        workflow.instanceSummary = `第 ${currentStep.index} 站「${currentStep.title}」已通过。因${triage.reason}已自动转入第 ${addSignStep.index} 站「法务专员加签复核」。`;
        workflow.autoReminderLog.push(
          `${nowStr} · [6000 分诊拦截] ${triage.reason} 已插入总部法务加签站等待复核。`
        );
        syncWorkflowStageFromSteps(workflow);
        return {
          ok: true,
          message: `已通过「${currentStep.title}」；因案件欠款合计 < ¥6,000，已触发 6000 分诊拦截并流转至总部法务加签。`,
          notifiedTarget: addSignStep.assigneeName,
        };
      }
    } else {
      workflow.autoReminderLog.push(`${nowStr} · [6000 分诊] ${triage.reason}`);
    }
  }

  // Case 1: Current step is a parallel_branch inside a branchGroupId -> check sibling branches before merge_join
  if (currentStep.routeKind === 'parallel_branch' && currentStep.branchGroupId) {
    const siblings = workflow.steps.filter(
      (s) =>
        s.routeKind === 'parallel_branch' &&
        s.branchGroupId === currentStep.branchGroupId
    );
    const pendingSiblings = siblings.filter((s) => s.status !== 'completed');

    if (pendingSiblings.length > 0) {
      for (const sib of pendingSiblings) {
        if (sib.status === 'pending') {
          sib.status = isMyControllableStep(sib) ? 'active' : 'awaiting_approval';
        }
      }
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.slaState = 'normal';
      workflow.slaRemainingText = `并行支线推进中 (${siblings.length - pendingSiblings.length}/${siblings.length})`;
      workflow.instanceSummary = `并行支线「${currentStep.title}」已驶过完成，正在等待并行兄弟支线「${pendingSiblings[0].title}」完成后在汇合节点合并。`;
      workflow.autoReminderLog.push(
        `${nowStr} · [并行引擎] 分支「${currentStep.title}」已完成，等待「${pendingSiblings[0].title}」完成后合并。`
      );
      syncWorkflowStageFromSteps(workflow);
      return {
        ok: true,
        message: `并行支线「${currentStep.title}」已完成，等待兄弟支线「${pendingSiblings[0].title}」完成后自动合并！`,
        notifiedTarget: pendingSiblings[0].assigneeName,
      };
    }

    // All parallel branches completed -> activate merge_join node
    const joinNode = workflow.steps.find(
      (s) =>
        s.index > currentStep.index &&
        (s.routeKind === 'merge_join' || s.status === 'pending')
    );
    if (joinNode) {
      joinNode.status = isMyControllableStep(joinNode) ? 'active' : 'awaiting_approval';
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.currentStageDwellHours = 0.2;
      workflow.slaState = 'normal';
      workflow.slaRemainingText = '并行已合并 · 推进中';
      workflow.instanceSummary = `所有并行支线已全部完成并成功合并至第 ${joinNode.index} 站「${joinNode.title}」，当前由 ${joinNode.assigneeName} 接续处理。`;
      workflow.autoReminderLog.push(
        `${nowStr} · [合并引擎] 并行支线全部完成，已自动汇合进入第 ${joinNode.index} 站「${joinNode.title}」。`
      );
      syncWorkflowStageFromSteps(workflow);
      return {
        ok: true,
        message: `所有并行分支已汇合并推进至第 ${joinNode.index} 站「${joinNode.title}」！`,
        notifiedTarget: joinNode.assigneeName,
      };
    }
  }

  // Case 2: Current step is a parallel_fork -> activate all parallel_branch nodes in the fork group simultaneously
  if (currentStep.routeKind === 'parallel_fork' && currentStep.branchGroupId) {
    const forkBranches = workflow.steps.filter(
      (s) =>
        s.routeKind === 'parallel_branch' &&
        s.branchGroupId === currentStep.branchGroupId
    );
    if (forkBranches.length > 0) {
      for (const br of forkBranches) {
        br.status = isMyControllableStep(br) ? 'active' : 'awaiting_approval';
      }
      workflow.updatedAt = `今天 ${nowStr}`;
      workflow.currentStageDwellHours = 0.2;
      workflow.slaState = 'normal';
      workflow.slaRemainingText = `并行分叉运行中 (${forkBranches.length} 线)`;
      workflow.instanceSummary = `第 ${currentStep.index} 站已完成分叉，流程引擎同时启动 ${forkBranches.length} 条并行轨道（${forkBranches.map((b) => b.title).join(' + ')}）。`;
      workflow.autoReminderLog.push(
        `${nowStr} · [并行引擎] 第 ${currentStep.index} 站分叉完成，已并行触发 ${forkBranches.length} 条轨道。`
      );
      syncWorkflowStageFromSteps(workflow);
      return {
        ok: true,
        message: `已从第 ${currentStep.index} 站并行开启 ${forkBranches.length} 条支线轨道！`,
        notifiedTarget: forkBranches.map((b) => b.assigneeName).join('、'),
      };
    }
  }

  // Case 3: Standard serial advance to next index
  const curIdx = workflow.steps.findIndex((s) => s.id === currentStep.id);
  const nextStep = curIdx >= 0 && curIdx + 1 < workflow.steps.length ? workflow.steps[curIdx + 1] : null;
  if (nextStep) {
    nextStep.status = isMyControllableStep(nextStep) && nextStep.isMyStep
      ? 'active'
      : 'awaiting_approval';
    workflow.currentStageDwellHours = 0.2;
    workflow.slaState = 'normal';
    workflow.slaRemainingText =
      nextStep.status === 'awaiting_approval' ? '已流转 · 等待审批' : '推进中 · 待我确认';
    workflow.updatedAt = `今天 ${nowStr}`;
    workflow.instanceSummary = `第 ${currentStep.index} 站「${currentStep.title}」已完成，列车已驶入第 ${nextStep.index}/${workflow.steps.length} 站「${nextStep.title}」，当前等待 ${nextStep.assigneeName} 处理。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [流程引擎] 完成第 ${currentStep.index} 站，自动推进至第 ${nextStep.index} 站「${nextStep.title}」（${nextStep.assigneeName}）。`
    );
    syncWorkflowStageFromSteps(workflow);
    return {
      ok: true,
      message: `已推进至第 ${nextStep.index} 站「${nextStep.title}」，并自动提醒 ${nextStep.assigneeName}。`,
      notifiedTarget: nextStep.assigneeName,
    };
  }

  // Final station completed
  workflow.stage = 'completed';
  workflow.engineState = 'completed';
  workflow.slaRemainingText = '全流程已归档';
  workflow.slaState = 'normal';
  workflow.currentStageDwellHours = 0;
  workflow.updatedAt = `今天 ${nowStr}`;
  workflow.instanceSummary = `本流程实例全 ${workflow.steps.length} 站（含并行/合并节点与 AI 节点）已全部顺利驶过并闭环归档。`;
  workflow.autoReminderLog.push(`${nowStr} · [流程引擎] 全流程所有站点已完成并归档。`);
  return {
    ok: true,
    message: '终点站已确认完成，全流程闭环归档！',
    notifiedTarget: '归档中心',
  };
}

export interface StepSimulationResult {
  ok: boolean;
  stepIndex: number;
  totalSteps: number;
  messageContent: string;
  parkedAtHuman?: boolean;
  stepSimulation: StepSimulationMeta;
  actionSummary?: string;
  notifiedTarget?: string;
}

export function simulateWorkflowStep(
  workflow: WorkflowItem,
  mode: 'reset_zero' | 'next' | 'jump',
  targetStep: number | undefined,
  actorName: string,
  nowStr: string
): StepSimulationResult {
  const total = workflow.steps.length;
  const currentCompleted = workflow.steps.filter((s) => s.status === 'completed').length;

  let nextCount = 0;
  if (mode === 'reset_zero') {
    nextCount = 0;
  } else if (mode === 'next') {
    nextCount = currentCompleted >= total ? total : currentCompleted + 1;
  } else {
    const raw = typeof targetStep === 'number' && Number.isFinite(targetStep) ? Math.round(targetStep) : 0;
    nextCount = Math.max(0, Math.min(total, raw));
  }

  // 推演只自动推进 AI 自动站；需要人处理或审批的站点一律停靠，
  // 不让推演替人交付、替人审批。
  let gateStep: WorkflowStep | undefined;
  if (mode !== 'reset_zero') {
    for (let i = 0; i < nextCount; i += 1) {
      const step = workflow.steps[i];
      if (step.status !== 'completed' && step.nodeType !== 'AI') {
        nextCount = i;
        gateStep = step;
        break;
      }
    }
  }
  const parkedAtGate = Boolean(gateStep);

  for (let i = 0; i < total; i++) {
    const step = workflow.steps[i];
    step.pauseReason = undefined;
    if (i < nextCount) {
      step.status = 'completed';
      step.completedAt = step.completedAt || `今天 ${nowStr}`;
    } else {
      step.status = 'pending';
      step.completedAt = undefined;
    }
  }

  if (workflow.anomaly?.active) {
    workflow.anomaly.active = false;
  }

  workflow.updatedAt = `今天 ${nowStr}`;

  if (mode === 'reset_zero') {
    workflow.stage = 'pending_action';
    workflow.engineState = 'running';
    workflow.slaState = 'normal';
    workflow.currentStageDwellHours = 0;
    workflow.slaRemainingText = `第 0/${total} 步 · 待启动`;
    const firstStep = workflow.steps[0];
    workflow.instanceSummary = `当前处于第 0/${total} 步待启动态，下一站将进入「01 ${firstStep?.title || ''}」。`;
    workflow.autoReminderLog.push(
      `${nowStr} · [推演引擎] ${actorName} 将实例重置为第 0/${total} 步待发车态。`
    );
    return {
      ok: true,
      stepIndex: 0,
      totalSteps: total,
      messageContent: `已重置至第 0/${total} 步待启动形态，全线共 ${total} 步准备就绪。首站为「01 ${firstStep?.title || '起始节点'}」（${firstStep?.assigneeName || ''}），点击「单步」或「推演」即可逐站推进。`,
      stepSimulation: {
        stepIndex: 0,
        totalSteps: total,
        stepId: firstStep?.id,
        stepTitle: '待启动起点',
        phase: 'init',
      },
      actionSummary: `已定位至第 0/${total} 步起点`,
    };
  }

  if (nextCount < total) {
    const frontier = workflow.steps[nextCount];
    if (frontier) {
      if (frontier.routeKind === 'parallel_branch' && frontier.branchGroupId) {
        for (const s of workflow.steps) {
          if (
            s.status === 'pending' &&
            s.routeKind === 'parallel_branch' &&
            s.branchGroupId === frontier.branchGroupId
          ) {
            s.status = isMyControllableStep(s) ? 'active' : 'awaiting_approval';
          }
        }
      } else {
        frontier.status = isMyControllableStep(frontier) ? 'active' : 'awaiting_approval';
      }
    }
    syncWorkflowStageFromSteps(workflow);
    workflow.currentStageDwellHours = 0.2;
    workflow.slaState = 'normal';
    workflow.slaRemainingText = parkedAtGate
      ? `第 ${nextCount}/${total} 步 · 等 ${gateStep?.assigneeName} 处理`
      : `第 ${nextCount}/${total} 步 · 推进中`;

    const doneStep = nextCount > 0 ? workflow.steps[nextCount - 1] : undefined;
    const nextLabel = frontier
      ? `第 ${frontier.index} 站「${frontier.title}」（${frontier.assigneeName}）`
      : '终点归档';

    if (parkedAtGate && gateStep) {
      const parkReason = gateStep.nodeType === 'HUMAN' ? '处理' : '确认';
      workflow.instanceSummary = `推演停靠在第 ${nextCount}/${total} 步：${nextLabel} 需要 ${gateStep.assigneeName} ${parkReason}。`;
      workflow.autoReminderLog.push(
        `${nowStr} · [推演引擎] 停靠 ${nextLabel}：该站需要 ${gateStep.assigneeName} ${parkReason}，推演不代人工过站。`
      );
      return {
        ok: true,
        stepIndex: nextCount,
        totalSteps: total,
        parkedAtHuman: true,
        messageContent: `推演停靠在第 ${nextCount}/${total} 步「${gateStep.title}」：需要 ${gateStep.assigneeName} ${parkReason}，处理完才能继续。`,
        stepSimulation: {
          stepIndex: nextCount,
          totalSteps: total,
          stepId: gateStep.id,
          stepTitle: gateStep.title,
          nodeType: gateStep.nodeType,
          actorName: gateStep.assigneeName,
          phase: 'running',
        },
        actionSummary: `推演停靠 · 第 ${nextCount}/${total} 步等 ${gateStep.assigneeName}`,
        notifiedTarget: gateStep.assigneeName,
      };
    }

    const doneDetail = doneStep
      ? doneStep.outputSummary ||
        doneStep.aiOutput ||
        doneStep.humanTask ||
        doneStep.aiRoleTask ||
        `${doneStep.assigneeName} 已完成本节点处理`
      : '';

    workflow.instanceSummary = doneStep
      ? `推演至第 ${nextCount}/${total} 步：已完成「${doneStep.title}」，当前停靠 ${nextLabel}。`
      : `推演推进至 ${nextLabel}。`;
    workflow.autoReminderLog.push(
      doneStep
        ? `${nowStr} · [推演引擎] 第 ${nextCount}/${total} 步「${doneStep.title}」完成，推进至 ${nextLabel}。`
        : `${nowStr} · [推演引擎] 推进至 ${nextLabel}。`
    );

    return {
      ok: true,
      stepIndex: nextCount,
      totalSteps: total,
      messageContent: doneStep
        ? `已完成第 ${nextCount}/${total} 步「${doneStep.title}」：${doneDetail}。\n→ 下一站：${nextLabel}。`
        : `推进至 ${nextLabel}。`,
      stepSimulation: {
        stepIndex: nextCount,
        totalSteps: total,
        stepId: doneStep?.id ?? frontier?.id,
        stepTitle: doneStep?.title ?? frontier?.title ?? '',
        nodeType: doneStep?.nodeType ?? frontier?.nodeType,
        actorName: doneStep?.assigneeName ?? frontier?.assigneeName,
        phase: 'running',
      },
      actionSummary: doneStep
        ? `第 ${nextCount}/${total} 步完成 · 推进至 ${frontier?.title || '下一站'}`
        : `推进至 ${frontier?.title || '下一站'}`,
      notifiedTarget: frontier?.assigneeName,
    };
  }

  // nextCount === total
  const lastStep = workflow.steps[total - 1];
  workflow.stage = 'completed';
  workflow.engineState = 'completed';
  workflow.slaState = 'normal';
  workflow.currentStageDwellHours = 0;
  workflow.slaRemainingText = `第 ${total}/${total} 步 · 已归档`;
  workflow.instanceSummary = `本流程实例已完成全部 ${total}/${total} 步并闭环归档。`;
  workflow.autoReminderLog.push(
    `${nowStr} · [推演引擎] 第 ${total}/${total} 步「${lastStep?.title || '终点'}」完成，全流程闭环归档。`
  );

  const finalDetail =
    lastStep?.outputSummary ||
    lastStep?.aiOutput ||
    lastStep?.humanTask ||
    '终审确认完成';

  return {
    ok: true,
    stepIndex: total,
    totalSteps: total,
    messageContent: `已完成第 ${total}/${total} 步「${lastStep?.title || '终点归档'}」：${finalDetail}。\n→ 全流程 ${total} 步已全部走通并闭环归档。`,
    stepSimulation: {
      stepIndex: total,
      totalSteps: total,
      stepId: lastStep?.id,
      stepTitle: lastStep?.title || '全流程归档',
      nodeType: lastStep?.nodeType,
      actorName: lastStep?.assigneeName,
      phase: 'completed',
    },
    actionSummary: `第 ${total}/${total} 步完成 · 全流程已归档`,
    notifiedTarget: '归档中心',
  };
}

