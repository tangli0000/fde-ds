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

const EXPECTED_BOT_ENTRIES = [
  { id: 'agent-clock', label: '小钟', motionKey: 'clock', file: 'bot-clock-portrait.png' },
  { id: 'agent-counsel', label: '小律', motionKey: 'counsel', file: 'bot-counsel-portrait.png' },
  { id: 'agent-seal', label: '小印', motionKey: 'seal', file: 'bot-seal-portrait.png' },
  { id: 'agent-expense', label: '小财', motionKey: 'expense', file: 'bot-expense-portrait.png' },
  { id: 'agent-progress', label: '小程', motionKey: 'progress', file: 'bot-progress-portrait.png' },
  { id: 'agent-ledger', label: '小账', motionKey: 'ledger', file: 'bot-ledger-portrait.png' },
  { id: 'agent-store', label: '小铺', motionKey: 'store', file: 'bot-store-portrait.png' },
] as const;

it('maps all 7 legal bots to transparent PNGs and supports default, hover, working, sleeping, and paused states', async () => {
  for (const entry of EXPECTED_BOT_ENTRIES) {
    const spec = resolveAgentBotSpec(entry.id);
    expect(spec.label).toBe(entry.label);
    expect(spec.motionKey).toBe(entry.motionKey);
    expect(spec.width).toBe(256);
    expect(spec.height).toBe(256);
    expect(spec.src).toContain(entry.file);
  }

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <div>
        <AgentBotAvatar agentId="agent-clock" size={36} />
        <AgentBotAvatar agentId="agent-counsel" size={48} thinking />
        <AgentBotAvatar agentId="agent-seal" size={56} state="working" />
        <AgentBotAvatar agentId="agent-expense" size={64} state="sleeping" />
        <AgentBotAvatar agentId="agent-progress" size={72} state="working" paused />
        <AgentBotAvatar agentId="agent-ledger" size={44} />
        <AgentBotAvatar agentId="agent-store" size={44} />
      </div>
    );
  });

  const wrappers = Array.from(container.querySelectorAll('[data-avatar-motion]'));
  expect(wrappers.map((w) => w.getAttribute('data-avatar-motion'))).toEqual([
    'idle',
    'thinking',
    'thinking',
    'sleeping',
    'thinking',
    'idle',
    'idle',
  ]);

  expect(wrappers.map((w) => w.getAttribute('data-state'))).toEqual([
    'default',
    'working',
    'working',
    'sleeping',
    'working',
    'default',
    'default',
  ]);

  expect(wrappers[4].getAttribute('data-paused')).toBe('true');
  expect(wrappers[0].getAttribute('data-paused')).toBe('false');

  // Verify transparent PNGs render without canvas or backdrop plate
  expect(container.querySelectorAll('canvas').length).toBe(0);
  const imgs = Array.from(container.querySelectorAll('img'));
  expect(imgs.length).toBe(7);
  imgs.forEach((img, idx) => {
    expect(img.getAttribute('src')).toContain(EXPECTED_BOT_ENTRIES[idx].file);
  });

  // Working and hover states activate character-toned aura without robot-visor SVG overlays
  expect(container.querySelectorAll('svg').length).toBe(0);
  expect(wrappers[0].querySelector('.agent-bot-aura')?.className).toContain('opacity-0');
  expect((wrappers[0].querySelector('.agent-bot-body') as HTMLElement)?.style.filter).toBe('');
  expect(wrappers[1].querySelector('.agent-bot-aura')?.className).toContain('opacity-100');
  expect(wrappers[3].querySelector('.agent-bot-aura')?.className).toContain('opacity-0');
  expect(wrappers[3].className).toContain('opacity-75');

  // Hovering an idle avatar activates only that avatar without moving the others
  await act(async () => {
    wrappers[5].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
  expect(wrappers.map((w) => w.getAttribute('data-avatar-motion'))).toEqual([
    'idle',
    'thinking',
    'thinking',
    'sleeping',
    'thinking',
    'hover',
    'idle',
  ]);
  expect(wrappers[5].querySelector('.agent-bot-aura')?.className).toContain('opacity-100');
  expect(wrappers[5].querySelector('[data-bot-active]')?.getAttribute('data-bot-active')).toBe('true');

  await act(async () => {
    wrappers[5].dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  });
  expect(wrappers.map((w) => w.getAttribute('data-avatar-motion'))).toEqual([
    'idle',
    'thinking',
    'thinking',
    'sleeping',
    'thinking',
    'idle',
    'idle',
  ]);
  expect(wrappers[5].querySelector('.agent-bot-aura')?.className).toContain('opacity-0');

  await act(async () => root.unmount());
  container.remove();
});

