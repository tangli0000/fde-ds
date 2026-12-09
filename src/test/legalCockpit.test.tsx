// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';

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
});

it('lets the legal director approve a forced suit and lands a new case', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });

  await waitFor(() => container.querySelector('[data-nav="legal"]') !== null, 'nav');
  click(container.querySelector('[data-nav="legal"]'), 'nav');
  await waitFor(() => container.querySelector('[role="tablist"][aria-label="法务驾驶舱分区"]') !== null, 'tablist');
  expect(container.textContent).toContain('风险敞口');

  click(container.querySelector('[data-tab="contracts"]'), 'contracts tab');
  await waitFor(() => container.querySelector('[data-contract-id="ct-0231"]') !== null, 'mandatory row');
  const rows = container.querySelectorAll('[data-contract-id]');
  expect(rows.length).toBe(11);

  click(container.querySelector('[data-contract-id="ct-0231"]'), 'row');
  const drawer = container.querySelector('[role="dialog"][aria-label="合同准入决策"]');
  expect(drawer).not.toBeNull();
  expect(drawer?.textContent).toContain('中远建材');
  const sue = buttonByText(drawer as HTMLElement, '批准起诉');
  expect(sue?.disabled).toBe(true);

  click(buttonByText(container, '切换为总监'), 'switch role');
  await waitFor(() => buttonByText(drawer as HTMLElement, '批准起诉')?.disabled === false, 'director enabled');

  click(buttonByText(drawer as HTMLElement, '批准起诉'), 'approve');
  await waitFor(() => container.querySelector('[role="status"]') !== null, 'toast');
  expect(container.querySelector('[role="status"]')?.textContent).toContain('生成案件');

  await waitFor(
    () => (container.querySelector('[data-contract-id="ct-0231"]')?.textContent ?? '').includes('已诉'),
    'row marked sued'
  );
  click(container.querySelector('[data-tab="cases"]'), 'cases tab');
  await waitFor(() => (container.textContent ?? '').includes('中远建材'), 'new case in list');
}, 20000);

it('shows firm fees and the retrospective ledger', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });

  await waitFor(() => container.querySelector('[data-nav="legal"]') !== null, 'nav');
  click(container.querySelector('[data-nav="legal"]'), 'nav');
  await waitFor(() => container.querySelector('[data-tab="firms"]') !== null, 'tabs');

  click(container.querySelector('[data-tab="firms"]'), 'firms tab');
  await waitFor(() => (container.textContent ?? '').includes('律所组合'), 'firm table');
  expect(container.textContent).toContain('费用明细');
  expect(container.textContent).toContain('预算占用');

  click(container.querySelector('[data-tab="retro"]'), 'retro tab');
  await waitFor(() => (container.textContent ?? '').includes('条款反哺'), 'clause table');
  expect(container.textContent).toContain('决策台账');
  expect(buttonByText(container, '导出台账')).not.toBeNull();
}, 20000);
