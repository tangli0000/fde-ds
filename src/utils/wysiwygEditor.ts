import { isSafeHttpOrMailLink, normalizeLinkUrl } from './richTextEditor';

export type WysiwygInlineFormat = 'bold' | 'strike' | 'italic' | 'underline' | 'code';
export type WysiwygBlockFormat = 'ol' | 'ul' | 'quote' | 'codeblock';

export interface ActiveFormatState {
  bold: boolean;
  strike: boolean;
  italic: boolean;
  underline: boolean;
  code: boolean;
  ol: boolean;
  ul: boolean;
  quote: boolean;
  codeblock: boolean;
  link: boolean;
}

export const EMPTY_ACTIVE_FORMATS: ActiveFormatState = {
  bold: false,
  strike: false,
  italic: false,
  underline: false,
  code: false,
  ol: false,
  ul: false,
  quote: false,
  codeblock: false,
  link: false,
};

const INLINE_CANONICAL_TAG: Record<WysiwygInlineFormat, string> = {
  bold: 'STRONG',
  strike: 'S',
  italic: 'EM',
  underline: 'U',
  code: 'CODE',
};

const BLOCK_TAGS = new Set(['DIV', 'P', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'LI']);

function matchesInlineFormat(el: HTMLElement, format: WysiwygInlineFormat): boolean {
  const tag = el.tagName;
  switch (format) {
    case 'bold': {
      if (tag === 'STRONG' || tag === 'B') return true;
      const fw = el.style?.fontWeight;
      return fw === 'bold' || fw === 'bolder' || (Number(fw) >= 600);
    }
    case 'strike': {
      if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') return true;
      return Boolean(el.style?.textDecorationLine?.includes('line-through') || el.style?.textDecoration?.includes('line-through'));
    }
    case 'italic': {
      if (tag === 'EM' || tag === 'I') return true;
      return el.style?.fontStyle === 'italic';
    }
    case 'underline': {
      if (tag === 'U') return true;
      return Boolean(el.style?.textDecorationLine?.includes('underline') || el.style?.textDecoration?.includes('underline'));
    }
    case 'code': {
      return tag === 'CODE' && el.parentElement?.tagName !== 'PRE';
    }
  }
}

function findMatchingAncestor(
  node: Node | null,
  root: HTMLElement,
  predicate: (el: HTMLElement) => boolean
): HTMLElement | null {
  let curr: Node | null = node;
  while (curr && curr !== root) {
    if (curr.nodeType === Node.ELEMENT_NODE) {
      const el = curr as HTMLElement;
      if (predicate(el)) return el;
    }
    curr = curr.parentNode;
  }
  return null;
}

function getRangeInsideRoot(root: HTMLElement): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  return range;
}

function setSelectionRange(range: Range) {
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}

export function getActiveFormats(root: HTMLElement | null): ActiveFormatState {
  if (!root) return EMPTY_ACTIVE_FORMATS;
  const range = getRangeInsideRoot(root);
  if (!range) return EMPTY_ACTIVE_FORMATS;

  const state: ActiveFormatState = { ...EMPTY_ACTIVE_FORMATS };
  let curr: Node | null = range.startContainer;

  while (curr && curr !== root) {
    if (curr.nodeType === Node.ELEMENT_NODE) {
      const el = curr as HTMLElement;
      if (range.collapsed) {
        if (matchesInlineFormat(el, 'bold')) state.bold = true;
        if (matchesInlineFormat(el, 'strike')) state.strike = true;
        if (matchesInlineFormat(el, 'italic')) state.italic = true;
        if (matchesInlineFormat(el, 'underline')) state.underline = true;
        if (matchesInlineFormat(el, 'code')) state.code = true;
        if (el.tagName === 'A') state.link = true;
      }
      if (el.tagName === 'OL') state.ol = true;
      if (el.tagName === 'UL') state.ul = true;
      if (el.tagName === 'BLOCKQUOTE') state.quote = true;
      if (el.tagName === 'PRE') state.codeblock = true;
    }
    curr = curr.parentNode;
  }

  if (!range.collapsed) {
    const textNodes = collectTextNodesInRange(root, range);
    if (textNodes.length > 0) {
      const formats: WysiwygInlineFormat[] = ['bold', 'strike', 'italic', 'underline', 'code'];
      for (const fmt of formats) {
        state[fmt] = textNodes.every((t) =>
          Boolean(findMatchingAncestor(t, root, (el) => matchesInlineFormat(el, fmt)))
        );
      }
      state.link = textNodes.every((t) =>
        Boolean(findMatchingAncestor(t, root, (el) => el.tagName === 'A'))
      );
    }
  }

  return state;
}

