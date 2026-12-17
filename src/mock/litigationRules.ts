import type {
  CaseClosureLabel,
  ClosureAccountingBranch,
  ContractAllocationLine,
  CourtPoolReceipt,
  CourtReviewOutcome,
  FilingGateCheckResult,
  GlobalExceptionKind,
  GlobalExceptionRecord,
  JudgmentOutcomeMeta,
  LinkedContractDebt,
  LitigationSlaEvaluation,
  LitigationSlaRuleKey,
  LitigationTriageResult,
  LitigationTriggerSource,
  PaymentAllocationPlan,
  PendingLitigationRuleConfig,
  RevenueAdjustmentRecord,
  SlaReminderTier,
  SupplementMissingType,
} from '../types/workflow';
import {
  AUTO_TRIGGER_CONTRACT_DAYS,
  evaluateLitigationTriage,
  evaluatePostJudgmentChain,
} from './engine';

export const LITIGATION_AGENT_VERSION = 'zhiliu-rule-engine-v1.0';

/**
 * 8 项「待确认事项」统一隔离配置：
 * 不得写死成已定规则，页面/引擎引用时统一读取本配置并保留「待确认」语义提示。
 */
export const LITIGATION_PENDING_CONFIG: PendingLitigationRuleConfig = {
  reasonOptions001: {
    status: '待确认',
    options: [
      '自行催收无果·长期拖欠租金/货款（文案待确认）',
      '自行催收无果·失联或拒绝沟通（文案待确认）',
      '自行催收无果·设备退场后拒不结算定损（文案待确认）',
      '自行催收无果·其他履约违约情形（文案待确认）',
    ],
  },
  collectionPoolOverdueThresholdDays281: {
    status: '待确认',
    defaultDays: 180,
  },
  majorAccidentInterface282: {
    status: '待确认',
    enabled: false,
    note: '282 重大设备事故仅预留触发接口，是否与我方有关及是否先审批后触发待业务确认。',
  },
  billDishonorInterface283: {
    status: '待确认',
    enabled: false,
    note: '283 财务商票跳票仅预留触发接口，本期不细化上游触发规则。',
  },
  lossAllocationRule121: {
    status: '待确认',
    autoCalculateRatio: false,
    note: '500/502 减免与分摊暂无系统计算规则，责任方在销管；系统仅推送单据与金额，一律人工审批。',
  },
  storeAdvancePayer030: {
    status: '待确认',
    currentLabel: '门店自行垫缴 / 通知业务经理缴纳',
    conflictNote: '法务主轨由律所垫付后报销，门店自诉无律所，两轨垫付人口径差异待确认。',
  },
  withdrawalClosureMergeT04: {
    status: '待确认',
    mergeToClosedSettled: false,
    note: 'T04 回款撤诉直接走「结案结清」尚未合并，当前系统撤诉后直接完结不可再跟进。',
  },
  autoStoreRequireBizConfirm279: {
    status: '待确认',
    requireBizManagerConfirm: false,
    note: '279 触发的 <6000 门店自诉单已定过 002 店长审批，是否另需业务经理确认未明确。',
  },
};

// ---------------------------------------------------------------------------
// 日期工具：统一按自然日计算（不做时区漂移）
// ---------------------------------------------------------------------------

