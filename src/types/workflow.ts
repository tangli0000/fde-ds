export type KanbanStage =
  | 'pending_action'
  | 'blocked'
  | 'awaiting_approval'
  | 'completed';

export type StepStatus =
  | 'completed'
  | 'active'
  | 'blocked'
  | 'pending'
  | 'awaiting_approval'
  | 'paused'
  | 'stalled'
  | 'rolled_back';

export type NodeType = 'AI' | 'HUMAN' | 'AI_HUMAN';

export type ChannelType = 'dingtalk' | 'wechat' | 'both';

export type StepRouteKind =
  | 'serial'
  | 'parallel_fork'
  | 'parallel_branch'
  | 'merge_join';

export type EngineState =
  | 'running'
  | 'paused'
  | 'stalled'
  | 'blocked'
  | 'completed';

export type WorkbenchRole = 'manager' | 'executor' | 'approver';

export type EngineTransitionAction =
  | 'advance'
  | 'pause'
  | 'resume'
  | 'rollback'
  | 'approve'
  | 'reject'
  | 'pre_sign'
  | 'post_sign';

export type AgentActionType =
  | 'NONE'
  | 'ADVANCE_STEP'
  | 'FLAG_ANOMALY'
  | 'RESOLVE_ANOMALY'
  | 'SEND_SUPERVISION_CARD'
  | 'REMIND_NEXT_APPROVER'
  | 'PAUSE_STEP'
  | 'RESUME_STEP'
  | 'ROLLBACK_STEP';

export interface PersonProfile {
  id: string;
  name: string;
  role: string;
  department: string;
  avatarUrl: string;
}

export interface WorkflowEdge {
  id: string;
  fromStepId: string;
  toStepId: string;
  kind: 'normal' | 'parallel' | 'merge' | 'rollback';
  label?: string;
}

export interface ExternalActionMeta {
  label: string;
  url: string;
  systemName?: string;
}

export type LitigationEntry = 'entry_1_manual' | 'entry_2_auto_910d';

export type LitigationTrack = 'legal' | 'store';

export type LitigationTriageOutcome =
  | 'direct_assign'
  | 'legal_add_sign'
  | 'store_track'
  | 'auto_store_approve';

export interface LitigationTriageResult {
  entry: LitigationEntry;
  track: LitigationTrack;
  thresholdYuan: number;
  deductedArrearsAmount: number;
  outcome: LitigationTriageOutcome;
  requiresLegalAddSign: boolean;
  needsStoreManagerApproval: boolean;
  reason: string;
}

export type PostJudgmentDocType = 'judgment' | 'mediation';

export interface PostJudgmentChainEvaluation {
  docType: PostJudgmentDocType;
  startDate: string;
  executionThresholdDays: number;
  bufferDays: number;
  shouldTriggerExecutionReminder: boolean;
  truncatedReason?: string;
  summary: string;
}

export interface VoidedApplicationMeta {
  reason: string;
  by: string;
  at: string;
  canReinitiate: boolean;
}

/** 入口二（279）四类触发源：280/281 可自动触发，282/283 暂留接口。 */
export type LitigationTriggerSource =
  | '280_910d_expiry'
  | '281_collection_pool'
  | '282_major_accident'
  | '283_commercial_bill_dishonor';

/** 一单多合同明细：001 合并发起、6000 分诊加总、020 老合同优先拆分均以此为源。 */
export interface LinkedContractDebt {
  contractCode: string;
  contractName?: string;
  /** 合同签署日（YYYY-MM-DD），020 回款按老合同优先排序依据。 */
  signedDate: string;
  /** 同一合同最后一笔退场单签署日（YYYY-MM-DD），910 天与三年时效起算点。 */
  lastExitSignedDate?: string;
  salesAmount: number;
  /** 减免前金额（出自律师侧自动生成的「无减免结算单」）。 */
  preDeductionArrears: number;
  /** 减免后系统欠款（元），所有 6000 分诊与欠款判定一律取此口径。 */
  deductedArrears: number;
  jurisdiction?: string;
}

