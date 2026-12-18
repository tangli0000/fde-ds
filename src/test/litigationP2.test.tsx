// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { LitigationNodeGatePanel } from '../components/LitigationNodeGatePanel';
import { SuperAgentWorkspace } from '../components/SuperAgentWorkspace';
import { mockApi } from '../mock/api';
import type { evaluateCaseClosure024 } from '../mock/litigationRules';
type CaseClosureEvaluation = ReturnType<typeof evaluateCaseClosure024>;
import type {
  CourtPoolReceipt,
  GlobalExceptionRecord,
  JudgmentOutcomeMeta,
  LitigationNodeActionPayload,
  PaymentAllocationPlan,
  RevenueAdjustmentRecord,
  WorkflowDetailResponse,
  WorkflowItem,
} from '../types/workflow';

if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb: FrameRequestCallback) =>
    window.setTimeout(() => cb(Date.now()), 16);
  window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
}
if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {};
}
if (!('ResizeObserver' in window)) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', {
    writable: true,
    value: NoopResizeObserver,
  });
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  return mockApi<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function makeP2Workflow(): WorkflowItem {
  return {
    id: 'wf-test-p2',
    code: 'WF-P2-9001',
    title: '恒昌设备欠款诉讼与回款结案',
    category: '诉讼全流程',
    superAgent: {
      agentId: 'agent-legal',
      name: '法务智流',
      title: '诉讼与回款跟进专员',
      processType: '诉讼主轨流程',
      persona: '协助推进诉讼缴费、判决、回款拆账与结案调账',
      quickPrompts: ['核对回款拆账'],
    },
    priority: '高优',
    stage: 'pending_action',
    engineState: 'running',
    slaState: 'normal',
    slaRemainingText: '正常推进中',
    currentStageDwellHours: 4,
    avgExpectedStageHours: 24,
    instanceSummary: '进入缴费、审理判决、法院回款池核销与结案调账阶段。',
    deductedArrearsAmount: 50000,
    linkedContracts: [
      {
        contractCode: 'HT-2023-0101',
        signedDate: '2023-01-01',
        salesAmount: 60000,
        preDeductionArrears: 32000,
        deductedArrears: 30000,
      },
      {
        contractCode: 'HT-2024-0615',
        signedDate: '2024-06-15',
        salesAmount: 40000,
        preDeductionArrears: 22000,
        deductedArrears: 20000,
      },
    ],
    metrics: [{ label: '减免后欠款合计', value: '¥50,000', highlight: 'warning' }],
    h5Fields: [],
    steps: [
      {
        id: 'step-012',
        index: 1,
        stageTag: '012',
        title: '发起诉讼缴费与报销申请',
        nodeType: 'HUMAN',
        assigneeName: '诉讼专员',
        assigneeRole: '诉讼专员',
        isMyStep: false,
        status: 'completed',
      },
      {
        id: 'step-014',
        index: 2,
        stageTag: '014',
        title: '开庭答辩与审理判决记录',
        nodeType: 'HUMAN',
        assigneeName: '外聘律师',
        assigneeRole: '外聘律所',
        isMyStep: false,
        status: 'completed',
      },
      {
        id: 'step-020-024',
        index: 3,
        title: '回款核销入账与结案归档',
        nodeType: 'HUMAN',
        assigneeName: '财务专员',
        assigneeRole: '财务专员',
        isMyStep: true,
        status: 'active',
      },
    ],
    anomaly: {
      active: false,
      severity: 'warning',
      title: '',
      detail: '',
      detectedAt: '',
      suggestedAction: '',
    },
    autoReminderLog: ['今天 09:00 · [系统] 流程已进入回款核销阶段'],
    updatedAt: '今天 09:30',
  };
}

