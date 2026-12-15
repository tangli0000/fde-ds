// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';

it('renders a context-generated spreadsheet for an Excel attachment', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <AttachmentPreviewModal
          attachment={{
            name: '宁波远洋对账单.xlsx',
            kind: 'file',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            sizeLabel: '24 KB',
            origin: 'attachment',
          }}
          workflowContext={{
            workflowCode: 'WF-2026-018',
            workflowTitle: '宁波远洋应收账款诉讼',
            currentStepTitle: '诉前证据整理',
            metrics: [{ label: '标的金额', value: '¥1,280,000' }],
          }}
          onClose={() => {}}
        />
      );
    });
    const text = document.body.textContent ?? '';
    expect(text).toContain('宁波远洋对账单.xlsx');
    expect(text).toContain('客户 / 对象');
    expect(text).toContain('原件上传后以原件为准');
    expect(text).toContain('¥1,280,000');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});

it('marks a mentioned-only document as a placeholder preview', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <AttachmentPreviewModal
          attachment={{
            name: '催告函.pdf',
            kind: 'file',
            mimeType: 'application/pdf',
            sizeLabel: '对话提及',
            origin: 'mention',
          }}
          onClose={() => {}}
        />
      );
    });
    const text = document.body.textContent ?? '';
    expect(text).toContain('正文提及');
    expect(text).toContain('尚未上传');
    expect(text).toContain('文档信息');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});

it('portals a top-peeking sheet without dark backdrop and supports streamlined switching', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const attachments = [
    {
      name: 'expected-p2-01.png',
      kind: 'image' as const,
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      sizeLabel: '245 KB',
      origin: 'attachment' as const,
    },
    {
      name: 'expected-p3a-01.png',
      kind: 'image' as const,
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      sizeLabel: '180 KB',
      origin: 'attachment' as const,
    },
  ];
  try {
    await act(async () => {
      root.render(
        <AttachmentPreviewModal
          attachment={attachments[0]}
          allAttachments={attachments}
          onClose={() => {}}
        />
      );
    });

    const sheet = document.body.querySelector('[data-testid="attachment-preview-sheet"]');
    expect(sheet).not.toBeNull();
    expect(sheet?.parentElement).toBe(document.body);
    expect(sheet?.className).toContain('bg-transparent');
    expect(sheet?.className).toContain('pt-8');
    expect(sheet?.className).not.toContain('bg-black/');

    const sidebar = document.body.querySelector('[data-testid="attachment-preview-sidebar"]');
    expect(sidebar).not.toBeNull();
    expect(sidebar?.textContent).toContain('全部文件');
    expect(sidebar?.textContent).not.toContain('归入辅助参考附件');
    expect(sidebar?.textContent).not.toContain('AI 类型分组');

    const counter = document.body.querySelector('[data-testid="attachment-preview-counter"]');
    expect(counter?.textContent?.trim()).toBe('1/2');
    expect(document.body.querySelector('[data-testid="attachment-preview-prev"]')).toBeNull();

    const nextBtn = document.body.querySelector(
      '[data-testid="attachment-preview-next"]'
    ) as HTMLButtonElement | null;
    expect(nextBtn).not.toBeNull();

    await act(async () => {
      nextBtn?.click();
    });

    expect(counter?.textContent?.trim()).toBe('2/2');
    const activeItem = sidebar?.querySelector('button[aria-current="true"]');
    expect(activeItem?.textContent).toContain('expected-p3a-01.png');
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});