/** 007/008 缺项类型（R1 补件回路结构化建模）。 */
export type SupplementMissingType =
  | 'id_card'
  | 'contract_seal'
  | 'exit_sheet_unsigned'
  | 'damage_sheet_unsigned'
  | 'other';

export interface SupplementRequestItem {
  id: string;
  missingType: SupplementMissingType;
  /** 须写清缺哪份文件、哪一页、哪个章，不能只写「资料不全」。 */
  detail: string;
  requiredMaterial: string;
  ownerChain: string;
  resolved: boolean;
  reportedAt: string;
  resolvedAt?: string;
}

/** 010 立案门禁校验结果（G03 材料齐备 + G04 金额一致）。 */
export interface FilingGateCheckResult {
  passed: boolean;
  g03Passed: boolean;
  g04Passed: boolean;
  missingMandatoryDocs: string[];
  amountMismatchReason?: string;
}

/** 011 法院审核结果：资料不符原案重提，管辖不符关原案新建。 */
export type CourtReviewOutcome =
  | 'accepted_pending_notice'
  | 'accepted'
  | 'rejected_material'
  | 'rejected_jurisdiction';

/** 014 审理判决分流（判决与调解系统均记 014，事后计时与债权重算分开）。 */
export type JudgmentOutcomeKind = 'full_win' | 'partial_win' | 'mediation' | 'loss';

export interface JudgmentOutcomeMeta {
  kind: JudgmentOutcomeKind;
  /** 文书载明日期（非系统阶段更新时间）。 */
  docDate: string;
  /** 调解书约定还款日。 */
  repaymentDueDate?: string;
  supportedAmount: number;
  /** 部分胜诉中裁判未支持的金额：保留债权并标「裁判未支持」，不得直接结清。 */
  unsupportedClaimAmount?: number;
  unsupportedTag?: '裁判未支持';
  /** 121 败诉仅推送 500 减免 / 502 分摊单据与金额，不做比例计算、一律人工审批。 */
  lossReliefPush?: {
    relief500Amount: number;
    allocation502Note: string;
    manualApprovalRequired: true;
  };
}

/** 017–019 法院回款池原始流水（唯一键防重、原始流水不可改）。 */
export interface CourtPoolReceipt {
  /** 唯一键 = 流水号|金额|到账日 */
  uniqueKey: string;
  serialNo: string;
  amount: number;
  receivedDate: string;
  caseCode?: string;
  source: 'defendant_company' | 'court_pool' | 'court_refund_mixed';
  locked: true;
  financeConfirmed: boolean;
}

export interface ContractAllocationLine {
  contractCode: string;
  signedDate: string;
  arrearsBefore: number;
  allocatedAmount: number;
  arrearsAfter: number;
}

/** 020 领款核销拆分结果（老合同优先、金额守恒、差额挂待认领）。 */
export interface PaymentAllocationPlan {
  receiptUniqueKey: string;
  totalReceived: number;
  lines: ContractAllocationLine[];
  suspenseUnclaimedAmount: number;
  amountConserved: boolean;
  financeConfirmed: boolean;
}

/** 024 结案状态标签（说怎么结的）与账务分支（说账怎么调）严格解耦。 */
export type CaseClosureLabel =
  | 'closed_settled'
  | 'closed_unsettled'
  | 'terminated_reward_pool';

export type ClosureAccountingBranch =
  | 'negative_to_penalty_zero'
  | 'positive_keep_balance';

/** 025 Agent 后台自动调账留痕（监测到系统欠款为负直接转违约金，支持按案回滚）。 */
export interface RevenueAdjustmentRecord {
  id: string;
  caseCode: string;
  triggeredCondition: 'system_arrears_negative';
  originalArrears: number;
  transferredPenalty: number;
  adjustedArrears: number;
  adjustedAt: string;
  agentVersion: string;
  rolledBack: boolean;
  rolledBackAt?: string;
}

/** 全局例外（随时可插入，不是主干分支）。 */
export type GlobalExceptionKind =
  | 'withdraw_suit'
  | 'ad_hoc_repayment'
  | 'expense_or_refund_111'
  | 'multi_scene_seal_009';