/** Ensures the caret/range stays usable even if editor was unfocused. */
function ensureRangeInRoot(root: HTMLElement): Range {
  const existing = getRangeInsideRoot(root);
  if (existing) return existing;

  root.focus();
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  setSelectionRange(range);
  return range;
}

/** Strips stray zero-width spaces when real text exists in the same text node. */
export function cleanupZeroWidthSpaces(root: HTMLElement) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const toClean: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const t = node as Text;
    if (t.data.includes('\u200B') && t.data.length > 1) {
      toClean.push(t);
    }
    node = walker.nextNode();
  }
  if (toClean.length === 0) return;

  const sel = window.getSelection();
  const activeRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;

  for (const t of toClean) {
    const isStart = activeRange?.startContainer === t;
    const isEnd = activeRange?.endContainer === t;
    const startOff = activeRange?.startOffset ?? 0;
    const endOff = activeRange?.endOffset ?? 0;

    let removedBeforeStart = 0;
    let removedBeforeEnd = 0;
    let cleaned = '';
    for (let i = 0; i < t.data.length; i += 1) {
      if (t.data[i] === '\u200B') {
        if (isStart && i < startOff) removedBeforeStart += 1;
        if (isEnd && i < endOff) removedBeforeEnd += 1;
      } else {
        cleaned += t.data[i];
      }
    }
    t.data = cleaned;
    if (activeRange && (isStart || isEnd)) {
      if (isStart) activeRange.setStart(t, Math.max(0, startOff - removedBeforeStart));
      if (isEnd) activeRange.setEnd(t, Math.max(0, endOff - removedBeforeEnd));
      setSelectionRange(activeRange);
    }
  }
}

function collectTextNodesInRange(root: HTMLElement, range: Range): Text[] {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let n = walker.nextNode();
  while (n) {
    const t = n as Text;
    if (t.data.replace(/\u200B/g, '').length > 0 && range.intersectsNode(t)) {
      nodes.push(t);
    }
    n = walker.nextNode();
  }
  return nodes;
}

function unwrapElement(el: HTMLElement) {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
}

function stripMatchingInlineTags(fragment: DocumentFragment, format: WysiwygInlineFormat) {
  const elements = Array.from(fragment.querySelectorAll('*')).reverse() as HTMLElement[];
  for (const el of elements) {
    if (matchesInlineFormat(el, format)) {
      unwrapElement(el);
    }
  }
}

function wrapFragmentWithInlineTag(
  fragment: DocumentFragment,
  tagName: string,
  doc: Document
): Node[] {
  const hasBlock = Array.from(fragment.childNodes).some(
    (n) => n.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((n as HTMLElement).tagName)
  );
  if (!hasBlock) {
    const wrapper = doc.createElement(tagName);
    wrapper.appendChild(fragment);
    return [wrapper];
  }

  // Wrap text/inline children inside each block element instead of wrapping blocks inside inline tags.
  const out: Node[] = [];
  for (const child of Array.from(fragment.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName)) {
      const blockEl = child as HTMLElement;
      const innerFrag = doc.createDocumentFragment();
      while (blockEl.firstChild) {
        innerFrag.appendChild(blockEl.firstChild);
      }
      const wrappedInner = wrapFragmentWithInlineTag(innerFrag, tagName, doc);
      for (const w of wrappedInner) blockEl.appendChild(w);
      out.push(blockEl);
    } else if (child.nodeType === Node.TEXT_NODE && !(child as Text).data) {
      continue;
    } else {
      const wrapper = doc.createElement(tagName);
      wrapper.appendChild(child);
      out.push(wrapper);
    }
  }
  return out;
}

