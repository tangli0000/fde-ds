// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { AgentBotAvatar, resolveAgentBotSpec } from '../components/AgentBotAvatar';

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

it('maps the four SuperAgents to clover, flower, ghost, and square and activates working state while thinking', async () => {
  expect(resolveAgentBotSpec('agent-famai').type).toBe('clover');
  expect(resolveAgentBotSpec('agent-panshi').type).toBe('flower');
  expect(resolveAgentBotSpec('agent-hengzhun').type).toBe('ghost');
  expect(resolveAgentBotSpec('agent-sinan').type).toBe('square');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <div>
        <AgentBotAvatar agentId="agent-famai" />
        <AgentBotAvatar agentId="agent-panshi" thinking />
        <AgentBotAvatar agentId="agent-hengzhun" />
        <AgentBotAvatar agentId="agent-sinan" />
      </div>
    );
  });

  const wrappers = Array.from(container.querySelectorAll('[data-avatar-motion]'));
  expect(wrappers.map((w) => w.getAttribute('data-avatar-motion'))).toEqual([
    'idle',
    'thinking',
    'idle',
    'idle',
  ]);

  const canvases = Array.from(container.querySelectorAll('canvas[data-bot-avatar]'));
  expect(canvases.map((c) => c.getAttribute('data-bot-avatar'))).toEqual([
    'clover',
    'flower',
    'ghost',
    'square',
  ]);
  expect(canvases[0].getAttribute('data-state')).toBe('default');
  expect(canvases[1].getAttribute('data-state')).toBe('working');

  // Hovering the third avatar activates only that avatar without moving the others
  await act(async () => {
    wrappers[2].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
  expect(wrappers.map((w) => w.getAttribute('data-avatar-motion'))).toEqual([
    'idle',
    'thinking',
    'hover',
    'idle',
  ]);

  await act(async () => {
    wrappers[2].dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  });
  expect(wrappers.map((w) => w.getAttribute('data-avatar-motion'))).toEqual([
    'idle',
    'thinking',
    'idle',
    'idle',
  ]);

  await act(async () => root.unmount());
  container.remove();
});

it('renders all four distinct bot-avatar shapes inside the mounted workbench and keeps non-thinking agents idle until hovered', async () => {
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
    i < 40 && !container.querySelector('aside[aria-label="流程实例队列"] canvas[data-bot-avatar]');
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  const sidebar = container.querySelector('aside[aria-label="流程实例队列"]');
  const renderedTypes = new Set(
    Array.from(sidebar?.querySelectorAll('canvas[data-bot-avatar]') ?? []).map((el) =>
      el.getAttribute('data-bot-avatar')
    )
  );
  expect(renderedTypes).toEqual(new Set(['clover', 'flower', 'ghost', 'square']));

  const sidebarMotions = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(sidebarMotions).toEqual(['idle', 'idle', 'idle', 'idle']);

  const secondAgentHeader = sidebar
    ?.querySelector('[data-agent-id="agent-panshi"]')
    ?.firstElementChild;
  expect(secondAgentHeader).toBeTruthy();

  await act(async () => {
    secondAgentHeader?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });

  const hoveredMotions = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(hoveredMotions).toEqual(['idle', 'hover', 'idle', 'idle']);

  await act(async () => {
    secondAgentHeader?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  });

  const resetMotions = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(resetMotions).toEqual(['idle', 'idle', 'idle', 'idle']);

  await act(async () => root.unmount());
  container.remove();
});
