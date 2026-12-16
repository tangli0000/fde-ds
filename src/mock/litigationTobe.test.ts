import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi } from './api';
import { evaluateLitigationTriage, evaluatePostJudgmentChain, executeEngineTransition } from './engine';
import type { VoidedApplicationMeta, WorkflowItem, WorkflowStep } from '../types/workflow';

interface DetailShape {
  workflow: WorkflowItem & {
    steps: Array<WorkflowStep & { stageTag: string; routeKind: string }>;
  };
}

const detail = (id: string) => mockApi<DetailShape>(`/api/workflows/${id}`, undefined);
const post = <T,>(url: string, body: unknown) =>
  mockApi<T>(url, { method: 'POST', body: JSON.stringify(body) });

describe('To-Be litigation fixtures', () => {
  beforeEach(async () => {
    await post('/api/workflows/reset', {});
    await post('/api/session/switch-role', { role: 'manager' });
  });

  it('keeps the blueprint station number in stageTag, includes 013 subpoena & 007/008 R1 loop', async () => {
    const { workflow } = await detail('wf-1201');
    expect(workflow.steps).toHaveLength(24);
    expect(workflow.steps[0].title).toBe('发起诉讼申请');
    expect(workflow.steps[0].stageTag.startsWith('001')).toBe(true);
    expect(workflow.steps.some((step) => /^\d{3}\s/.test(step.title))).toBe(false);

    const step013 = workflow.steps.find((s) => s.stageTag?.startsWith('013'));
    expect(step013?.title).toBe('接收传票·更新开庭时间');
    expect(workflow.steps.some((s) => s.stageTag?.startsWith('007'))).toBe(true);
    expect(workflow.steps.some((s) => s.stageTag?.startsWith('008'))).toBe(true);
    expect(workflow.steps[1].onRejectBehavior).toBe('void_application');
    expect(workflow.steps[1].triageGate).toBe('6000_threshold');
  });

  it('splits the fork into two lanes and stacks each lane', async () => {
    const { workflow } = await detail('wf-1201');
    const branches = workflow.steps.filter((step) => step.routeKind === 'parallel_branch');
    expect(branches.filter((step) => step.lane === 0)).toHaveLength(4);
    expect(branches.filter((step) => step.lane === 1)).toHaveLength(3);
  });

  it('leaves the store branch to the store persona instead of a demo identity', async () => {
    const { workflow } = await detail('wf-1203');
    expect(workflow.code).toBe('CASE-2026-1203');
    expect(workflow.steps.every((step) => !step.ownerUserId)).toBe(true);
    expect(
      workflow.steps.every(
        (step) => step.status === 'pending' || step.status === 'active' || step.status === 'completed'
      )
    ).toBe(true);
  });

  it('voids wf-1209 <6000 add-sign rejection without auto-routing to store track', async () => {
    await post('/api/session/switch-role', { role: 'approver' });
    const res = await post<{
      detail: { workflow: WorkflowItem & { voidedApplication?: VoidedApplicationMeta } };
    }>('/api/workflows/wf-1209/engine-transition', {
      action: 'reject',
      reason: '标的额仅 4,800 元且欠缺有效资产线索，暂不投入律师费',
    });

    const wf = res.detail.workflow;
    expect(wf.voidedApplication?.canReinitiate).toBe(true);
    expect(wf.voidedApplication?.reason).toContain('4,800');
    expect(wf.slaRemainingText).toContain('作废');
    expect(wf.steps.some((s) => s.stageTag?.startsWith('026'))).toBe(false);
    expect(wf.autoReminderLog.some((l) => l.includes('申请作废'))).toBe(true);
  });
});