function parseIsoDay(isoDate: string): number {
  const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function diffNaturalDays(startDate: string, referenceDate: string): number {
  const start = parseIsoDay(startDate);
  const ref = parseIsoDay(referenceDate);
  if (Number.isNaN(start) || Number.isNaN(ref)) return 0;
  return Math.floor((ref - start) / 86_400_000);
}

/** 汇总一单多合同的减免后系统欠款（所有 6000 门槛一律取减免后系统欠款合计）。 */
export function sumMergedDeductedArrears(contracts: LinkedContractDebt[]): number {
  return contracts.reduce((sum, item) => sum + Math.max(0, item.deductedArrears), 0);
}

// ---------------------------------------------------------------------------
// 279 系统自动发起（280 910自然日 / 281 催收池 / 282-283 暂留接口）
// ---------------------------------------------------------------------------

export interface AutoTrigger279Input {
  triggerSource: LitigationTriggerSource;
  contracts: LinkedContractDebt[];
  /** 当前评估日（YYYY-MM-DD） */
  referenceDate: string;
  /** 281 催收池传入逾期天数 */
  overdueDays?: number;
  /** 律师函/催收动作日期（验证：绝不刷新 910 天倒计时） */
  lastCollectionOrLetterDate?: string;
}

export interface AutoTrigger279Evaluation {
  triggerSource: LitigationTriggerSource;
  implemented: boolean;
  triggered: boolean;
  elapsedNaturalDays?: number;
  thresholdDays?: number;
  deductedArrearsTotal: number;
  triage?: LitigationTriageResult;
  nextNodeCode: '003' | '002_store' | 'none';
  mobileNoticeCard?: {
    recipients: string[];
    purpose: 'prep_only_not_approval';
    headline: string;
    body: string;
    misTriggerPolicyNote?: string;
  };
  reason: string;
}

export function evaluateAutoTrigger279(input: AutoTrigger279Input): AutoTrigger279Evaluation {
  const totalArrears = sumMergedDeductedArrears(input.contracts);

  if (input.triggerSource === '282_major_accident') {
    return {
      triggerSource: input.triggerSource,
      implemented: false,
      triggered: false,
      deductedArrearsTotal: totalArrears,
      nextNodeCode: 'none',
      reason: LITIGATION_PENDING_CONFIG.majorAccidentInterface282.note,
    };
  }

  if (input.triggerSource === '283_commercial_bill_dishonor') {
    return {
      triggerSource: input.triggerSource,
      implemented: false,
      triggered: false,
      deductedArrearsTotal: totalArrears,
      nextNodeCode: 'none',
      reason: LITIGATION_PENDING_CONFIG.billDishonorInterface283.note,
    };
  }

  let triggered = false;
  let elapsedNaturalDays: number | undefined;
  let thresholdDays: number | undefined;
  let triggerBasis = '';

  if (input.triggerSource === '280_910d_expiry') {
    // 280：按同一案件最后一笔退场单签署日 + 910 自然日起算；发律师函/催收绝不重算。
    const exitDates = input.contracts
      .map((c) => c.lastExitSignedDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    const latestExitDate = exitDates[exitDates.length - 1];
    thresholdDays = AUTO_TRIGGER_CONTRACT_DAYS;
    if (latestExitDate) {
      elapsedNaturalDays = diffNaturalDays(latestExitDate, input.referenceDate);
      triggered = elapsedNaturalDays >= AUTO_TRIGGER_CONTRACT_DAYS;
      triggerBasis = `最后一笔退场单签署日 ${latestExitDate} 至今已 ${elapsedNaturalDays} 自然日（910 天按合同时间起算，发函/催收不重算）`;
    } else {
      triggerBasis = '缺少退场单签署日，无法判定 910 自然日到期';
    }
  } else {
    // 281 催收池流入：读取待确认阈值配置
    thresholdDays = LITIGATION_PENDING_CONFIG.collectionPoolOverdueThresholdDays281.defaultDays;
    elapsedNaturalDays = Math.max(0, input.overdueDays ?? 0);
    triggered = elapsedNaturalDays >= thresholdDays;
    triggerBasis = `催收池逾期 ${elapsedNaturalDays} 天（当前配置阈值 ${thresholdDays} 天·待确认）`;
  }

  if (!triggered) {
    return {
      triggerSource: input.triggerSource,
      implemented: true,
      triggered: false,
      elapsedNaturalDays,
      thresholdDays,
      deductedArrearsTotal: totalArrears,
      nextNodeCode: 'none',
      reason: `未命中 279 自动发起条件：${triggerBasis}。`,
    };
  }

  const triage = evaluateLitigationTriage({
    entry: 'entry_2_auto_910d',
    deductedArrearsAmount: totalArrears,
  });

  if (triage.outcome === 'direct_assign') {
    return {
      triggerSource: input.triggerSource,
      implemented: true,
      triggered: true,
      elapsedNaturalDays,
      thresholdDays,
      deductedArrearsTotal: totalArrears,
      triage,
      nextNodeCode: '003',
      mobileNoticeCard: {
        recipients: ['业务经理', '门店店长'],
        purpose: 'prep_only_not_approval',
        headline: '279 系统自动建案告知（≥6000 已直派律所）',
        body: `命中 ${triggerBasis}，减免后欠款合计 ¥${totalArrears.toLocaleString()} ≥ ¥6,000，已跳过 001/002/加签直连 003 分配律所。本卡片仅用于告知备料，不设前置确认或叫停窗口。`,
        misTriggerPolicyNote:
          '如属误触发，请及时走事后撤诉/撤案：告知及时无律师费；未及时提撤诉导致律所已介入的，律师费定金自担。',
      },
      reason: triage.reason,
    };
  }

  return {
    triggerSource: input.triggerSource,
    implemented: true,
    triggered: true,
    elapsedNaturalDays,
    thresholdDays,
    deductedArrearsTotal: totalArrears,
    triage,
    nextNodeCode: '002_store',
    mobileNoticeCard: {
      recipients: ['业务经理', '门店店长'],
      purpose: 'prep_only_not_approval',
      headline: '279 系统自动建案告知（<6000 转门店自诉待 002 审批）',
      body: `命中 ${triggerBasis}，减免后欠款合计 ¥${totalArrears.toLocaleString()} < ¥6,000，已自动转门店自诉并推 002 门店店长审批（不走总部法务加签）；通过后进 026 门店快轨，不通过则作废退回发起前。`,
    },
    reason: triage.reason,
  };
}

// ---------------------------------------------------------------------------
// 003 / 005 律所派单与 R7 拒接/冲突顺延（超时只提醒专员，绝不自动改派）
// ---------------------------------------------------------------------------

export interface FirmCandidateChoice {
  firmName: string;
  region: string;
  firstChoiceOrder: number;
  effectScore: number;
  quadrant: 'core_main' | 'high_load_low_eff' | 'efficient_idle' | 'low_eff_watch';
}

export interface FirmDispatchR7Input {
  fulfillmentCity: string;
  storeCity: string;
  candidatesInRegion: FirmCandidateChoice[];
  currentChoiceIndex: number;
  event: 'initial_assign' | 'explicit_reject' | 'conflict_found' | 'timeout_no_reply';
}

export interface FirmDispatchR7Result {
  assignedFirmName: string | null;
  choiceIndex: number;
  requiresSpecialistConfirm: boolean;
  autoReassigned: boolean;
  queuedAtPrimaryOnly: boolean;
  notifySpecialistOnly: boolean;
  routeTag: '003' | 'R7->003' | '005_remind';
  reason: string;
}

export function evaluateFirmDispatchR7(input: FirmDispatchR7Input): FirmDispatchR7Result {
  const ordered = [...input.candidatesInRegion].sort(
    (a, b) => a.firstChoiceOrder - b.firstChoiceOrder || b.effectScore - a.effectScore
  );
  const cityMismatch =
    Boolean(input.fulfillmentCity.trim()) &&
    Boolean(input.storeCity.trim()) &&
    input.fulfillmentCity.trim() !== input.storeCity.trim();

  if (ordered.length === 0) {
    return {
      assignedFirmName: null,
      choiceIndex: -1,
      requiresSpecialistConfirm: true,
      autoReassigned: false,
      queuedAtPrimaryOnly: false,
      notifySpecialistOnly: true,
      routeTag: '003',
      reason: '该管辖区域暂无合作律所候选，已移交总部诉讼专员人工确认。',
    };
  }

  // 已定规则：超时只提醒专员去催，绝不自动改派，不设超时时限
  if (input.event === 'timeout_no_reply') {
    const current = ordered[Math.min(Math.max(0, input.currentChoiceIndex), ordered.length - 1)];
    return {
      assignedFirmName: current.firmName,
      choiceIndex: Math.min(Math.max(0, input.currentChoiceIndex), ordered.length - 1),
      requiresSpecialistConfirm: cityMismatch,
      autoReassigned: false,
      queuedAtPrimaryOnly: false,
      notifySpecialistOnly: true,
      routeTag: '005_remind',
      reason: `律所「${current.firmName}」暂未回复：按已定规则超时不自动改派，已提醒总部诉讼专员在微信群跟进催办。`,
    };
  }

  if (input.event === 'initial_assign') {
    const picked = ordered[0];
    return {
      assignedFirmName: picked.firmName,
      choiceIndex: 0,
      requiresSpecialistConfirm: cityMismatch,
      autoReassigned: false,
      queuedAtPrimaryOnly: ordered.length === 1,
      notifySpecialistOnly: false,
      routeTag: '003',
      reason: cityMismatch
        ? `合同履行地（${input.fulfillmentCity}）与门店（${input.storeCity}）不一致：已按履行地匹配第一志愿「${picked.firmName}」，并移交总部诉讼专员确认后发出。`
        : `合同履行地与门店一致：已按区域四维评分与第一志愿自动分配「${picked.firmName}」，并在微信群同步合同编号与被告名称。`,
    };
  }

  // 明确拒接 / 利益冲突（含开庭前晚发现）→ 按 R7 顺延下一志愿；仅主责无备选时在主责所排队
  const nextIndex = input.currentChoiceIndex + 1;
  if (nextIndex < ordered.length) {
    const nextFirm = ordered[nextIndex];
    const eventLabel = input.event === 'conflict_found' ? '利益冲突' : '明确拒接';
    return {
      assignedFirmName: nextFirm.firmName,
      choiceIndex: nextIndex,
      requiresSpecialistConfirm: cityMismatch,
      autoReassigned: true,
      queuedAtPrimaryOnly: false,
      notifySpecialistOnly: false,
      routeTag: 'R7->003',
      reason: `原律所反馈${eventLabel}，触发 R7 自动顺延至第 ${nextFirm.firstChoiceOrder} 志愿「${nextFirm.firmName}」并留痕。`,
    };
  }

  const primary = ordered[0];
  return {
    assignedFirmName: primary.firmName,
    choiceIndex: 0,
    requiresSpecialistConfirm: true,
    autoReassigned: false,
    queuedAtPrimaryOnly: true,
    notifySpecialistOnly: true,
    routeTag: 'R7->003',
    reason: `当前区域仅主责律所「${primary.firmName}」无备选志愿，按规则在主责所排队等待并移交总部诉讼专员协调。`,
  };
}

// ---------------------------------------------------------------------------
// 007 / 008 R1 补件责任链与缺项校验
// ---------------------------------------------------------------------------

export interface SupplementGuidance {
  missingType: SupplementMissingType;
  label: string;
  substance: string;
  requiredMaterial: string;
  ownerChain: string;
}

const SUPPLEMENT_GUIDANCE_MAP: Record<SupplementMissingType, SupplementGuidance> = {
  id_card: {
    missingType: 'id_card',
    label: '身份证照片不全（号码缺失/截断）',
    substance: '无法证明被告/保证人主体身份',
    requiredMaterial: '完整身份证照片（清晰含身份证号码、不截断）',
    ownerChain: '业务经理 → 总部法务 → 均无则由律师去公安调取',
  },
  contract_seal: {
    missingType: 'contract_seal',
    label: '合同未盖章',
    substance: '影响合同效力与立案形式要件',
    requiredMaterial: '补盖公章页或补签确认文件',
    ownerChain: '门店商务',
  },
  exit_sheet_unsigned: {
    missingType: 'exit_sheet_unsigned',
    label: '退场单未签',
    substance: '无法直接举证实际退场日期（时效起算点）',
    requiredMaterial: '物流单（证明实际退场日期）',
    ownerChain: '业务经理 / 物流承运方',
  },
  damage_sheet_unsigned: {
    missingType: 'damage_sheet_unsigned',
    label: '定损单未签',
    substance: '无法直接举证设备损失金额',
    requiredMaterial: '采购配件发票 + 对账单（整车损失补采购合同）',
    ownerChain: '门店商务 / 采购',
  },
  other: {
    missingType: 'other',
    label: '其他证据缺漏',
    substance: '影响债权成立、金额或主体核验',
    requiredMaterial: '按律师逐条列明的文件、页码与盖章要求补齐',
    ownerChain: '律所权限不足→法务找；法务拿不到→业务补',
  },
};

export function getSupplementGuidance008(missingType: SupplementMissingType): SupplementGuidance {
  return SUPPLEMENT_GUIDANCE_MAP[missingType];
}

/** 007 规则校验：必须逐条写清缺哪份文件/哪页/哪个章，禁止只说「资料不全」。 */
export function validateSupplementFeedback007(detail: string): { ok: boolean; error?: string } {
  const clean = detail.trim();
  if (!clean) {
    return { ok: false, error: '请逐条写明缺哪份文件、缺哪一页或哪个章。' };
  }
  if (/^(资料不全|材料不全|缺资料|缺材料|不全)[。！!.]*$/.test(clean) || clean.length < 6) {
    return {
      ok: false,
      error: '不能只填「资料不全」，须具体写明缺失的文件名、页码或盖章项。',
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// 010 立案门禁 G03 / G04 & 011 法院审核双退回口径
// ---------------------------------------------------------------------------

export const MANDATORY_FILING_DOCS_010 = [
  '起诉状',
  '委托合同',
  '授权委托书',
  '证据目录',
  '主体材料',
] as const;

export function evaluateFilingGates010(input: {
  submittedDocs: string[];
  filingClaimAmount: number;
  contractSettlementAmount: number;
  toleranceYuan?: number;
}): FilingGateCheckResult {
  const normalized = new Set(input.submittedDocs.map((d) => d.trim()));
  const missingMandatoryDocs = MANDATORY_FILING_DOCS_010.filter(
    (req) => !Array.from(normalized).some((doc) => doc.includes(req))
  );
  const g03Passed = missingMandatoryDocs.length === 0;

  const tolerance = Math.max(0, input.toleranceYuan ?? 0.01);
  const diff = Math.abs(input.filingClaimAmount - input.contractSettlementAmount);
  const g04Passed = diff <= tolerance;
  const amountMismatchReason = g04Passed
    ? undefined
    : `G04 拦截：起诉金额 ¥${input.filingClaimAmount.toLocaleString()} 与合同/无减免结算单金额 ¥${input.contractSettlementAmount.toLocaleString()} 不一致（差额 ¥${diff.toLocaleString()}）。`;

  return {
    passed: g03Passed && g04Passed,
    g03Passed,
    g04Passed,
    missingMandatoryDocs,
    amountMismatchReason,
  };
}

export interface CourtReview011Result {
  outcome: CourtReviewOutcome;
  caseStatusLabel: string;
  action: 'wait_formal_notice' | 'proceed_fee' | 'resubmit_same_case' | 'close_and_create_new_case';
  keepCaseNumberAndHistory: boolean;
  nextNodeCode: '011_wait' | '012' | '030' | '008' | 'new_case';
  summary: string;
}

export function evaluateCourtReview011(input: {
  outcome: CourtReviewOutcome;
  track: 'legal' | 'store';
}): CourtReview011Result {
  if (input.outcome === 'accepted_pending_notice') {
    return {
      outcome: input.outcome,
      caseStatusLabel: '已建案待受理',
      action: 'wait_formal_notice',
      keepCaseNumberAndHistory: true,
      nextNodeCode: '011_wait',
      summary: '已凭网上审核通过截图更新为「已建案待受理」（不另设节点），约 10 天后后补正式受理通知书。',
    };
  }
  if (input.outcome === 'accepted') {
    const nextNodeCode = input.track === 'store' ? '030' : '012';
    return {
      outcome: input.outcome,
      caseStatusLabel: '法院已受理',
      action: 'proceed_fee',
      keepCaseNumberAndHistory: true,
      nextNodeCode,
      summary:
        input.track === 'store'
          ? '法院受理通过（门店诉讼 232），流转至 030 门店垫缴诉讼费。'
          : '法院受理通过（法务诉讼 096），流转至 012 通知诉讼费缴纳。',
    };
  }
  if (input.outcome === 'rejected_material') {
    return {
      outcome: input.outcome,
      caseStatusLabel: '退回补正（资料不符）',
      action: 'resubmit_same_case',
      keepCaseNumberAndHistory: true,
      nextNodeCode: '008',
      summary: '法院因资料不符（100）退回：走原案重提（延续原案件号与证据历史），经 008 补正后重提。',
    };
  }
  return {
    outcome: input.outcome,
    caseStatusLabel: '原案关闭（管辖不符）',
    action: 'close_and_create_new_case',
    keepCaseNumberAndHistory: false,
    nextNodeCode: 'new_case',
    summary: '法院因不在管辖内（095）退回：关闭原案并按新管辖法院新建案件重走。',
  };
}

// ---------------------------------------------------------------------------
// 012 缴费前欠款校验（已回款停缴提醒审批人 + 律师费与诉讼费分审）
// ---------------------------------------------------------------------------

export function evaluatePaymentFeeGuard012(input: {
  systemArrears: number;
  feeType: 'litigation_fee' | 'attorney_fee';
}): {
  canProceedDirectly: boolean;
  stopPaymentAlert: boolean;
  separateApprovalTrack: string;
  reason: string;
} {
  const separateApprovalTrack =
    input.feeType === 'attorney_fee' ? '律师费独立审批流（111）' : '诉讼费独立审批流（111）';
  if (input.systemArrears <= 0) {
    return {
      canProceedDirectly: false,
      stopPaymentAlert: true,
      separateApprovalTrack,
      reason:
        '缴费前校验命中：系统欠款已回款归零，已停止自动推进缴费并提醒审批人决定是否继续缴纳，同时推送负责律师。',
    };
  }
  return {
    canProceedDirectly: true,
    stopPaymentAlert: false,
    separateApprovalTrack,
    reason: `缴费前校验通过（当前系统欠款 ¥${input.systemArrears.toLocaleString()}），按「${separateApprovalTrack}」与另一费用分开审批。`,
  };
}

// ---------------------------------------------------------------------------
// 017–020 法院回款池登记（唯一键防重）+ 老合同优先拆分核销（金额守恒）
// ---------------------------------------------------------------------------

export function buildCourtReceiptUniqueKey(
  serialNo: string,
  amount: number,
  receivedDate: string
): string {
  return `${serialNo.trim()}|${Math.round(amount * 100) / 100}|${receivedDate.trim()}`;
}

export function registerCourtPoolReceipt017(
  existingReceipts: CourtPoolReceipt[],
  incoming: Omit<CourtPoolReceipt, 'uniqueKey' | 'locked'>
): { ok: boolean; duplicate: boolean; receipt?: CourtPoolReceipt; error?: string } {
  const uniqueKey = buildCourtReceiptUniqueKey(
    incoming.serialNo,
    incoming.amount,
    incoming.receivedDate
  );
  if (existingReceipts.some((r) => r.uniqueKey === uniqueKey)) {
    return {
      ok: false,
      duplicate: true,
      error: `重复认领拦截：唯一键「${uniqueKey}」（流水号+金额+到账日）已存在，同一流水不得重复认领。`,
    };
  }
  if (incoming.amount <= 0) {
    return { ok: false, duplicate: false, error: '到账金额必须大于 0。' };
  }
  return {
    ok: true,
    duplicate: false,
    receipt: {
      ...incoming,
      uniqueKey,
      locked: true,
    },
  };
}

/**
 * 019 → 020 跨合同拆分：一单多合同按「老合同优先（signedDate 升序）」分配，
 * 严格金额守恒，超出各合同欠款合计的差额挂「待认领」，正式入账须财务确认。
 */
export function allocatePaymentOldestContractFirst(input: {
  receipt: CourtPoolReceipt;
  contracts: LinkedContractDebt[];
}): PaymentAllocationPlan {
  const sorted = [...input.contracts].sort((a, b) =>
    a.signedDate.localeCompare(b.signedDate) || a.contractCode.localeCompare(b.contractCode)
  );
  let remaining = Math.round(Math.max(0, input.receipt.amount) * 100) / 100;
  const lines: ContractAllocationLine[] = [];

  for (const contract of sorted) {
    const arrearsBefore = Math.round(Math.max(0, contract.deductedArrears) * 100) / 100;
    const allocatedAmount = Math.round(Math.min(remaining, arrearsBefore) * 100) / 100;
    const arrearsAfter = Math.round((arrearsBefore - allocatedAmount) * 100) / 100;
    remaining = Math.round((remaining - allocatedAmount) * 100) / 100;
    lines.push({
      contractCode: contract.contractCode,
      signedDate: contract.signedDate,
      arrearsBefore,
      allocatedAmount,
      arrearsAfter,
    });
  }

  const allocatedSum = Math.round(
    lines.reduce((sum, l) => sum + l.allocatedAmount, 0) * 100
  ) / 100;
  const suspenseUnclaimedAmount = remaining;
  const totalReceived = Math.round(Math.max(0, input.receipt.amount) * 100) / 100;
  const amountConserved =
    Math.abs(allocatedSum + suspenseUnclaimedAmount - totalReceived) < 0.001;

  return {
    receiptUniqueKey: input.receipt.uniqueKey,
    totalReceived,
    lines,
    suspenseUnclaimedAmount,
    amountConserved,
    financeConfirmed: input.receipt.financeConfirmed,
  };
}

// ---------------------------------------------------------------------------
// 024 结案状态写回（严禁欠款归零自动结案）& 025 Agent 负欠款自动调账+回滚
// ---------------------------------------------------------------------------

export interface CaseClosure024Input {
  closureLabel: CaseClosureLabel;
  /** 必须由律师主动通知或系统抓取律师反馈触发；严禁因系统欠款归零自动触发。 */
  triggeredByLawyerFeedback: boolean;
  systemArrears: number;
  judgmentAmount?: number;
  recoveredAmount?: number;
}

export interface CaseClosure024Result {
  allowed: boolean;
  closureLabel: CaseClosureLabel;
  accountingBranch: ClosureAccountingBranch;
  directWriteBackOnly: true;
  forbidOperationalSettleFlag: boolean;
  periodicMonitoringDisabled: boolean;
  warning?: string;
  reason: string;
}

export function evaluateCaseClosure024(input: CaseClosure024Input): CaseClosure024Result {
  const accountingBranch: ClosureAccountingBranch =
    input.systemArrears <= 0 ? 'negative_to_penalty_zero' : 'positive_keep_balance';

  if (!input.triggeredByLawyerFeedback) {
    return {
      allowed: false,
      closureLabel: input.closureLabel,
      accountingBranch,
      directWriteBackOnly: true,
      forbidOperationalSettleFlag: true,
      periodicMonitoringDisabled: false,
      warning:
        '严禁以「系统欠款归零」作为结案触发点：判决金额可能高于系统挂账，提前结案会导致余款无人跟进且律师费尾款抽成基数算错。',
      reason: '024 结案必须遵循「律师先说、系统再动」原则，请先关联律师结案反馈或通知凭证。',
    };
  }

  const isTerminated = input.closureLabel === 'terminated_reward_pool';
  const isUnsettled = input.closureLabel === 'closed_unsettled' || isTerminated;
  const gapWarning =
    typeof input.judgmentAmount === 'number' &&
    typeof input.recoveredAmount === 'number' &&
    input.recoveredAmount < input.judgmentAmount &&
    input.closureLabel === 'closed_settled'
      ? `注意：判决 ¥${input.judgmentAmount.toLocaleString()} 与实回 ¥${input.recoveredAmount.toLocaleString()} 存在差额，请复核是否应标为「结案未结清」。`
      : undefined;

  return {
    allowed: true,
    closureLabel: input.closureLabel,
    accountingBranch,
    directWriteBackOnly: true,
    forbidOperationalSettleFlag: isUnsettled || accountingBranch === 'positive_keep_balance',
    periodicMonitoringDisabled: isTerminated,
    warning: gapWarning,
    reason: isTerminated
      ? '已直接写回「终本」状态并流入 501 悬赏池：关闭周期监控，完整保留余额、法律状态与费用明细，严禁标记经营结清。'
      : accountingBranch === 'negative_to_penalty_zero'
      ? '已直接写回结案状态（不再生成阶段更新申请单）；因系统欠款 ≤0，账务分支转 025 负值处理。'
      : '已直接写回结案状态（不再生成阶段更新申请单）；因系统欠款 >0，按结案未结清保留余额，不得标记经营结清。',
  };
}

/** 025：仅在监测到系统欠款为负时自动执行，多出部分全额转违约金、免事前审批、支持按案回滚。 */
export function executeRevenueAdjustment025(input: {
  caseCode: string;
  systemArrears: number;
  nowIso: string;
}): { executed: boolean; record?: RevenueAdjustmentRecord; reason: string } {
  if (input.systemArrears >= 0) {
    return {
      executed: false,
      reason: `当前系统欠款为 ¥${input.systemArrears.toLocaleString()}（非负值），025 不触发营收调账。`,
    };
  }
  const transferredPenalty = Math.round(Math.abs(input.systemArrears) * 100) / 100;
  return {
    executed: true,
    record: {
      id: `rev-${input.caseCode}-${Date.now()}`,
      caseCode: input.caseCode,
      triggeredCondition: 'system_arrears_negative',
      originalArrears: input.systemArrears,
      transferredPenalty,
      adjustedArrears: 0,
      adjustedAt: input.nowIso,
      agentVersion: LITIGATION_AGENT_VERSION,
      rolledBack: false,
    },
    reason: `025 Agent 已后台直接改账（无事前审批）：将负欠款 ¥${input.systemArrears.toLocaleString()} 的多出部分 ¥${transferredPenalty.toLocaleString()} 全额转违约金并调平归零。`,
  };
}

export function rollbackRevenueAdjustment025(
  record: RevenueAdjustmentRecord,
  nowIso: string
): RevenueAdjustmentRecord {
  return {
    ...record,
    rolledBack: true,
    rolledBackAt: nowIso,
  };
}

// ---------------------------------------------------------------------------
// 6 项时效规则 + 梯度提醒（剩 15 天 → 剩 7 天通知责任人 → 到期升级）+ 有效进展识别
// ---------------------------------------------------------------------------

export function resolveSlaReminderTier(remainingDays: number): SlaReminderTier {
  if (remainingDays <= 0) return 'overdue_escalate';
  if (remainingDays <= 7) return 'escalate_7d';
  if (remainingDays <= 15) return 'warn_15d';
  return 'normal';
}

export function evaluateLitigationSla(input: {
  key: LitigationSlaRuleKey;
  /** 起算日（YYYY-MM-DD）：用印→立案必须传「用印完成寄出日」，不含排队时间。 */
  startDate: string;
  referenceDate: string;
  paidBeforeDeadline?: boolean;
  systemArrears?: number;
}): LitigationSlaEvaluation {
  const elapsedDays = Math.max(0, diffNaturalDays(input.startDate, input.referenceDate));

  if (input.key === 'judgment_to_exec_20d' || input.key === 'mediation_to_exec_3d') {
    const post = evaluatePostJudgmentChain({
      docType: input.key === 'mediation_to_exec_3d' ? 'mediation' : 'judgment',
      docDate: input.startDate,
      repaymentDueDate: input.key === 'mediation_to_exec_3d' ? input.startDate : undefined,
      paidBeforeDeadline: input.paidBeforeDeadline,
      systemArrears: input.systemArrears,
    });
    const limitDays = input.key === 'mediation_to_exec_3d' ? 3 : 20;
    const remainingDays = limitDays - elapsedDays;
    if (!post.shouldTriggerExecutionReminder) {
      return {
        key: input.key,
        label: input.key === 'mediation_to_exec_3d' ? '调解书 → 强执（+3天缓冲）' : '判决 → 强执（20天）',
        startDate: input.startDate,
        limitDays,
        elapsedDays,
        remainingDays,
        tier: 'normal',
        truncated: true,
        note: post.summary,
      };
    }
    return {
      key: input.key,
      label: input.key === 'mediation_to_exec_3d' ? '调解书 → 强执（+3天缓冲）' : '判决 → 强执（20天）',
      startDate: input.startDate,
      limitDays,
      elapsedDays,
      remainingDays,
      tier: resolveSlaReminderTier(remainingDays),
      note: post.summary,
    };
  }

  const META: Record<
    Exclude<LitigationSlaRuleKey, 'judgment_to_exec_20d' | 'mediation_to_exec_3d'>,
    { label: string; limitDays: number; note: string }
  > = {
    exit_sheet_timer: {
      label: '退场单三年时效计时',
      limitDays: 1095,
      note: '同一合同最后一台退场单签署日：-15 天触发 → +15 天未回款起算三年时效；多合同独立。',
    },
    force_910d: {
      label: '910 自然日强制发起（280）',
      limitDays: 910,
      note: '同一案件最后一笔退场单签署日起算 910 自然日；发律师函/催收不重算。',
    },
    seal_to_filing_60d: {
      label: '用印完成 → 立案（60天 SLA）',
      limitDays: 60,
      note: '自用印完成（盖章、材料寄出）起算 60 天；申请到盖章的排队时间不计入。',
    },
    filing_to_judgment_180d: {
      label: '立案 → 判决（180天跟进）',
      limitDays: 180,
      note: '自立案受理日起 180 天内部跟进。',
    },
  };

  const cfg = META[input.key];
  const remainingDays = cfg.limitDays - elapsedDays;
  return {
    key: input.key,
    label: cfg.label,
    startDate: input.startDate,
    limitDays: cfg.limitDays,
    elapsedDays,
    remainingDays,
    tier: resolveSlaReminderTier(remainingDays),
    note: cfg.note,
  };
}

/** 规则：仅回「收到」不算有效进展，不得无限延长时效。 */
export function isMeaningfulProgressReply(reply: string): boolean {
  const clean = reply.trim().replace(/[。！!，,\s]+/g, '');
  if (!clean) return false;
  if (
    /^(收到|好的|好|知道了|明白|了解|已阅|ok|okay|copy|嗯|行|是的|收到啦|收到谢谢)$/i.test(
      clean
    )
  ) {
    return false;
  }
  return clean.length >= 4;
}

// ---------------------------------------------------------------------------
// 全局例外处理器（撤诉 / 随时回款 / 报销退费 111 / 多场景用印 009）
// ---------------------------------------------------------------------------

export function createGlobalExceptionRecord(input: {
  kind: GlobalExceptionKind;
  actorName: string;
  at: string;
  triggeredAtStepId?: string;
  detail: string;
  hearingStarted?: boolean;
  isExcessFeeRefund?: boolean;
}): GlobalExceptionRecord {
  if (input.kind === 'withdraw_suit') {
    const hearingStarted = Boolean(input.hearingStarted);
    return {
      id: `ex-wd-${Date.now()}`,
      kind: 'withdraw_suit',
      triggeredAtStepId: input.triggeredAtStepId,
      summary: hearingStarted
        ? '全局例外·撤诉（已开庭：需律师同意且涉律师费）'
        : '全局例外·撤诉（未开庭：可直接走撤案）',
      detail: `${input.detail.trim()}（提示：当前系统撤诉后状态将直接变为「完结」不可再跟进，T04 合并策略待确认）。`,
      actorName: input.actorName,
      at: input.at,
      lawyerConsentRequired: hearingStarted,
      attorneyFeeAtRisk: hearingStarted,
    };
  }

  if (input.kind === 'expense_or_refund_111') {
    const isRefund = Boolean(input.isExcessFeeRefund);
    return {
      id: `ex-fee-${Date.now()}`,
      kind: 'expense_or_refund_111',
      triggeredAtStepId: input.triggeredAtStepId,
      summary: isRefund
        ? '全局例外·111 退费登记（多余诉讼费退回＝退费，非回款）'
        : '全局例外·111 费用报销申请',
      detail: input.detail.trim(),
      actorName: input.actorName,
      at: input.at,
      refundNotRepayment: isRefund,
    };
  }

  if (input.kind === 'multi_scene_seal_009') {
    return {
      id: `ex-seal-${Date.now()}`,
      kind: 'multi_scene_seal_009',
      triggeredAtStepId: input.triggeredAtStepId,
      summary: '全局例外·复用 009 用印申请（撤诉/强执/结案等多场景）',
      detail: input.detail.trim(),
      actorName: input.actorName,
      at: input.at,
    };
  }

  return {
    id: `ex-pay-${Date.now()}`,
    kind: 'ad_hoc_repayment',
    triggeredAtStepId: input.triggeredAtStepId,
    summary: '全局例外·随时回款登记（直达 015/020 核销）',
    detail: input.detail.trim(),
    actorName: input.actorName,
    at: input.at,
  };
}

/** 014 败诉 121 → 500/502 单据构建（不做比例计算，一律人工审批）与部分胜诉债权保留校验。 */
export function buildJudgmentOutcome014(input: {
  kind: JudgmentOutcomeMeta['kind'];
  docDate: string;
  repaymentDueDate?: string;
  claimAmount: number;
  supportedAmount: number;
  allocation502Note?: string;
}): JudgmentOutcomeMeta {
  if (input.kind === 'loss') {
    return {
      kind: 'loss',
      docDate: input.docDate,
      supportedAmount: 0,
      unsupportedClaimAmount: input.claimAmount,
      lossReliefPush: {
        relief500Amount: input.claimAmount,
        allocation502Note:
          input.allocation502Note?.trim() ||
          '败诉 121 已推送 500 减免与 502 责任分摊单据至财务人工审批（不做系统比例计算，按结案未结清）。',
        manualApprovalRequired: true,
      },
    };
  }

  if (input.kind === 'partial_win') {
    const unsupportedClaimAmount = Math.max(0, input.claimAmount - input.supportedAmount);
    return {
      kind: 'partial_win',
      docDate: input.docDate,
      supportedAmount: input.supportedAmount,
      unsupportedClaimAmount,
      unsupportedTag: unsupportedClaimAmount > 0 ? '裁判未支持' : undefined,
    };
  }

  return {
    kind: input.kind,
    docDate: input.docDate,
    repaymentDueDate: input.repaymentDueDate,
    supportedAmount: input.supportedAmount,
  };
}
