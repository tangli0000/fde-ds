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
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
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
    await new Promise((r) => setTimeout(r, ms));
  });
}

it('hides scrollbar with frosted overflow fade, shrinks tabs progressively by count, and shows close × on active/hover', async () => {
  history.replaceState('/', '/');
  window.localStorage.clear();
  window.localStorage.setItem(
    'flowpulse_right_web_tabs',
    JSON.stringify([
      { id: 'w1', title: '中国执行信息公开网', url: 'https://zxgk.court.gov.cn/' },
    ])
  );

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<App />);
  });
  for (
    let i = 0;
    i < 60 && !container.querySelector('[data-testid="right-tab-strip"]');
    i += 1
  ) {
    await flushTicks(25);
  }

  const strip = container.querySelector('[data-testid="right-tab-strip"]') as HTMLElement;
  expect(strip).not.toBeNull();
  expect(strip.className).toContain('[scrollbar-width:none]');
  expect(strip.className).toContain('[&::-webkit-scrollbar]:hidden');

  // 1 web tab -> initial fallback maxWidth 220
  let webTabs = Array.from(container.querySelectorAll('[data-testid="right-web-tab"]'));
  expect(webTabs).toHaveLength(1);
  expect(webTabs[0].getAttribute('data-tab-max-width')).toBe('220');
  expect(webTabs[0].getAttribute('data-right-tab-active')).toBe('false');

  // Inactive tab hides close button until hovered or clicked
  const closeW1 = webTabs[0].querySelector(
    'button[aria-label="关闭网址 中国执行信息公开网"]'
  ) as HTMLButtonElement;
  expect(closeW1).not.toBeNull();
  expect(closeW1.className).toContain('opacity-0');
  expect(closeW1.className).toContain('group-hover/tab:opacity-100');

  // Click tab to activate -> close button becomes visible (opacity-100)
  const selectW1 = webTabs[0].querySelector('button') as HTMLButtonElement;
  await act(async () => {
    selectW1.click();
  });
  expect(webTabs[0].getAttribute('data-right-tab-active')).toBe('true');
  expect(closeW1.className).toContain('opacity-100');
  expect(closeW1.className).not.toContain('opacity-0');

  // Open Group Settings tab too -> 2 closable tabs -> fallback maxWidth shrinks to 152
  const membersTrigger = container.querySelector(
    '[data-testid="workflow-members-trigger"]'
  ) as HTMLButtonElement;
  await act(async () => {
    membersTrigger.click();
  });
  const groupTab = container.querySelector(
    '[data-testid="right-tab-group-settings"]'
  ) as HTMLElement;
  expect(groupTab.getAttribute('data-tab-max-width')).toBe('152');
  expect(groupTab.getAttribute('data-right-tab-active')).toBe('true');

  // Clicking '+' adds blank new tab -> 3 closable tabs -> fallback maxWidth shrinks to 120
  const addTabBtn = container.querySelector('button[aria-label="添加网址"]') as HTMLButtonElement;
  await act(async () => {
    addTabBtn.click();
  });
  webTabs = Array.from(container.querySelectorAll('[data-testid="right-web-tab"]'));
  expect(webTabs).toHaveLength(2);
  expect(webTabs[0].getAttribute('data-tab-max-width')).toBe('120');

  // Wide/maximized screen (plenty of horizontal space): 3 tabs expand up to full budget (no needless folding)
  Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 1000 });
  Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 640 });
  Object.defineProperty(strip, 'scrollLeft', { configurable: true, writable: true, value: 0 });
  await act(async () => {
    strip.dispatchEvent(new Event('scroll'));
  });
  expect(Number(webTabs[0].getAttribute('data-tab-max-width'))).toBeGreaterThanOrEqual(280);
  expect(container.querySelector('[data-testid="right-tab-fade-right"]')).toBeNull();

  // Narrow split screen with overflow: shrinks down to minimum 74px and shows frosted fade indicators
  Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 240 });
  Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 480 });
  await act(async () => {
    strip.dispatchEvent(new Event('scroll'));
  });
  expect(Number(webTabs[0].getAttribute('data-tab-max-width'))).toBe(74);
  expect(container.querySelector('[data-testid="right-tab-fade-left"]')).toBeNull();
  const rightFade = container.querySelector('[data-testid="right-tab-fade-right"]');
  expect(rightFade).not.toBeNull();
  expect(rightFade?.className).toContain('backdrop-blur-[2px]');

  await act(async () => {
    strip.scrollLeft = 60;
    strip.dispatchEvent(new Event('scroll'));
  });
  const leftFade = container.querySelector('[data-testid="right-tab-fade-left"]');
  expect(leftFade).not.toBeNull();
  expect(leftFade?.className).toContain('backdrop-blur-[2px]');

  // Clicking close × on w1 removes it and shrinks count back
  await act(async () => {
    (
      container.querySelector(
        'button[aria-label="关闭网址 中国执行信息公开网"]'
      ) as HTMLButtonElement
    )?.click();
  });
  expect(container.querySelectorAll('[data-testid="right-web-tab"]')).toHaveLength(1);

  await act(async () => root.unmount());
  container.remove();
});
