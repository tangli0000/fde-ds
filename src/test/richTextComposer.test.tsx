// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../App';

if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb: FrameRequestCallback) => window.setTimeout(() => cb(Date.now()), 16);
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

it('provides live WYSIWYG styling and active toolbar states when expanded, and sends formatted content', async () => {
  const { container, root } = await mountWorkspace();
  const expandBtn = container.querySelector('[data-testid="composer-expand-toggle"]') as HTMLButtonElement;
  expect(expandBtn).toBeTruthy();

  // Toolbar is hidden in compact mode
  expect(container.querySelector('[data-testid="composer-format-toolbar"]')).toBeNull();

  // Type initial text in compact textarea before expanding
  const compactTextarea = container.querySelector('textarea') as HTMLTextAreaElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value'
    )?.set;
    setter?.call(compactTextarea, '请核对关键条款');
    compactTextarea.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Expand long-text WYSIWYG composer
  await act(async () => {
    expandBtn.click();
  });

  const toolbar = container.querySelector('[data-testid="composer-format-toolbar"]');
  expect(toolbar).not.toBeNull();
  const form = toolbar?.closest('form') as HTMLFormElement;
  const editor = form.querySelector('[data-testid="composer-rich-editor"]') as HTMLDivElement;
  expect(editor).toBeTruthy();
  expect(editor.textContent).toContain('请核对关键条款');

  // All 10 formatting tools exist
  for (const id of [
    'format-bold',
    'format-strike',
    'format-italic',
    'format-underline',
    'format-code',
    'format-ol',
    'format-ul',
    'format-quote',
    'format-codeblock',
    'format-link',
  ]) {
    expect(toolbar?.querySelector(`[data-testid="${id}"]`)).not.toBeNull();
  }

  // Select "关键条款" inside editor and apply Bold -> button shows aria-pressed="true" and <strong> renders in DOM
  const textNode = editor.querySelector('div')?.firstChild as Text;
  const boldBtn = form.querySelector('[data-testid="format-bold"]') as HTMLButtonElement;
  const underlineBtn = form.querySelector('[data-testid="format-underline"]') as HTMLButtonElement;
  const italicBtn = form.querySelector('[data-testid="format-italic"]') as HTMLButtonElement;

  expect(boldBtn.getAttribute('aria-pressed')).toBe('false');
  await act(async () => {
    const sel = window.getSelection()!;
    const range = document.createRange();
    range.setStart(textNode, 3);
    range.setEnd(textNode, 7);
    sel.removeAllRanges();
    sel.addRange(range);
    boldBtn.click();
  });

  expect(boldBtn.getAttribute('aria-pressed')).toBe('true');
  expect(editor.querySelector('strong')?.textContent).toBe('关键条款');

  // Apply Underline + Italic on the same selection -> all 3 show active state and real DOM tags
  await act(async () => {
    underlineBtn.click();
    italicBtn.click();
  });
  expect(underlineBtn.getAttribute('aria-pressed')).toBe('true');
  expect(italicBtn.getAttribute('aria-pressed')).toBe('true');
  expect(editor.querySelector('u')).not.toBeNull();
  expect(editor.querySelector('em')).not.toBeNull();

  // Toggle Underline off -> aria-pressed returns to false and <u> is removed
  await act(async () => {
    underlineBtn.click();
  });
  expect(underlineBtn.getAttribute('aria-pressed')).toBe('false');
  expect(editor.querySelector('u')).toBeNull();

  // Open link popover and insert an <a> link directly into WYSIWYG DOM
  await act(async () => {
    const sel = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    (form.querySelector('[data-testid="format-link"]') as HTMLButtonElement).click();
  });

  const popover = form.querySelector('[data-testid="composer-link-popover"]');
  expect(popover).not.toBeNull();
  const linkTextInput = popover?.querySelector('#composer-link-text') as HTMLInputElement;
  const linkUrlInput = popover?.querySelector('#composer-link-url') as HTMLInputElement;
  await act(async () => {
    const inputSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    inputSetter?.call(linkTextInput, '裁判文书');
    linkTextInput.dispatchEvent(new Event('input', { bubbles: true }));
    inputSetter?.call(linkUrlInput, 'https://example.com/doc');
    linkUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    (popover?.querySelector('[data-testid="composer-link-confirm"]') as HTMLButtonElement).click();
  });
  expect(editor.querySelector('a')?.textContent).toBe('裁判文书');
  expect(editor.querySelector('a')?.getAttribute('href')).toBe('https://example.com/doc');

  // Send formatted message and verify chat feed renders bold/italic/link
  const sendBtn = Array.from(form.querySelectorAll('button')).find(
    (b) => (b.textContent || '').trim() === '发送'
  ) as HTMLButtonElement;
  await act(async () => {
    sendBtn.click();
  });

  const chat = container.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  let sentTurn: Element | undefined;
  for (let i = 0; i < 60; i += 1) {
    await settle();
    sentTurn = Array.from(chat.querySelectorAll('[data-message-id]')).find((node) =>
      node.textContent?.includes('关键条款')
    );
    if (sentTurn) break;
  }
  expect(sentTurn).toBeTruthy();
  expect(sentTurn?.querySelector('strong')?.textContent).toBe('关键条款');
  expect(sentTurn?.querySelector('em')?.textContent).toBe('关键条款');
  expect(sentTurn?.querySelector('a')?.getAttribute('href')).toBe('https://example.com/doc');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});

