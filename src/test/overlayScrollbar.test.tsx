// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { OverlayScrollArea } from '../components/OverlayScrollArea';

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

it('hides native scrollbar and renders a lightweight floating thumb only when overflowing', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <OverlayScrollArea className="h-[200px]" viewportClassName="px-2">
        <div style={{ height: 600 }}>Tall list</div>
      </OverlayScrollArea>
    );
  });

  const viewport = container.querySelector('.overflow-y-auto') as HTMLElement | null;
  expect(viewport).not.toBeNull();
  expect(viewport?.className).toContain('[scrollbar-width:none]');
  expect(viewport?.className).toContain('[&::-webkit-scrollbar]:hidden');
  // Before overflow dimensions exist (jsdom defaults to 0), thumb stays hidden
  expect(container.querySelector('[data-slot="overlay-scrollbar-thumb"]')).toBeNull();

  // Simulate overflowing scroll viewport metrics
  Object.defineProperty(viewport!, 'clientHeight', { configurable: true, value: 200 });
  Object.defineProperty(viewport!, 'scrollHeight', { configurable: true, value: 800 });
  Object.defineProperty(viewport!, 'scrollTop', { configurable: true, writable: true, value: 120 });

  await act(async () => {
    viewport!.dispatchEvent(new Event('scroll'));
  });

  const thumb = container.querySelector('[data-slot="overlay-scrollbar-thumb"]') as HTMLElement | null;
  expect(thumb).not.toBeNull();
  expect(thumb?.className).toContain('rounded-full');
  expect(thumb?.className).toContain('w-[4px]');
  // Track height = 200 - 12 = 188, thumb = round((200/800)*188) = 47px
  expect(thumb?.style.height).toBe('47px');
  // Ratio = 120 / (800 - 200) = 0.2, maxTop = 188 - 47 = 141, top = 28.2px
  expect(thumb?.style.transform).toBe('translateY(28.2px)');

  await act(async () => root.unmount());
  container.remove();
});

it('uses unified OverlayScrollArea in Left-2, Left-3, and Right-1 panes', async () => {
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
    (!container.querySelector('[aria-label="SuperAgent 视角工作台"] [data-message-id]') ||
      !container.querySelector('[aria-label="竖向流程地铁推进图"]'));
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  const left2 = container.querySelector('aside[aria-label="流程实例队列"]') as HTMLElement | null;
  const left3 = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement | null;
  const right1 = container.querySelector('[aria-label="竖向流程地铁推进图"]') as HTMLElement | null;

  for (const pane of [left2, left3, right1]) {
    expect(pane).not.toBeNull();
    const scrollEl = pane?.querySelector('.overflow-y-auto') as HTMLElement | null;
    expect(scrollEl).not.toBeNull();
    expect(scrollEl?.className).toContain('[scrollbar-width:none]');
    expect(scrollEl?.className).toContain('[&::-webkit-scrollbar]:hidden');
  }

  await act(async () => root.unmount());
  container.remove();
});