describe('6000 triage, dynamic add-sign insertion, and post-judgment timing rules', () => {
  it('sums merged contract arrears and applies entry-1 vs entry-2 rules accurately', () => {
    // 入口一 + 法务诉讼：多合同合并加总 >= 6000 直派，不看单合同
    const mergedOver = evaluateLitigationTriage({
      entry: 'entry_1_manual',
      track: 'legal',
      contractArrears: [3200, 2900],
    });
    expect(mergedOver.deductedArrearsAmount).toBe(6100);
    expect(mergedOver.outcome).toBe('direct_assign');
    expect(mergedOver.requiresLegalAddSign).toBe(false);

    // 入口一 + 法务诉讼：< 6000 拦截转总部法务加签
    const under = evaluateLitigationTriage({
      entry: 'entry_1_manual',
      track: 'legal',
      contractArrears: [2900, 1900],
    });
    expect(under.deductedArrearsAmount).toBe(4800);
    expect(under.outcome).toBe('legal_add_sign');
    expect(under.requiresLegalAddSign).toBe(true);

    // 入口一 + 门店诉讼：不受 6000 限制
    const storeManual = evaluateLitigationTriage({
      entry: 'entry_1_manual',
      track: 'store',
      deductedArrearsAmount: 2500,
    });
    expect(storeManual.outcome).toBe('store_track');
    expect(storeManual.requiresLegalAddSign).toBe(false);

    // 入口二（910 天到期）：>= 6000 跳过 001/002/加签直连 003
    const autoOver = evaluateLitigationTriage({
      entry: 'entry_2_auto_910d',
      deductedArrearsAmount: 6000,
    });
    expect(autoOver.outcome).toBe('direct_assign');
    expect(autoOver.needsStoreManagerApproval).toBe(false);
    expect(autoOver.requiresLegalAddSign).toBe(false);

    // 入口二（910 天到期）：< 6000 转门店自诉 + 002 店长审批（不走法务加签）
    const autoUnder = evaluateLitigationTriage({
      entry: 'entry_2_auto_910d',
      deductedArrearsAmount: 5500,
    });
    expect(autoUnder.track).toBe('store');
    expect(autoUnder.outcome).toBe('auto_store_approve');
    expect(autoUnder.needsStoreManagerApproval).toBe(true);
    expect(autoUnder.requiresLegalAddSign).toBe(false);
  });

  it('dynamically inserts <6000 legal add-sign step when 002 approves a <6000 entry-1 legal case', () => {
    const wf: WorkflowItem = {
      id: 'wf-triage-probe',
      code: 'CASE-PROBE',
      title: '分诊测试案',
      category: '诉讼追偿',
      stage: 'awaiting_approval',
      priority: '常规',
      slaRemainingText: '待审批',
      slaState: 'normal',
      currentStageDwellHours: 1,
      avgExpectedStageHours: 8,
      updatedAt: '今天 10:00',
      instanceSummary: '',
      superAgent: {
        agentId: 'agent-counsel',
        name: '小律',
        title: 't',
        processType: 'p',
        persona: 'p',
        quickPrompts: [],
      },
      litigationEntry: 'entry_1_manual',
      litigationTrack: 'legal',
      deductedArrearsAmount: 4200,
      metrics: [],
      anomaly: null,
      h5Fields: [],
      autoReminderLog: [],
      steps: [
        {
          id: 's1',
          index: 1,
          stageTag: '001',
          title: '发起诉讼申请',
          nodeType: 'HUMAN',
          assigneeName: '孙悦',
          assigneeRole: '业务经理',
          isMyStep: false,
          status: 'completed',
        },
        {
          id: 's2',
          index: 2,
          stageTag: '002',
          title: '门店店长审批诉讼申请',
          nodeType: 'HUMAN',
          assigneeName: '陈岚',
          assigneeRole: '门店店长',
          isMyStep: true,
          status: 'awaiting_approval',
          onRejectBehavior: 'void_application',
          triageGate: '6000_threshold',
        },
        {
          id: 's3',
          index: 3,
          stageTag: '003',
          title: '自动分配律所',
          nodeType: 'AI',
          assigneeName: '小律 AI 引擎',
          assigneeRole: '派单',
          isMyStep: false,
          status: 'pending',
        },
      ],
    };

    const out = executeEngineTransition(wf, {
      action: 'approve',
      stepId: 's2',
      actorName: '陈岚',
      nowStr: '10:05',
    });

    expect(out.ok).toBe(true);
    expect(wf.steps).toHaveLength(4);
    expect(wf.steps[1].title).toBe('门店店长审批诉讼申请');
    expect(wf.steps[1].status).toBe('completed');
    expect(wf.steps[2].title).toBe('法务专员加签复核');
    expect(wf.steps[2].status).toBe('awaiting_approval');
    expect(wf.steps[2].onRejectBehavior).toBe('void_application');
    expect(wf.steps[3].title).toBe('自动分配律所');
    expect(wf.triageDecision?.outcome).toBe('legal_add_sign');
  });

  it('evaluates judgment 20d vs mediation +3d buffer and truncates on repayment', () => {
    const judgment = evaluatePostJudgmentChain({
      docType: 'judgment',
      docDate: '2026-11-01',
      systemArrears: 120000,
    });
    expect(judgment.executionThresholdDays).toBe(20);
    expect(judgment.shouldTriggerExecutionReminder).toBe(true);

    const mediation = evaluatePostJudgmentChain({
      docType: 'mediation',
      docDate: '2026-11-01',
      repaymentDueDate: '2026-12-01',
      systemArrears: 120000,
    });
    expect(mediation.executionThresholdDays).toBe(0);
    expect(mediation.bufferDays).toBe(3);
    expect(mediation.startDate).toBe('2026-12-01');
    expect(mediation.shouldTriggerExecutionReminder).toBe(true);

    const truncated = evaluatePostJudgmentChain({
      docType: 'mediation',
      docDate: '2026-11-01',
      repaymentDueDate: '2026-12-01',
      paidBeforeDeadline: true,
      systemArrears: 120000,
    });
    expect(truncated.shouldTriggerExecutionReminder).toBe(false);
    expect(truncated.truncatedReason).toContain('截断');
  });
});
