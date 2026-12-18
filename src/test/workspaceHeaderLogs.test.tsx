// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SuperAgentWorkspace } from '../components/SuperAgentWorkspace';
import type { WorkflowItem } from '../types/workflow';

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {};
}
if (!('ResizeObserver' in window)) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });
}

function makeWorkflow(logCount: number): WorkflowItem {
  const autoReminderLog = Array.from({ length: logCount }, (_, i) =>
    `11-${String(i + 10).padStart(2, '0')} 09:${String(i).padStart(2, '0')} · [流程引擎] 第 ${i + 1} 条催办与流转记录${
      i === logCount - 1 ? '（最新停滞预警）' : ''
    }`
  );

  return {
    id: 'wf-header-test',
    code: 'CASE-HDR-01',
    title: '华东精密机械 386 万货款逾期诉讼追偿案',
    category: '诉讼追偿',
    stage: 'pending_action',
    engineState: 'stalled',
    priority: '紧急',
    slaRemainingText: '停滞预警 · 剩余 3.2 小时',
    slaState: 'warning',
    currentStageDwellHours: 36,
    avgExpectedStageHours: 24,
    updatedAt: '今天 10:49',
    instanceSummary: '本案经第 3 站并行分叉（A 线立案保全 + B 线财产线索穿透）',
    superAgent: {
      agentId: 'agent-clock',
      name: '小钟',
      title: '诉讼与追偿协同',
      processType: '诉讼追偿',
      persona: '严谨法务协理',
      quickPrompts: [],
    },
    metrics: [],
    anomaly: {
      active: true,
      severity: 'warning',
      title: '资产覆盖缺口 & 节点停滞预警：第 6 站已停留 36h（超均值 50%）',
      detail: '第 6 站超期停滞，需尽快督办确认。',
      suggestedAction: '核对追加保全线索并确认查封清单',
      detectedAt: '今天 10:30',
    },
    h5Fields: [],
    autoReminderLog,
    steps: [
      {
        id: 'step-1',
        index: 1,
        title: '发起诉讼立项',
        nodeType: 'HUMAN',
        assigneeName: '孙悦',
        assigneeRole: '法务经理',
        isMyStep: false,
        status: 'completed',
      },
      {
        id: 'step-6',
        index: 6,
        title: '庭前举证与追加查封决策',
        nodeType: 'AI_HUMAN',
        assigneeName: '林知远',
        assigneeRole: '主办律师',
        isMyStep: true,
        status: 'stalled',
      },
    ],
  };
}

describe('SuperAgentWorkspace header controls, subtle alert bar, and anchored log drawer', () => {
  it('groups Simulation/Logs/Supervise cleanly, opens a scrollable & searchable log drawer without truncating logs, and links alert clicks', async () => {
    const onSimulateStep = vi.fn(async () => {});
    const onQuickSupervise = vi.fn();
    const onFocusStep = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={makeWorkflow(12)}
          messages={[]}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={onSimulateStep}
          onOpenH5={() => {}}
          onQuickSupervise={onQuickSupervise}
          onFocusStep={onFocusStep}
        />
      );
    });

    const controlGroup = container.querySelector('[role="group"][aria-label="流程操作控制"]');
    expect(controlGroup).not.toBeNull();
    const buttons = Array.from(controlGroup?.querySelectorAll('button') ?? []);
    expect(buttons.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '推演1/2',
      '日志12',
      '督办',
    ]);

    // Clicking Supervise triggers onQuickSupervise
    await act(async () => {
      buttons[2].click();
    });
    expect(onQuickSupervise).toHaveBeenCalledWith('wf-header-test');

    // Subtle alert strip displays warning text and focuses current station on click
    const alertBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('资产覆盖缺口')
    );
    expect(alertBtn).toBeDefined();
    expect(alertBtn?.textContent).toContain('风险提示');
    expect(alertBtn?.textContent).toContain('定位节点');
    await act(async () => {
      alertBtn?.click();
    });
    expect(onFocusStep).toHaveBeenCalledWith('step-6');

    const dismissAlertBtn = container.querySelector(
      '[data-testid="dismiss-anomaly-banner"]'
    ) as HTMLButtonElement | null;
    expect(dismissAlertBtn).not.toBeNull();
    await act(async () => {
      dismissAlertBtn?.click();
    });
    expect(container.querySelector('[data-testid="workspace-anomaly-banner"]')).toBeNull();

    // Opening Logs renders an anchored dialog with ALL 12 entries (newest first) + search box
    await act(async () => {
      buttons[1].click();
    });
    const logDialog = container.querySelector('[role="dialog"][aria-label="流程流转日志"]');
    expect(logDialog).not.toBeNull();
    expect(logDialog?.textContent).toContain('共 12 条');
    expect(logDialog?.textContent).toContain('第 12 条催办与流转记录（最新停滞预警）');
    expect(logDialog?.textContent).toContain('第 1 条催办与流转记录');

    const searchInput = logDialog?.querySelector('input[aria-label="筛选日志"]') as HTMLInputElement | null;
    expect(searchInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(searchInput, '第 12 条');
      searchInput?.dispatchEvent(new Event('input', { bubbles: true }));
      searchInput?.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(logDialog?.textContent).toContain('1 / 12 条');
    expect(logDialog?.textContent).toContain('第 12 条催办与流转记录');
    expect(logDialog?.textContent).not.toContain('第 1 条催办与流转记录');

    // Escape closes the anchored log drawer cleanly with smooth exit transition
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(
      container
        .querySelector('[role="dialog"][aria-label="流程流转日志"]')
        ?.getAttribute('data-popover-state')
    ).toBe('closing');
    for (
      let i = 0;
      i < 20 && container.querySelector('[role="dialog"][aria-label="流程流转日志"]') !== null;
      i += 1
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
      });
    }
    expect(container.querySelector('[role="dialog"][aria-label="流程流转日志"]')).toBeNull();

    await act(async () => root.unmount());
    container.remove();
  });
});