export interface GlobalExceptionRecord {
  id: string;
  kind: GlobalExceptionKind;
  triggeredAtStepId?: string;
  summary: string;
  detail: string;
  actorName: string;
  at: string;
  /** 撤诉：已开庭需律师同意且涉律师费。 */
  lawyerConsentRequired?: boolean;
  attorneyFeeAtRisk?: boolean;
  /** 退费：多余诉讼费退回＝退费，不是回款。 */
  refundNotRepayment?: boolean;
}

/** 6 项法定/内部时效规则与梯度提醒（剩 15 天提醒 → 剩 7 天通知责任人 → 到期升级）。 */
export type LitigationSlaRuleKey =
  | 'exit_sheet_timer'
  | 'force_910d'
  | 'seal_to_filing_60d'
  | 'filing_to_judgment_180d'
  | 'judgment_to_exec_20d'
  | 'mediation_to_exec_3d';

export type SlaReminderTier =
  | 'normal'
  | 'warn_15d'
  | 'escalate_7d'
  | 'overdue_escalate';

export interface LitigationSlaEvaluation {
  key: LitigationSlaRuleKey;
  label: string;
  startDate: string;
  limitDays: number;
  elapsedDays: number;
  remainingDays: number;
  tier: SlaReminderTier;
  truncated?: boolean;
  note: string;
}

/** 8 项「待确认事项」隔离配置：不得写死成已定规则，支持评审后通过配置切换。 */
export interface PendingLitigationRuleConfig {
  /** 001 四个诉讼原因选项文案（按钮已定，文案待确认）。 */
  reasonOptions001: { status: '待确认'; options: string[] };
  /** 279/281 催收池流入逾期阈值（天，待定）。 */
  collectionPoolOverdueThresholdDays281: { status: '待确认'; defaultDays: number };
  /** 279/282 重大设备事故（暂留接口，未定是否审批后触发）。 */
  majorAccidentInterface282: { status: '待确认'; enabled: false; note: string };
  /** 279/283 财务商票跳票（暂留接口）。 */
  billDishonorInterface283: { status: '待确认'; enabled: false; note: string };
  /** 121 败诉 500/502 分摊比例（责任方在销管，只推单据不算比例）。 */
  lossAllocationRule121: { status: '待确认'; autoCalculateRatio: false; note: string };
  /** 030 门店轨垫付人冲突（法务轨律所垫付 vs 门店轨门店/业务经理垫付）。 */
  storeAdvancePayer030: { status: '待确认'; currentLabel: string; conflictNote: string };
  /** 024 回款撤诉能否直接结案结清（T04 未合并）。 */
  withdrawalClosureMergeT04: { status: '待确认'; mergeToClosedSettled: false; note: string };
  /** 279 <6000 门店自诉单据是否另需业务经理确认。 */
  autoStoreRequireBizConfirm279: { status: '待确认'; requireBizManagerConfirm: false; note: string };
}

export interface WorkflowStep {
  id: string;
  index: number;
  title: string;
  stageTag?: string;
  nodeType: NodeType;
  assigneeName: string;
  assigneeRole: string;
  assigneeAvatar?: string;
  /** Mock 用户 ID（见 DEMO_USERS）；存在时 isMyStep 由当前角色动态重算。 */
  ownerUserId?: string;
  /** 审批人在站点尚未到达时留下的预审意见，只作记录，不改变站点状态。 */
  preReview?: { note: string; byName: string; at: string };
  isMyStep: boolean;
  status: StepStatus;
  completedAt?: string;
  slaHint?: string;
  outputSummary?: string;
  humanTask?: string;
  aiRoleTask?: string;
  aiOutput?: string;
  durationLabel?: string;
  routeKind?: StepRouteKind;
  branchGroupId?: string;
  lane?: number;
  branchLabel?: string;
  rollbackToStepId?: string;
  rollbackLabel?: string;
  /** 不通过时的口径：默认 block；002 店长审批与 <6000 法务加签采用作废退回发起前（void_application）。 */
  onRejectBehavior?: 'block' | 'void_application';
  /** 标记在通过本节点后触发 6000 门槛分诊（仅入口一法务诉讼生效）。 */
  triageGate?: '6000_threshold';
  dwellHours?: number;
  expectedHours?: number;
  pauseReason?: string;
  isAddedSign?: 'pre' | 'post';
  attachments?: WorkflowAttachment[];
  externalAction?: ExternalActionMeta;
}

