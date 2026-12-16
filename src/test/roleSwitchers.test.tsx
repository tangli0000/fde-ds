// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { resetLegalState } from '../mock/legal';
import { resetWorkbenchStore } from '../mock/store';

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

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function waitFor(check: () => boolean, label: string) {
  for (let i = 0; i < 60 && !check(); i += 1) await settle();
  if (!check()) throw new Error('timeout: ' + label);
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  resetLegalState();
  resetWorkbenchStore();
});

it('syncs role state cleanly across workbench header, avatar popover, and legal cockpit', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(<App />);
    });
    await waitFor(() => container.querySelector('[aria-label="当前登录用户"]') !== null, 'app ready');

    // 1. Left-1 Avatar Popover segmented control
    const avatarTrigger = container.querySelector('[aria-label="当前登录用户"]') as HTMLButtonElement;
    act(() => {
      avatarTrigger.click();
    });

    const userDialog = container.querySelector('[role="dialog"][aria-label="当前用户信息"]') as HTMLElement | null;
    expect(userDialog).not.toBeNull();
    expect(userDialog?.getAttribute('data-popover-state')).toBe('open');
    expect(userDialog?.className).toContain('animate-rail-card-enter');
    expect(userDialog?.className).toContain('lg:origin-bottom-left');
    const avatarRoleGroup = userDialog?.querySelector('[role="group"][aria-label="切换演示身份"]');
    expect(avatarRoleGroup).not.toBeNull();
    const avatarButtons = Array.from(avatarRoleGroup?.querySelectorAll('button') ?? []);
    expect(avatarButtons.map((b) => b.textContent)).toEqual(['管理者', '执行者', '审批人']);
    expect(avatarButtons[0].getAttribute('aria-pressed')).toBe('true');

    // Switch to executor via avatar popover — triggers smooth closing animation before unmount
    act(() => {
      avatarButtons[1].click();
    });
    expect(userDialog?.getAttribute('data-popover-state')).toBe('closing');
    expect(userDialog?.className).toContain('animate-rail-card-exit');
    await waitFor(
      () => container.querySelector('[role="dialog"][aria-label="当前用户信息"]') === null,
      'user popover unmounted after exit animation'
    );
    await waitFor(
      () =>
        container.querySelector('[data-role-tab="executor"]')?.getAttribute('aria-selected') === 'true',
      'executor active in workbench tablist'
    );

    // 2. Legal Cockpit segmented switcher reflects executor badge + manager/approver controls
    const legalNav = container.querySelector('[data-nav="legal"]') as HTMLElement;
    act(() => {
      legalNav.click();
    });
    await waitFor(
      () => container.querySelector('[role="group"][aria-label="驾驶舱角色切换"]') !== null,
      'cockpit role switcher'
    );
    const cockpitSwitcher = container.querySelector('[role="group"][aria-label="驾驶舱角色切换"]') as HTMLElement;
    expect(cockpitSwitcher.textContent).toContain('执行人 · 顾明远');
    expect(cockpitSwitcher.textContent).toContain('切回主管');
    expect(cockpitSwitcher.textContent).toContain('切换为总监');

    // Switch to approver in Legal Cockpit
    const toDirectorBtn = Array.from(cockpitSwitcher.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('切换为总监')
    );
    expect(toDirectorBtn).toBeDefined();
    act(() => {
      toDirectorBtn?.click();
    });
    await waitFor(
      () =>
        (container.querySelector('[role="group"][aria-label="驾驶舱角色切换"]')?.textContent ?? '').includes(
          '法务总监 · 陈岚'
        ),
      'director active in cockpit'
    );
    expect(cockpitSwitcher.textContent).toContain('切回主管');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
}, 20000);

it('renders unified neutral file rows, 12-col form grid, and auto-grow approval textarea across role cards', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(<App />);
    });
    await waitFor(
      () => container.querySelector('[data-role-tab="executor"]') !== null,
      'workbench loaded'
    );

    // Switch to executor (wf-0918 has uploadedFiles + select/number/textarea fields)
    act(() => {
      (container.querySelector('[data-role-tab="executor"]') as HTMLElement).click();
    });
    await waitFor(
      () => container.querySelector('[data-slot="turn-action-card"] form') !== null,
      'executor action card'
    );

    const execCard = container.querySelector('[data-slot="turn-action-card"]') as HTMLElement;
    const sampleDocBtn = Array.from(execCard.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('示例文书')
    );
    expect(sampleDocBtn).toBeDefined();
    act(() => {
      sampleDocBtn?.click();
    });
    const attachedRow = execCard.querySelector('.group\\/file');
    expect(attachedRow).not.toBeNull();
    expect(attachedRow?.className).toContain('bg-t-subtle');
    expect(attachedRow?.className).not.toContain('bg-t-ok-soft');
    expect(execCard.querySelectorAll('select')).toHaveLength(0);
    const selectCombo = execCard.querySelector('[role="combobox"]') as HTMLButtonElement | null;
    expect(selectCombo).not.toBeNull();
    expect(selectCombo?.closest('.sm\\:col-span-8')).not.toBeNull();
    expect(execCard.querySelector('input[type="number"]')?.closest('.sm\\:col-span-4')).not.toBeNull();
    expect(execCard.querySelector('textarea')?.closest('.sm\\:col-span-12')).not.toBeNull();

    // Verify web-styled portal listbox opens and updates selected value
    act(() => {
      selectCombo?.click();
    });
    const listbox = document.body.querySelector('[role="listbox"]');
    expect(listbox).not.toBeNull();
    const options = Array.from(listbox?.querySelectorAll('[role="option"]') ?? []) as HTMLButtonElement[];
    expect(options.length).toBeGreaterThan(1);
    act(() => {
      options[1].click();
    });
    expect(selectCombo?.textContent).toContain(options[1].textContent?.trim() ?? '');

    // Verify uploading deliverables enters uploading state before settling to ready
    const cardFileInput = container.querySelector('input[type="file"][accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"]') as HTMLInputElement;
    expect(cardFileInput).not.toBeNull();
    const sampleFile = new File(['hello deliverable'], '证据材料补充.pdf', { type: 'application/pdf' });
    Object.defineProperty(cardFileInput, 'files', {
      configurable: true,
      value: [sampleFile],
    });
    act(() => {
      cardFileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(execCard.querySelector('[data-upload-status="uploading"]')).not.toBeNull();
    await waitFor(
      () => execCard.querySelector('[data-upload-status="uploading"]') === null,
      'deliverable upload settled'
    );
    expect(execCard.textContent).toContain('证据材料补充.pdf');

    // Switch to approver -> approval comment is an auto-growing textarea instead of single-line input
    act(() => {
      (container.querySelector('[data-role-tab="approver"]') as HTMLElement).click();
    });
    await waitFor(
      () => container.querySelector('textarea[aria-label="审批意见"]') !== null,
      'approver multiline comment textarea'
    );
    const commentTextarea = container.querySelector(
      'textarea[aria-label="审批意见"]'
    ) as HTMLTextAreaElement;
    expect(commentTextarea.tagName).toBe('TEXTAREA');
    expect(commentTextarea.style.maxHeight).toBe('120px');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
}, 20000);