export function toggleInlineFormat(root: HTMLElement, format: WysiwygInlineFormat) {
  const doc = root.ownerDocument;
  const range = ensureRangeInRoot(root);
  const canonicalTag = INLINE_CANONICAL_TAG[format];

  // Collapsed caret: toggle typing mode via inline wrapper or split/exit existing wrapper
  if (range.collapsed) {
    const existingMark = findMatchingAncestor(range.startContainer, root, (el) =>
      matchesInlineFormat(el, format)
    );
    if (existingMark) {
      const plain = (existingMark.textContent || '').replace(/\u200B/g, '');
      if (!plain) {
        // Empty placeholder wrapper: remove it and keep caret at its position
        const parent = existingMark.parentNode;
        if (parent) {
          const placeholder = doc.createTextNode('');
          parent.insertBefore(placeholder, existingMark);
          parent.removeChild(existingMark);
          const nextRange = doc.createRange();
          nextRange.setStart(placeholder, 0);
          nextRange.collapse(true);
          setSelectionRange(nextRange);
        }
        return;
      }

      // Move caret outside the existing mark (split if in the middle)
      const afterRange = doc.createRange();
      afterRange.setStart(range.startContainer, range.startOffset);
      afterRange.setEndAfter(existingMark.lastChild || existingMark);
      const afterFrag = afterRange.extractContents();
      const afterPlain = (afterFrag.textContent || '').replace(/\u200B/g, '');

      const exitText = doc.createTextNode('\u200B');
      const parent = existingMark.parentNode;
      if (parent) {
        parent.insertBefore(exitText, existingMark.nextSibling);
        if (afterPlain) {
          const clonedAfter = doc.createElement(existingMark.tagName);
          clonedAfter.appendChild(afterFrag);
          parent.insertBefore(clonedAfter, exitText.nextSibling);
        }
      }
      const nextRange = doc.createRange();
      nextRange.setStart(exitText, 1);
      nextRange.collapse(true);
      setSelectionRange(nextRange);
      return;
    }

    // Not inside mark: insert <strong>\u200B</strong> and put caret inside
    const mark = doc.createElement(canonicalTag);
    const zwsp = doc.createTextNode('\u200B');
    mark.appendChild(zwsp);
    range.insertNode(mark);
    const nextRange = doc.createRange();
    nextRange.setStart(zwsp, 1);
    nextRange.collapse(true);
    setSelectionRange(nextRange);
    return;
  }

  // Non-empty selection: check if every non-empty text node in range already has this format
  const textNodes = collectTextNodesInRange(root, range);
  const allFormatted =
    textNodes.length > 0 &&
    textNodes.every((t) =>
      Boolean(findMatchingAncestor(t, root, (el) => matchesInlineFormat(el, format)))
    );

  if (allFormatted) {
    // Check if entire selection lies inside a single matching ancestor
    const singleAncestor = findMatchingAncestor(range.commonAncestorContainer, root, (el) =>
      matchesInlineFormat(el, format)
    );
    if (singleAncestor && singleAncestor.parentNode) {
      const beforeRange = doc.createRange();
      beforeRange.setStart(singleAncestor, 0);
      beforeRange.setEnd(range.startContainer, range.startOffset);

      const afterRange = doc.createRange();
      afterRange.setStart(range.endContainer, range.endOffset);
      afterRange.setEnd(singleAncestor, singleAncestor.childNodes.length);

      const hasBefore = beforeRange.toString().replace(/\u200B/g, '').length > 0;
      const hasAfter = afterRange.toString().replace(/\u200B/g, '').length > 0;

      if (!hasBefore && !hasAfter) {
        const children = Array.from(singleAncestor.childNodes);
        unwrapElement(singleAncestor);
        if (children.length > 0) {
          const nextRange = doc.createRange();
          nextRange.setStartBefore(children[0]);
          nextRange.setEndAfter(children[children.length - 1]);
          setSelectionRange(nextRange);
        }
        return;
      }

      const beforeFrag = beforeRange.extractContents();
      const midFrag = range.extractContents();
      const afterFrag = afterRange.extractContents();

      stripMatchingInlineTags(midFrag, format);

      const parent = singleAncestor.parentNode;
      const insertedNodes: Node[] = [];
      if ((beforeFrag.textContent || '').replace(/\u200B/g, '').length > 0) {
        const beforeEl = doc.createElement(singleAncestor.tagName);
        beforeEl.appendChild(beforeFrag);
        parent.insertBefore(beforeEl, singleAncestor);
      }

      const midChildren = Array.from(midFrag.childNodes);
      for (const ch of midChildren) {
        parent.insertBefore(ch, singleAncestor);
        insertedNodes.push(ch);
      }

      if ((afterFrag.textContent || '').replace(/\u200B/g, '').length > 0) {
        const afterEl = doc.createElement(singleAncestor.tagName);
        afterEl.appendChild(afterFrag);
        parent.insertBefore(afterEl, singleAncestor);
      }

      parent.removeChild(singleAncestor);

      if (insertedNodes.length > 0) {
        const nextRange = doc.createRange();
        nextRange.setStartBefore(insertedNodes[0]);
        nextRange.setEndAfter(insertedNodes[insertedNodes.length - 1]);
        setSelectionRange(nextRange);
      }
      return;
    }

    const frag = range.extractContents();
    stripMatchingInlineTags(frag, format);
    const children = Array.from(frag.childNodes);
    const anchor = doc.createTextNode('');
    range.insertNode(anchor);
    const parent = anchor.parentNode;
    if (parent) {
      for (const ch of children) {
        parent.insertBefore(ch, anchor);
      }
      parent.removeChild(anchor);
      if (children.length > 0) {
        const nextRange = doc.createRange();
        nextRange.setStartBefore(children[0]);
        nextRange.setEndAfter(children[children.length - 1]);
        setSelectionRange(nextRange);
      }
    }
    return;
  }

  // Wrap selection in canonical inline tag
  const frag = range.extractContents();
  stripMatchingInlineTags(frag, format);
  const wrapped = wrapFragmentWithInlineTag(frag, canonicalTag, doc);
  const anchor = doc.createTextNode('');
  range.insertNode(anchor);
  const parent = anchor.parentNode;
  if (parent) {
    for (const node of wrapped) {
      parent.insertBefore(node, anchor);
    }
    parent.removeChild(anchor);
    if (wrapped.length > 0) {
      const nextRange = doc.createRange();
      nextRange.selectNodeContents(wrapped[0]);
      if (wrapped.length > 1) {
        nextRange.setEndAfter(wrapped[wrapped.length - 1]);
      }
      setSelectionRange(nextRange);
    }
  }
}

