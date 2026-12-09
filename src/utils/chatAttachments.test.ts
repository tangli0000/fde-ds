import { describe, expect, it } from 'vitest';
import {
  buildAttachmentTable,
  buildStructuredPreview,
  extractMentionedAttachments,
  getAttachmentFormat,
  parseDelimitedText,
} from './chatAttachments';

describe('chat attachment formats and mentions', () => {
  it('recognises document formats from names and mime types', () => {
    expect(getAttachmentFormat('民事起诉状.pdf')).toBe('pdf');
    expect(getAttachmentFormat('代理合同.docx')).toBe('word');
    expect(getAttachmentFormat('对账单.xlsx')).toBe('excel');
    expect(getAttachmentFormat('回款明细.csv')).toBe('csv');
    expect(getAttachmentFormat('现场照片.JPG')).toBe('image');
    expect(getAttachmentFormat('unknown')).toBe('other');
    expect(getAttachmentFormat('blob', 'application/pdf')).toBe('pdf');
  });

  it('extracts mentioned files from prose, stripping prefixes and punctuation', () => {
    const text = '请查收《宁波远洋对账单.xlsx》，并将“催告函.pdf”归档；已上传证据目录.docx 供参考。';
    const mentions = extractMentionedAttachments(text);
    expect(mentions.map((m) => m.name)).toEqual([
      '宁波远洋对账单.xlsx',
      '催告函.pdf',
      '证据目录.docx',
    ]);
    expect(mentions.map((m) => m.format)).toEqual(['excel', 'pdf', 'word']);
    expect(text.slice(mentions[1].start, mentions[1].end)).toBe('催告函.pdf');
  });

  it('does not include the attachment-count prefix in a mentioned file name', () => {
    const text = '已上传 1 个附件（SeqAnt_证据材料.pdf），请帮我核验分析。';
    const mentions = extractMentionedAttachments(text);
    expect(mentions.map((m) => m.name)).toEqual(['SeqAnt_证据材料.pdf']);
    expect(text.slice(mentions[0].start, mentions[0].end)).toBe('SeqAnt_证据材料.pdf');
  });

  it('keeps every occurrence so inline chips can render each mention', () => {
    const mentions = extractMentionedAttachments('合同.pdf 已发，合同.pdf 请回签');
    expect(mentions).toHaveLength(2);
    expect(mentions[0].start).toBeLessThan(mentions[1].start);
  });

  it('parses delimited text into a table', () => {
    const table = parseDelimitedText('客户,金额\n宁波远洋,120000\n华东精密,88000');
    expect(table?.columns).toEqual(['客户', '金额']);
    expect(table?.rows).toEqual([
      ['宁波远洋', '120000'],
      ['华东精密', '88000'],
    ]);
    expect(parseDelimitedText('')).toBeNull();
  });

  it('builds a real table for csv attachments with text content', () => {
    const table = buildAttachmentTable({
      name: '回款明细.csv',
      kind: 'file',
      mimeType: 'text/csv',
      sizeLabel: '1 KB',
      textSnippet: '客户,金额\n宁波远洋,120000',
    });
    expect(table?.columns).toEqual(['客户', '金额']);
    expect(table?.rows[0]).toEqual(['宁波远洋', '120000']);
  });

  it('decodes a text dataUrl when no snippet was extracted', () => {
    const csv = '客户,金额\n宁波远洋,120000';
    const table = buildAttachmentTable({
      name: '回款明细.csv',
      kind: 'file',
      mimeType: 'text/csv',
      sizeLabel: '1 KB',
      dataUrl: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv),
    });
    expect(table?.columns).toEqual(['客户', '金额']);
    expect(table?.rows[0]).toEqual(['宁波远洋', '120000']);
  });

  it('generates a receivable spreadsheet from workflow context', () => {
    const preview = buildStructuredPreview(
      {
        name: '宁波远洋对账单.xlsx',
        kind: 'file',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeLabel: '24 KB',
        origin: 'attachment',
      },
      {
        workflowCode: 'WF-2026-018',
        workflowTitle: '宁波远洋应收账款诉讼',
        instanceSummary: '逾期 412 天，标的 128 万',
        priority: '紧急',
        slaText: '剩余 3 天',
        currentStepTitle: '诉前证据整理',
        metrics: [{ label: '标的金额', value: '¥1,280,000' }],
      }
    );
    expect(preview.kind).toBe('spreadsheet');
    expect(preview.table?.columns).toEqual(['序号', '客户 / 对象', '合同编号', '应收金额', '账龄', '状态']);
    expect(preview.table?.rows[0][2]).toBe('WF-2026-018');
    expect(preview.table?.rows[0][3]).toBe('¥1,280,000');
    expect(preview.caption).toContain('原件上传后以原件为准');
  });

  it('marks mentioned-only files as placeholder previews', () => {
    const preview = buildStructuredPreview({
      name: '催告函.pdf',
      kind: 'file',
      mimeType: 'application/pdf',
      sizeLabel: '对话提及',
      origin: 'mention',
    });
    expect(preview.kind).toBe('document');
    expect(preview.caption).toContain('尚未上传');
    expect(preview.sections.map((s) => s.heading)).toContain('文档信息');
  });
});