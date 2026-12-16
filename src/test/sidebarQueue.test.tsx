// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';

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

async function flushTicks(ms = 25) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

it('groups Left-2 by collapsible Agent sections in All view and flattens blocked items in Blocked view', async () => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<App />);
  });

  for (
    let i = 0;
    i < 40 &&
    (!container.querySelector('[data-agent-id="agent-clock"]') ||
      !container.querySelector('[aria-label="竖向流程地铁推进图"]'));
    i += 1
  ) {
    await flushTicks(25);
  }

  const sidebar = container.querySelector('aside[aria-label="流程实例队列"]') as HTMLElement | null;
  expect(sidebar).not.toBeNull();

  // All view: Agent groups are present and collapsible
  const clockGroup = sidebar?.querySelector('[data-agent-id="agent-clock"]') as HTMLElement | null;
  expect(clockGroup).not.toBeNull();
  expect(clockGroup?.querySelectorAll('[data-workflow-id]').length).toBeGreaterThan(0);

  // Selected workflow item uses borderless subtle tinted surface and silky queue item styling
  const selectedItem = sidebar?.querySelector('[data-workflow-id="wf-0918"]') as HTMLButtonElement | null;
  expect(selectedItem?.getAttribute('aria-current')).toBe('true');
  expect(selectedItem?.className).not.toContain('ring-');
  expect(selectedItem?.className).toContain('sidebar-queue-item');
  expect(selectedItem?.className).toContain('sidebar-queue-item-selected');
  const unselectedItem = Array.from(sidebar?.querySelectorAll('[data-workflow-id]') ?? []).find(
    (el) => el.getAttribute('data-workflow-id') !== 'wf-0918'
  ) as HTMLButtonElement | undefined;
  expect(unselectedItem?.className).toContain('sidebar-queue-item');
  expect(unselectedItem?.className).not.toContain('sidebar-queue-item-selected');

  const collapseBtn = clockGroup?.querySelector('button[aria-expanded]') as HTMLButtonElement | null;
  expect(collapseBtn?.getAttribute('aria-expanded')).toBe('true');
  await act(async () => {
    collapseBtn?.click();
  });
  expect(collapseBtn?.getAttribute('aria-expanded')).toBe('false');
  expect(clockGroup?.querySelectorAll('[data-workflow-id]').length).toBe(0);

  // Blocked view: flat urgency list with zero empty agent groups
  const blockedTab = Array.from(sidebar?.querySelectorAll('button') ?? []).find((btn) =>
    (btn.textContent ?? '').includes('阻塞')
  ) as HTMLButtonElement | undefined;
  expect(blockedTab).toBeDefined();

  await act(async () => {
    blockedTab?.click();
  });

  for (
    let i = 0;
    i < 40 &&
    (sidebar?.querySelector('[data-agent-id]') !== null ||
      (sidebar?.querySelectorAll('[data-workflow-id]').length ?? 0) === 0);
    i += 1
  ) {
    await flushTicks(25);
  }

  expect(sidebar?.querySelector('[data-agent-id]')).toBeNull();
  expect(sidebar?.textContent).not.toContain('无匹配项');
  const blockedRows = Array.from(sidebar?.querySelectorAll('[data-workflow-id]') ?? []);
  expect(blockedRows.length).toBeGreaterThan(0);
  expect(blockedRows.every((el) => el.getAttribute('data-stage') === 'blocked')).toBe(true);
  expect(blockedRows[0].getAttribute('aria-current')).toBe('true');

  // Switching back to All view defaults to selecting the first item
  const allTab = Array.from(sidebar?.querySelectorAll('button') ?? []).find((btn) =>
    (btn.textContent ?? '').trim() === '全部'
  ) as HTMLButtonElement | undefined;
  expect(allTab).toBeDefined();

  await act(async () => {
    allTab?.click();
  });

  for (
    let i = 0;
    i < 40 &&
    (!sidebar?.querySelector('[data-agent-id="agent-clock"]') ||
      (sidebar?.querySelectorAll('[data-workflow-id]').length ?? 0) === 0);
    i += 1
  ) {
    await flushTicks(25);
  }

  const allSelected = sidebar?.querySelector('[aria-current="true"]') as HTMLElement | null;
  expect(allSelected).not.toBeNull();
  expect(allSelected?.getAttribute('data-workflow-id')).toBe('wf-0918');

  await act(async () => root.unmount());
  container.remove();
});

it('displays all matching Left-2 search results and highlights matched keywords', async () => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<App />);
  });

  for (
    let i = 0;
    i < 40 &&
    (!container.querySelector('[data-agent-id="agent-clock"]') ||
      !container.querySelector('[aria-label="竖向流程地铁推进图"]'));
    i += 1
  ) {
    await flushTicks(25);
  }

  const sidebar = container.querySelector('aside[aria-label="流程实例队列"]') as HTMLElement | null;
  expect(sidebar).not.toBeNull();

  const searchInput = sidebar?.querySelector('input[aria-label="检索流程实例"]') as HTMLInputElement | null;
  expect(searchInput).not.toBeNull();

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(searchInput, '苏州');
    searchInput?.dispatchEvent(new Event('input', { bubbles: true }));
    searchInput?.dispatchEvent(new Event('change', { bubbles: true }));
  });

  for (
    let i = 0;
    i < 40 &&
    (sidebar?.querySelector('[data-agent-id]') !== null ||
      (sidebar?.querySelectorAll('[data-workflow-id]').length ?? 0) === 0);
    i += 1
  ) {
    await flushTicks(25);
  }

  const matchedRows = Array.from(sidebar?.querySelectorAll('[data-workflow-id]') ?? []);
  // Should display all 106 matching workflows for "苏州" instead of truncating at 30
  expect(matchedRows.length).toBeGreaterThan(30);

  for (const row of matchedRows) {
    const marks = Array.from(row.querySelectorAll('mark'));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.some((m) => m.textContent === '苏州')).toBe(true);
    expect(marks.every((m) => m.className.includes('bg-transparent') && m.className.includes('text-t-accent'))).toBe(true);
  }

  await act(async () => root.unmount());
  container.remove();
});

