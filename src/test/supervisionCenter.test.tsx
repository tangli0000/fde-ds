// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SupervisionCenterView } from '../components/SupervisionCenterView';
import type { SupervisionCardMessage, WorkflowSummaryItem } from '../types/workflow';

if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb: FrameRequestCallback) =>
    window.setTimeout(() => cb(Date.now()), 16);
  window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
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

const workflows: WorkflowSummaryItem[] = [
  {
    id: 'wf-1',
    code: 'CASE-2026-0918',
    title: '苏州智造精密部件有限公司欠款诉讼',
    category: '法务诉讼',
    stage: 'blocked',
    priority: '高优',
    slaRemainingText: '已超期 14h',
    slaState: 'overdue',
    currentStageDwellHours: 38,
    avgExpectedStageHours: 24,
    updatedAt: '今天 10:12',
    agentId: 'agent-clock',
    agentName: '小律',
    totalSteps: 6,
    completedSteps: 2,
    progressPercent: 33,
    currentStepIndex: 3,
    currentStepTitle: '007 立案前补件核验',
    currentStepOwner: '王律师',
    anomalyTitle: '缺少退场单签字页',
  },
  {
    id: 'wf-2',
    code: 'CASE-2026-1042',
    title: '无锡宏远机电设备有限公司欠款诉讼',
    category: '法务诉讼',
    stage: 'awaiting_approval',
    priority: '高优',
    slaRemainingText: '剩余 8h',
    slaState: 'normal',
    currentStageDwellHours: 6,
    avgExpectedStageHours: 12,
    updatedAt: '今天 09:40',
    agentId: 'agent-clock',
    agentName: '小律',
    totalSteps: 6,
    completedSteps: 3,
    progressPercent: 50,
    currentStepIndex: 4,
    currentStepTitle: '002 门店店长审批',
    currentStepOwner: '周店长',
    anomalyTitle: null,
  },
];

const messages: SupervisionCardMessage[] = [
  {
    id: 'm-1',
    channel: 'wechat',
    groupName: '小律 · CASE-2026-0918 推进群',
    workflowId: 'wf-1',
    workflowCode: 'CASE-2026-0918',
    workflowTitle: '苏州智造精密部件有限公司欠款诉讼',
    senderAgentName: '小律 · SuperAgent',
    cardType: 'supervision',
    headline: '补件催办',
    summary: '请补充退场单签字页。',
    currentStepTitle: '007 立案前补件核验',
    assigneeMention: '@王律师',
    slaText: '已超期 14h',
    severity: 'critical',
    h5ActionLabel: '手机微信预览',
    timestamp: '今天 09:55',
  },
  {
    id: 'm-2',
    channel: 'dingtalk',
    groupName: '小律 · CASE-2026-1042 推进群',
    workflowId: 'wf-2',
    workflowCode: 'CASE-2026-1042',
    workflowTitle: '无锡宏远机电设备有限公司欠款诉讼',
    senderAgentName: '小律',
    cardType: 'approval_reminder',
    headline: '审批提醒',
    summary: '请周店长完成审批。',
    currentStepTitle: '002 门店店长审批',
    assigneeMention: '@周店长',
    slaText: '剩余 8h',
    severity: 'warning',
    h5ActionLabel: '手机微信预览',
    timestamp: '今天 09:30',
  },
];

