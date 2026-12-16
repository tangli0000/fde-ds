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

it('triggers a station-specific Left-3 AI conversation when clicking 问 AI in Right-1 while in approver role, and renders aligned AI 研判 CTA', async () => {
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
    i < 50 &&
    (!container.querySelector('[aria-label="SuperAgent 视角工作台"] [data-message-id]') ||
      !container.querySelector('[aria-label="流程实例队列"]'));
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  // Switch to CASE-2026-0945 (approver target workflow)
  const queueButtons = Array.from(
    container.querySelectorAll('aside[aria-label="流程实例队列"] button')
  );
  const case0945Btn = queueButtons.find((btn) =>
    (btn.textContent ?? '').includes('CASE-2026-0945')
  ) as HTMLButtonElement | undefined;
  expect(case0945Btn).toBeTruthy();

  await act(async () => {
    case0945Btn!.click();
  });

  for (let i = 0; i < 40 && !container.textContent?.includes('宏远建材'); i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  // Switch role to approver via top-bar role switcher
  const roleBtn = Array.from(container.querySelectorAll('button')).find(
    (b) =>
      /管理者|执行者|审批人/.test(b.textContent ?? '') &&
      b.getAttribute('aria-haspopup') === 'true'
  ) as HTMLButtonElement | undefined;
  expect(roleBtn).toBeTruthy();

  await act(async () => {
    roleBtn!.click();
  });

  const approverMenuItem = Array.from(
    container.querySelectorAll('[aria-label="工作台使用视角"] button')
  ).find((b) => (b.textContent ?? '').includes('审批人')) as HTMLButtonElement | undefined;
  expect(approverMenuItem).toBeTruthy();

  await act(async () => {
    approverMenuItem!.click();
  });

  for (
    let i = 0;
    i < 40 &&
    !Array.from(container.querySelectorAll('button')).some((b) =>
      (b.textContent ?? '').includes('AI 研判')
    );
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  // Verify AI 研判 button keeps h-7 row height, restrained accent surface, and aligned circular avatar frame
  const aiCheckBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes('AI 研判')
  ) as HTMLButtonElement | undefined;
  expect(aiCheckBtn).toBeTruthy();
  expect(aiCheckBtn?.className).toContain('bg-t-surface');
  expect(aiCheckBtn?.className).toContain('text-t-accent');
  expect(aiCheckBtn?.className).toContain('h-7');
  expect(aiCheckBtn?.querySelector('.rounded-full [data-agent-bot]')).toBeTruthy();

  // Expand collapsed history stations in Right-1 and expand Station 01 to reveal 问 AI
  const expandHistoryBtn = container.querySelector(
    'button[title*="点击展开历史节点"]'
  ) as HTMLButtonElement | null;
  if (expandHistoryBtn) {
    await act(async () => {
      expandHistoryBtn.click();
    });
  }

  const station01Toggle = container.querySelector(
    '[data-step-id="lit2-s1"]'
  ) as HTMLElement | null;
  expect(station01Toggle).toBeTruthy();

  await act(async () => {
    station01Toggle!.click();
  });

  const askAiBtn = Array.from(container.querySelectorAll('button')).find(
    (b) => (b.textContent ?? '').trim() === '问 AI'
  ) as HTMLButtonElement | undefined;
  expect(askAiBtn).toBeTruthy();

  const initialMsgCount = container.querySelectorAll(
    '[aria-label="SuperAgent 视角工作台"] [data-message-id]'
  ).length;

  await act(async () => {
    askAiBtn!.click();
  });

  // Wait for user prompt + full AI response (including typewriter completion) to arrive in Left-3
  for (
    let i = 0;
    i < 100 &&
    (() => {
      const msgs = container.querySelectorAll(
        '[aria-label="SuperAgent 视角工作台"] [data-message-id]'
      );
      if (msgs.length < initialMsgCount + 2) return true;
      const last = msgs[msgs.length - 1]?.textContent ?? '';
      return !last.includes('孙悦');
    })();
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });
  }

  const messagesAfter = Array.from(
    container.querySelectorAll('[aria-label="SuperAgent 视角工作台"] [data-message-id]')
  );
  expect(messagesAfter.length).toBeGreaterThanOrEqual(initialMsgCount + 2);
  const lastText = messagesAfter[messagesAfter.length - 1]?.textContent ?? '';
  expect(lastText).toContain('发起诉讼立项');
  expect(lastText).toContain('孙悦');

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

  await act(async () => root.unmount());
  container.remove();
});