/** Normalizes top-level bare text / <br> / inline nodes in root into <div> block elements. */
function normalizeTopLevelBlocks(root: HTMLElement) {
  const doc = root.ownerDocument;
  const children = Array.from(root.childNodes);
  if (children.length === 0) {
    const div = doc.createElement('div');
    div.appendChild(doc.createElement('br'));
    root.appendChild(div);
    return;
  }

  const hasBareInline = children.some(
    (n) =>
      n.nodeType === Node.TEXT_NODE ||
      (n.nodeType === Node.ELEMENT_NODE && !BLOCK_TAGS.has((n as HTMLElement).tagName))
  );
  if (!hasBareInline) return;

  const sel = window.getSelection();
  const savedRange = sel && sel.rangeCount > 0 && root.contains(sel.getRangeAt(0).startContainer)
    ? sel.getRangeAt(0).cloneRange()
    : null;

  const newChildren: Node[] = [];
  let currentInline: Node[] = [];

  const flushInline = () => {
    if (currentInline.length === 0) return;
    const div = doc.createElement('div');
    for (const item of currentInline) div.appendChild(item);
    newChildren.push(div);
    currentInline = [];
  };

  for (const child of children) {
    if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName)) {
      flushInline();
      newChildren.push(child);
    } else if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName === 'BR') {
      if (currentInline.length === 0) {
        const div = doc.createElement('div');
        div.appendChild(child);
        newChildren.push(div);
      } else {
        flushInline();
      }
    } else {
      currentInline.push(child);
    }
  }
  flushInline();

  for (const nc of newChildren) {
    root.appendChild(nc);
  }

  if (savedRange) {
    try {
      setSelectionRange(savedRange);
    } catch {
      // Ignore if range shifted during normalization
    }
  }
}