describe('SupervisionCenterView P0-P2 optimization', () => {
  it('supports searchable workflow select, on-demand preview popover, dedicated history rail with silky-hover-card proximity layout, and current-case filter', async () => {
    const onDispatchCard = vi.fn(async () => {});
    const onOpenH5 = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SupervisionCenterView
          priorityWorkflows={workflows}
          groupMessages={messages}
          initialWorkflowId="wf-1"
          onDispatchCard={onDispatchCard}
          onOpenH5={onOpenH5}
        />
      );
    });

    // Case context echo in left editor
    const contextStrip = container.querySelector('[data-testid="supervision-case-context"]');
    expect(contextStrip?.textContent).toContain('007 立案前补件核验');
    expect(contextStrip?.textContent).toContain('@王律师');
    expect(contextStrip?.textContent).toContain('缺少退场单签字页');

    // Searchable workflow combobox filters by owner/case keyword and switches case
    const workflowTrigger = container.querySelector('#supervise-workflow') as HTMLButtonElement;
    await act(async () => {
      workflowTrigger.click();
    });
    const searchInput = document.body.querySelector(
      '[data-testid="supervise-workflow-search"]'
    ) as HTMLInputElement;
    expect(searchInput).not.toBeNull();
    await act(async () => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      nativeSetter?.call(searchInput, '周店长');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const filteredOptions = document.body.querySelectorAll('[role="option"]');
    expect(filteredOptions.length).toBe(1);
    expect(filteredOptions[0]?.textContent).toContain('CASE-2026-1042');
    await act(async () => {
      (filteredOptions[0] as HTMLButtonElement).click();
    });
    expect(
      container.querySelector('[data-testid="supervision-case-context"]')?.textContent
    ).toContain('@周店长');

    // Switch back to wf-1 by clicking its history card directly (and verify silky-hover-card, neutral border, and clean layout)
    const historyCard1 = container.querySelector(
      '[data-testid="supervise-history-card-m-1"]'
    ) as HTMLElement;
    expect(historyCard1?.className).toContain('silky-hover-card');
    expect(historyCard1?.className).not.toContain('border-t-accent');
    expect(historyCard1?.textContent).toContain('小律 · CASE-2026-0918 推进群');
    expect(historyCard1?.textContent).toContain('企微/微信群');
    expect(historyCard1?.textContent).toContain('小律');
    expect(historyCard1?.textContent).not.toContain('SuperAgent');
    await act(async () => {
      historyCard1.click();
    });
    expect(
      container.querySelector('[data-testid="supervision-case-context"]')?.textContent
    ).toContain('@王律师');

    // Webhook is collapsed by default and opens on toggle click
    expect(container.querySelector('#supervise-webhook')).toBeNull();
    const webhookToggle = container.querySelector(
      '[data-testid="supervise-webhook-toggle"]'
    ) as HTMLButtonElement;
    await act(async () => {
      webhookToggle.click();
    });
    expect(container.querySelector('#supervise-webhook')).not.toBeNull();

    // Right rail is dedicated to history (preview card is hidden by default until opened on demand)
    expect(document.body.querySelector('[data-testid="supervision-live-preview"]')).toBeNull();

    // Quick template + on-demand preview popover shows live updated summary
    const tplBtn = container.querySelector(
      '[data-testid="supervise-template-0"]'
    ) as HTMLButtonElement;
    await act(async () => {
      tplBtn.click();
    });
    const previewToggle = container.querySelector(
      '[data-testid="supervise-preview-toggle"]'
    ) as HTMLButtonElement;
    await act(async () => {
      previewToggle.click();
    });
    const previewSummary = document.body.querySelector(
      '[data-testid="supervision-preview-summary"]'
    );
    expect(previewSummary?.textContent).toContain('请今日 18:00 前进入系统完成本节点并留痕');

    // Only-current-case toggle filters right history stream
    expect(container.querySelector('[data-testid="supervise-open-h5-m-2"]')).not.toBeNull();
    const onlyCurrentBtn = container.querySelector(
      '[data-testid="supervise-only-current-toggle"]'
    ) as HTMLButtonElement;
    await act(async () => {
      onlyCurrentBtn.click();
    });
    expect(container.querySelector('[data-testid="supervise-open-h5-m-2"]')).toBeNull();
    expect(container.querySelector('[data-testid="supervise-open-h5-m-1"]')).not.toBeNull();

    // Right history card CTA is downgraded (not solid bg-t-cta)
    const historyBtn = container.querySelector('[data-testid="supervise-open-h5-m-1"]');
    expect(historyBtn?.className).not.toContain('bg-t-cta');

    // Dispatch submits default 'wechat' channel + selected template note
    const dispatchBtn = container.querySelector(
      '[data-testid="supervise-dispatch-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      dispatchBtn.click();
    });
    expect(onDispatchCard).toHaveBeenCalledWith(
      expect.objectContaining({
        workflowId: 'wf-1',
        channel: 'wechat',
        cardType: 'supervision',
        customNote: expect.stringContaining('18:00'),
      })
    );

    await act(async () => root.unmount());
    container.remove();
  });
});
