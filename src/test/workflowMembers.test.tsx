// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { GroupSettingsPanel } from '../components/GroupSettingsPanel';
import { getWorkflowById, getWorkflowMembers } from '../mock/store';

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

async function flushTicks(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

it('opens Group Settings tab in Right-1 when clicking avatar group, supports custom browser dropdown, metadata editing, and two-step removal for agent and human members', async () => {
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
    i < 40 && !container.querySelector('[data-testid="workflow-members-trigger"]');
    i += 1
  ) {
    await flushTicks(25);
  }

  const trigger = container.querySelector(
    '[data-testid="workflow-members-trigger"]'
  ) as HTMLButtonElement | null;
  expect(trigger).not.toBeNull();
  expect(trigger?.textContent).not.toContain('6人');
  expect(trigger?.getAttribute('aria-label')).toContain('共 6 人');
  expect(trigger?.textContent).not.toContain('Agent');
  expect(trigger?.querySelector('[data-group-agent-id]')).not.toBeNull();

  // Hovering the avatar stack triggers cohesive staggered wave across all visible avatar slots without scattering
  const avatarSlots = Array.from(
    trigger?.querySelectorAll('[data-member-avatar-slot]') ?? []
  ) as HTMLElement[];
  expect(avatarSlots.length).toBeGreaterThanOrEqual(4);
  expect(trigger?.getAttribute('data-stack-hovered')).toBe('false');
  await act(async () => {
    trigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
  expect(trigger?.getAttribute('data-stack-hovered')).toBe('true');
  avatarSlots.forEach((slot, idx) => {
    expect(slot.className).toContain('avatar-stack-slot');
    expect(slot.style.getPropertyValue('--avatar-delay')).toBe(`${idx * 45}ms`);
  });
  await act(async () => {
    trigger?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  });
  expect(trigger?.getAttribute('data-stack-hovered')).toBe('false');

  // Switch to wf-1203 (小铺 Agent + 李昶 = 2人 total)
  const targetWfBtn = container.querySelector(
    '[data-workflow-id="wf-1203"]'
  ) as HTMLButtonElement | null;
  expect(targetWfBtn).not.toBeNull();
  await act(async () => {
    targetWfBtn?.click();
  });
  for (
    let i = 0;
    i < 40 &&
    !container
      .querySelector('[data-testid="workflow-members-trigger"]')
      ?.getAttribute('aria-label')
      ?.includes('共 2 人');
    i += 1
  ) {
    await flushTicks(25);
  }
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.getAttribute('aria-label')
  ).toContain('共 2 人');
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.textContent
  ).not.toContain('2人');

  // Before clicking avatar group, the Group Settings tab does not exist in Right-1
  expect(
    container.querySelector('[data-testid="right-tab-group-settings"]')
  ).toBeNull();

  // Clicking the avatar group adds the 【群组设置】 tab in Right-1 and displays GroupSettingsPanel
  await act(async () => {
    (
      container.querySelector(
        '[data-testid="workflow-members-trigger"]'
      ) as HTMLButtonElement
    )?.click();
  });

  const groupTab = container.querySelector(
    '[data-testid="right-tab-group-settings"]'
  ) as HTMLElement | null;
  expect(groupTab).not.toBeNull();
  expect(groupTab?.textContent).toContain('群组设置');

  const panel = container.querySelector(
    '[data-testid="group-settings-panel"]'
  ) as HTMLElement | null;
  expect(panel).not.toBeNull();

  // Verify 名称, 称号, 指令, and custom 浏览器 dropdown
  const nameInput = panel?.querySelector(
    'input[aria-label="名称"]'
  ) as HTMLInputElement | null;
  const taglineInput = panel?.querySelector(
    'input[aria-label="称号"]'
  ) as HTMLInputElement | null;
  const instructionInput = panel?.querySelector(
    'textarea[aria-label="指令"]'
  ) as HTMLTextAreaElement | null;
  const browserTrigger = panel?.querySelector(
    '[role="combobox"][aria-label="浏览器"]'
  ) as HTMLButtonElement | null;

  expect(nameInput).not.toBeNull();
  expect(taglineInput).not.toBeNull();
  expect(instructionInput).not.toBeNull();
  expect(browserTrigger).not.toBeNull();
  expect(browserTrigger?.getAttribute('data-browser-value')).toBe('all');

  // Open custom browser dropdown and verify options & selection
  await act(async () => {
    browserTrigger?.click();
  });
  const listbox = panel?.querySelector('[role="listbox"][aria-label="浏览器筛选选项"]');
  expect(listbox).not.toBeNull();
  expect(
    Array.from(listbox?.querySelectorAll('[role="option"]') ?? []).map((o) => o.textContent)
  ).toEqual(['所有成员', '真人', 'Agent']);

  const agentOption = listbox?.querySelector('[data-browser-option="agent"]') as HTMLButtonElement | null;
  await act(async () => {
    agentOption?.click();
  });
  await flushTicks(30);
  expect(browserTrigger?.getAttribute('data-browser-value')).toBe('agent');
  expect(browserTrigger?.textContent).toContain('Agent');

  // Edit 名称 and verify persistence in UI
  await act(async () => {
    if (nameInput) {
      setNativeInputValue(nameInput, '华东门店租赁专项追偿群');
      nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
  });
  for (let i = 0; i < 30 && !panel?.textContent?.includes('群组设置已更新'); i += 1) {
    await flushTicks(25);
  }
  expect(
    container.querySelector('[data-workflow-id="wf-1203"]')?.textContent
  ).toContain('华东门店租赁专项追偿群');

  // Edit 称号 & 指令
  await act(async () => {
    if (taglineInput) {
      setNativeInputValue(taglineInput, '门店违约证据与欠款催收协同');
      taglineInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
    if (instructionInput) {
      setNativeInputValue(instructionInput, '优先核验租赁台账并同步律所进度');
      instructionInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    }
  });
  await flushTicks(30);

  // Verify Agent & human member sections: Agent has "Agent" tag, human members MUST NOT show "真人" tag
  const agentSection = panel?.querySelector('[aria-label="群组 Agent 成员"]');
  const humanSection = panel?.querySelector('[aria-label="群组协作人员"]');
  expect(agentSection).not.toBeNull();
  expect(agentSection?.textContent).toContain('小铺');
  expect(agentSection?.textContent).toContain('Agent');

  expect(humanSection).not.toBeNull();
  expect(humanSection?.textContent).toContain('李昶');
  expect(humanSection?.textContent).not.toContain('真人');

  // Add a directory collaborator (沈清川)
  const toggleAddBtn = panel?.querySelector(
    '[data-testid="toggle-add-member-panel"]'
  ) as HTMLButtonElement | null;
  expect(toggleAddBtn).not.toBeNull();
  await act(async () => {
    toggleAddBtn?.click();
  });

  const addShenBtn = panel?.querySelector(
    '[data-add-member-id="emp-shen"]'
  ) as HTMLButtonElement | null;
  expect(addShenBtn).not.toBeNull();
  await act(async () => {
    addShenBtn?.click();
  });
  for (let i = 0; i < 40 && !panel?.textContent?.includes('沈清川'); i += 1) {
    await flushTicks(25);
  }

  expect(panel?.querySelector('[data-member-id="emp-shen"]')).not.toBeNull();
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.getAttribute('aria-label')
  ).toContain('共 3 人');

  // Clicking 移除 opens secondary confirmation (取消 keeps member, 确认移除 deletes)
  const removeShenBtn = panel?.querySelector(
    '[aria-label="移除 沈清川"]'
  ) as HTMLButtonElement | null;
  expect(removeShenBtn?.textContent).toBe('移除');
  await act(async () => {
    removeShenBtn?.click();
  });
  const cancelShenBtn = panel?.querySelector(
    '[aria-label="取消移除 沈清川"]'
  ) as HTMLButtonElement | null;
  expect(cancelShenBtn).not.toBeNull();
  expect(panel?.querySelector('[data-member-id="emp-shen"]')).not.toBeNull();

  await act(async () => {
    cancelShenBtn?.click();
  });
  expect(panel?.querySelector('[aria-label="移除 沈清川"]')).not.toBeNull();

  // Confirm removing 沈清川
  await act(async () => {
    (panel?.querySelector('[aria-label="移除 沈清川"]') as HTMLButtonElement)?.click();
  });
  await act(async () => {
    (panel?.querySelector('[aria-label="确认移除 沈清川"]') as HTMLButtonElement)?.click();
  });
  for (
    let i = 0;
    i < 40 && panel?.querySelector('[data-member-id="emp-shen"]');
    i += 1
  ) {
    await flushTicks(25);
  }
  expect(panel?.querySelector('[data-member-id="emp-shen"]')).toBeNull();
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.getAttribute('aria-label')
  ).toContain('共 2 人');

  // Two-step remove Agent member (小铺)
  await act(async () => {
    (panel?.querySelector('[aria-label="移除 小铺"]') as HTMLButtonElement)?.click();
  });
  await act(async () => {
    (panel?.querySelector('[aria-label="确认移除 小铺"]') as HTMLButtonElement)?.click();
  });
  for (
    let i = 0;
    i < 40 && panel?.querySelector('[data-member-id="agent-store"]');
    i += 1
  ) {
    await flushTicks(25);
  }
  expect(panel?.querySelector('[data-member-id="agent-store"]')).toBeNull();
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.getAttribute('aria-label')
  ).toContain('共 1 人');

  // Two-step remove step-derived human member (李昶)
  await act(async () => {
    (panel?.querySelector('[aria-label="移除 李昶"]') as HTMLButtonElement)?.click();
  });
  await act(async () => {
    (panel?.querySelector('[aria-label="确认移除 李昶"]') as HTMLButtonElement)?.click();
  });
  for (
    let i = 0;
    i < 40 && panel?.querySelector('[data-member-kind="human"]');
    i += 1
  ) {
    await flushTicks(25);
  }
  expect(panel?.querySelector('[data-member-kind="human"]')).toBeNull();
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.getAttribute('aria-label')
  ).toContain('共 0 人');

  // Verify collapsed Left-2 expand icon left-aligns with Left-3 card & boxed icons carry micro-interaction classes
  const collapseLeftBtn = container.querySelector(
    'button[aria-label="收起流程实例栏"]'
  ) as HTMLButtonElement | null;
  expect(collapseLeftBtn?.className).toContain('icon-anim-panel-left-close');
  await act(async () => {
    collapseLeftBtn?.click();
  });
  const expandLeftBtn = container.querySelector(
    'button[aria-label="展开流程实例栏"]'
  ) as HTMLButtonElement | null;
  expect(expandLeftBtn?.className).toContain('icon-anim-panel-left-open');
  expect(expandLeftBtn?.parentElement?.parentElement?.className).toContain('pl-0');

  expect(container.querySelector('[data-nav="workspace"]')?.className).toContain('icon-anim-dashboard');
  expect(container.querySelector('[data-palette-toggle]')?.className).toContain('icon-anim-palette');
  expect(container.querySelector('button[aria-label="添加网址"]')?.className).toContain('icon-anim-plus');

  // Closing the Group Settings tab returns Right-1 back to 流程地铁图
  const closeGroupTabBtn = groupTab?.querySelector(
    '[aria-label="关闭群组设置"]'
  ) as HTMLButtonElement | null;
  expect(closeGroupTabBtn).not.toBeNull();
  await act(async () => {
    closeGroupTabBtn?.click();
  });
  expect(
    container.querySelector('[data-testid="right-tab-group-settings"]')
  ).toBeNull();
  expect(
    container.querySelector('[data-testid="group-settings-panel"]')
  ).toBeNull();

  await act(async () => root.unmount());
  container.remove();
});

