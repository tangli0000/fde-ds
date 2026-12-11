// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { apiFetchJson } from '../utils/apiClient';
import type { WorkbenchOverviewPayload } from '../types/workflow';

// jsdom ships without the visual APIs the timeline's measurement effects use.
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

it('mounts the workspace with both panes after data loads', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<App />);
  });

  // Lazy panes and the initial /api fetches resolve across a few ticks.
  for (let i = 0; i < 40 && !container.querySelector('[aria-label="竖向流程地铁推进图"]'); i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  expect(container.textContent).not.toContain('正在载入工作台');
  expect(container.querySelector('[aria-label="SuperAgent 视角工作台"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="竖向流程地铁推进图"]')).not.toBeNull();

  // One case, one conversation: several people speak in the same thread, and the action card
  // hangs off the newest turn only when that turn was addressed to the current identity.
  const chatPane = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  for (let i = 0; i < 40 && !chatPane.querySelector('[data-message-id]'); i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  expect(container.querySelector('[aria-label="对话文件汇总"]')).not.toBeNull();
  const speakers = new Set(
    Array.from(chatPane.querySelectorAll('[data-author-role]')).map((node) =>
      node.getAttribute('data-author-role')
    )
  );
  expect(speakers.size).toBeGreaterThan(1);

  // The manager supervises the case, so the console card stays open on the newest turn.
  const managerCards = chatPane.querySelectorAll('[data-slot="turn-action-card"]');
  expect(managerCards).toHaveLength(1);
  const allTurns = chatPane.querySelectorAll('[data-message-id]');
  expect(managerCards[0].closest('[data-message-id]')).toBe(allTurns[allTurns.length - 1]);

  const executorTab = container.querySelector('[data-role-tab="executor"]') as HTMLElement | null;
  expect(executorTab).not.toBeNull();
  await act(async () => {
    executorTab?.click();
  });
  for (let i = 0; i < 40 && !chatPane.querySelector('[data-slot="turn-action-card"]'); i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  const turnCards = chatPane.querySelectorAll('[data-slot="turn-action-card"]');
  expect(turnCards).toHaveLength(1);
  const owningTurn = turnCards[0].closest('[data-message-id]');
  expect(owningTurn).not.toBeNull();
  expect(owningTurn?.getAttribute('data-author-role')).toBe('executor');

  // Switching to the approver opens the case where her approval is pending, keeping the thread.
  const approverTab = container.querySelector('[data-role-tab="approver"]') as HTMLElement | null;
  expect(approverTab).not.toBeNull();
  await act(async () => {
    approverTab?.click();
  });
  for (
    let i = 0;
    i < 40 &&
    chatPane.querySelector('[data-slot="turn-action-card"]')?.closest('[data-message-id]')
      ?.getAttribute('data-author-role') !== 'approver';
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  const approverCard = chatPane.querySelector('[data-slot="turn-action-card"]');
  expect(approverCard?.closest('[data-message-id]')?.getAttribute('data-author-role')).toBe(
    'approver'
  );
  const approverSpeakers = new Set(
    Array.from(chatPane.querySelectorAll('[data-author-role]')).map((node) =>
      node.getAttribute('data-author-role')
    )
  );
  expect(approverSpeakers.size).toBeGreaterThan(1);

  const firstStep = container.querySelector('[data-step-id]') as HTMLElement | null;
  expect(firstStep).not.toBeNull();
  await act(async () => {
    firstStep?.click();
  });
  const detailSection = container.querySelector('[aria-label="节点详情"]');
  expect(detailSection).not.toBeNull();
  expect(firstStep?.parentElement?.contains(detailSection)).toBe(true);

  const tablist = container.querySelector('[aria-label="右栏视图切换"]');
  const ganttTab = Array.from(tablist?.querySelectorAll('[role="tab"]') ?? []).find((b) =>
    (b.textContent ?? '').includes('工期甘特图')
  ) as HTMLElement | undefined;
  const flowTab = Array.from(tablist?.querySelectorAll('[role="tab"]') ?? []).find((b) =>
    (b.textContent ?? '').includes('轨道图')
  ) as HTMLElement | undefined;
  expect(ganttTab).toBeDefined();
  expect(flowTab).toBeDefined();

  await act(async () => {
    ganttTab?.click();
  });
  const gantt = container.querySelector('[aria-label="流程工期甘特图"]') as HTMLElement | null;
  expect(gantt).not.toBeNull();
  expect(gantt?.textContent).toContain('预计工期');

  const ganttRow = gantt?.querySelector('[role="button"]') as HTMLElement | null;
  expect(ganttRow).not.toBeNull();
  await act(async () => {
    ganttRow?.click();
  });
  expect(flowTab?.getAttribute('aria-selected')).toBe('true');
  expect(container.querySelector('[aria-label="节点详情"]')).not.toBeNull();

  await act(async () => {
    ganttTab?.click();
  });
  expect(container.querySelector('[aria-label="流程工期甘特图"]')).not.toBeNull();
  await act(async () => {
    flowTab?.click();
  });
  expect(container.querySelector('[aria-label="流程工期甘特图"]')).toBeNull();
  expect(flowTab?.getAttribute('aria-selected')).toBe('true');

  const legendBtn = container.querySelector('button[aria-label="轨道图图例"]') as HTMLButtonElement | null;
  expect(legendBtn).not.toBeNull();
  expect(legendBtn?.getAttribute('aria-expanded')).toBe('false');
  await act(async () => {
    legendBtn?.click();
  });
  expect(legendBtn?.getAttribute('aria-expanded')).toBe('true');
  expect(container.textContent).toContain('运行中焦点');

  await act(async () => root.unmount());
  container.remove();
});

it('falls back to the role-recommended case when a deep link no longer exists', async () => {
  await apiFetchJson('/api/session/switch-role', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'executor' }),
  }, '切换演示角色失败');
  const overview = await apiFetchJson<WorkbenchOverviewPayload>(
    '/api/overview',
    undefined,
    '加载工作台总览失败'
  );
  window.history.replaceState({}, '', '/?wf=wf-removed-instance');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  for (let i = 0; i < 40 && !container.querySelector('[aria-label="SuperAgent 视角工作台"]'); i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  expect(container.textContent).not.toContain('工作台加载失败');
  expect(container.querySelector('[data-workflow-id]')?.getAttribute('data-workflow-id')).toBe(
    overview.recommendedWorkflowId
  );
  expect(window.location.search).toContain(`wf=${overview.recommendedWorkflowId}`);

  await act(async () => root.unmount());
  container.remove();
});