function getDirectTopChild(root: HTMLElement, node: Node): ChildNode | null {
  let curr: Node | null = node;
  while (curr && curr.parentNode !== root) {
    curr = curr.parentNode;
  }
  return (curr as ChildNode | null) ?? null;
}

function getSelectedBlockRange(root: HTMLElement, range: Range): ChildNode[] {
  const children = Array.from(root.childNodes);
  if (children.length === 0) return [];

  let startChild = getDirectTopChild(root, range.startContainer);
  let endChild = getDirectTopChild(root, range.endContainer);

  if (!startChild) startChild = children[0];
  if (!endChild) endChild = children[children.length - 1];

  const startIdx = Math.max(0, children.indexOf(startChild));
  const endIdx = Math.max(startIdx, children.indexOf(endChild));
  return children.slice(startIdx, endIdx + 1);
}

function placeCaretInsideNode(node: Node, collapseToEnd = true) {
  const doc = node.ownerDocument;
  if (!doc) return;
  const range = doc.createRange();
  range.selectNodeContents(node);
  range.collapse(!collapseToEnd);
  setSelectionRange(range);
}

export function toggleBlockFormat(root: HTMLElement, kind: WysiwygBlockFormat) {
  const doc = root.ownerDocument;
  ensureRangeInRoot(root);
  normalizeTopLevelBlocks(root);
  const range = ensureRangeInRoot(root);

  if (kind === 'ol' || kind === 'ul') {
    const listTag = kind === 'ol' ? 'OL' : 'UL';
    const currentList = findMatchingAncestor(
      range.startContainer,
      root,
      (el) => el.tagName === 'OL' || el.tagName === 'UL'
    );

    if (currentList) {
      if (currentList.tagName === listTag) {
        // Unwrap list items back to <div> lines
        const lis = Array.from(currentList.children).filter((c) => c.tagName === 'LI');
        const createdDivs: HTMLElement[] = [];
        for (const li of lis) {
          const div = doc.createElement('div');
          while (li.firstChild) div.appendChild(li.firstChild);
          if (!div.firstChild) div.appendChild(doc.createElement('br'));
          root.insertBefore(div, currentList);
          createdDivs.push(div);
        }
        root.removeChild(currentList);
        if (createdDivs.length > 0) {
          placeCaretInsideNode(createdDivs[createdDivs.length - 1]);
        }
        return;
      }

      // Switch between OL <-> UL
      const newList = doc.createElement(listTag);
      while (currentList.firstChild) newList.appendChild(currentList.firstChild);
      root.replaceChild(newList, currentList);
      const lastLi = newList.lastElementChild || newList;
      placeCaretInsideNode(lastLi);
      return;
    }

    const blocks = getSelectedBlockRange(root, range);
    const listEl = doc.createElement(listTag);
    const firstBlock = blocks[0];
    root.insertBefore(listEl, firstBlock || null);

    for (const blk of blocks) {
      if (blk instanceof HTMLElement && (blk.tagName === 'OL' || blk.tagName === 'UL')) {
        while (blk.firstChild) listEl.appendChild(blk.firstChild);
        root.removeChild(blk);
      } else {
        const li = doc.createElement('li');
        if (blk instanceof HTMLElement) {
          while (blk.firstChild) li.appendChild(blk.firstChild);
        } else {
          li.appendChild(blk);
        }
        if (!li.firstChild) li.appendChild(doc.createElement('br'));
        listEl.appendChild(li);
        if (blk.parentNode === root) root.removeChild(blk);
      }
    }
    const targetLi = listEl.lastElementChild || listEl;
    placeCaretInsideNode(targetLi);
    return;
  }

  if (kind === 'quote') {
    const existingQuote = findMatchingAncestor(
      range.startContainer,
      root,
      (el) => el.tagName === 'BLOCKQUOTE'
    );
    if (existingQuote) {
      const moved: Node[] = [];
      while (existingQuote.firstChild) {
        const ch = existingQuote.firstChild;
        root.insertBefore(ch, existingQuote);
        moved.push(ch);
      }
      root.removeChild(existingQuote);
      if (moved.length > 0) {
        placeCaretInsideNode(moved[moved.length - 1]);
      }
      return;
    }

    const blocks = getSelectedBlockRange(root, range);
    const quote = doc.createElement('blockquote');
    root.insertBefore(quote, blocks[0] || null);
    for (const blk of blocks) {
      quote.appendChild(blk);
    }
    placeCaretInsideNode(quote.lastChild || quote);
    return;
  }

  // Code block (<pre><code>...</code></pre>)
  const existingPre = findMatchingAncestor(
    range.startContainer,
    root,
    (el) => el.tagName === 'PRE'
  );
  if (existingPre) {
    const text = existingPre.textContent || '';
    const lines = text.split('\n');
    const created: HTMLElement[] = [];
    for (const line of lines) {
      const div = doc.createElement('div');
      if (line) {
        div.textContent = line;
      } else {
        div.appendChild(doc.createElement('br'));
      }
      root.insertBefore(div, existingPre);
      created.push(div);
    }
    root.removeChild(existingPre);
    if (created.length > 0) {
      placeCaretInsideNode(created[created.length - 1]);
    }
    return;
  }

  const blocks = getSelectedBlockRange(root, range);
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  const lines = blocks.map((blk) => (blk.textContent || '').replace(/\u200B/g, ''));
  code.textContent = lines.join('\n') || '\u200B';
  pre.appendChild(code);
  root.insertBefore(pre, blocks[0] || null);
  for (const blk of blocks) {
    if (blk.parentNode === root) root.removeChild(blk);
  }
  placeCaretInsideNode(code);
}