it('renders all 7 legal bot avatars inside the mounted workbench sidebar and keeps them idle until hovered', async () => {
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
    i < 40 && !container.querySelector('aside[aria-label="流程实例队列"] [data-agent-bot]');
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  const sidebar = container.querySelector('aside[aria-label="流程实例队列"]');
  const renderedBotIds = Array.from(
    sidebar?.querySelectorAll('[data-agent-bot]') ?? []
  ).map((el) => el.getAttribute('data-agent-bot'));
  expect(renderedBotIds).toEqual(EXPECTED_BOT_ENTRIES.map((e) => e.id));

  const sidebarMotions = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(sidebarMotions).toEqual(['idle', 'idle', 'idle', 'idle', 'idle', 'idle', 'idle']);

  const secondAgentHeader = sidebar
    ?.querySelector('[data-agent-id="agent-counsel"]')
    ?.firstElementChild;
  expect(secondAgentHeader).toBeTruthy();

  await act(async () => {
    secondAgentHeader?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });

  const hoveredMotions = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(hoveredMotions).toEqual(['idle', 'hover', 'idle', 'idle', 'idle', 'idle', 'idle']);

  await act(async () => {
    secondAgentHeader?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  });

  const resetMotions = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(resetMotions).toEqual(['idle', 'idle', 'idle', 'idle', 'idle', 'idle', 'idle']);

  // Left-3 conversation message agent avatars match 32px (w-8 h-8) human avatar size
  for (
    let i = 0;
    i < 40 && !container.querySelector('[data-message-id] [data-agent-bot]');
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  const left3AgentMsgAvatar = container.querySelector(
    '[data-message-id] [data-agent-bot]'
  ) as HTMLElement | null;
  expect(left3AgentMsgAvatar).toBeTruthy();
  expect(left3AgentMsgAvatar?.style.width).toBe('32px');
  expect(left3AgentMsgAvatar?.style.height).toBe('32px');

  // Sending a chat message: only the active AgentThinkingCard avatar moves; Left-2 sidebar and Left-3 top bar remain idle
  const textarea = container.querySelector('textarea[aria-label="对话输入框"]') as HTMLTextAreaElement | null;
  const sendBtn = container.querySelector('button[aria-label="发送"]') as HTMLButtonElement | null;
  expect(textarea).not.toBeNull();
  expect(sendBtn).not.toBeNull();

  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(textarea, '核查当前节点进展');
    textarea?.dispatchEvent(new Event('input', { bubbles: true }));
  });

  act(() => {
    (container.querySelector('button[aria-label="发送"]') as HTMLButtonElement | null)?.click();
  });

  const thinkingCard = container.querySelector('[data-testid="agent-thinking-card"]');
  expect(thinkingCard).not.toBeNull();
  expect(
    thinkingCard?.querySelector('[data-avatar-motion]')?.getAttribute('data-avatar-motion')
  ).toBe('thinking');

  const sidebarDuringThinking = Array.from(
    sidebar?.querySelectorAll('[data-avatar-motion]') ?? []
  ).map((el) => el.getAttribute('data-avatar-motion'));
  expect(sidebarDuringThinking).toEqual(['idle', 'idle', 'idle', 'idle', 'idle', 'idle', 'idle']);

  const left3HeaderAvatar = container.querySelector(
    '[aria-label="SuperAgent 视角工作台"] > div:first-child [data-avatar-motion]'
  );
  expect(left3HeaderAvatar?.getAttribute('data-avatar-motion')).toBe('idle');

  const stopBtn = container.querySelector('button[aria-label="暂停思考"]') as HTMLButtonElement | null;
  if (stopBtn) {
    act(() => {
      stopBtn.click();
    });
  }

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
  });

  await act(async () => root.unmount());
  container.remove();
});

