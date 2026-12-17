import { describe, expect, it } from 'vitest';
import type { CourtPoolReceipt, LinkedContractDebt } from '../types/workflow';
import {
  LITIGATION_PENDING_CONFIG,
  allocatePaymentOldestContractFirst,
  buildCourtReceiptUniqueKey,
  buildJudgmentOutcome014,
  createGlobalExceptionRecord,
  evaluateAutoTrigger279,
  evaluateCaseClosure024,
  evaluateCourtReview011,
  evaluateFilingGates010,
  evaluateFirmDispatchR7,
  evaluateLitigationSla,
  evaluatePaymentFeeGuard012,
  executeRevenueAdjustment025,
  getSupplementGuidance008,
  isMeaningfulProgressReply,
  registerCourtPoolReceipt017,
  rollbackRevenueAdjustment025,
  sumMergedDeductedArrears,
  validateSupplementFeedback007,
} from './litigationRules';
import { buildIntakeBlueprint, listContracts } from './legal';
import { mockApi } from './api';
import type { WorkflowItem } from '../types/workflow';

describe('P0 litigationRules engine (real rules alignment)', () => {
  const mergedContracts: LinkedContractDebt[] = [
    {
      contractCode: 'HT-2024-0201',
      signedDate: '2024-06-15',
      lastExitSignedDate: '2024-07-01',
      salesAmount: 20000,
      preDeductionArrears: 5000,
      deductedArrears: 4000,
    },
    {
      contractCode: 'HT-2023-0105',
      signedDate: '2023-08-10',
      lastExitSignedDate: '2024-05-01',
      salesAmount: 15000,
      preDeductionArrears: 3500,
      deductedArrears: 3000,
    },
  ];

  it('279/280 triggers strictly on latest exit sheet + 910 natural days without reset, and routes >=6000 vs <6000', () => {
    expect(sumMergedDeductedArrears(mergedContracts)).toBe(7000);

    // 2024-07-01 + 909 days = 2026-12-27 -> not yet triggered
    const notYet = evaluateAutoTrigger279({
      triggerSource: '280_910d_expiry',
      contracts: mergedContracts,
      referenceDate: '2026-12-27',
    });
    expect(notYet.triggered).toBe(false);

    // 2024-07-01 + 910 days = 2026-12-28 -> triggered even if lawyer letter sent yesterday
    const over6000 = evaluateAutoTrigger279({
      triggerSource: '280_910d_expiry',
      contracts: mergedContracts,
      referenceDate: '2026-12-28',
      lastCollectionOrLetterDate: '2026-12-20',
    });
    expect(over6000.triggered).toBe(true);
    expect(over6000.nextNodeCode).toBe('003');
    expect(over6000.triage?.needsStoreManagerApproval).toBe(false);
    expect(over6000.triage?.requiresLegalAddSign).toBe(false);
    expect(over6000.mobileNoticeCard?.purpose).toBe('prep_only_not_approval');
    expect(over6000.mobileNoticeCard?.misTriggerPolicyNote).toContain('定金自担');

    // <6000 -> routes to store self-litigation + 002 approval (no legal add-sign)
    const under6000 = evaluateAutoTrigger279({
      triggerSource: '280_910d_expiry',
      contracts: [mergedContracts[1]], // 3000 < 6000, exit date 2024-05-01
      referenceDate: '2026-11-01',
    });
    expect(under6000.triggered).toBe(true);
    expect(under6000.nextNodeCode).toBe('002_store');
    expect(under6000.triage?.track).toBe('store');
    expect(under6000.triage?.requiresLegalAddSign).toBe(false);

    // 282 / 283 remain unimplemented interfaces
    expect(
      evaluateAutoTrigger279({
        triggerSource: '282_major_accident',
        contracts: mergedContracts,
        referenceDate: '2026-12-28',
      }).implemented
    ).toBe(false);
    expect(
      evaluateAutoTrigger279({
        triggerSource: '283_commercial_bill_dishonor',
        contracts: mergedContracts,
        referenceDate: '2026-12-28',
      }).implemented
    ).toBe(false);
  });

  it('003/005 R7 cascades on explicit reject/conflict, flags city mismatch, and NEVER auto-reassigns on timeout', () => {
    const candidates = [
      { firmName: '之江律师事务所', region: '浙江', firstChoiceOrder: 1, effectScore: 79, quadrant: 'core_main' as const },
      { firmName: '京衡律师事务所', region: '浙江', firstChoiceOrder: 2, effectScore: 86, quadrant: 'efficient_idle' as const },
    ];

    const mismatch = evaluateFirmDispatchR7({
      fulfillmentCity: '宁波',
      storeCity: '杭州',
      candidatesInRegion: candidates,
      currentChoiceIndex: 0,
      event: 'initial_assign',
    });
    expect(mismatch.assignedFirmName).toBe('之江律师事务所');
    expect(mismatch.requiresSpecialistConfirm).toBe(true);

    const timeout = evaluateFirmDispatchR7({
      fulfillmentCity: '杭州',
      storeCity: '杭州',
      candidatesInRegion: candidates,
      currentChoiceIndex: 0,
      event: 'timeout_no_reply',
    });
    expect(timeout.autoReassigned).toBe(false);
    expect(timeout.notifySpecialistOnly).toBe(true);
    expect(timeout.assignedFirmName).toBe('之江律师事务所');

    const conflict = evaluateFirmDispatchR7({
      fulfillmentCity: '杭州',
      storeCity: '杭州',
      candidatesInRegion: candidates,
      currentChoiceIndex: 0,
      event: 'conflict_found',
    });
    expect(conflict.autoReassigned).toBe(true);
    expect(conflict.assignedFirmName).toBe('京衡律师事务所');
    expect(conflict.routeTag).toBe('R7->003');

    // Sole primary firm queues without backup
    const soleQueue = evaluateFirmDispatchR7({
      fulfillmentCity: '上海',
      storeCity: '上海',
      candidatesInRegion: [candidates[0]],
      currentChoiceIndex: 0,
      event: 'explicit_reject',
    });
    expect(soleQueue.queuedAtPrimaryOnly).toBe(true);
    expect(soleQueue.autoReassigned).toBe(false);
  });

  it('007/008 validates detailed missing feedback and maps exact supplement responsibility chains', () => {
    expect(validateSupplementFeedback007('资料不全').ok).toBe(false);
    expect(validateSupplementFeedback007('退场单第2页缺承租方签章，需补物流单').ok).toBe(true);

    expect(getSupplementGuidance008('exit_sheet_unsigned').requiredMaterial).toContain('物流单');
    expect(getSupplementGuidance008('damage_sheet_unsigned').requiredMaterial).toContain('采购配件发票');
    expect(getSupplementGuidance008('id_card').ownerChain).toContain('公安调取');
  });

  it('010 enforces G03 mandatory docs and G04 amount consistency, 011 distinguishes material vs jurisdiction rejection', () => {
    const failedBoth = evaluateFilingGates010({
      submittedDocs: ['起诉状', '委托合同'],
      filingClaimAmount: 100000,
      contractSettlementAmount: 120000,
    });
    expect(failedBoth.passed).toBe(false);
    expect(failedBoth.g03Passed).toBe(false);
    expect(failedBoth.g04Passed).toBe(false);
    expect(failedBoth.missingMandatoryDocs).toEqual(['授权委托书', '证据目录', '主体材料']);

    const passed = evaluateFilingGates010({
      submittedDocs: ['起诉状', '委托合同', '授权委托书', '证据目录', '主体材料'],
      filingClaimAmount: 120000,
      contractSettlementAmount: 120000,
    });
    expect(passed.passed).toBe(true);

    const pendingNotice = evaluateCourtReview011({ outcome: 'accepted_pending_notice', track: 'legal' });
    expect(pendingNotice.caseStatusLabel).toBe('已建案待受理');

    const matReject = evaluateCourtReview011({ outcome: 'rejected_material', track: 'legal' });
    expect(matReject.action).toBe('resubmit_same_case');
    expect(matReject.keepCaseNumberAndHistory).toBe(true);

    const jurReject = evaluateCourtReview011({ outcome: 'rejected_jurisdiction', track: 'legal' });
    expect(jurReject.action).toBe('close_and_create_new_case');
    expect(jurReject.keepCaseNumberAndHistory).toBe(false);
  });

  it('012 stops fee payment when system arrears already zero and separates attorney vs litigation fee tracks', () => {
    const stopped = evaluatePaymentFeeGuard012({ systemArrears: 0, feeType: 'litigation_fee' });
    expect(stopped.stopPaymentAlert).toBe(true);
    expect(stopped.canProceedDirectly).toBe(false);

    const ok = evaluatePaymentFeeGuard012({ systemArrears: 50000, feeType: 'attorney_fee' });
    expect(ok.canProceedDirectly).toBe(true);
    expect(ok.separateApprovalTrack).toContain('律师费');
  });

  it('017-020 blocks duplicate receipts by uniqueKey and allocates oldest contract first with strict amount conservation', () => {
    const existing: CourtPoolReceipt[] = [];
    const reg1 = registerCourtPoolReceipt017(existing, {
      serialNo: 'BK-20261201-001',
      amount: 8500,
      receivedDate: '2026-12-01',
      caseCode: 'CASE-2026-1201',
      source: 'court_pool',
      financeConfirmed: true,
    });
    expect(reg1.ok).toBe(true);
    expect(reg1.receipt?.uniqueKey).toBe(buildCourtReceiptUniqueKey('BK-20261201-001', 8500, '2026-12-01'));
    expect(reg1.receipt?.locked).toBe(true);
    existing.push(reg1.receipt!);

    const dup = registerCourtPoolReceipt017(existing, {
      serialNo: 'BK-20261201-001',
      amount: 8500,
      receivedDate: '2026-12-01',
      source: 'court_pool',
      financeConfirmed: false,
    });
    expect(dup.ok).toBe(false);
    expect(dup.duplicate).toBe(true);

    // 8500 against HT-2023-0105 (3000, oldest) + HT-2024-0201 (4000, newer) -> 3000 + 4000 + 1500 suspense
    const plan = allocatePaymentOldestContractFirst({
      receipt: reg1.receipt!,
      contracts: mergedContracts,
    });
    expect(plan.amountConserved).toBe(true);
    expect(plan.lines[0].contractCode).toBe('HT-2023-0105');
    expect(plan.lines[0].allocatedAmount).toBe(3000);
    expect(plan.lines[1].contractCode).toBe('HT-2024-0201');
    expect(plan.lines[1].allocatedAmount).toBe(4000);
    expect(plan.suspenseUnclaimedAmount).toBe(1500);
  });

  it('024 forbids auto-closure on zero arrears without lawyer feedback; 025 auto-transfers negative arrears to penalty with rollback', () => {
    const blockedClosure = evaluateCaseClosure024({
      closureLabel: 'closed_settled',
      triggeredByLawyerFeedback: false,
      systemArrears: 0,
      judgmentAmount: 70000,
      recoveredAmount: 50000,
    });
    expect(blockedClosure.allowed).toBe(false);
    expect(blockedClosure.warning).toContain('律师费尾款');

    const terminatedClosure = evaluateCaseClosure024({
      closureLabel: 'terminated_reward_pool',
      triggeredByLawyerFeedback: true,
      systemArrears: 120000,
    });
    expect(terminatedClosure.allowed).toBe(true);
    expect(terminatedClosure.forbidOperationalSettleFlag).toBe(true);
    expect(terminatedClosure.periodicMonitoringDisabled).toBe(true);

    const revNoop = executeRevenueAdjustment025({
      caseCode: 'CASE-2026-1201',
      systemArrears: 0,
      nowIso: '2026-12-16T10:00:00Z',
    });
    expect(revNoop.executed).toBe(false);

    const revExec = executeRevenueAdjustment025({
      caseCode: 'CASE-2026-1201',
      systemArrears: -3200,
      nowIso: '2026-12-16T10:00:00Z',
    });
    expect(revExec.executed).toBe(true);
    expect(revExec.record?.transferredPenalty).toBe(3200);
    expect(revExec.record?.adjustedArrears).toBe(0);

    const rolledBack = rollbackRevenueAdjustment025(revExec.record!, '2026-12-16T11:00:00Z');
    expect(rolledBack.rolledBack).toBe(true);
    expect(rolledBack.rolledBackAt).toBe('2026-12-16T11:00:00Z');
  });

  it('evaluates 6 SLA gradient tiers, rejects bare 收到 replies, builds 014 outcomes, and handles global exceptions', () => {
    const sla15 = evaluateLitigationSla({
      key: 'seal_to_filing_60d',
      startDate: '2026-10-28',
      referenceDate: '2026-12-16', // 49 elapsed -> 11 remaining
    });
    expect(sla15.tier).toBe('warn_15d');

    const sla7 = evaluateLitigationSla({
      key: 'seal_to_filing_60d',
      startDate: '2026-10-22',
      referenceDate: '2026-12-16', // 55 elapsed -> 5 remaining
    });
    expect(sla7.tier).toBe('escalate_7d');

    const slaOverdue = evaluateLitigationSla({
      key: 'force_910d',
      startDate: '2024-05-01',
      referenceDate: '2026-12-16',
    });
    expect(slaOverdue.tier).toBe('overdue_escalate');

    expect(isMeaningfulProgressReply('收到')).toBe(false);
    expect(isMeaningfulProgressReply('好的！')).toBe(false);
    expect(isMeaningfulProgressReply('已寄出用印件，顺丰单号 SF123456')).toBe(true);

    const loss014 = buildJudgmentOutcome014({
      kind: 'loss',
      docDate: '2026-12-10',
      claimAmount: 80000,
      supportedAmount: 0,
    });
    expect(loss014.lossReliefPush?.manualApprovalRequired).toBe(true);

    const partial014 = buildJudgmentOutcome014({
      kind: 'partial_win',
      docDate: '2026-12-10',
      claimAmount: 80000,
      supportedAmount: 60000,
    });
    expect(partial014.unsupportedClaimAmount).toBe(20000);
    expect(partial014.unsupportedTag).toBe('裁判未支持');

    const withdraw = createGlobalExceptionRecord({
      kind: 'withdraw_suit',
      actorName: '林知远',
      at: '10:30',
      detail: '客户已私下协商结清',
      hearingStarted: true,
    });
    expect(withdraw.lawyerConsentRequired).toBe(true);
    expect(withdraw.attorneyFeeAtRisk).toBe(true);

    const refund = createGlobalExceptionRecord({
      kind: 'expense_or_refund_111',
      actorName: '王蕾',
      at: '11:00',
      detail: '多余诉讼费退回 ¥1,200',
      isExcessFeeRefund: true,
    });
    expect(refund.refundNotRepayment).toBe(true);

    // All 8 pending items isolated
    expect(LITIGATION_PENDING_CONFIG.reasonOptions001.status).toBe('待确认');
    expect(LITIGATION_PENDING_CONFIG.reasonOptions001.options).toHaveLength(4);
    expect(LITIGATION_PENDING_CONFIG.withdrawalClosureMergeT04.mergeToClosedSettled).toBe(false);
  });

  it('seeds 279 >=6000 (wf-1210) and <6000 (wf-1211) cases and aligns buildIntakeBlueprint with triage rules', async () => {
    await mockApi('/api/workflows/reset', { method: 'POST', body: '{}' });
    await mockApi('/api/session/switch-role', {
      method: 'POST',
      body: JSON.stringify({ role: 'manager' }),
    });

    const d10 = await mockApi<{ workflow: WorkflowItem }>('/api/workflows/wf-1210', undefined);
    expect(d10.workflow.litigationEntry).toBe('entry_2_auto_910d');
    expect(d10.workflow.triageDecision?.outcome).toBe('direct_assign');
    expect(d10.workflow.superAgent.agentId).toBe('agent-clock');

    const d11 = await mockApi<{ workflow: WorkflowItem }>('/api/workflows/wf-1211', undefined);
    expect(d11.workflow.litigationEntry).toBe('entry_2_auto_910d');
    expect(d11.workflow.litigationTrack).toBe('store');
    expect(d11.workflow.triageDecision?.outcome).toBe('auto_store_approve');
    expect(d11.workflow.steps[1].onRejectBehavior).toBe('void_application');

    const contract = listContracts('mandatory')[0];
    const blueprint = buildIntakeBlueprint({ contract, id: 'wf-p0-test', code: 'CASE-2026-P001' });
    expect(blueprint.steps).toHaveLength(7);
    expect(blueprint.triageDecision?.outcome).toBe('direct_assign');
    expect(blueprint.linkedContracts?.[0].contractCode).toBe(contract.code);
  });
});