export function getSelectedLinkInfo(root: HTMLElement): {
  existingAnchor: HTMLAnchorElement | null;
  text: string;
  url: string;
  savedRange: Range | null;
} {
  const range = getRangeInsideRoot(root);
  const existingAnchor = range
    ? (findMatchingAncestor(range.startContainer, root, (el) => el.tagName === 'A') as HTMLAnchorElement | null)
    : null;
  if (existingAnchor) {
    return {
      existingAnchor,
      text: (existingAnchor.textContent || '').replace(/\u200B/g, ''),
      url: existingAnchor.getAttribute('href') || '',
      savedRange: range ? range.cloneRange() : null,
    };
  }
  return {
    existingAnchor: null,
    text: range ? range.toString().replace(/\u200B/g, '') : '',
    url: '',
    savedRange: range ? range.cloneRange() : null,
  };
}

export function insertOrUpdateLink(
  root: HTMLElement,
  savedRange: Range | null,
  existingAnchor: HTMLAnchorElement | null,
  rawText: string,
  rawUrl: string
) {
  const url = normalizeLinkUrl(rawUrl);
  if (!url || !isSafeHttpOrMailLink(url)) return;
  const label = rawText.trim() || url;
  const doc = root.ownerDocument;

  if (existingAnchor && root.contains(existingAnchor)) {
    existingAnchor.setAttribute('href', url);
    existingAnchor.textContent = label;
    const afterRange = doc.createRange();
    afterRange.setStartAfter(existingAnchor);
    afterRange.collapse(true);
    setSelectionRange(afterRange);
    return;
  }

  const range = savedRange && root.contains(savedRange.commonAncestorContainer)
    ? savedRange
    : ensureRangeInRoot(root);

  range.deleteContents();
  const anchor = doc.createElement('a');
  anchor.setAttribute('href', url);
  anchor.setAttribute('target', '_blank');
  anchor.setAttribute('rel', 'noopener noreferrer');
  anchor.textContent = label;
  range.insertNode(anchor);

  const space = doc.createTextNode(' ');
  anchor.parentNode?.insertBefore(space, anchor.nextSibling);
  const nextRange = doc.createRange();
  nextRange.setStart(space, 1);
  nextRange.collapse(true);
  setSelectionRange(nextRange);
}