export interface WorkflowAttachment {
  name: string;
  sizeLabel: string;
  stepTitle?: string;
  uploadedAt: string;
  mimeType?: string;
  origin?: 'attachment' | 'upload' | 'mention';
}

export interface ProcessMetric {
  label: string;
  value: string;
  highlight?: 'normal' | 'warning' | 'critical';
}

export interface H5FieldSchema {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'textarea';
  placeholder?: string;
  options?: string[];
  required: boolean;
  defaultValue: string;
}

export interface AnomalyInfo {
  active: boolean;
  severity: 'warning' | 'critical';
  title: string;
  detail: string;
  detectedAt: string;
  suggestedAction: string;
}

export interface SuperAgentMeta {
  agentId: string;
  name: string;
  title: string;
  processType: string;
  persona: string;
  quickPrompts: string[];
}

export type GroupBrowserScope = 'all' | 'human' | 'agent';

export interface WorkflowGroupSettings {
  tagline?: string;
  instruction?: string;
  browserScope?: GroupBrowserScope;
}

export interface WorkflowItem {
  id: string;
  code: string;
  title: string;
  category: string;
  stage: KanbanStage;
  engineState?: EngineState;
  priority: '高优' | '紧急' | '常规';
  slaRemainingText: string;
  slaState: 'normal' | 'warning' | 'overdue';
  currentStageDwellHours: number;
  avgExpectedStageHours: number;
  updatedAt: string;
  instanceSummary: string;
  superAgent: SuperAgentMeta;
  steps: WorkflowStep[];
  edges?: WorkflowEdge[];
  metrics: ProcessMetric[];
  anomaly: AnomalyInfo | null;
  h5Fields: H5FieldSchema[];
  h5SubmittedData?: Record<string, string>;
  uploadedFiles?: WorkflowAttachment[];
  autoReminderLog: string[];
  addedMembers?: WorkflowMember[];
  removedMemberIds?: string[];
  groupSettings?: WorkflowGroupSettings;
  litigationEntry?: LitigationEntry;
  litigationTrack?: LitigationTrack;
  /** 入口二（279）四类触发源（280/281/282/283）。 */
  triggerSource?: LitigationTriggerSource;
  /** 一单多合同并案明细（含签署日、退场单签署日、减免前/后欠款）。 */
  linkedContracts?: LinkedContractDebt[];
  /** 同一案件下所有合同「减免后系统欠款」合计（元），用于 6000 分诊。 */
  deductedArrearsAmount?: number;
  triageDecision?: LitigationTriageResult;
  voidedApplication?: VoidedApplicationMeta;
  /** 007/008 R1 补件计数（进复盘指标）与结构化缺项清单。 */
  supplementCount?: number;
  supplementItems?: SupplementRequestItem[];
  /** 017–019 法院回款池原始流水与 020 老合同优先拆分核销计划。 */
  courtReceipts?: CourtPoolReceipt[];
  paymentAllocations?: PaymentAllocationPlan[];
  /** 014 审理判决/调解结果（含 121 败诉 500/502 推送与部分胜诉未支持债权标记）。 */
  judgmentOutcome?: JudgmentOutcomeMeta;
  /** 024 结案状态标签（与账务分支解耦）及律师反馈触发标志。 */
  closureLabel?: CaseClosureLabel;
  closureTriggeredByLawyer?: boolean;
  /** 025 Agent 后台自动调账记录（支持按案回滚）。 */
  revenueAdjustments?: RevenueAdjustmentRecord[];
  /** 全局例外留痕（撤诉/随时回款/111 报销退费/多场景 009 用印）。 */
  globalExceptions?: GlobalExceptionRecord[];
  /** 6 项法定/内部时效实时评估结果。 */
  slaEvaluations?: LitigationSlaEvaluation[];
}

export type ChatCardKind = 'executor_task' | 'approver_decision' | 'manager_dispatch';

