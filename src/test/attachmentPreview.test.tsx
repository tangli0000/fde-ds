// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';

it('renders a context-generated spreadsheet for an Excel attachment', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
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
  const text = container.textContent ?? '';
  expect(text).toContain('宁波远洋对账单.xlsx');
  expect(text).toContain('客户 / 对象');
  expect(text).toContain('原件上传后以原件为准');
  expect(text).toContain('¥1,280,000');
});

it('marks a mentioned-only document as a placeholder preview', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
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
  const text = container.textContent ?? '';
  expect(text).toContain('正文提及');
  expect(text).toContain('尚未上传');
  expect(text).toContain('文档信息');
});