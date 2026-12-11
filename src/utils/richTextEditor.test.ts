import { describe, expect, it } from 'vitest';
import {
  applyCodeBlock,
  applyIndent,
  applyInlineFormat,
  applyLinePrefix,
  applyLink,
  handleSmartEnter,
  isSafeHttpOrMailLink,
  normalizeLinkUrl,
} from './richTextEditor';

describe('richTextEditor helpers', () => {
  it('wraps and unwraps inline formatting without breaking bold vs italic', () => {
    const bold = applyInlineFormat('请核对重点金额', 3, 5, 'bold');
    expect(bold.value).toBe('请核对**重点**金额');
    expect(bold.selectionStart).toBe(5);
    expect(bold.selectionEnd).toBe(7);

    const unwrapped = applyInlineFormat(bold.value, bold.selectionStart, bold.selectionEnd, 'bold');
    expect(unwrapped.value).toBe('请核对重点金额');

    // Italic inside **bold** must not unwrap **
    const boldAndItalic = applyInlineFormat(bold.value, bold.selectionStart, bold.selectionEnd, 'italic');
    expect(boldAndItalic.value).toBe('请核对***重点***金额');

    const strike = applyInlineFormat('旧条款', 0, 3, 'strike');
    expect(strike.value).toBe('~~旧条款~~');

    const underline = applyInlineFormat('签字确认', 0, 4, 'underline');
    expect(underline.value).toBe('<u>签字确认</u>');

    const code = applyInlineFormat('CASE-01', 0, 7, 'code');
    expect(code.value).toBe('`CASE-01`');
  });

  it('inserts placeholder text when nothing is selected', () => {
    const res = applyInlineFormat('', 0, 0, 'bold');
    expect(res.value).toBe('**加粗文本**');
    expect(res.selectionStart).toBe(2);
    expect(res.selectionEnd).toBe(6);
  });

  it('toggles ordered list, unordered list, and blockquote across multiple lines', () => {
    const text = '第一条\n第二条';
    const ol = applyLinePrefix(text, 0, text.length, 'ol');
    expect(ol.value).toBe('1. 第一条\n2. 第二条');

    const ul = applyLinePrefix(ol.value, 0, ol.value.length, 'ul');
    expect(ul.value).toBe('- 第一条\n- 第二条');

    const ulOff = applyLinePrefix(ul.value, 0, ul.value.length, 'ul');
    expect(ulOff.value).toBe('第一条\n第二条');

    const quote = applyLinePrefix(text, 0, text.length, 'quote');
    expect(quote.value).toBe('> 第一条\n> 第二条');

    const quoteOff = applyLinePrefix(quote.value, 0, quote.value.length, 'quote');
    expect(quoteOff.value).toBe('第一条\n第二条');
  });

  it('wraps and unwraps fenced code blocks', () => {
    const res = applyCodeBlock('const amount = 100;', 0, 19);
    expect(res.value).toBe('```\nconst amount = 100;\n```');
    const unwrapped = applyCodeBlock(res.value, 0, res.value.length);
    expect(unwrapped.value).toBe('const amount = 100;');
  });

  it('inserts normalized markdown links and blocks unsafe protocols', () => {
    expect(normalizeLinkUrl('example.com/doc')).toBe('https://example.com/doc');
    expect(isSafeHttpOrMailLink('https://example.com')).toBe(true);
    expect(isSafeHttpOrMailLink('javascript:alert(1)')).toBe(false);

    const linked = applyLink('查看合同', 2, 4, '合同附件', 'example.com/a.pdf');
    expect(linked.value).toBe('查看[合同附件](https://example.com/a.pdf)');
  });

  it('continues lists and quotes on smart Enter and exits on empty item', () => {
    const olNext = handleSmartEnter('1. 第一项', 6, 6);
    expect(olNext?.value).toBe('1. 第一项\n2. ');

    const olExit = handleSmartEnter('1. 第一项\n2. ', 10, 10);
    expect(olExit?.value).toBe('1. 第一项\n');

    const ulNext = handleSmartEnter('- 待办事项', 6, 6);
    expect(ulNext?.value).toBe('- 待办事项\n- ');

    const quoteNext = handleSmartEnter('> 引用内容', 6, 6);
    expect(quoteNext?.value).toBe('> 引用内容\n> ');
  });

  it('indents and outdents lines with Tab / Shift+Tab', () => {
    const indented = applyIndent('- 一\n- 二', 0, 7, false);
    expect(indented.value).toBe('  - 一\n  - 二');

    const outdented = applyIndent(indented.value, 0, indented.value.length, true);
    expect(outdented.value).toBe('- 一\n- 二');
  });
});