export interface ChatActionReceipt {
  action: AgentActionType;
  summary: string;
  timestamp: string;
  channel?: ChannelType;
  notifiedTarget?: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  kind: 'image' | 'file';
  mimeType: string;
  sizeLabel: string;
  dataUrl?: string;
  textSnippet?: string;
  origin?: 'attachment' | 'upload' | 'mention';
  uploadProgress?: number;
  isUploading?: boolean;
  status?: 'queued' | 'uploading' | 'ready' | 'sending' | 'error';
}

export interface StepSimulationMeta {
  stepIndex: number;
  totalSteps: number;
  stepId?: string;
  stepTitle: string;
  nodeType?: NodeType;
  actorName?: string;
  phase: 'init' | 'running' | 'completed';
}

export interface PausedThinkingTrace {
  stoppedPhase: string;
  elapsedLabel: string;
  readAttachmentNames?: string[];
  totalAttachments?: number;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'agent';
  ownerRole?: WorkbenchRole;
  targetStepId?: string;
  content: string;
  timestamp: string;
  attachments?: ChatAttachment[];
  actionReceipt?: ChatActionReceipt;
  interactiveCard?: ChatCardKind;
  stepSimulation?: StepSimulationMeta;
  status?: 'sending' | 'sent' | 'error';
  pausedTrace?: PausedThinkingTrace;
}

export interface SupervisionCardMessage {
  id: string;
  channel: 'dingtalk' | 'wechat';
  groupName: string;
  workflowId: string;
  workflowCode: string;
  workflowTitle: string;
  senderAgentName: string;
  cardType: 'supervision' | 'approval_reminder' | 'anomaly_alert' | 'completion_sync';
  headline: string;
  summary: string;
  currentStepTitle: string;
  assigneeMention: string;
  slaText: string;
  severity: 'normal' | 'warning' | 'critical';
  h5ActionLabel: string;
  timestamp: string;
  webhookDelivered?: boolean;
  webhookStatusText?: string;
}

export interface WorkflowSummaryItem {
  id: string;
  code: string;
  title: string;
  category: string;
  stage: KanbanStage;
  priority: '高优' | '紧急' | '常规';
  slaRemainingText: string;
  slaState: 'normal' | 'warning' | 'overdue';
  currentStageDwellHours: number;
  avgExpectedStageHours: number;
  updatedAt: string;
  agentId: string;
  agentName: string;
  totalSteps: number;
  completedSteps: number;
  progressPercent: number;
  currentStepIndex: number;
  currentStepTitle: string;
  currentStepOwner: string;
  currentStepAvatar?: string;
  anomalyTitle: string | null;
}

export interface AgentBriefStat {
  agentId: string;
  name: string;
  title: string;
  processType: string;
  totalCount: number;
  blockedCount: number;
  avgDwellHours: number;
  avgExpectedHours: number;
  templateWorkflowId: string;
}

export interface BottleneckPoint {
  id: string;
  code: string;
  title: string;
  agentName: string;
  currentStageTitle: string;
  dwellHours: number;
  expectedHours: number;
  isSevere: boolean;
}

export interface WorkbenchOverviewPayload {
  currentUser: PersonProfile;
  /** The case this role should land on after a refresh or a stale deep link. */
  recommendedWorkflowId: string;
  companyDailyTotal: number;
  myTotalCount: number;
  pendingCount: number;
  blockedCount: number;
  agents: AgentBriefStat[];
  pinnedByAgent: Record<string, WorkflowSummaryItem[]>;
  topBottlenecks: BottleneckPoint[];
  groupMessages: SupervisionCardMessage[];
}

