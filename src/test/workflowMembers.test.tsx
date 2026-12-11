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

async function flushTicks(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

it('displays contract workflow member avatars in Left-3 top bar and lets users open the sidebar to view and add members', async () => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<App />);
  });

  for (let i = 0; i < 40 && !container.querySelector('[data-testid="workflow-members-trigger"]'); i += 1) {
    await flushTicks(25);
  }

  const trigger = container.querySelector(
    '[data-testid="workflow-members-trigger"]'
  ) as HTMLButtonElement | null;
  expect(trigger).not.toBeNull();
  expect(trigger?.textContent).toContain('6人');
  expect(trigger?.textContent).not.toContain('Agent');
  expect(trigger?.querySelector('[data-group-agent-id]')).not.toBeNull();

  // Switch to another contract in Left-2 (wf-1203 has 法脉 Agent + 李昶 = 2人 total) and check avatar group updates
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
      ?.textContent?.includes('2人');
    i += 1
  ) {
    await flushTicks(25);
  }
  const updatedTriggerText = container.querySelector('[data-testid="workflow-members-trigger"]')?.textContent;
  expect(updatedTriggerText).toContain('2人');
  expect(updatedTriggerText).not.toContain('Agent');

  // Open the members sidebar
  await act(async () => {
    (
      container.querySelector('[data-testid="workflow-members-trigger"]') as HTMLButtonElement
    )?.click();
  });

  const drawer = container.querySelector('[aria-label="合同流程成员侧边栏"]') as HTMLElement | null;
  expect(drawer).not.toBeNull();
  expect(drawer?.textContent).toContain('1 真人 · 1 Agent');
  const agentSection = drawer?.querySelector('[aria-label="群组 Agent 成员"]');
  const humanSection = drawer?.querySelector('[aria-label="群组真人成员"]');
  expect(agentSection).not.toBeNull();
  expect(agentSection?.textContent).toContain('法脉');
  expect(agentSection?.textContent).toContain('Agent');
  expect(humanSection).not.toBeNull();
  expect(humanSection?.textContent).toContain('李昶');
  expect(humanSection?.textContent).toContain('真人');

  // Open Add Member panel and add a directory member
  const toggleAddBtn = drawer?.querySelector(
    '[data-testid="toggle-add-member-panel"]'
  ) as HTMLButtonElement | null;
  expect(toggleAddBtn).not.toBeNull();
  await act(async () => {
    toggleAddBtn?.click();
  });

  const addShenBtn = drawer?.querySelector(
    '[data-add-member-id="emp-shen"]'
  ) as HTMLButtonElement | null;
  expect(addShenBtn).not.toBeNull();
  await act(async () => {
    addShenBtn?.click();
  });
  for (let i = 0; i < 40 && !drawer?.textContent?.includes('沈清川'); i += 1) {
    await flushTicks(25);
  }

  expect(drawer?.querySelector('[data-member-id="emp-shen"]')).not.toBeNull();
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.textContent
  ).toContain('3人');

  // Remove the added collaborator cleanly
  const removeShenBtn = drawer?.querySelector(
    '[aria-label="移除 沈清川"]'
  ) as HTMLButtonElement | null;
  expect(removeShenBtn).not.toBeNull();
  await act(async () => {
    removeShenBtn?.click();
  });
  for (let i = 0; i < 40 && drawer?.querySelector('[data-member-id="emp-shen"]'); i += 1) {
    await flushTicks(25);
  }
  expect(drawer?.querySelector('[data-member-id="emp-shen"]')).toBeNull();
  expect(
    container.querySelector('[data-testid="workflow-members-trigger"]')?.textContent
  ).toContain('2人');

  await act(async () => root.unmount());
  container.remove();
});
