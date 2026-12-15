// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';

// jsdom ships without the visual APIs the workspace's measurement effects use.
if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb: FrameCallback) => window.setTimeout(() => cb(Date.now()), 16);
  window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
}
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
if (!('ResizeObserver' in window)) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });
}

type FrameCallback = (time: number) => void;

async function settle(ms = 25) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mountWorkspace(): Promise<{ container: HTMLDivElement; root: Root }> {
  history.replaceState('/', '/');
  window.localStorage.clear();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<App />);
  });
  for (let i = 0; i < 60 && !container.querySelector('[data-message-id]'); i += 1) await settle();
  return { container, root };
}

function composerOf(container: HTMLElement): HTMLElement {
  const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
  const composer = textarea.closest('form')?.parentElement as HTMLElement | null;
  if (!composer) throw new Error('composer not found');
  return composer;
}

it('shows the uploaded attachment in the sent conversation turn', async () => {
  const { container, root } = await mountWorkspace();
  const composer = composerOf(container);
  const input = container.querySelector('input[type="file"][accept*=".csv"]') as HTMLInputElement;
  const file = new File(['客户,金额\n甲公司,120000'], '对账单.csv', { type: 'text/csv' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 40 && !composer.textContent?.includes('对账单.csv'); i += 1) await settle();

  const textarea = composer.querySelector('textarea') as HTMLTextAreaElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value'
    )?.set;
    setter?.call(textarea, '请核验这份对账单');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const send = Array.from(composer.querySelectorAll('button')).find(
    (button) => (button.textContent || '').trim() === '发送'
  ) as HTMLButtonElement | undefined;
  expect(send).toBeTruthy();
  await act(async () => {
    send?.click();
  });

  let turn: Element | undefined;
  const chat = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  for (let i = 0; i < 80; i += 1) {
    await settle();
    turn = Array.from(chat.querySelectorAll('[data-message-id]')).find((node) =>
      node.textContent?.includes('请核验这份对账单')
    );
    if (turn) break;
  }
  expect(turn).toBeTruthy();
  expect(turn?.textContent).toContain('对账单.csv');
  expect(turn?.textContent).toContain('30 B');
  await settle(30);
  const saved = window.localStorage.getItem('flowpulse_demo_state') || '';
  expect(saved).toContain('对账单.csv');
  expect(saved).not.toContain('data:text/csv');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});

it('accepts an evidence-sized PDF and keeps it in the sent turn', async () => {
  const { container, root } = await mountWorkspace();
  const composer = composerOf(container);
  const input = container.querySelector('input[type="file"][accept*=".xls"]') as HTMLInputElement;
  const file = new File([new Uint8Array(6 * 1024 * 1024)], '证据材料.pdf', {
    type: 'application/pdf',
  });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 40 && !composer.textContent?.includes('证据材料.pdf'); i += 1) await settle();
  expect(composer.textContent).toContain('证据材料.pdf');

  const send = Array.from(composer.querySelectorAll('button')).find(
    (button) => (button.textContent || '').trim() === '发送'
  ) as HTMLButtonElement | undefined;
  expect(send).toBeTruthy();
  await act(async () => {
    send?.click();
  });

  let turn: Element | undefined;
  const chat = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  for (let i = 0; i < 100; i += 1) {
    await settle();
    turn = Array.from(chat.querySelectorAll('[data-message-id]')).find((node) =>
      node.textContent?.includes('证据材料.pdf')
    );
    if (turn) break;
  }
  expect(turn).toBeTruthy();
  expect(turn?.textContent).toContain('证据材料.pdf');
  expect(turn?.textContent).toContain('6.0 MB');
  const summaryBar = container.querySelector('[aria-label="对话文件汇总"]');
  expect(summaryBar?.textContent).toContain('1');
  const vaultBtn = summaryBar?.querySelector('[data-testid="file-vault-toggle"]') as HTMLButtonElement | null;
  expect(vaultBtn).not.toBeNull();
  await act(async () => {
    vaultBtn?.click();
  });
  const vaultDialog = container.querySelector('[aria-label="会话文件列表"]');
  expect(vaultDialog).not.toBeNull();
  expect(vaultDialog?.textContent).toContain('证据材料.pdf');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});