it('starts compact composer at 2-line height, auto-grows up to max height, and uses OverlayScrollArea in both modes', async () => {
  const { container, root } = await mountWorkspace();

  const surface = container.querySelector('[data-testid="composer-surface"]') as HTMLElement;
  const compactViewport = container.querySelector(
    '[data-testid="composer-compact-scroll-viewport"]'
  ) as HTMLElement;
  const textarea = compactViewport.querySelector('textarea') as HTMLTextAreaElement;

  expect(surface.className).not.toContain('min-h-[128px]');
  expect(textarea.getAttribute('rows')).toBe('2');
  expect(textarea.style.minHeight).toBe('58px');
  expect(textarea.style.height).toBe('58px');
  expect(compactViewport.className).toContain('max-h-[168px]');
  expect(compactViewport.className).toContain('[scrollbar-width:none]');
  expect(compactViewport.className).toContain('[&::-webkit-scrollbar]:hidden');

  // Simulate multi-line input overflowing max-h-[168px]
  Object.defineProperty(textarea, 'scrollHeight', { configurable: true, value: 260 });
  Object.defineProperty(compactViewport, 'clientHeight', { configurable: true, value: 168 });
  Object.defineProperty(compactViewport, 'scrollHeight', { configurable: true, value: 260 });
  Object.defineProperty(compactViewport, 'scrollTop', { configurable: true, writable: true, value: 0 });

  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value'
    )?.set;
    setter?.call(textarea, '第1行\n第2行\n第3行\n第4行\n第5行\n第6行\n第7行\n第8行\n第9行\n第10行');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });

  expect(textarea.style.height).toBe('260px');

  await act(async () => {
    compactViewport.dispatchEvent(new Event('scroll'));
  });

  const compactOverlay = compactViewport.parentElement as HTMLElement;
  expect(compactOverlay.querySelector('[data-slot="overlay-scrollbar-thumb"]')).not.toBeNull();

  // Expand icon preserves full-pane rich editor interaction and also uses OverlayScrollArea
  const expandBtn = container.querySelector('[data-testid="composer-expand-toggle"]') as HTMLButtonElement;
  await act(async () => {
    expandBtn.click();
  });

  const expandedViewport = container.querySelector(
    '[data-testid="composer-expanded-scroll-viewport"]'
  ) as HTMLElement;
  expect(expandedViewport).not.toBeNull();
  expect(expandedViewport.className).toContain('[scrollbar-width:none]');
  expect(expandedViewport.className).toContain('[&::-webkit-scrollbar]:hidden');

  await act(async () => {
    root.unmount();
  });
  await settle(60);
  container.remove();
});

