// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { DraftGuideWorkspace } from '../components/DraftGuideWorkspace';
import { H5TaskGuide } from '../components/H5TaskGuide';
import { LitigationNodeGatePanel } from '../components/LitigationNodeGatePanel';
import { SuperAgentWorkspace } from '../components/SuperAgentWorkspace';
import { mockApi } from '../mock/api';
import { LITIGATION_PENDING_CONFIG } from '../mock/litigationRules';
import { switchDemoRole } from '../mock/store';
import type {
  WorkflowDetailResponse,
  WorkflowDraftSession,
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

function make002Workflow(): WorkflowItem {
  return {
    id: 'wf-test-002',
    code: 'WF-TEST-002',
    title: '常州凯旋门店自诉申请',
    category: '门店自诉',
    superAgent: {
      agentId: 'agent-store',
      name: '小铺',
      title: '门店诉讼专员',
      processType: '门店自诉流程',
      persona: '协助门店发起并推进欠款诉讼',
      quickPrompts: ['查看当前进度'],
    },
    priority: '高优',
    stage: 'awaiting_approval',
    engineState: 'running',
    slaState: 'normal',
    slaRemainingText: '48h 内处理',
    currentStageDwellHours: 1,
    avgExpectedStageHours: 12,
    instanceSummary: '减免后欠款 ¥5,200，系统已按 6000 分诊阈值评估 AI 评分 92 分。',
    metrics: [
      { label: '减免后欠款合计', value: '¥5,200', highlight: 'warning' },
      { label: '6000 分诊阈值', value: '门店自诉', highlight: 'normal' },
      { label: 'AI 评分', value: '92 分', highlight: 'normal' },
      { label: '合并合同数', value: '2 份', highlight: 'normal' },
    ],
    h5Fields: [],
    steps: [
      {
        id: 'step-001',
        index: 1,
        stageTag: '001',
        title: '发起诉讼申请（多合同合并）',
        nodeType: 'HUMAN',
        assigneeName: '李门店商务',
        assigneeRole: '门店商务',
        isMyStep: false,
        status: 'completed',
        outputSummary: '原因：客户失联/长期拖欠；合并 2 份合同，合计 ¥5,200。',
      },
      {
        id: 'step-002',
        index: 2,
        stageTag: '002',
        title: '门店店长审批诉讼申请',
        nodeType: 'HUMAN',
        assigneeName: '周店长',
        assigneeRole: '门店店长',
        status: 'awaiting_approval',
        isMyStep: true,
        onRejectBehavior: 'void_application',
        triageGate: '6000_threshold',
        humanTask: '确认是否同意发起诉讼',
      },
      {
        id: 'step-005',
        index: 3,
        stageTag: '005',
        title: '律师确认案件需求',
        nodeType: 'HUMAN',
        assigneeName: '华东主力律所',
        assigneeRole: '外聘律所',
        isMyStep: false,
        status: 'pending',
      },
      {
        id: 'step-013',
        index: 4,
        stageTag: '013',
        title: '收到传票并提交开庭通知',
        nodeType: 'HUMAN',
        assigneeName: '华东主力律所',
        assigneeRole: '外聘律所',
        isMyStep: false,
        status: 'pending',
      },
    ],
    anomaly: {
      active: true,
      severity: 'warning',
      title: 'AI 评分提示 6000 阈值边界',
      detail: '内部预检提示',
      detectedAt: '今天 10:00',
      suggestedAction: '核对欠款金额',
    },
    autoReminderLog: [],
    updatedAt: '今天 10:00',
  };
}

describe('P1 litigation rules: 001 intake, 002 minimal approval, and 005-013 gates', () => {
  it('enforces 001 minimal intake UI (only 2 manual inputs, hidden upload, live multi-contract merge) and API creation', async () => {
    const templateWf = make002Workflow();
    let draftState: WorkflowDraftSession = {
      draftId: 'draft-store-1',
      agentId: 'agent-store',
      agentName: '小铺',
      templateWorkflowId: 'wf-0918',
      title: '常州凯旋门店自诉申请',
      priority: '高优',
      formData: {},
      attachments: [],
      messages: [
        {
          id: 'm-1',
          role: 'agent',
          ownerRole: 'executor',
          content: '已打开独立门店自诉 001 入口。',
          timestamp: '10:00',
        },
      ],
      templateWorkflow: templateWf,
      litigationEntry: 'entry_1_manual',
      litigationTrack: 'store',
      reason001: LITIGATION_PENDING_CONFIG.reasonOptions001.options[0],
      candidateContracts: [
        {
          contractCode: 'MD-2025-0612',
          signedDate: '2025-06-12',
          salesAmount: 14800,
          preDeductionArrears: 3200,
          deductedArrears: 2800,
          lastExitSignedDate: '2025-09-18',
        },
        {
          contractCode: 'MD-2025-1024',
          signedDate: '2025-10-24',
          salesAmount: 11200,
          preDeductionArrears: 2700,
          deductedArrears: 2400,
        },
        {
          contractCode: 'MD-2026-0215',
          signedDate: '2026-02-15',
          salesAmount: 16500,
          preDeductionArrears: 3900,
          deductedArrears: 3600,
        },
      ],
      selectedContractCodes: ['MD-2025-0612', 'MD-2025-1024'],
      autoIntakeMeta: {
        debtorName: '常州凯旋机械有限公司',
        fulfillmentCity: '江苏省常州市新北区',
        storeCity: '常州',
        storeName: '常州新北一店',
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const rerender = async () => {
      await act(async () => {
        root.render(
          <DraftGuideWorkspace
            draft={draftState}
            sending={false}
            launching={false}
            draftError={null}
            onUpdateDraft={(updater) => {
              draftState = updater(draftState);
            }}
            onSendDraftMessage={async () => {}}
            onLaunchWorkflow={async () => {}}
            onCancelDraft={() => {}}
          />
        );
      });
    };

    await rerender();

    const intakePanel = container.querySelector('[data-testid="intake-001-panel"]');
    expect(intakePanel).not.toBeNull();
    expect(intakePanel?.querySelector('[data-testid="intake-001-no-upload-note"]')).not.toBeNull();
    expect(intakePanel?.querySelector('input[type="file"]')).toBeNull();
    expect(intakePanel?.textContent).toContain('常州凯旋机械有限公司');
    expect(intakePanel?.textContent).toContain('5,200');

    const thirdCheckbox = intakePanel?.querySelector(
      '[data-testid="contract-merge-MD-2026-0215"]'
    ) as HTMLInputElement | null;
    expect(thirdCheckbox).not.toBeNull();
    await act(async () => {
      thirdCheckbox?.click();
    });
    await rerender();
    expect(draftState.selectedContractCodes).toContain('MD-2026-0215');
    expect(intakePanel?.textContent).toContain('8,800');

    await act(async () => root.unmount());
    container.remove();

    // API validation: missing reason001 rejected
    await expect(
      postJson('/api/workflows/create-instance', {
        templateWorkflowId: 'wf-0918',
        litigationEntry: 'entry_1_manual',
        litigationTrack: 'legal',
        linkedContracts: draftState.candidateContracts?.slice(0, 1),
        reason001: '',
      })
    ).rejects.toThrow();

    // API creation: strips 001 attachments, computes merged arrears, sets 002 awaiting_approval
    const createdBody = await postJson<{ createdId: string; detail: WorkflowDetailResponse }>(
      '/api/workflows/create-instance',
      {
        templateWorkflowId: 'wf-0918',
        litigationEntry: 'entry_1_manual',
        litigationTrack: 'legal',
        linkedContracts: draftState.candidateContracts,
        reason001: LITIGATION_PENDING_CONFIG.reasonOptions001.options[0],
        attachments: [{ name: 'should-be-stripped.pdf', sizeLabel: '12KB' }],
      }
    );
    const createdWf = createdBody.detail.workflow;
    expect(createdWf.deductedArrearsAmount).toBe(8800);
    expect(createdWf.uploadedFiles ?? []).toHaveLength(0);
    expect(createdWf.steps[0].status).toBe('completed');
    expect(createdWf.steps[1].status).toBe('awaiting_approval');
    expect(createdWf.steps[1].onRejectBehavior).toBe('void_application');
    expect(createdWf.steps[1].triageGate).toBe('6000_threshold');
  });

  it('enforces 002 minimal store-manager approval in SuperAgentWorkspace, H5TaskGuide, and API', async () => {
    const wf002 = make002Workflow();
    const onEngineTransition = vi.fn(async () => {});

    // 1. SuperAgentWorkspace 002 minimal approval
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={wf002}
          messages={[
            {
              id: 'a-1',
              role: 'agent',
              ownerRole: 'approver',
              content: '请确认诉讼申请。',
              timestamp: '10:01',
            },
          ]}
          role="approver"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={onEngineTransition}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
        />
      );
    });

    const card002 = container.querySelector('[data-testid="approver-002-minimal-card"]');
    expect(card002).not.toBeNull();
    expect(card002?.textContent).not.toContain('AI 审查');
    expect(card002?.textContent).not.toContain('AI 评分');
    expect(card002?.textContent).not.toContain('6000');
    expect(card002?.textContent).toContain('无审批时效约束');

    // Pass without entering any comment
    const passBtn = card002?.querySelector(
      '[data-testid="approver-002-pass"]'
    ) as HTMLButtonElement | null;
    expect(passBtn).not.toBeNull();
    await act(async () => {
      passBtn?.click();
    });
    expect(onEngineTransition).toHaveBeenCalledWith(wf002.id, {
      action: 'approve',
      stepId: 'step-002',
      reason: undefined,
    });

    // Reject requires mandatory reason
    const rejectToggle = card002?.querySelector(
      '[data-testid="approver-002-reject-toggle"]'
    ) as HTMLButtonElement | null;
    await act(async () => {
      rejectToggle?.click();
    });
    const rejectConfirm = card002?.querySelector(
      '[data-testid="approver-002-reject-confirm"]'
    ) as HTMLButtonElement | null;
    await act(async () => {
      rejectConfirm?.click();
    });
    expect(card002?.querySelector('[data-testid="approver-002-reject-error"]')).not.toBeNull();
    expect(onEngineTransition).toHaveBeenCalledTimes(1);

    const reasonInput = card002?.querySelector(
      '[data-testid="approver-002-reject-reason"]'
    ) as HTMLTextAreaElement | null;
    await act(async () => {
      if (reasonInput) setInputValue(reasonInput, '客户承诺本周五前全额结清，暂缓起诉');
    });
    await act(async () => {
      rejectConfirm?.click();
    });
    expect(onEngineTransition).toHaveBeenLastCalledWith(wf002.id, {
      action: 'reject',
      stepId: 'step-002',
      reason: '客户承诺本周五前全额结清，暂缓起诉',
    });

    await act(async () => root.unmount());
    container.remove();

    // 2. H5TaskGuide 002 minimal approval
    const h5Container = document.createElement('div');
    document.body.appendChild(h5Container);
    const h5Root = createRoot(h5Container);
    const onApproveNext = vi.fn(async () => {});
    const onRejectStep = vi.fn(async () => {});

    await act(async () => {
      h5Root.render(
        <H5TaskGuide
          workflow={wf002}
          role="approver"
          onCompleteStep={async () => {}}
          onApproveNext={onApproveNext}
          onRejectStep={onRejectStep}
          onBackToKanban={() => {}}
        />
      );
    });

    expect(h5Container.querySelector('[data-testid="h5-002-minimal-approval"]')).not.toBeNull();
    expect(h5Container.textContent).not.toContain('6000');
    expect(h5Container.textContent).not.toContain('AI 评分');
    expect(h5Container.textContent).toContain('无审批时效约束');

    // Empty reject blocked in H5
    const h5RejectToggle = h5Container.querySelector(
      '[data-testid="h5-002-reject-toggle"]'
    ) as HTMLButtonElement;
    await act(async () => {
      h5RejectToggle.click();
    });
    const h5RejectConfirm = h5Container.querySelector(
      '[data-testid="h5-002-reject-confirm"]'
    ) as HTMLButtonElement;
    await act(async () => {
      h5RejectConfirm.click();
    });
    expect(onRejectStep).not.toHaveBeenCalled();

    const h5RejectReason = h5Container.querySelector(
      '[data-testid="h5-002-reject-reason"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(h5RejectReason, '合同明细需门店先核销');
    });
    await act(async () => {
      h5RejectConfirm.click();
    });
    expect(onRejectStep).toHaveBeenCalledWith(wf002.id, 'step-002', '合同明细需门店先核销');

    await act(async () => h5Root.unmount());
    h5Container.remove();

    // 3. Backend API enforces mandatory reject reason on 002 void_application
    const created = await postJson<{ createdId: string; detail: WorkflowDetailResponse }>(
      '/api/workflows/create-instance',
      {
        templateWorkflowId: 'wf-0918',
        litigationEntry: 'entry_1_manual',
        litigationTrack: 'store',
        linkedContracts: [
          {
            contractCode: 'MD-901',
            signedDate: '2025-07-01',
            salesAmount: 20000,
            preDeductionArrears: 5000,
            deductedArrears: 4500,
          },
        ],
        reason001: LITIGATION_PENDING_CONFIG.reasonOptions001.options[0],
      }
    );
    const step002Id = created.detail.workflow.steps[1].id;

    switchDemoRole('approver');
    try {
      await expect(
        postJson(`/api/workflows/${created.createdId}/engine-transition`, {
          action: 'reject',
          stepId: step002Id,
          reason: '   ',
        })
      ).rejects.toThrow('002 审批不通过必须填写不通过原因');

      const validReject = await postJson<{ detail: WorkflowDetailResponse }>(
        `/api/workflows/${created.createdId}/engine-transition`,
        {
          action: 'reject',
          stepId: step002Id,
          reason: '暂缓起诉，已协商分期',
        }
      );
      expect(validReject.detail.workflow.voidedApplication?.reason).toContain('暂缓起诉');
      expect(validReject.detail.workflow.voidedApplication?.canReinitiate).toBe(true);
    } finally {
      switchDemoRole('manager');
    }
  });

  it('enforces 005 R7 dispatch, 007-008 supplement checklist, 009 shipped-date SLA, 010 G03/G04, 011 court review, and 013 attachment-only subpoena', async () => {
    // 005 R7: explicit reject cascades to next choice; timeout only reminds specialist (no reassign)
    const reject005 = await postJson<{
      ok: boolean;
      r7Result: {
        assignedFirmName: string | null;
        autoReassigned: boolean;
        notifySpecialistOnly: boolean;
        routeTag: string;
      };
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'dispatch_005_event',
      event: 'explicit_reject',
      fulfillmentCity: '苏州',
      storeCity: '苏州',
    });
    expect(reject005.ok).toBe(true);
    expect(reject005.r7Result.autoReassigned).toBe(true);
    expect(reject005.r7Result.routeTag).toBe('R7->003');
    expect(reject005.r7Result.assignedFirmName).toBeTruthy();

    const timeout005 = await postJson<{
      ok: boolean;
      r7Result: {
        autoReassigned: boolean;
        notifySpecialistOnly: boolean;
        routeTag: string;
      };
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'dispatch_005_event',
      event: 'timeout_no_reply',
      fulfillmentCity: '苏州',
      storeCity: '苏州',
    });
    expect(timeout005.ok).toBe(true);
    expect(timeout005.r7Result.autoReassigned).toBe(false);
    expect(timeout005.r7Result.notifySpecialistOnly).toBe(true);
    expect(timeout005.r7Result.routeTag).toBe('005_remind');

    // 007-008: block bare "资料不全", accept structured missing item & increment supplementCount
    await expect(
      postJson('/api/workflows/wf-0918/litigation-action', {
        action: 'supplement_007_request',
        missingType: 'id_card',
        detail: '资料不全',
      })
    ).rejects.toThrow();

    const valid007 = await postJson<{
      ok: boolean;
      item: { id: string; resolved: boolean };
      supplementCount: number;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'supplement_007_request',
      missingType: 'id_card',
      detail: '身份证背面照片底部被裁切，缺少有效期限',
    });
    expect(valid007.ok).toBe(true);
    expect(valid007.item.resolved).toBe(false);
    expect(valid007.supplementCount).toBeGreaterThanOrEqual(1);

    const resolve008 = await postJson<{
      ok: boolean;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'supplement_008_resolve',
      itemId: valid007.item.id,
    });
    expect(resolve008.ok).toBe(true);
    expect(
      resolve008.detail.workflow.supplementItems?.find((i) => i.id === valid007.item.id)?.resolved
    ).toBe(true);

    // 009: borrow requires contractCode/defendantName; 60d SLA starts strictly from shippedDate
    await expect(
      postJson('/api/workflows/wf-0918/litigation-action', {
        action: 'seal_009_ship',
        requestKind: 'borrow',
        shippedDate: '2026-03-10',
      })
    ).rejects.toThrow();

    const okSeal = await postJson<{
      ok: boolean;
      slaEval: { key: string; startDate: string; limitDays: number };
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'seal_009_ship',
      requestKind: 'seal',
      docName: '起诉状与授权委托书',
      copies: 3,
      shippedDate: '2026-03-10',
    });
    expect(okSeal.ok).toBe(true);
    expect(okSeal.slaEval.key).toBe('seal_to_filing_60d');
    expect(okSeal.slaEval.startDate).toBe('2026-03-10');
    expect(okSeal.slaEval.limitDays).toBe(60);

    // 010: G03 missing doc blocked, G04 amount mismatch blocked, valid passes
    const missingDoc010 = await postJson<{
      ok: boolean;
      gateResult: { passed: boolean; g03Passed: boolean };
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'filing_010_check',
      submittedDocs: ['起诉状', '授权委托书'],
      filingClaimAmount: 10000,
      contractSettlementAmount: 10000,
    });
    expect(missingDoc010.ok).toBe(false);
    expect(missingDoc010.gateResult.g03Passed).toBe(false);

    const ok010 = await postJson<{
      ok: boolean;
      gateResult: { passed: boolean; g03Passed: boolean; g04Passed: boolean };
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'filing_010_check',
      submittedDocs: ['起诉状', '委托合同', '授权委托书', '证据目录', '主体材料'],
      filingClaimAmount: 21200,
      contractSettlementAmount: 21200,
    });
    expect(ok010.ok).toBe(true);
    expect(ok010.gateResult.passed).toBe(true);

    // 011: online screenshot -> 已建案待受理; rejected_jurisdiction -> close & create new case
    const online011 = await postJson<{
      ok: boolean;
      reviewResult: { caseStatusLabel: string };
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'court_review_011',
      outcome: 'accepted_pending_notice',
      screenshotName: '网上立案截图.png',
    });
    expect(online011.ok).toBe(true);
    expect(online011.reviewResult.caseStatusLabel).toBe('已建案待受理');

    const reject095 = await postJson<{
      ok: boolean;
      reviewResult: {
        action: string;
        keepCaseNumberAndHistory: boolean;
      };
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'court_review_011',
      outcome: 'rejected_jurisdiction',
      newCourtName: '苏州市虎丘区人民法院',
    });
    expect(reject095.ok).toBe(true);
    expect(reject095.reviewResult.action).toBe('close_and_create_new_case');
    expect(reject095.reviewResult.keepCaseNumberAndHistory).toBe(false);
    expect(reject095.detail.workflow.stage).toBe('blocked');

    // 013: LitigationNodeGatePanel has NO manual hearing-date input and uploads subpoena attachment
    const gateContainer = document.createElement('div');
    document.body.appendChild(gateContainer);
    const gateRoot = createRoot(gateContainer);
    const onExec = vi.fn(async () => ({ ok: true, message: '传票已上传' }));
    const wfGate = make002Workflow();

    await act(async () => {
      gateRoot.render(
        <LitigationNodeGatePanel
          workflow={wfGate}
          focusedStep={wfGate.steps[3]}
          onExecuteLitigationAction={onExec}
        />
      );
    });

    expect(gateContainer.querySelector('[data-testid="gate-panel-013"]')).not.toBeNull();
    expect(gateContainer.querySelector('input[type="date"]')).toBeNull();

    const upload013Res = await postJson<{ ok: boolean; detail: WorkflowDetailResponse }>(
      '/api/workflows/wf-0918/litigation-action',
      {
        action: 'subpoena_013_upload',
        attachmentName: '园区法院开庭传票.pdf',
      }
    );
    expect(upload013Res.ok).toBe(true);
    expect(
      upload013Res.detail.workflow.uploadedFiles?.some((f) => f.name === '园区法院开庭传票.pdf')
    ).toBe(true);

    await act(async () => gateRoot.unmount());
    gateContainer.remove();
  });
});
