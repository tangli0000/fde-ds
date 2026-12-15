// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AttachmentTypeIcon, ConversationFileSummary } from '../components/AttachmentBits';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';
import { ChatComposer } from '../components/ChatComposer';
import { FileTypeIcon, resolveFileIconKind } from '../components/FileTypeIcon';

if (!('ResizeObserver' in window)) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });
}

it('maps extensions and MIME types across the 21 icon categories', () => {
  expect(resolveFileIconKind('对账单.xlsx')).toBe('excel');
  expect(resolveFileIconKind('催告函.pdf')).toBe('pdf');
  expect(resolveFileIconKind('起诉状.docx')).toBe('word');
  expect(resolveFileIconKind('文书.wps')).toBe('wps');
  expect(resolveFileIconKind('汇报.pptx')).toBe('ppt');
  expect(resolveFileIconKind('证据照片.png')).toBe('image');
  expect(resolveFileIconKind('动图.gif')).toBe('gif');
  expect(resolveFileIconKind('明细.csv')).toBe('data');
  expect(resolveFileIconKind('结构.json')).toBe('database');
  expect(resolveFileIconKind('打包材料.zip')).toBe('archive');
  expect(resolveFileIconKind('庭审录像.mp4')).toBe('video');
  expect(resolveFileIconKind('录音笔.mp3')).toBe('music');
  expect(resolveFileIconKind('笔录.txt')).toBe('txt');
  expect(resolveFileIconKind('脚本.ts')).toBe('code');
  expect(resolveFileIconKind('环境.yaml')).toBe('config');
  expect(resolveFileIconKind('通知.eml')).toBe('email');
  expect(resolveFileIconKind('安装器.exe')).toBe('exe');
  expect(resolveFileIconKind('现场模型.glb')).toBe('3d');
  expect(resolveFileIconKind('入口.url')).toBe('link');
  expect(resolveFileIconKind('未知文件.abc')).toBe('unknown');
});

it('renders multi-color SVG paths for FileTypeIcon and AttachmentTypeIcon', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <div>
        <FileTypeIcon kind="folder" />
        <AttachmentTypeIcon name="账单.xlsx" />
        <AttachmentTypeIcon name="合同.pdf" tone="inverse" />
      </div>
    );
  });

  const folderSvg = container.querySelector('svg[data-file-icon="folder"]');
  const excelSvg = container.querySelector('svg[data-file-icon="excel"]');
  const pdfSvg = container.querySelector('svg[data-file-icon="pdf"]');

  expect(folderSvg).not.toBeNull();
  expect(excelSvg).not.toBeNull();
  expect(pdfSvg).not.toBeNull();
  expect(excelSvg?.querySelectorAll('path[fill]').length).toBeGreaterThanOrEqual(3);
  expect(pdfSvg?.querySelectorAll('path[fill]').length).toBeGreaterThanOrEqual(3);
});

it('uses linear icons without text in ChatComposer gooey menu and colorful icons in ConversationFileSummary', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <div>
        <ConversationFileSummary
          files={[
            {
              name: '违约清单.xlsx',
              kind: 'file',
              sizeLabel: '12 KB',
              origin: 'attachment',
            },
          ]}
          onPreview={() => {}}
        />
        <ChatComposer
          input=""
          onInputChange={() => {}}
          ariaLabel="消息输入"
          placeholder="输入指令"
          quickPrompts={[]}
          pendingAttachments={[]}
          uploadNotice={null}
          expanded={false}
          onToggleExpanded={() => {}}
          onDismissNotice={() => {}}
          onPickImages={() => {}}
          onPickFiles={() => {}}
          onRemoveAttachment={() => {}}
          onPreviewAttachment={() => {}}
          onPaste={() => {}}
          onSubmit={() => {}}
          onQuickPrompt={() => {}}
        />
      </div>
    );
  });

  expect(container.querySelector('svg[data-file-icon="folder"]')).not.toBeNull();
  expect(container.querySelector('svg[data-file-icon="excel"]')).not.toBeNull();

  const trigger = container.querySelector('[data-testid="composer-attach-trigger"]') as HTMLButtonElement;
  await act(async () => {
    trigger.click();
  });

  const gooey = container.querySelector('[data-testid="composer-attach-gooey"]');
  expect(gooey?.getAttribute('data-open')).toBe('true');

  const imgBtn = container.querySelector('[data-testid="composer-upload-image"]') as HTMLButtonElement;
  const fileBtn = container.querySelector('[data-testid="composer-upload-file"]') as HTMLButtonElement;
  expect(imgBtn.getAttribute('data-position')).toBe('top');
  expect(fileBtn.getAttribute('data-position')).toBe('top-right');
  expect((imgBtn.textContent || '').trim()).toBe('');
  expect((fileBtn.textContent || '').trim()).toBe('');
  expect(imgBtn.querySelector('svg')).not.toBeNull();
  expect(fileBtn.querySelector('svg')).not.toBeNull();
});

it('renders colorful file icons inside AttachmentPreviewModal header and PDF viewer bar', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <AttachmentPreviewModal
          attachment={{
            name: '起诉状正本.pdf',
            kind: 'file',
            mimeType: 'application/pdf',
            dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
            sizeLabel: '128 KB',
            origin: 'attachment',
          }}
          onClose={() => {}}
        />
      );
    });

    const pdfIcons = document.body.querySelectorAll('svg[data-file-icon="pdf"]');
    expect(pdfIcons.length).toBeGreaterThanOrEqual(2);
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});