export function removeExistingLink(root: HTMLElement, existingAnchor: HTMLAnchorElement | null) {
  if (!existingAnchor || !root.contains(existingAnchor)) return;
  const textNode = root.ownerDocument.createTextNode(existingAnchor.textContent || '');
  existingAnchor.parentNode?.replaceChild(textNode, existingAnchor);
  const range = root.ownerDocument.createRange();
  range.setStart(textNode, textNode.data.length);
  range.collapse(true);
  setSelectionRange(range);
}

/** Serializes the contentEditable DOM into clean Markdown compatible with FormattedText. */
export function serializeEditorToMarkdown(root: HTMLElement): string {
  function serializeInlineChildren(node: Node): string {
    let out = '';
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += (child as Text).data.replace(/\u200B/g, '');
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as HTMLElement;
      const tag = el.tagName;

      if (tag === 'BR') {
        out += '\n';
        continue;
      }

      if (tag === 'A') {
        const href = el.getAttribute('href') || '';
        const text = serializeInlineChildren(el).trim() || href;
        out += href ? `[${text}](${href})` : text;
        continue;
      }

      if (tag === 'CODE' && el.parentElement?.tagName !== 'PRE') {
        const inner = serializeInlineChildren(el).replace(/\n/g, ' ');
        if (inner) out += `\`${inner}\``;
        continue;
      }

      let inner = serializeInlineChildren(el);
      if (!inner) continue;

      if (matchesInlineFormat(el, 'bold')) {
        inner = `**${inner}**`;
      } else if (matchesInlineFormat(el, 'strike')) {
        inner = `~~${inner}~~`;
      } else if (matchesInlineFormat(el, 'underline')) {
        inner = `<u>${inner}</u>`;
      } else if (matchesInlineFormat(el, 'italic')) {
        inner = `*${inner}*`;
      }
      out += inner;
    }
    return out;
  }

  function serializeBlock(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node as Text).data.replace(/\u200B/g, '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (tag === 'PRE') {
      const raw = (el.textContent || '').replace(/\u200B/g, '').replace(/\n+$/, '');
      return `\`\`\`\n${raw}\n\`\`\``;
    }

    if (tag === 'BLOCKQUOTE') {
      const innerBlocks = Array.from(el.childNodes);
      const hasBlockChildren = innerBlocks.some(
        (c) => c.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((c as HTMLElement).tagName)
      );
      const raw = hasBlockChildren
        ? innerBlocks.map(serializeBlock).join('\n')
        : serializeInlineChildren(el);
      return raw
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    }

    if (tag === 'UL') {
      return Array.from(el.children)
        .filter((c) => c.tagName === 'LI')
        .map((li) => `- ${serializeInlineChildren(li).replace(/\n+$/, '')}`)
        .join('\n');
    }

    if (tag === 'OL') {
      return Array.from(el.children)
        .filter((c) => c.tagName === 'LI')
        .map((li, i) => `${i + 1}. ${serializeInlineChildren(li).replace(/\n+$/, '')}`)
        .join('\n');
    }

    if (tag === 'DIV' || tag === 'P') {
      if (
        el.childNodes.length === 1 &&
        el.firstChild?.nodeType === Node.ELEMENT_NODE &&
        (el.firstChild as HTMLElement).tagName === 'BR'
      ) {
        return '';
      }
      return serializeInlineChildren(el).replace(/\n$/, '');
    }

    if (tag === 'BR') return '';

    return serializeInlineChildren(el);
  }

  const children = Array.from(root.childNodes);
  if (children.length === 0) return '';

  const parts: string[] = [];
  let inlineBuf = '';

  const flushInline = () => {
    if (inlineBuf) {
      parts.push(inlineBuf);
      inlineBuf = '';
    }
  };

  for (const ch of children) {
    if (ch.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((ch as HTMLElement).tagName)) {
      flushInline();
      parts.push(serializeBlock(ch));
    } else if (ch.nodeType === Node.ELEMENT_NODE && (ch as HTMLElement).tagName === 'BR') {
      parts.push(inlineBuf);
      inlineBuf = '';
    } else {
      inlineBuf += serializeInlineChildren({ childNodes: [ch] } as unknown as Node);
    }
  }
  flushInline();

  return parts.join('\n').replace(/\u200B/g, '');
}

