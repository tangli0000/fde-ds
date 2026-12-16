// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { resetLegalState } from '../mock/legal';
import { resetWorkbenchStore } from '../mock/store';

if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb: FrameRequestCallback) => window.setTimeout(() => cb(Date.now()), 16);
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
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function waitFor(check: () => boolean, label: string) {
  for (let i = 0; i < 60 && !check(); i += 1) await settle();
  if (!check()) throw new Error('timeout: ' + label);
}

function click(node: Element | null, label: string) {
  if (!node) throw new Error('missing: ' + label);
  act(() => {
    (node as HTMLElement).click();
  });
}

function buttonByText(root: ParentNode, text: string): HTMLButtonElement | null {
  return (
    (Array.from(root.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes(text)
    ) as HTMLButtonElement) ?? null
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  resetLegalState();
  resetWorkbenchStore();
});

it('lets the legal director approve a forced suit and lands a new case', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<App />);
    });

    await waitFor(() => container.querySelector('[data-nav="legal"]') !== null, 'nav');
    click(container.querySelector('[data-nav="legal"]'), 'nav');
    await waitFor(() => container.querySelector('[role="tablist"][aria-label="法务驾驶舱分区"]') !== null, 'tablist');
    expect(container.textContent).toContain('风险敞口');
    expect(container.textContent).toContain('法务主管 · 林知远');
    expect(container.textContent).not.toContain('主管视图 · 顾明远');
    expect(container.textContent).toContain('起诉 3 · 和解 2 · 费用 1 · 核销 1');
    expect(container.textContent).toContain('诉讼口径校验清单');

    click(container.querySelector('[data-tab="contracts"]'), 'contracts tab');
    await waitFor(() => container.querySelector('[data-contract-id="ct-0231"]') !== null, 'mandatory row');
    // KpiStrip is scoped to Overview only, freeing space in sub-tabs
    expect(container.textContent).not.toContain('90 天内时效届满');

    const rows = container.querySelectorAll('[data-contract-id]');
    expect(rows.length).toBe(11);

    click(container.querySelector('[data-contract-id="ct-0231"]'), 'row');
    const drawer = document.body.querySelector('[role="dialog"][aria-label="合同准入决策"]');
    expect(drawer).not.toBeNull();
    const drawerBackdrop = document.body.querySelector('[data-testid="decision-drawer-backdrop"]');
    expect(drawerBackdrop?.className).toContain('bg-white/10');
    expect(drawerBackdrop?.className).toContain('backdrop-blur-sm');
    expect(drawer?.textContent).toContain('中远建材');
    const sue = buttonByText(drawer as HTMLElement, '批准起诉');
    expect(sue?.disabled).toBe(true);

    click(buttonByText(container, '切换为总监'), 'switch role');
    await waitFor(() => buttonByText(drawer as HTMLElement, '批准起诉')?.disabled === false, 'director enabled');

    click(buttonByText(drawer as HTMLElement, '批准起诉'), 'approve');
    await waitFor(() => document.body.querySelector('[role="status"]') !== null, 'toast');
    expect(document.body.querySelector('[role="status"]')?.textContent).toContain('生成案件');

    await waitFor(
      () => (container.querySelector('[data-contract-id="ct-0231"]')?.textContent ?? '').includes('已诉'),
      'row marked sued'
    );
    click(container.querySelector('[data-tab="cases"]'), 'cases tab');
    await waitFor(() => (container.textContent ?? '').includes('中远建材'), 'new case in list');

    // Return to Overview and verify dynamic decision breakdown updated
    click(container.querySelector('[data-tab="overview"]'), 'back to overview');
    await waitFor(() => (container.textContent ?? '').includes('待我决策'), 'overview back');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
}, 20000);

it('supports case decision modal, risk click-through, and clause fix progression', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<App />);
    });

    await waitFor(() => container.querySelector('[data-nav="legal"]') !== null, 'nav');
    click(container.querySelector('[data-nav="legal"]'), 'nav');
    await waitFor(() => container.querySelector('[data-testid="legal-decision-action-dc-04"]') !== null, 'overview loaded');

    // Switch to director to test decision modal & clause progression
    click(buttonByText(container, '切换为总监'), 'switch role');
    await waitFor(() => (container.textContent ?? '').includes('法务总监 · 陈岚'), 'director active');

    // Open a non-contract decision item via CaseDecisionModal
    const approveTrigger = container.querySelector('[data-testid="legal-decision-action-dc-04"]');
    expect(approveTrigger).not.toBeNull();
    click(approveTrigger, 'open decision modal');
    const modal = document.body.querySelector('[role="dialog"][aria-label="审批事项详情"]');
    expect(modal).not.toBeNull();
    const modalBackdrop = document.body.querySelector('[data-testid="case-decision-backdrop"]');
    expect(modalBackdrop?.className).toContain('bg-white/10');
    expect(modalBackdrop?.className).toContain('backdrop-blur-sm');
    click(buttonByText(modal as HTMLElement, '批准'), 'approve settlement');
    await waitFor(
      () => document.body.querySelector('[role="dialog"][aria-label="审批事项详情"]') === null,
      'modal closed'
    );
    // Dynamic decision breakdown hint should drop from 和解 2 -> 和解 1
    await waitFor(() => (container.textContent ?? '').includes('起诉 3 · 和解 1'), 'dynamic decision count');

    // Click risk bar in Overview -> jumps to RisksTab filtered
    const riskBarBtn = buttonByText(container, '时效临界');
    expect(riskBarBtn).not.toBeNull();
    click(riskBarBtn, 'risk drilldown');
    await waitFor(() => (container.textContent ?? '').includes('建议动作'), 'risks table');

    click(container.querySelector('[data-tab="firms"]'), 'firms tab');
    await waitFor(() => (container.textContent ?? '').includes('律所组合'), 'firm table');
    expect(container.textContent).toContain('费用明细');
    expect(container.textContent).toContain('预算占用');
    expect(container.textContent).toContain('003 律所负荷 × 效果四象限');
    expect(container.textContent).toContain('四维评分拆解与第一志愿派单');
    expect(container.textContent).toContain('口径降级');
    expect(container.textContent).toContain('核心主力');

    click(container.querySelector('[data-tab="retro"]'), 'retro tab');
    await waitFor(() => (container.textContent ?? '').includes('条款反哺'), 'clause table');
    expect(container.textContent).toContain('决策台账');
    expect(buttonByText(container, '导出台账')).not.toBeNull();

    // Advance a clause fix status
    const startRevise = buttonByText(container, '发起修订');
    expect(startRevise).not.toBeNull();
    click(startRevise, 'start revise');
    await waitFor(
      () => (document.body.querySelector('[role="status"]')?.textContent ?? '').includes('修订中'),
      'clause updated'
    );
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
}, 20000);