it('auto-dismisses GroupSettingsPanel status notice after fixed duration', async () => {
  vi.useFakeTimers();
  const wf = getWorkflowById('wf-0918')!;
  const members = getWorkflowMembers(wf);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <GroupSettingsPanel
        workflow={wf}
        members={members}
        availableMembers={[]}
        currentUserName="顾明远"
        onUpdateSettings={async () => {}}
        onAddMember={async () => {}}
        onRemoveMember={async () => {}}
      />
    );
  });

  // Trigger a status notice via browser scope option selection
  const trigger = container.querySelector('[role="combobox"][aria-label="浏览器"]') as HTMLButtonElement;
  await act(async () => {
    trigger.click();
  });
  const humanOpt = container.querySelector('[data-browser-option="human"]') as HTMLButtonElement;
  await act(async () => {
    humanOpt.click();
  });

  expect(container.querySelector('[data-testid="group-settings-notice"]')).not.toBeNull();

  await act(async () => {
    vi.advanceTimersByTime(2600);
  });

  expect(container.querySelector('[data-testid="group-settings-notice"]')).toBeNull();

  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it('defaults Right-1 to 流程地铁图 without 群组设置 when switching items, and restores previous Right-1 state when switching back', async () => {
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
    i < 40 && !container.querySelector('[data-testid="workflow-members-trigger"]');
    i += 1
  ) {
    await flushTicks(25);
  }

  // On initial item wf-0918, open Group Settings and maximize Right-1
  await act(async () => {
    (
      container.querySelector(
        '[data-testid="workflow-members-trigger"]'
      ) as HTMLButtonElement
    )?.click();
  });
  expect(
    container.querySelector('[data-testid="right-tab-group-settings"]')
  ).not.toBeNull();
  expect(
    container.querySelector('[data-testid="group-settings-panel"]')
  ).not.toBeNull();

  await act(async () => {
    (
      container.querySelector(
        '[aria-label="最大化侧边面板"]'
      ) as HTMLButtonElement
    )?.click();
  });
  expect(
    container.querySelector('[aria-label="还原双栏布局"]')
  ).not.toBeNull();

  // Switch to another item wf-1203 in Left-2: should default to 流程地铁图 (split) without 群组设置
  const otherItemBtn = container.querySelector(
    '[data-workflow-id="wf-1203"]'
  ) as HTMLButtonElement | null;
  expect(otherItemBtn).not.toBeNull();
  await act(async () => {
    otherItemBtn?.click();
  });
  for (
    let i = 0;
    i < 40 &&
    !container
      .querySelector('[data-testid="workflow-members-trigger"]')
      ?.textContent?.includes('2人');
    i += 1
  ) {
    await flushTicks(25);
  }

  expect(
    container.querySelector('[data-testid="right-tab-group-settings"]')
  ).toBeNull();
  expect(
    container.querySelector('[data-testid="group-settings-panel"]')
  ).toBeNull();
  expect(
    container.querySelector('[aria-label="竖向流程地铁推进图"]')
  ).not.toBeNull();
  expect(
    container.querySelector('[aria-label="最大化侧边面板"]')
  ).not.toBeNull();

  // Switch back to original item wf-0918: should restore maximized 群组设置 drawer
  const originalItemBtn = container.querySelector(
    '[data-workflow-id="wf-0918"]'
  ) as HTMLButtonElement | null;
  expect(originalItemBtn).not.toBeNull();
  await act(async () => {
    originalItemBtn?.click();
  });
  for (
    let i = 0;
    i < 40 &&
    !container.querySelector('[data-testid="group-settings-panel"]');
    i += 1
  ) {
    await flushTicks(25);
  }

  expect(
    container.querySelector('[data-testid="right-tab-group-settings"]')
  ).not.toBeNull();
  expect(
    container.querySelector('[data-testid="group-settings-panel"]')
  ).not.toBeNull();
  expect(
    container.querySelector('[aria-label="还原双栏布局"]')
  ).not.toBeNull();

  await act(async () => root.unmount());
  container.remove();
});