const INLINE_PARSE_PATTERN =
  /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\n]+)\))|(\*\*\*([^\n]+?)\*\*\*)|(\*\*([^\n]+?)\*\*)|(~~([^\n]+?)~~)|(<u>([^\n]+?)<\/u>)|(\*([^*\n]+?)\*)/;

function appendInlineNodes(parent: Node, text: string, doc: Document) {
  let remaining = text;
  while (remaining.length > 0) {
    const match = INLINE_PARSE_PATTERN.exec(remaining);
    if (!match || match.index === undefined) {
      parent.appendChild(doc.createTextNode(remaining));
      break;
    }
    if (match.index > 0) {
      parent.appendChild(doc.createTextNode(remaining.slice(0, match.index)));
    }
    const full = match[0];
    if (match[1]) {
      const code = doc.createElement('code');
      code.textContent = full.slice(1, -1);
      parent.appendChild(code);
    } else if (match[2]) {
      const label = match[3];
      const href = match[4].trim();
      if (isSafeHttpOrMailLink(href)) {
        const a = doc.createElement('a');
        a.setAttribute('href', href);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        a.textContent = label;
        parent.appendChild(a);
      } else {
        parent.appendChild(doc.createTextNode(full));
      }
    } else if (match[5]) {
      const strong = doc.createElement('strong');
      const em = doc.createElement('em');
      appendInlineNodes(em, match[6], doc);
      strong.appendChild(em);
      parent.appendChild(strong);
    } else if (match[7]) {
      const strong = doc.createElement('strong');
      appendInlineNodes(strong, match[8], doc);
      parent.appendChild(strong);
    } else if (match[9]) {
      const s = doc.createElement('s');
      appendInlineNodes(s, match[10], doc);
      parent.appendChild(s);
    } else if (match[11]) {
      const u = doc.createElement('u');
      appendInlineNodes(u, match[12], doc);
      parent.appendChild(u);
    } else if (match[13]) {
      const em = doc.createElement('em');
      appendInlineNodes(em, match[14], doc);
      parent.appendChild(em);
    }
    remaining = remaining.slice(match.index + full.length);
  }
}

/** Safely hydrates Markdown/plain text into contentEditable DOM nodes without innerHTML. */
export function populateEditorFromMarkdown(root: HTMLElement, text: string) {
  const doc = root.ownerDocument;
  while (root.firstChild) root.removeChild(root.firstChild);
  if (!text) return;

  const lines = text.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    const fenceOpen = line.match(/^```(.*)$/);
    if (fenceOpen) {
      const codeLines: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        if (/^```\s*$/.test(lines[j])) {
          closed = true;
          break;
        }
        codeLines.push(lines[j]);
        j += 1;
      }
      if (closed) {
        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.appendChild(code);
        root.appendChild(pre);
        i = j + 1;
        continue;
      }
    }

    if (/^\s*>\s?/.test(line)) {
      const quote = doc.createElement('blockquote');
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        const div = doc.createElement('div');
        const stripped = lines[i].replace(/^\s*>\s?/, '');
        if (stripped) {
          appendInlineNodes(div, stripped, doc);
        } else {
          div.appendChild(doc.createElement('br'));
        }
        quote.appendChild(div);
        i += 1;
      }
      root.appendChild(quote);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const ul = doc.createElement('ul');
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const li = doc.createElement('li');
        appendInlineNodes(li, lines[i].replace(/^\s*[-*]\s+/, ''), doc);
        ul.appendChild(li);
        i += 1;
      }
      root.appendChild(ul);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const ol = doc.createElement('ol');
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const li = doc.createElement('li');
        appendInlineNodes(li, lines[i].replace(/^\s*\d+\.\s+/, ''), doc);
        ol.appendChild(li);
        i += 1;
      }
      root.appendChild(ol);
      continue;
    }

    const div = doc.createElement('div');
    if (line) {
      appendInlineNodes(div, line, doc);
    } else {
      div.appendChild(doc.createElement('br'));
    }
    root.appendChild(div);
    i += 1;
  }
}