export interface WorkflowQueryResponse {
  items: WorkflowSummaryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ConversationParticipant {
  role: WorkbenchRole;
  name: string;
  roleLabel: string;
  avatarUrl: string;
}

export interface WorkflowMemberStepRef {
  stepId: string;
  index: number;
  title: string;
  status: StepStatus;
}

export interface WorkflowMember {
  id: string;
  name: string;
  role: string;
  department?: string;
  avatarUrl?: string;
  kind?: 'human' | 'agent';
  agentId?: string;
  source: 'step' | 'added';
  steps?: WorkflowMemberStepRef[];
  addedAt?: string;
  addedBy?: string;
}

export interface WorkflowDetailResponse {
  workflow: WorkflowItem;
  messages: AgentMessage[];
  /** Everyone taking part in this case conversation, so the pane can name each speaker. */
  participants: ConversationParticipant[];
  /** Deduplicated personnel participating in this workflow (from steps + added members). */
  members: WorkflowMember[];
  /** Organization directory candidates not yet added to this workflow. */
  availableMembers: PersonProfile[];
}

export interface WorkflowDraftSession {
  draftId: string;
  agentId: string;
  agentName: string;
  templateWorkflowId: string;
  title: string;
  priority: '高优' | '紧急' | '常规';
  formData: Record<string, string>;
  attachments: WorkflowAttachment[];
  messages: AgentMessage[];
  templateWorkflow: WorkflowItem;
  /** 001 独立双入口：'legal'（发起法务诉讼）或 'store'（发起门店自诉），不在同一页切换。 */
  litigationEntry?: LitigationEntry;
  litigationTrack?: LitigationTrack;
  /** 001 可勾选合并的同客户欠款合同池（含系统自动带出的只读字段）。 */
  candidateContracts?: LinkedContractDebt[];
  /** 001 已勾选合并进本案的合同编号列表。 */
  selectedContractCodes?: string[];
  /** 001 发起原因（文案待确认配置项）。 */
  reason001?: string;
  /** 001 自动带出的只读客户与地域信息。 */
  autoIntakeMeta?: {
    debtorName: string;
    fulfillmentCity: string;
    storeCity: string;
    storeName: string;
  };
}

export type LitigationNodeActionPayload =
  | {
      action: 'dispatch_005_event';
      event: 'confirm_accept' | 'explicit_reject' | 'conflict_found' | 'timeout_no_reply';
      fulfillmentCity?: string;
      storeCity?: string;
      solePrimaryOnly?: boolean;
    }
  | {
      action: 'supplement_007_request';
      missingType: SupplementMissingType;
      detail: string;
    }
  | {
      action: 'supplement_008_resolve';
      itemId: string;
    }
  | {
      action: 'seal_009_ship';
      requestKind: 'seal' | 'borrow';
      docName: string;
      copies?: number;
      contractCode?: string;
      defendantName?: string;
      shippedDate: string;
    }
  | {
      action: 'filing_010_check';
      submittedDocs: string[];
      filingClaimAmount: number;
      contractSettlementAmount: number;
    }
  | {
      action: 'court_review_011';
      outcome: CourtReviewOutcome;
      screenshotName?: string;
      newCourtName?: string;
    }
  | {
      action: 'subpoena_013_upload';
      attachmentName: string;
      sizeLabel?: string;
    }
  | {
      action: 'payment_fee_012_guard';
      feeType: 'litigation_fee' | 'attorney_fee';
      systemArrears: number;
    }
  | {
      action: 'judgment_014_record';
      kind: JudgmentOutcomeKind;
      docDate: string;
      repaymentDueDate?: string;
      claimAmount: number;
      supportedAmount: number;
      paidBeforeDeadline?: boolean;
      allocation502Note?: string;
    }
  | {
      action: 'court_pool_017_register';
      serialNo: string;
      amount: number;
      receivedDate: string;
      source: CourtPoolReceipt['source'];
      caseCode?: string;
    }
  | {
      action: 'allocation_020_confirm';
      receiptUniqueKey: string;
    }
  | {
      action: 'closure_024_update';
      closureLabel: CaseClosureLabel;
      triggeredByLawyerFeedback: boolean;
      systemArrears: number;
      judgmentAmount?: number;
      recoveredAmount?: number;
      lawyerNote?: string;
    }
  | {
      action: 'revenue_025_adjust';
      mode: 'execute' | 'rollback';
      systemArrears?: number;
      recordId?: string;
    }
  | {
      action: 'global_exception_trigger';
      kind: GlobalExceptionKind;
      detail: string;
      triggeredAtStepId?: string;
      hearingStarted?: boolean;
      isExcessFeeRefund?: boolean;
    };

export type AttachmentGroupCategory = '合同' | '发票' | '证明' | '其他';

export interface AttachmentGroupItem {
  attachmentKey: string;
  name: string;
  category: AttachmentGroupCategory;
  reason: string;
}

/** 法务驾驶舱：案件在诉讼/执行链条上的位置。 */
export type LitigationStage =
  | 'intake'
  | 'filing'
  | 'trial'
  | 'appeal'
  | 'enforcement'
  | 'terminated'
  | 'closed';

export type LitigationRiskLevel = '低' | '中' | '高' | '危急';

/** 驾驶舱需要的案件画像；workflow 里没有的字段（法院、律所、回款）集中在这里。 */
export interface CaseProfile {
  debtor: string;
  contractCode?: string;
  claimAmount: number;
  judgmentAmount?: number;
  recoveredAmount: number;
  costAmount: number;
  court: string;
  lawFirm: string;
  litigationType: '总部诉讼' | '门店诉讼';
  region: string;
  stage: LitigationStage;
  riskLevel: LitigationRiskLevel;
  nextMilestone?: { label: string; date: string };
  /** 已归档的历史案件没有在办流程，只能看画像。 */
  archived?: boolean;
  /** 进入执行后的处置措施。 */
  enforcement?: string;
}

export type LegalQueue = 'mandatory' | 'recommend' | 'pending' | 'decided';

export type LegalDecisionAction = 'sue' | 'defer' | 'settle' | 'write_off';

/** 与诉讼有关的那部分合同：只保留已逾期、已争议、已进入诉前评估的。 */
export interface LegalContract {
  id: string;
  code: string;
  customer: string;
  customerRating: 'A' | 'B' | 'C' | 'D';
  contractName: string;
  principal: number;
  overdueDays: number;
  limitationDaysLeft: number;
  guarantee: string | null;
  evidenceScore: number;
  evidenceGaps: string[];
  evidenceItems: { name: string; present: boolean }[];
  collectionTrail: { at: string; channel: string; result: string; broken?: boolean }[];
  /** 命中的强制规则（R1–R5），建议队列为空。 */
  triggers: string[];
  advice: 'mandatory' | 'recommend' | 'deferred' | 'sued';
  score: number;
  reason: string;
  recoveryRate: number;
  costEstimate: number;
  jurisdiction: string;
  owner: string;
  caseWorkflowId?: string;
  /** 减免后系统欠款（元），作为 6000 分诊与 910 天分流取数口径。 */
  deductedArrears?: number;
  /** 触发与分诊口径提示（如 910 自然日不重算、≥6000 直连 003）。 */
  triageRouteHint?: string;
  decision?: {
    action: LegalDecisionAction;
    by: string;
    at: string;
    note?: string;
  };
}

export interface LegalDecisionItem {
  id: string;
  kind: 'suit' | 'settlement' | 'fee' | 'write_off';
  refCode: string;
  subject: string;
  amount: number;
  reason: string;
  waitingDays: number;
  contractId?: string;
  workflowId?: string;
}

export type LegalRiskType = 'limitation' | 'evidence' | 'dwell' | 'enforcement' | 'cost' | 'counsel';

export interface LegalRiskItem {
  id: string;
  type: LegalRiskType;
  level: '低' | '中' | '高';
  subject: string;
  detail: string;
  owner: string;
  days: number;
  action: string;
  workflowId?: string;
}

export interface LegalStageBucket {
  stage: LitigationStage;
  label: string;
  count: number;
  amount: number;
  overdue: number;
  avgDwellDays: number;
}

export interface LegalCaseRow extends CaseProfile {
  id: string;
  code: string;
  title: string;
  priority: '高优' | '紧急' | '常规';
  currentStep: string;
  owner: string;
  dwellDays: number;
  expectedDays: number;
  workflowId?: string;
  relatedCount: number;
  relatedAmount: number;
  /** 判决/调解/终本等事后口径标记（如判决后20天强执、终本不灭债权）。 */
  postJudgmentTag?: string;
}

export interface LegalCollectionRow {
  workflowId?: string;
  code: string;
  debtor: string;
  judgmentAmount: number;
  recoveredAmount: number;
  lastPaymentAt: string | null;
  nextPlanAt: string | null;
  nextPlanAmount: number;
  measure: string;
  stage: LitigationStage;
}

export interface LegalCaliberRule {
  id: string;
  scope: string;
  rule: string;
  status: '已定' | '待确认';
  detail: string;
}

export interface LegalOverviewPayload {
  exposure: { total: number; inFlight: number; preLitigation: number; terminated: number };
  recovery: { recovered: number; judged: number; rate: number; plan: number; gap: number };
  pendingDecisions: number;
  avgCloseDays: number;
  limitation: { count: number; amount: number; minDays: number };
  stages: LegalStageBucket[];
  decisions: LegalDecisionItem[];
  risks: LegalRiskItem[];
  trend: { month: string; recovered: number; plan: number }[];
  digest: string;
  caliberRules?: LegalCaliberRule[];
}

export type FirmQuadrant =
  | 'core_main'
  | 'high_load_low_eff'
  | 'efficient_idle'
  | 'low_eff_watch';

export interface FirmScoringDetail {
  region: string;
  firstChoiceOrder: number;
  /** 负荷 0-100 = 积压率 60% + 案件份额 40%（高分=忙，不等于好或差）。 */
  loadScore: number;
  backlogRate: number;
  caseShareRate: number;
  /** 产出 0-100 = 回款率 70% + 结清率 30%；无法计算时用积压占比反向替代并标口径降级。 */
  outputScore: number;
  outputDegraded: boolean;
  /** 效率 0-100 = 两段中位天数反向百分位各 50%；单项样本 <30 条时不计入（null）。 */
  efficiencyScore: number | null;
  efficiencySampleCount: number;
  /** 风险 0-100 = 超期率反向 50% + 终本率反向 50%。 */
  riskScore: number;
  /** 效果 = 产出×0.5 + 效率×0.3 + 风险×0.2（效率缺失时剩余权重归一）。 */
  effectScore: number;
  normalizedWeights: { output: number; efficiency: number; risk: number };
  quadrant: FirmQuadrant;
  quadrantLabel: string;
  quadrantAction: string;
  dispatchNotes: string[];
}

/** 律所档案：驾驶舱只用代理口径，不做律所管理。 */
export interface LegalFirmRow {
  name: string;
  partner: string;
  feeModel: string;
  rating: 'A' | 'B' | 'C';
  openCount: number;
  amount: number;
  recovered: number;
  feeSpent: number;
  feeBudget: number;
  feeRate: number;
  onTimeRate: number;
  avgDays: number;
  sharePct: number;
  scoring?: FirmScoringDetail;
}

export interface LegalFeeRow {
  code: string;
  debtor: string;
  firm: string;
  feeModel: string;
  claim: number;
  spent: number;
  budget: number;
  status: '正常' | '临界' | '超支';
  workflowId?: string;
}

export interface LegalFirmPayload {
  firms: LegalFirmRow[];
  fees: LegalFeeRow[];
  dispatchPolicyNotes?: string[];
  totals: {
    openCount: number;
    amount: number;
    feeSpent: number;
    feeBudget: number;
    feeRate: number;
    topShare: number;
    onTimeRate: number;
  };
}

/** 结案复盘：历史案件结果回流到合同条款。 */
export interface LegalRetroCase {
  code: string;
  debtor: string;
  claim: number;
  recovered: number;
  durationDays: number;
  outcome: '全额胜诉' | '部分胜诉' | '调解结案' | '败诉';
  failReason?: string;
  clauseIssues: string[];
  closedAt: string;
}

export interface LegalClauseFix {
  clause: string;
  hitCount: number;
  impactAmount: number;
  suggestion: string;
  status: '待修订' | '修订中' | '已修订';
}

export interface LegalRetroPayload {
  closedCount: number;
  winCount: number;
  winRate: number;
  avgRecoveryRate: number;
  avgDurationDays: number;
  claimTotal: number;
  recoveredTotal: number;
  outcomes: { label: string; count: number }[];
  failReasons: { label: string; count: number }[];
  cases: LegalRetroCase[];
  clauseFixes: LegalClauseFix[];
}

/** 决策台账：审计与导出用，只记录已发生的动作。 */
export interface LegalLedgerRow {
  at: string;
  kind: string;
  target: string;
  action: string;
  by: string;
  amount: number;
  note: string;
  caseCode: string;
}