it('shows an attachment-only turn once without echoing the file name in the text', async () => {
  const { container, root } = await mountWorkspace();
  const composer = composerOf(container);
  const input = container.querySelector('input[type="file"][accept*=".csv"]') as HTMLInputElement;
  const file = new File(['客户,金额\n丙公司,66000'], '回款明细.csv', { type: 'text/csv' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 40 && !composer.textContent?.includes('回款明细.csv'); i += 1) await settle();

  const send = Array.from(composer.querySelectorAll('button')).find(
    (button) => (button.textContent || '').trim() === '发送'
  ) as HTMLButtonElement | undefined;
  expect(send).toBeTruthy();
  await act(async () => {
    send?.click();
  });

  let userTurn: Element | undefined;
  const chat = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  for (let i = 0; i < 100; i += 1) {
    await settle();
    userTurn = Array.from(chat.querySelectorAll('[data-message-id]')).find(
      (node) =>
        node.textContent?.includes('请核验这 1 份材料') &&
        node.textContent?.includes('回款明细.csv')
    );
    if (userTurn) break;
  }
  expect(userTurn).toBeTruthy();
  // 文件名只由附件 chip 展示一次，正文不再拼“已上传 1 个附件（xxx）”。
  expect(userTurn?.textContent?.match(/回款明细\.csv/g)?.length).toBe(1);
  expect(userTurn?.textContent).not.toContain('已上传');
  expect(chat.textContent).not.toContain('已收到附件：');
  expect(chat.textContent).not.toContain('请帮我核验分析');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});

it('keeps a pending attachment when a quick prompt sends the message', async () => {
  const { container, root } = await mountWorkspace();
  const composer = composerOf(container);
  const input = container.querySelector('input[type="file"][accept*=".csv"]') as HTMLInputElement;
  const file = new File(['客户,金额\n乙公司,88000'], '证据清单.csv', { type: 'text/csv' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 40 && !composer.textContent?.includes('证据清单.csv'); i += 1) await settle();

  const quick = Array.from(composer.querySelectorAll('button')).find((button) => {
    const text = (button.textContent || '').trim();
    return (
      text.length > 0 &&
      text.length < 40 &&
      text !== '发送' &&
      text !== '图片' &&
      text !== '文件' &&
      text !== '解析中...' &&
      !text.includes('.csv')
    );
  }) as HTMLButtonElement | undefined;
  expect(quick).toBeTruthy();
  const promptText = (quick?.textContent || '').trim();
  await act(async () => {
    quick?.click();
  });

  let turn: Element | undefined;
  const chat = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  for (let i = 0; i < 80; i += 1) {
    await settle();
    turn = Array.from(chat.querySelectorAll('[data-message-id]')).find((node) =>
      node.textContent?.includes(promptText)
    );
    if (turn) break;
  }
  expect(turn).toBeTruthy();
  expect(turn?.textContent).toContain('证据清单.csv');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});

it('tucks image/file triggers under + menu, renders attachments inside the form, and supports expanding', async () => {
  const { container, root } = await mountWorkspace();
  const composer = composerOf(container);
  const form = composer.querySelector('form') as HTMLFormElement;
  expect(form).toBeTruthy();

  const surface = composer.querySelector('[data-testid="composer-surface"]') as HTMLElement;
  const gooey = composer.querySelector('[data-testid="composer-attach-gooey"]') as HTMLElement;
  const plusBtn = composer.querySelector('[data-testid="composer-attach-trigger"]') as HTMLButtonElement;
  const imgBtn = composer.querySelector('[data-testid="composer-upload-image"]') as HTMLButtonElement;
  const fileBtn = composer.querySelector('[data-testid="composer-upload-file"]') as HTMLButtonElement;

  expect(surface).toBeTruthy();
  expect(surface.className).toContain('overflow-hidden');
  expect(gooey).toBeTruthy();
  expect(surface.contains(gooey)).toBe(true);
  expect(plusBtn).toBeTruthy();
  expect(gooey.getAttribute('data-open')).toBe('false');
  expect(imgBtn.getAttribute('aria-hidden')).toBe('true');
  expect(imgBtn.tabIndex).toBe(-1);
  expect(fileBtn.getAttribute('aria-hidden')).toBe('true');
  expect(fileBtn.tabIndex).toBe(-1);

  await act(async () => {
    plusBtn.click();
  });
  expect(gooey.getAttribute('data-open')).toBe('true');
  expect(form.contains(gooey)).toBe(true);
  expect(imgBtn.getAttribute('aria-hidden')).toBe('false');
  expect(imgBtn.getAttribute('data-position')).toBe('top');
  expect((imgBtn.textContent || '').trim()).toBe('');
  expect(fileBtn.getAttribute('aria-hidden')).toBe('false');
  expect(fileBtn.getAttribute('data-position')).toBe('top-right');
  expect((fileBtn.textContent || '').trim()).toBe('');

  // Close menu and upload a file: attachment renders inside the composer form itself
  await act(async () => {
    plusBtn.click();
  });
  expect(gooey.getAttribute('data-open')).toBe('false');
  expect(imgBtn.getAttribute('aria-hidden')).toBe('true');
  const input = container.querySelector('input[type="file"][accept*=".csv"]') as HTMLInputElement;
  const file = new File(['客户,金额\n丁公司,50000'], '回执.csv', { type: 'text/csv' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 40 && !form.textContent?.includes('回执.csv'); i += 1) await settle();
  const attachmentsStrip = form.querySelector('[data-testid="composer-attachments"]');
  expect(attachmentsStrip).not.toBeNull();
  expect(attachmentsStrip?.textContent).toContain('回执.csv');

  // Expand / collapse composer mode
  const expandBtn = form.querySelector('[data-testid="composer-expand-toggle"]') as HTMLButtonElement;
  expect(expandBtn.getAttribute('aria-pressed')).toBe('false');
  await act(async () => {
    expandBtn.click();
  });
  expect(expandBtn.getAttribute('aria-pressed')).toBe('true');
  expect(form.querySelector('textarea, [data-testid="composer-rich-editor"]')).toBeTruthy();

  await act(async () => {
    expandBtn.click();
  });
  expect(expandBtn.getAttribute('aria-pressed')).toBe('false');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});