describe('P2 litigation rules: Global Exceptions, 012, 014, 017-020, and 023-025', () => {
  it('mounts GlobalExceptionDrawer outside the 3-button manager control group and records exceptions', async () => {
    const wf = makeP2Workflow();
    const captured: LitigationNodeActionPayload[] = [];
    const onExec = vi.fn(async (_wfId: string, payload: LitigationNodeActionPayload) => {
      captured.push(payload);
      return { ok: true, message: '全局例外已登记留痕。' };
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={wf}
          messages={[
            {
              id: 'm-1',
              role: 'agent',
              ownerRole: 'manager',
              content: '当前位于回款核销与结案归档节点。',
              timestamp: '09:30',
            },
          ]}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
          onExecuteLitigationAction={onExec}
        />
      );
    });

    // Manager control group must still contain ONLY 3 buttons (推演/日志/督办)
    const group = container.querySelector('[role="group"][aria-label="流程操作控制"]');
    expect(group?.querySelectorAll('button').length).toBe(3);

    // Open Global Exception Drawer
    const triggerBtn = container.querySelector(
      '[data-testid="open-global-exception-drawer"]'
    ) as HTMLButtonElement | null;
    expect(triggerBtn).not.toBeNull();
    await act(async () => {
      triggerBtn?.click();
    });

    const drawer = container.querySelector('[data-testid="global-exception-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain('T04');

    // Check post-hearing withdrawal
    const hearingCheckbox = drawer?.querySelector(
      '[data-testid="exception-withdraw-hearing-started"]'
    ) as HTMLInputElement;
    const detailInput = drawer?.querySelector(
      '[data-testid="exception-detail-input"]'
    ) as HTMLTextAreaElement;
    const submitBtn = drawer?.querySelector(
      '[data-testid="exception-submit-btn"]'
    ) as HTMLButtonElement;

    await act(async () => {
      hearingCheckbox.click();
      setInputValue(detailInput, '客户达成庭外和解并已付清部分款项，拟申请撤诉');
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(captured[0]).toMatchObject({
      action: 'global_exception_trigger',
      kind: 'withdraw_suit',
      hearingStarted: true,
    });

    // Switch to 111 refund (must be marked refundNotRepayment)
    const refundKindBtn = drawer?.querySelector(
      '[data-testid="exception-kind-expense_or_refund_111"]'
    ) as HTMLButtonElement;
    await act(async () => {
      refundKindBtn.click();
    });
    const detailInput2 = drawer?.querySelector(
      '[data-testid="exception-detail-input"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(detailInput2, '法院减半退还诉讼费 1200 元');
    });
    await act(async () => {
      submitBtn.click();
    });
    expect(captured[1]).toMatchObject({
      action: 'global_exception_trigger',
      kind: 'expense_or_refund_111',
      isExcessFeeRefund: true,
    });

    // Escape closes drawer
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(triggerBtn?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => root.unmount());
    container.remove();

    // Verify backend API global_exception_trigger flags
    const apiWithdraw = await postJson<{
      ok: boolean;
      record: GlobalExceptionRecord;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'global_exception_trigger',
      kind: 'withdraw_suit',
      detail: '开庭后达成全额和解，经律师书面同意申请撤诉',
      hearingStarted: true,
    });
    expect(apiWithdraw.ok).toBe(true);
    expect(apiWithdraw.record.lawyerConsentRequired).toBe(true);
    expect(apiWithdraw.record.attorneyFeeAtRisk).toBe(true);

    const apiRefund = await postJson<{
      ok: boolean;
      record: GlobalExceptionRecord;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'global_exception_trigger',
      kind: 'expense_or_refund_111',
      detail: '退回多缴诉讼费 850 元',
      isExcessFeeRefund: true,
    });
    expect(apiRefund.ok).toBe(true);
    expect(apiRefund.record.refundNotRepayment).toBe(true);
  });

  it('enforces 012 pre-payment arrears guard and separate 111 fee approval streams', async () => {
    const blocked = await postJson<{
      ok: boolean;
      guard: {
        canProceedDirectly: boolean;
        stopPaymentAlert: boolean;
        separateApprovalTrack: string;
        reason: string;
      };
    }>('/api/workflows/wf-1120/litigation-action', {
      action: 'payment_fee_012_guard',
      feeType: 'litigation_fee',
      systemArrears: 0,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.guard.canProceedDirectly).toBe(false);
    expect(blocked.guard.stopPaymentAlert).toBe(true);
    expect(blocked.guard.separateApprovalTrack).toContain('诉讼费');
    expect(blocked.guard.reason).toContain('负责律师');

    const allowed = await postJson<{
      ok: boolean;
      guard: {
        canProceedDirectly: boolean;
        separateApprovalTrack: string;
      };
    }>('/api/workflows/wf-1120/litigation-action', {
      action: 'payment_fee_012_guard',
      feeType: 'attorney_fee',
      systemArrears: 15000,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.guard.canProceedDirectly).toBe(true);
    expect(allowed.guard.separateApprovalTrack).toContain('律师费');
  });

  it('enforces 014 partial-win unsupported debt preservation, mediation +3d timeline, and 121 loss 500/502 manual push', async () => {
    const partialRes = await postJson<{
      ok: boolean;
      outcome: JudgmentOutcomeMeta;
      slaEval: { key: string; startDate: string; limitDays: number } | null;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'judgment_014_record',
      kind: 'partial_win',
      docDate: '2026-04-01',
      claimAmount: 50000,
      supportedAmount: 38000,
    });
    expect(partialRes.ok).toBe(true);
    expect(partialRes.outcome.unsupportedClaimAmount).toBe(12000);
    expect(partialRes.outcome.unsupportedTag).toBe('裁判未支持');
    expect(partialRes.slaEval?.key).toBe('judgment_to_exec_20d');
    expect(partialRes.slaEval?.startDate).toBe('2026-04-01');
    expect(partialRes.slaEval?.limitDays).toBe(20);

    const mediationRes = await postJson<{
      ok: boolean;
      outcome: JudgmentOutcomeMeta;
      slaEval: { key: string; startDate: string; limitDays: number } | null;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'judgment_014_record',
      kind: 'mediation',
      docDate: '2026-04-01',
      repaymentDueDate: '2026-04-20',
      claimAmount: 50000,
      supportedAmount: 45000,
      paidBeforeDeadline: false,
    });
    expect(mediationRes.ok).toBe(true);
    expect(mediationRes.outcome.kind).toBe('mediation');
    expect(mediationRes.slaEval?.key).toBe('mediation_to_exec_3d');
    expect(mediationRes.slaEval?.startDate).toBe('2026-04-20');
    expect(mediationRes.slaEval?.limitDays).toBe(3);

    const lossRes = await postJson<{
      ok: boolean;
      outcome: JudgmentOutcomeMeta;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'judgment_014_record',
      kind: 'loss',
      docDate: '2026-04-05',
      claimAmount: 50000,
      supportedAmount: 0,
      allocation502Note: '退场单未签举证不足，交销管与财务人工审批',
    });
    expect(lossRes.ok).toBe(true);
    expect(lossRes.outcome.lossReliefPush?.manualApprovalRequired).toBe(true);
    expect(lossRes.outcome.lossReliefPush?.relief500Amount).toBe(50000);
    expect(lossRes.outcome.lossReliefPush?.allocation502Note).toContain('退场单未签');
  });

  it('enforces 017 immutable deduplicated court pool, oldest-contract-first allocation, suspense unclaimed, and 020 finance confirm', async () => {
    const serial = `POOL-P2-${Date.now()}`;
    const reg = await postJson<{
      ok: boolean;
      receipt: CourtPoolReceipt;
      previewPlan: PaymentAllocationPlan;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-1042/litigation-action', {
      action: 'court_pool_017_register',
      serialNo: serial,
      amount: 9999999,
      receivedDate: '2026-04-10',
      source: 'court_pool',
    });
    expect(reg.ok).toBe(true);
    expect(reg.receipt.locked).toBe(true);
    expect(reg.receipt.financeConfirmed).toBe(false);
    expect(reg.previewPlan.amountConserved).toBe(true);
    expect(reg.previewPlan.suspenseUnclaimedAmount).toBeGreaterThan(0);

    // Oldest contract (earliest signedDate) is allocated first
    const dates = reg.previewPlan.lines.map((l) => l.signedDate);
    expect(dates).toEqual([...dates].sort());
    expect(reg.previewPlan.lines[0].arrearsAfter).toBe(0);

    // Duplicate registration with same serialNo|amount|receivedDate must fail
    await expect(
      postJson('/api/workflows/wf-1042/litigation-action', {
        action: 'court_pool_017_register',
        serialNo: serial,
        amount: 9999999,
        receivedDate: '2026-04-10',
        source: 'court_pool',
      })
    ).rejects.toThrow();

    // 020 finance confirmation deducts contract arrears & locks confirmed state
    const confirmed = await postJson<{
      ok: boolean;
      plan: PaymentAllocationPlan;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-1042/litigation-action', {
      action: 'allocation_020_confirm',
      receiptUniqueKey: reg.receipt.uniqueKey,
    });
    expect(confirmed.ok).toBe(true);
    expect(confirmed.plan.financeConfirmed).toBe(true);
    expect(
      confirmed.detail.workflow.courtReceipts?.find((r) => r.uniqueKey === reg.receipt.uniqueKey)
        ?.financeConfirmed
    ).toBe(true);
    expect(confirmed.detail.workflow.deductedArrearsAmount).toBe(0);

    // Duplicate 020 confirmation rejected
    await expect(
      postJson('/api/workflows/wf-1042/litigation-action', {
        action: 'allocation_020_confirm',
        receiptUniqueKey: reg.receipt.uniqueKey,
      })
    ).rejects.toThrow();
  });

  it('enforces 023-024 lawyer-first closure & 501 reward pool, plus 025 negative-arrears direct adjustment and per-case rollback', async () => {
    // 024 MUST block auto-close when lawyer has NOT given feedback, even if systemArrears === 0
    const blockedClose = await postJson<{
      ok: boolean;
      closureResult: CaseClosureEvaluation;
    }>('/api/workflows/wf-1042/litigation-action', {
      action: 'closure_024_update',
      closureLabel: 'closed_settled',
      triggeredByLawyerFeedback: false,
      systemArrears: 0,
    });
    expect(blockedClose.ok).toBe(false);
    expect(blockedClose.closureResult.allowed).toBe(false);

    // 023 terminated -> 501 reward pool with lawyer feedback
    const terminated = await postJson<{
      ok: boolean;
      closureResult: CaseClosureEvaluation;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-1042/litigation-action', {
      action: 'closure_024_update',
      closureLabel: 'terminated_reward_pool',
      triggeredByLawyerFeedback: true,
      systemArrears: 42000,
    });
    expect(terminated.ok).toBe(true);
    expect(terminated.closureResult.directWriteBackOnly).toBe(true);
    expect(terminated.closureResult.periodicMonitoringDisabled).toBe(true);
    expect(terminated.closureResult.forbidOperationalSettleFlag).toBe(true);
    expect(terminated.detail.workflow.closureLabel).toBe('terminated_reward_pool');

    // 025 MUST NOT trigger when systemArrears >= 0
    const nonNegative = await postJson<{ ok: boolean }>('/api/workflows/wf-1042/litigation-action', {
      action: 'revenue_025_adjust',
      mode: 'execute',
      systemArrears: 0,
    });
    expect(nonNegative.ok).toBe(false);

    // 025 executes directly when systemArrears < 0, then rolls back cleanly
    const adjusted = await postJson<{
      ok: boolean;
      record: RevenueAdjustmentRecord;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-1042/litigation-action', {
      action: 'revenue_025_adjust',
      mode: 'execute',
      systemArrears: -3200,
    });
    expect(adjusted.ok).toBe(true);
    expect(adjusted.record.originalArrears).toBe(-3200);
    expect(adjusted.record.transferredPenalty).toBe(3200);
    expect(adjusted.record.adjustedArrears).toBe(0);
    expect(adjusted.detail.workflow.deductedArrearsAmount).toBe(0);

    const rolledBack = await postJson<{
      ok: boolean;
      record: RevenueAdjustmentRecord;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-1042/litigation-action', {
      action: 'revenue_025_adjust',
      mode: 'rollback',
      recordId: adjusted.record.id,
    });
    expect(rolledBack.ok).toBe(true);
    expect(rolledBack.record.rolledBack).toBe(true);
    expect(rolledBack.detail.workflow.deductedArrearsAmount).toBe(-3200);
  });

  it('renders all P2 tabs (012, 014, 020, 024) inside LitigationNodeGatePanel and dispatches actions', async () => {
    const wf = makeP2Workflow();
    const calls: LitigationNodeActionPayload[] = [];
    const onExec = vi.fn(async (_id: string, payload: LitigationNodeActionPayload) => {
      calls.push(payload);
      return { ok: true, message: '操作已执行' };
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <LitigationNodeGatePanel workflow={wf} onExecuteLitigationAction={onExec} />
      );
    });

    // All 4 P2 tabs are detected (step 3 detects both 020 and 024)
    expect(container.querySelector('[data-gate-tab="012"]')).not.toBeNull();
    expect(container.querySelector('[data-gate-tab="014"]')).not.toBeNull();
    expect(container.querySelector('[data-gate-tab="020"]')).not.toBeNull();
    expect(container.querySelector('[data-gate-tab="024"]')).not.toBeNull();

    // Switch to 012 and trigger guard
    await act(async () => {
      (container.querySelector('[data-gate-tab="012"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="gate-panel-012"]')).not.toBeNull();
    await act(async () => {
      (container.querySelector('[data-testid="fee-012-check-btn"]') as HTMLButtonElement).click();
    });
    expect(calls.at(-1)?.action).toBe('payment_fee_012_guard');

    // Switch to 014 and submit judgment
    await act(async () => {
      (container.querySelector('[data-gate-tab="014"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="gate-panel-014"]')).not.toBeNull();
    await act(async () => {
      (container.querySelector('[data-testid="judgment-014-submit"]') as HTMLButtonElement).click();
    });
    expect(calls.at(-1)?.action).toBe('judgment_014_record');

    // Switch to 020 and register court pool receipt
    await act(async () => {
      (container.querySelector('[data-gate-tab="020"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="gate-panel-020"]')).not.toBeNull();
    await act(async () => {
      (
        container.querySelector('[data-testid="pool-017-register-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(calls.at(-1)?.action).toBe('court_pool_017_register');

    // Switch to 024 and execute 025 negative arrears adjustment
    await act(async () => {
      (container.querySelector('[data-gate-tab="024"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="gate-panel-024"]')).not.toBeNull();
    await act(async () => {
      (
        container.querySelector('[data-testid="revenue-025-execute-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(calls.at(-1)).toMatchObject({
      action: 'revenue_025_adjust',
      mode: 'execute',
      systemArrears: -3200,
    });

    await act(async () => root.unmount());
    container.remove();
  });
});
