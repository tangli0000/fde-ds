import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  ArrowUp,
  Bold,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code,
  FileText,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Quote,
  Square,
  SquareCode,
  Strikethrough,
  Underline,
  X,
} from 'lucide-react';
import { Liquid } from 'liquid-gooey';
import { ThinkingOrb } from 'thinking-orbs';
import { usePopoverPresence } from '../hooks/usePopoverPresence';
import type { ChatAttachment } from '../types/workflow';
import type { PreviewableAttachment } from '../utils/chatAttachments';
import {
  cleanupZeroWidthSpaces,
  EMPTY_ACTIVE_FORMATS,
  getActiveFormats,
  getSelectedLinkInfo,
  insertOrUpdateLink,
  populateEditorFromMarkdown,
  removeExistingLink,
  serializeEditorToMarkdown,
  toggleBlockFormat,
  toggleInlineFormat,
  type ActiveFormatState,
  type WysiwygBlockFormat,
  type WysiwygInlineFormat,
} from '../utils/wysiwygEditor';
import { AttachmentFormatTag, AttachmentTypeIcon } from './AttachmentBits';
import { FileTypeIcon } from './FileTypeIcon';

import { AgentBotAvatar } from './AgentBotAvatar';
import { OverlayScrollArea } from './OverlayScrollArea';

interface ChatComposerProps {
  input: string;
  onInputChange: (value: string) => void;
  ariaLabel: string;
  placeholder: string;
  disabled?: boolean;
  thinking?: boolean;
  onStopThinking?: () => void;
  processingUpload?: boolean;
  quickPrompts: string[];
  pendingAttachments: ChatAttachment[];
  uploadNotice: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onDismissNotice: () => void;
  onRemoveAttachment: (id: string) => void;
  onPreviewAttachment: (attachment: PreviewableAttachment) => void;
  onPickImages: () => void;
  onPickFiles: () => void;
  onPaste: (e: ClipboardEvent<HTMLElement>) => void;
  onSubmit: () => void | Promise<void>;
  onQuickPrompt: (prompt: string) => void | Promise<void>;
  agentId?: string;
  agentName?: string;
}

const MAX_UNDO_HISTORY = 50;

interface QuickPromptsScrollerProps {
  prompts: string[];
  disabled?: boolean;
  processingUpload?: boolean;
  onQuickPrompt: (prompt: string) => void | Promise<void>;
  agentId?: string;
  agentName?: string;
}

function QuickPromptsScroller({
  prompts,
  disabled,
  processingUpload,
  onQuickPrompt,
  agentId,
  agentName,
}: QuickPromptsScrollerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
    setCanScrollLeft(canLeft);
    setCanScrollRight(canRight);
  }, []);

  useEffect(() => {
    checkScroll();
    const el = scrollRef.current;
    if (!el) return;

    const timer = setTimeout(checkScroll, 50);

    const handleResize = () => checkScroll();
    window.addEventListener('resize', handleResize);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        checkScroll();
      });
      resizeObserver.observe(el);
    }

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
    };
  }, [prompts, checkScroll]);

  const handleScroll = (delta: number) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
    setTimeout(checkScroll, 280);
  };

  return (
    <div className="relative group/prompts py-0.5">
      {/* Left chevron button with fade gradient mask */}
      {canScrollLeft && (
        <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center pr-4 pl-0.5 bg-gradient-to-r from-t-subtle via-t-subtle/95 to-transparent pointer-events-none">
          <button
            type="button"
            aria-label="向左滚动快捷提问"
            onClick={() => handleScroll(-220)}
            className="pointer-events-auto w-6 h-6 rounded-full border border-black/[0.1] dark:border-white/[0.15] bg-t-surface/95 hover:bg-t-surface text-t-text-2 hover:text-t-text shadow-2xs flex items-center justify-center cursor-pointer transition-all hover:scale-105 active:scale-95 shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Pill buttons horizontal track - NO scrollbars */}
      <div
        ref={scrollRef}
        onScroll={checkScroll}
        className="flex items-center gap-1.5 overflow-x-auto scroll-smooth py-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden min-w-0"
      >
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={disabled}
            onClick={() => void onQuickPrompt(prompt)}
            className="px-3.5 py-1 text-xs font-normal text-t-text-2 bg-t-surface hover:bg-t-accent-soft hover:text-t-accent border border-black/[0.08] dark:border-white/[0.1] shadow-2xs rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 active:scale-[0.98]"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Right chevron button with fade gradient mask */}
      {canScrollRight && (
        <div className="absolute right-0 top-0 bottom-0 z-10 flex items-center pl-4 pr-0.5 bg-gradient-to-l from-t-subtle via-t-subtle/95 to-transparent pointer-events-none">
          <button
            type="button"
            aria-label="向右滚动快捷提问"
            onClick={() => handleScroll(220)}
            className="pointer-events-auto w-6 h-6 rounded-full border border-black/[0.1] dark:border-white/[0.15] bg-t-surface/95 hover:bg-t-surface text-t-text-2 hover:text-t-text shadow-2xs flex items-center justify-center cursor-pointer transition-all hover:scale-105 active:scale-95 shrink-0"
          >
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function ChatComposer({
  input,
  onInputChange,
  ariaLabel,
  placeholder,
  disabled = false,
  thinking = false,
  onStopThinking,
  processingUpload = false,
  quickPrompts,
  pendingAttachments,
  uploadNotice,
  expanded,
  onToggleExpanded,
  onDismissNotice,
  onRemoveAttachment,
  onPreviewAttachment,
  onPickImages,
  onPickFiles,
  onPaste,
  onSubmit,
  onQuickPrompt,
  agentId,
  agentName,
}: ChatComposerProps) {
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [orbHovered, setOrbHovered] = useState(false);
  const [activeFormats, setActiveFormats] = useState<ActiveFormatState>(EMPTY_ACTIVE_FORMATS);
  const [editorHasBlocks, setEditorHasBlocks] = useState(false);

  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const linkPopover = usePopoverPresence(expanded && linkPopoverOpen);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [editingExistingLink, setEditingExistingLink] = useState(false);

  const attachButtonRef = useRef<HTMLDivElement>(null);
  const linkButtonRef = useRef<HTMLDivElement>(null);
  const linkPopoverRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const linkUrlInputRef = useRef<HTMLInputElement>(null);
  const linkTextInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const compactScrollViewportRef = useRef<HTMLDivElement>(null);
  const prevCompactHeightRef = useRef<number>(0);
  const [compactContentHeight, setCompactContentHeight] = useState<number>(0);
  const editorRef = useRef<HTMLDivElement>(null);
  const [linkPopoverLeft, setLinkPopoverLeft] = useState<number>(12);

  const lastSyncedMarkdownRef = useRef<string>(input);
  const linkSavedRangeRef = useRef<Range | null>(null);
  const linkAnchorRef = useRef<HTMLAnchorElement | null>(null);

  const undoStackRef = useRef<Node[][]>([]);
  const undoIdxRef = useRef<number>(-1);

  const snapshotEditorDom = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const cloned = Array.from(editor.childNodes).map((n) => n.cloneNode(true));
    const nextStack = undoStackRef.current.slice(0, undoIdxRef.current + 1);
    nextStack.push(cloned);
    if (nextStack.length > MAX_UNDO_HISTORY) {
      nextStack.shift();
    }
    undoStackRef.current = nextStack;
    undoIdxRef.current = nextStack.length - 1;
  }, []);

  const syncFromEditor = useCallback(
    (pushUndo = true) => {
      const editor = editorRef.current;
      if (!editor) return;
      cleanupZeroWidthSpaces(editor);
      const md = serializeEditorToMarkdown(editor);
      lastSyncedMarkdownRef.current = md;
      setEditorHasBlocks(
        Boolean(editor.querySelector('ol, ul, blockquote, pre, strong, b, s, del, em, i, u, code, a'))
      );
      setActiveFormats(getActiveFormats(editor));
      if (pushUndo) {
        snapshotEditorDom();
      }
      if (md !== input) {
        onInputChange(md);
      }
    },
    [input, onInputChange, snapshotEditorDom]
  );

  const refreshActiveFormats = useCallback(() => {
    if (!expanded || !editorRef.current) return;
    setActiveFormats(getActiveFormats(editorRef.current));
  }, [expanded]);

  useEffect(() => {
    if (!thinking) {
      setOrbHovered(false);
    }
  }, [thinking]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!attachButtonRef.current?.contains(target)) {
        setAttachMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [attachMenuOpen]);

  useEffect(() => {
    if (!linkPopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !linkButtonRef.current?.contains(target) &&
        !linkPopoverRef.current?.contains(target)
      ) {
        setLinkPopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLinkPopoverOpen(false);
        editorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [linkPopoverOpen]);

  // Listen to selectionchange while expanded so toolbar active states track cursor movement
  useEffect(() => {
    if (!expanded) return;
    const handleSelectionChange = () => {
      if (!editorRef.current) return;
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).startContainer)) {
        setActiveFormats(getActiveFormats(editorRef.current));
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [expanded]);



  // Hydrate contentEditable when expanding or when external input resets (e.g., on submit)
  useEffect(() => {
    if (!expanded) {
      setLinkPopoverOpen(false);
      setActiveFormats(EMPTY_ACTIVE_FORMATS);
      setEditorHasBlocks(false);
      undoStackRef.current = [];
      undoIdxRef.current = -1;
      lastSyncedMarkdownRef.current = input;
      textareaRef.current?.focus();
      return;
    }

    const editor = editorRef.current;
    if (!editor) return;

    const needsInitialHydration = undoStackRef.current.length === 0;
    const externalReset = input !== lastSyncedMarkdownRef.current;

    if (needsInitialHydration || externalReset) {
      populateEditorFromMarkdown(editor, input);
      lastSyncedMarkdownRef.current = input;
      setEditorHasBlocks(
        Boolean(editor.querySelector('ol, ul, blockquote, pre, strong, b, s, del, em, i, u, code, a'))
      );
      undoStackRef.current = [Array.from(editor.childNodes).map((n) => n.cloneNode(true))];
      undoIdxRef.current = 0;

      editor.focus();
      const sel = window.getSelection();
      if (sel) {
        const range = editor.ownerDocument.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      setActiveFormats(getActiveFormats(editor));
    }
  }, [expanded, input]);

  const minTextareaHeight = pendingAttachments.length > 0 ? 54 : 58;
  const maxCompactScrollHeight = pendingAttachments.length > 0 ? 152 : 168;

  useLayoutEffect(() => {
    if (expanded) return;
    const el = textareaRef.current;
    if (!el) return;

    el.style.height = 'auto';
    const measured = el.scrollHeight;
    const nextHeight = Math.max(minTextareaHeight, measured);
    el.style.height = `${nextHeight}px`;
    setCompactContentHeight(nextHeight);

    const viewport = compactScrollViewportRef.current;
    const prevHeight = prevCompactHeightRef.current;
    prevCompactHeightRef.current = nextHeight;

    if (viewport) {
      if (input.length === 0) {
        viewport.scrollTop = 0;
      } else if (
        nextHeight > prevHeight &&
        nextHeight > maxCompactScrollHeight &&
        el.selectionEnd >= input.length - 1
      ) {
        viewport.scrollTop = viewport.scrollHeight;
      }
    }
  }, [input, expanded, minTextareaHeight, maxCompactScrollHeight]);



  const restoreHistoryAt = (targetIdx: number) => {
    const editor = editorRef.current;
    if (!editor) return false;
    const nodes = undoStackRef.current[targetIdx];
    if (!nodes) return false;
    undoIdxRef.current = targetIdx;
    while (editor.firstChild) editor.removeChild(editor.firstChild);
    for (const node of nodes) {
      editor.appendChild(node.cloneNode(true));
    }
    const sel = window.getSelection();
    if (sel) {
      const range = editor.ownerDocument.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    syncFromEditor(false);
    return true;
  };

  const handleInlineCommand = (format: WysiwygInlineFormat) => {
    if (disabled || !editorRef.current) return;
    toggleInlineFormat(editorRef.current, format);
    syncFromEditor(true);
  };

  const handleBlockCommand = (format: WysiwygBlockFormat) => {
    if (disabled || !editorRef.current) return;
    toggleBlockFormat(editorRef.current, format);
    syncFromEditor(true);
  };

  const openLinkPopover = () => {
    if (disabled || !editorRef.current) return;
    const info = getSelectedLinkInfo(editorRef.current);
    linkSavedRangeRef.current = info.savedRange;
    linkAnchorRef.current = info.existingAnchor;
    setEditingExistingLink(Boolean(info.existingAnchor));
    setLinkText(info.text);
    setLinkUrl(info.url);
    if (formRef.current && linkButtonRef.current) {
      const formRect = formRef.current.getBoundingClientRect();
      const btnRect = linkButtonRef.current.getBoundingClientRect();
      const rawLeft = btnRect.left - formRect.left;
      const maxLeft = Math.max(12, formRect.width - 300);
      setLinkPopoverLeft(Math.max(12, Math.min(rawLeft, maxLeft)));
    }
    setLinkPopoverOpen(true);
    window.setTimeout(() => {
      if (info.text.trim()) {
        linkUrlInputRef.current?.focus();
      } else {
        linkTextInputRef.current?.focus();
      }
    }, 0);
  };

  const confirmInsertLink = () => {
    if (!editorRef.current || !linkUrl.trim()) return;
    insertOrUpdateLink(
      editorRef.current,
      linkSavedRangeRef.current,
      linkAnchorRef.current,
      linkText,
      linkUrl
    );
    setLinkPopoverOpen(false);
    setLinkText('');
    setLinkUrl('');
    linkAnchorRef.current = null;
    linkSavedRangeRef.current = null;
    syncFromEditor(true);
    editorRef.current.focus();
  };

  const handleRemoveLink = () => {
    if (!editorRef.current) return;
    removeExistingLink(editorRef.current, linkAnchorRef.current);
    setLinkPopoverOpen(false);
    setLinkText('');
    setLinkUrl('');
    linkAnchorRef.current = null;
    linkSavedRangeRef.current = null;
    syncFromEditor(true);
    editorRef.current.focus();
  };

  const handleEditorPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (items) {
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          onPaste(e);
          return;
        }
      }
    }
    const plain = e.clipboardData?.getData('text/plain');
    if (typeof plain === 'string') {
      e.preventDefault();
      const editor = editorRef.current;
      if (!editor) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!editor.contains(range.commonAncestorContainer)) return;
      range.deleteContents();
      const lines = plain.split(/\r?\n/);
      const frag = editor.ownerDocument.createDocumentFragment();
      let lastNode: Node | null = null;
      lines.forEach((line, idx) => {
        if (idx > 0) {
          const br = editor.ownerDocument.createElement('br');
          frag.appendChild(br);
          lastNode = br;
        }
        if (line) {
          const tn = editor.ownerDocument.createTextNode(line);
          frag.appendChild(tn);
          lastNode = tn;
        }
      });
      range.insertNode(frag);
      if (lastNode) {
        const nextRange = editor.ownerDocument.createRange();
        nextRange.setStartAfter(lastNode);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
      syncFromEditor(true);
    }
  };

  const handleEditorKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      if (linkPopoverOpen) {
        e.preventDefault();
        setLinkPopoverOpen(false);
        return;
      }
      if (!attachMenuOpen) {
        e.preventDefault();
        onToggleExpanded();
        return;
      }
    }

    const mod = e.metaKey || e.ctrlKey;
    if (mod) {
      const lower = e.key.toLowerCase();
      if (lower === 'b') {
        e.preventDefault();
        handleInlineCommand('bold');
        return;
      }
      if (lower === 'i') {
        e.preventDefault();
        handleInlineCommand('italic');
        return;
      }
      if (lower === 'u') {
        e.preventDefault();
        handleInlineCommand('underline');
        return;
      }
      if (lower === 'e') {
        e.preventDefault();
        handleInlineCommand('code');
        return;
      }
      if (lower === 'k') {
        e.preventDefault();
        openLinkPopover();
        return;
      }
      if (e.shiftKey && lower === 'x') {
        e.preventDefault();
        handleInlineCommand('strike');
        return;
      }
      if (lower === 'z' && !e.shiftKey) {
        if (undoIdxRef.current > 0 && restoreHistoryAt(undoIdxRef.current - 1)) {
          e.preventDefault();
        }
        return;
      }
      if ((lower === 'z' && e.shiftKey) || (lower === 'y' && !e.shiftKey)) {
        if (
          undoIdxRef.current < undoStackRef.current.length - 1 &&
          restoreHistoryAt(undoIdxRef.current + 1)
        ) {
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
        e.preventDefault();
        triggerSubmit();
        return;
      }
    }

    // Keep Enter inside <pre> inserting raw newline rather than splitting <pre>
    if (e.key === 'Enter' && !e.shiftKey && !mod && !e.nativeEvent.isComposing) {
      const editor = editorRef.current;
      const sel = window.getSelection();
      if (editor && sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        let curr: Node | null = range.startContainer;
        let inPre = false;
        while (curr && curr !== editor) {
          if (curr.nodeType === Node.ELEMENT_NODE && (curr as HTMLElement).tagName === 'PRE') {
            inPre = true;
            break;
          }
          curr = curr.parentNode;
        }
        if (inPre) {
          e.preventDefault();
          range.deleteContents();
          const nl = editor.ownerDocument.createTextNode('\n');
          range.insertNode(nl);
          const nextRange = editor.ownerDocument.createRange();
          nextRange.setStartAfter(nl);
          nextRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          syncFromEditor(true);
        }
      }
    }
  };

  const canSend =
    !disabled && (input.trim().length > 0 || pendingAttachments.length > 0);

  const triggerSubmit = () => {
    if (!canSend) return;
    setAttachMenuOpen(false);
    setLinkPopoverOpen(false);
    void onSubmit();
  };

  const handleCompactKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      triggerSubmit();
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    triggerSubmit();
  };

  const getToolbarBtnClass = (active: boolean) =>
    `w-7 h-7 rounded-md flex items-center justify-center border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
      active
        ? 'bg-t-accent-soft text-t-accent border-t-accent-border shadow-2xs'
        : 'border-transparent text-t-text-2 hover:text-t-text hover:bg-t-elevated'
    }`;

  const showPlaceholder = input.length === 0 && !editorHasBlocks;

  const actionButton = thinking ? (
    <button
      type="button"
      data-testid="composer-stop-thinking"
      data-hovered={orbHovered ? 'true' : 'false'}
      aria-label="暂停思考"
      title="Agent 思考中，点击暂停"
      onClick={() => onStopThinking?.()}
      onMouseEnter={() => setOrbHovered(true)}
      onMouseLeave={() => setOrbHovered(false)}
      onFocus={() => setOrbHovered(true)}
      onBlur={() => setOrbHovered(false)}
      className="group/orb relative w-8 h-8 rounded-full flex items-center justify-center bg-[#18181C] hover:bg-[#27272E] text-white border border-black/15 dark:border-white/15 shadow-xs transition-all shrink-0 cursor-pointer active:scale-95"
    >
      <span
        className={`flex items-center justify-center transition-all duration-150 ${
          orbHovered ? 'opacity-0 scale-75' : 'opacity-100 scale-100'
        }`}
      >
        <ThinkingOrb state="working" size={20} theme="dark" paused={orbHovered} />
      </span>
      <span
        className={`absolute inset-0 flex items-center justify-center transition-all duration-150 ${
          orbHovered
            ? 'opacity-100 scale-100'
            : 'opacity-0 scale-75 pointer-events-none'
        }`}
      >
        <Square className="w-3 h-3 fill-current text-white" aria-hidden="true" />
      </span>
      <span className="sr-only">暂停思考</span>
    </button>
  ) : (
    <button
      type="submit"
      disabled={!canSend}
      aria-label="发送"
      title={expanded ? '发送 (⌘/Ctrl + Enter)' : '发送 (Enter)'}
      className="icon-anim-btn icon-anim-composer-send w-8 h-8 rounded-full flex items-center justify-center text-white bg-t-cta hover:bg-t-cta-hover dark:ring-1 dark:ring-white/[0.12] transition-all duration-200 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-default enabled:hover:-translate-y-0.5 enabled:hover:shadow-[0_4px_12px_-2px_color-mix(in_srgb,var(--t-cta)_45%,transparent)] active:scale-90 active:translate-y-0"
    >
      <ArrowUp className="w-4 h-4" />
      <span className="sr-only">发送</span>
    </button>
  );

  const composerSurface = (
    <div
      data-testid="composer-surface"
      className={`relative overflow-hidden bg-t-surface border border-black/[0.08] dark:border-white/[0.10] focus-within:border-t-accent dark:focus-within:border-white/[0.24] rounded-[20px] shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:shadow-none transition-colors flex flex-col ${
        expanded ? 'h-full flex-1 min-h-0' : ''
      }`}
    >
          {/* Top bar: WYSIWYG formatting toolbar (when expanded) & expand/collapse button */}
          <div
            className={
              expanded
                ? 'px-3 pt-2.5 pb-2 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0'
                : ''
            }
          >
            {expanded && (
              <div
                role="toolbar"
                aria-label="文本格式工具栏"
                data-testid="composer-format-toolbar"
                className="relative flex flex-wrap items-center gap-0.5 min-w-0"
              >
                <button
                  type="button"
                  data-testid="format-bold"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineCommand('bold')}
                  aria-label="加粗"
                  aria-pressed={activeFormats.bold}
                  title="加粗 (⌘/Ctrl+B)"
                  className={getToolbarBtnClass(activeFormats.bold)}
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-strike"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineCommand('strike')}
                  aria-label="删除线"
                  aria-pressed={activeFormats.strike}
                  title="删除线 (⌘/Ctrl+Shift+X)"
                  className={getToolbarBtnClass(activeFormats.strike)}
                >
                  <Strikethrough className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-italic"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineCommand('italic')}
                  aria-label="斜体"
                  aria-pressed={activeFormats.italic}
                  title="斜体 (⌘/Ctrl+I)"
                  className={getToolbarBtnClass(activeFormats.italic)}
                >
                  <Italic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-underline"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineCommand('underline')}
                  aria-label="下划线"
                  aria-pressed={activeFormats.underline}
                  title="下划线 (⌘/Ctrl+U)"
                  className={getToolbarBtnClass(activeFormats.underline)}
                >
                  <Underline className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-code"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineCommand('code')}
                  aria-label="行内代码"
                  aria-pressed={activeFormats.code}
                  title="行内代码 (⌘/Ctrl+E)"
                  className={getToolbarBtnClass(activeFormats.code)}
                >
                  <Code className="w-4 h-4" />
                </button>

                <span aria-hidden="true" className="w-px h-4 bg-t-border mx-1 shrink-0" />

                <button
                  type="button"
                  data-testid="format-ol"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleBlockCommand('ol')}
                  aria-label="有序列表"
                  aria-pressed={activeFormats.ol}
                  title="有序列表"
                  className={getToolbarBtnClass(activeFormats.ol)}
                >
                  <ListOrdered className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-ul"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleBlockCommand('ul')}
                  aria-label="无序列表"
                  aria-pressed={activeFormats.ul}
                  title="无序列表"
                  className={getToolbarBtnClass(activeFormats.ul)}
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-quote"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleBlockCommand('quote')}
                  aria-label="引用"
                  aria-pressed={activeFormats.quote}
                  title="引用"
                  className={getToolbarBtnClass(activeFormats.quote)}
                >
                  <Quote className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="format-codeblock"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleBlockCommand('codeblock')}
                  aria-label="代码块"
                  aria-pressed={activeFormats.codeblock}
                  title="代码块"
                  className={getToolbarBtnClass(activeFormats.codeblock)}
                >
                  <SquareCode className="w-4 h-4" />
                </button>

                <span aria-hidden="true" className="w-px h-4 bg-t-border mx-1 shrink-0" />

                <div ref={linkButtonRef} className="relative">
                  <button
                    type="button"
                    data-testid="format-link"
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      if (linkPopoverOpen) {
                        setLinkPopoverOpen(false);
                      } else {
                        openLinkPopover();
                      }
                    }}
                    aria-label="插入链接"
                    aria-pressed={activeFormats.link || linkPopoverOpen}
                    aria-expanded={linkPopoverOpen}
                    title="插入链接 (⌘/Ctrl+K)"
                    className={getToolbarBtnClass(activeFormats.link || linkPopoverOpen)}
                  >
                    <Link2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              data-testid="composer-expand-toggle"
              onClick={onToggleExpanded}
              aria-label={expanded ? '收起输入框' : '放大输入框'}
              aria-pressed={expanded}
              title={expanded ? '收起输入框 (Esc)' : '放大输入框'}
              className={`icon-anim-btn ${
                expanded
                  ? 'icon-anim-composer-collapse w-7 h-7 rounded-lg flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated transition-all duration-200 active:scale-90 cursor-pointer shrink-0'
                  : 'icon-anim-composer-expand absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-lg flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated transition-all duration-200 active:scale-90 cursor-pointer'
              }`}
            >
              {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>

          {uploadNotice && (
            <div
              role="alert"
              aria-live="assertive"
              className={`mx-3.5 mt-3 ${
                expanded ? '' : 'mr-11'
              } px-2.5 py-1.5 rounded-xl bg-t-warn-soft text-xs text-t-warn flex items-center justify-between gap-2 shrink-0`}
            >
              <span>{uploadNotice}</span>
              <button
                type="button"
                onClick={onDismissNotice}
                className="text-t-warn hover:text-t-text cursor-pointer"
                aria-label="关闭上传提示"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Pending attachments rendered directly inside the composer box */}
          {pendingAttachments.length > 0 && (
            <div
              data-testid="composer-attachments"
              className={`px-3.5 pt-3 ${
                expanded ? '' : 'pr-11'
              } pb-1 flex flex-wrap items-center gap-2 shrink-0`}
            >
              {pendingAttachments.map((att) => {
                const isQueued = att.status === 'queued';
                const isActiveUpload = Boolean(att.isUploading && !isQueued);
                const isBlocked = Boolean(att.isUploading || isQueued);

                return att.kind === 'image' && (att.dataUrl || isBlocked) ? (
                  <div
                    key={att.id}
                    className="relative group w-16 h-16 shrink-0 rounded-xl overflow-hidden border border-black/[0.08] dark:border-white/[0.12] bg-t-subtle shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                  >
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => !isBlocked && onPreviewAttachment(att)}
                      aria-label={
                        isQueued
                          ? `排队中 ${att.name}`
                          : isActiveUpload
                          ? `上传中 ${att.name}`
                          : `预览图片 ${att.name}`
                      }
                      title={
                        isQueued
                          ? `排队等待上传 ${att.name}`
                          : isActiveUpload
                          ? `上传中 ${att.name}`
                          : `预览图片 ${att.name}`
                      }
                      className="w-full h-full block cursor-pointer disabled:cursor-default relative"
                    >
                      {att.dataUrl ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className={`w-full h-full object-cover transition-transform duration-200 group-hover:scale-105 ${
                            isQueued ? 'opacity-55' : ''
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-t-elevated text-t-muted">
                          <FileTypeIcon kind="image" className="w-6 h-6" />
                        </div>
                      )}

                      {isQueued && (
                        <div className="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex flex-col items-center justify-center text-white z-10">
                          <Clock className="w-3.5 h-3.5 text-white/90 mb-0.5" />
                          <span className="text-[9px] font-medium tracking-tight text-white/95">
                            排队中
                          </span>
                        </div>
                      )}

                      {/* Fast upload progress ring overlay for active image */}
                      {isActiveUpload && (
                        <div className="absolute inset-0 bg-black/55 backdrop-blur-[1.5px] flex flex-col items-center justify-center text-white z-10">
                          <div className="relative w-8 h-8 flex items-center justify-center">
                            <svg className="w-8 h-8 -rotate-90 transform" viewBox="0 0 32 32">
                              <circle
                                cx="16"
                                cy="16"
                                r="12"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                fill="transparent"
                                className="text-white/25"
                              />
                              <circle
                                cx="16"
                                cy="16"
                                r="12"
                                stroke="currentColor"
                                strokeWidth="2.5"
                                fill="transparent"
                                strokeDasharray={75.4}
                                strokeDashoffset={
                                  75.4 - (75.4 * Math.min(100, Math.max(8, att.uploadProgress ?? 15))) / 100
                                }
                                strokeLinecap="round"
                                className="text-t-accent transition-all duration-150 ease-out"
                              />
                            </svg>
                            <span className="absolute text-[9px] font-mono font-bold tabular-nums text-white">
                              {Math.round(att.uploadProgress ?? 15)}%
                            </span>
                          </div>
                          <span className="text-[8px] text-white/90 mt-0.5 tracking-tight font-medium">
                            {att.uploadProgress && att.uploadProgress >= 100 ? '已完成' : '上传中'}
                          </span>
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(att.id)}
                      aria-label={`移除 ${att.name}`}
                      className="absolute top-1 right-1 w-[18px] h-[18px] rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-[2px] text-white/95 flex items-center justify-center shadow-xs transition-all cursor-pointer z-20 opacity-85 group-hover:opacity-100"
                    >
                      <X className="w-2.5 h-2.5 stroke-[2.5]" />
                    </button>
                  </div>
                ) : (
                  <div key={att.id} className="relative group h-16 min-w-[172px] max-w-[236px] shrink-0">
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => !isBlocked && onPreviewAttachment(att)}
                      title={
                        isQueued
                          ? `排队等待上传 ${att.name}`
                          : isActiveUpload
                          ? `正在上传 ${att.name}`
                          : `预览摘要 ${att.name}`
                      }
                      className={`w-full h-full px-3 pr-7 rounded-xl border border-black/[0.08] dark:border-white/[0.11] bg-t-subtle/90 hover:bg-t-elevated/80 transition-colors flex items-center gap-2.5 text-left cursor-pointer disabled:cursor-default shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                        isQueued ? 'opacity-75' : ''
                      }`}
                    >
                      <AttachmentTypeIcon
                        name={att.name}
                        mimeType={att.mimeType}
                        className="w-7 h-7 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-t-text truncate">{att.name}</div>
                        {isQueued ? (
                          <div className="mt-1 w-full">
                            <div className="flex items-center justify-between text-[10px] text-t-muted mb-0.5 font-mono">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-2.5 h-2.5" />
                                <span>排队中</span>
                              </span>
                              <span>等待</span>
                            </div>
                            <div className="w-full h-1 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden" />
                          </div>
                        ) : isActiveUpload ? (
                          <div className="mt-1 w-full">
                            <div className="flex items-center justify-between text-[10px] text-t-muted mb-0.5 font-mono">
                              <span className="text-t-accent font-medium inline-flex items-center gap-1">
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                <span>上传中</span>
                              </span>
                              <span className="tabular-nums font-semibold text-t-accent">
                                {Math.round(att.uploadProgress ?? 15)}%
                              </span>
                            </div>
                            <div className="w-full h-1 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-t-accent to-emerald-500 rounded-full transition-all duration-150 relative overflow-hidden"
                                style={{ width: `${Math.min(100, Math.max(8, att.uploadProgress ?? 15))}%` }}
                              >
                                <div className="absolute inset-0 animate-progress-shimmer" />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] font-mono text-t-muted tabular-nums">
                            <span>{att.sizeLabel}</span>
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(att.id)}
                      aria-label={`移除 ${att.name}`}
                      className="absolute top-1.5 right-1.5 w-[18px] h-[18px] rounded-full bg-black/[0.08] hover:bg-black/[0.16] dark:bg-white/[0.12] dark:hover:bg-white/[0.22] text-t-text-2 hover:text-t-text flex items-center justify-center transition-colors cursor-pointer z-20"
                    >
                      <X className="w-2.5 h-2.5 stroke-[2.5]" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {expanded ? (
            <div className="relative flex-1 min-h-0 flex flex-col">
              {showPlaceholder && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3 left-4 right-4 text-[13px] text-t-muted/80 leading-relaxed select-none truncate z-10"
                >
                  {placeholder}
                </span>
              )}
              <OverlayScrollArea
                className="flex-1 min-h-0"
                viewportClassName="px-4 pt-3 pb-2 cursor-text"
                refreshKey={input}
                viewportProps={{
                  'data-testid': 'composer-expanded-scroll-viewport',
                  onClick: (e) => {
                    if (e.target === e.currentTarget) {
                      editorRef.current?.focus();
                    }
                  },
                }}
              >
                <div
                  ref={editorRef}
                  data-testid="composer-rich-editor"
                  role="textbox"
                  aria-multiline="true"
                  aria-label={ariaLabel}
                  contentEditable={!disabled}
                  suppressContentEditableWarning
                  onInput={() => syncFromEditor(true)}
                  onKeyUp={refreshActiveFormats}
                  onMouseUp={refreshActiveFormats}
                  onFocus={refreshActiveFormats}
                  onPaste={handleEditorPaste}
                  onKeyDown={handleEditorKeyDown}
                  className="min-h-full text-[13px] text-t-text bg-transparent focus:outline-none leading-relaxed break-words [&_strong]:font-bold [&_b]:font-bold [&_s]:line-through [&_del]:line-through [&_em]:italic [&_i]:italic [&_u]:underline [&_u]:underline-offset-2 [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:mx-0.5 [&_:not(pre)>code]:rounded [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[12px] [&_:not(pre)>code]:bg-t-elevated [&_:not(pre)>code]:border [&_:not(pre)>code]:border-t-border [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_li]:my-0.5 [&_blockquote]:border-l-2 [&_blockquote]:border-t-accent [&_blockquote]:pl-3 [&_blockquote]:my-1 [&_blockquote]:text-t-text-2 [&_pre]:my-1.5 [&_pre]:px-3 [&_pre]:py-2 [&_pre]:rounded-lg [&_pre]:bg-t-elevated [&_pre]:border [&_pre]:border-t-border [&_pre]:font-mono [&_pre]:text-[12px] [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap [&_a]:text-t-accent [&_a]:underline [&_a]:underline-offset-2"
                />
              </OverlayScrollArea>
            </div>
          ) : (
            <OverlayScrollArea
              autoHeight
              refreshKey={compactContentHeight}
              viewportRef={compactScrollViewportRef}
              viewportClassName={
                pendingAttachments.length > 0 ? 'max-h-[152px]' : 'max-h-[168px]'
              }
              viewportProps={{
                'data-testid': 'composer-compact-scroll-viewport',
              }}
            >
              <textarea
                ref={textareaRef}
                rows={2}
                aria-label={ariaLabel}
                value={input}
                onChange={(e) => onInputChange(e.target.value)}
                onPaste={onPaste}
                onKeyDown={handleCompactKeyDown}
                disabled={disabled}
                placeholder={placeholder}
                style={{ minHeight: `${minTextareaHeight}px` }}
                className={`block w-full resize-none overflow-hidden px-4 pr-11 text-[13px] text-t-text placeholder:text-t-muted/80 bg-transparent focus:outline-none disabled:opacity-60 leading-relaxed ${
                  pendingAttachments.length > 0 ? 'pt-2 pb-1' : 'pt-3 pb-1'
                }`}
              />
            </OverlayScrollArea>
          )}

          {/* Bottom toolbar — no divider line */}
          <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2 min-w-0 shrink-0">
            <div
              ref={attachButtonRef}
              className="relative z-20 flex items-center gap-2 min-w-0 flex-1 [--t-goo:#ffffff] dark:[--t-goo:var(--t-elevated)]"
            >
              <Liquid
                blur={5}
                contrast={18}
                filterPadding={60}
                fill="var(--t-goo)"
                shadow="0 2px 6px rgba(0, 0, 0, 0.08), 0 0 1px rgba(0, 0, 0, 0.10)"
                className="relative inline-flex items-center shrink-0"
                data-testid="composer-attach-gooey"
                data-open={attachMenuOpen ? 'true' : 'false'}
              >
                <Liquid.Item x={0} y={0} radius={16} style={{ position: 'relative', zIndex: 20 }}>
                  <button
                    type="button"
                    data-testid="composer-attach-trigger"
                    data-open={attachMenuOpen ? 'true' : 'false'}
                    disabled={disabled || processingUpload}
                    onClick={() => setAttachMenuOpen((prev) => !prev)}
                    aria-label="添加图片或文件"
                    aria-haspopup="menu"
                    aria-expanded={attachMenuOpen}
                    title={attachMenuOpen ? '收起上传选项' : '添加图片或文件'}
                    className={`icon-anim-btn icon-anim-composer-plus w-8 h-8 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer disabled:opacity-50 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-t-accent ${
                      attachMenuOpen
                        ? 'bg-t-elevated text-t-text'
                        : 'bg-transparent text-t-text-2 hover:text-t-text hover:bg-t-elevated/85'
                    }`}
                  >
                    <Plus
                      className="w-[18px] h-[18px] stroke-[1.75]"
                      aria-hidden="true"
                    />
                  </button>
                </Liquid.Item>

                <Liquid.Item
                  x={0}
                  y={attachMenuOpen ? -42 : 0}
                  transition="bouncy"
                  radius={16}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    zIndex: attachMenuOpen ? 15 : 5,
                    pointerEvents: attachMenuOpen ? 'auto' : 'none',
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="composer-upload-image"
                    data-position="top"
                    aria-label="上传图片"
                    aria-hidden={!attachMenuOpen}
                    tabIndex={attachMenuOpen ? 0 : -1}
                    title="上传图片"
                    onClick={() => {
                      if (!attachMenuOpen) return;
                      setAttachMenuOpen(false);
                      onPickImages();
                    }}
                    className={`icon-anim-btn icon-anim-composer-option w-8 h-8 rounded-full bg-transparent flex items-center justify-center text-t-text-2 hover:text-t-accent hover:bg-t-accent-soft/70 active:scale-90 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-t-accent ${
                      attachMenuOpen ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    <ImageIcon className="w-[17px] h-[17px] stroke-[1.75]" aria-hidden="true" />
                  </button>
                </Liquid.Item>

                <Liquid.Item
                  x={attachMenuOpen ? 38 : 0}
                  y={attachMenuOpen ? -22 : 0}
                  transition="bouncy"
                  delay={attachMenuOpen ? 40 : 0}
                  radius={16}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    zIndex: attachMenuOpen ? 15 : 5,
                    pointerEvents: attachMenuOpen ? 'auto' : 'none',
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="composer-upload-file"
                    data-position="top-right"
                    aria-label="上传文件"
                    aria-hidden={!attachMenuOpen}
                    tabIndex={attachMenuOpen ? 0 : -1}
                    title="上传文件"
                    onClick={() => {
                      if (!attachMenuOpen) return;
                      setAttachMenuOpen(false);
                      onPickFiles();
                    }}
                    className={`icon-anim-btn icon-anim-composer-option w-8 h-8 rounded-full bg-transparent flex items-center justify-center text-t-text-2 hover:text-t-accent hover:bg-t-accent-soft/70 active:scale-90 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-t-accent ${
                      attachMenuOpen ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    <FileText className="w-[17px] h-[17px] stroke-[1.75]" aria-hidden="true" />
                  </button>
                </Liquid.Item>
              </Liquid>

              {processingUpload && (
                <span className="text-xs text-t-accent inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-t-accent-soft border border-t-accent-border/50 shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {pendingAttachments.some((a) => a.isUploading || a.status === 'queued')
                      ? `${pendingAttachments.length > 1 ? '排队上传中' : '上传中'} (${
                          pendingAttachments.filter((a) => !a.isUploading && a.status !== 'queued').length
                        }/${pendingAttachments.length})...`
                      : '解析中...'}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {expanded && !attachMenuOpen && (
                <div className="hidden sm:flex items-center gap-2 text-[11px] text-t-muted">
                  {input.length > 0 && (
                    <span className="font-mono tabular-nums">{input.length} 字</span>
                  )}
                  <span>Enter 换行 · ⌘/Ctrl+Enter 发送</span>
                </div>
              )}
              {actionButton}
            </div>
          </div>
    </div>
  );

  const composerRevealedSurface = (
    <div
      className={`relative bg-t-surface border border-black/[0.08] dark:border-white/[0.12] rounded-[20px] flex flex-col justify-between ${
        expanded ? 'h-full flex-1 min-h-0' : 'min-h-[104px] h-full'
      }`}
    >
      <div className="px-4 pt-3.5 pb-1 pr-11 flex items-center gap-2.5">
        <span className="w-5 h-5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
        <span className="text-[13px] font-medium text-t-text">
          {thinking ? '已发送指令' : '已发送'}
        </span>
        <span className="text-xs text-t-muted truncate">
          {thinking
            ? `${agentName || 'Agent'} 正在读取材料并研判，可随时点击右侧暂停`
            : '正在准备下一轮输入...'}
        </span>
      </div>
      <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2 shrink-0">
        <span className="pl-1.5 text-[11px] text-t-muted">
          {thinking ? '思考中' : '已完成发送'}
        </span>
        <div className="w-8 h-8 shrink-0" aria-hidden="true" />
      </div>
    </div>
  );

  return (
    <div
      className={
        expanded
          ? 'flex-1 min-h-0 flex flex-col px-5 pt-3 pb-4 bg-t-subtle'
          : 'px-5 pt-1.5 pb-3.5 bg-t-subtle shrink-0'
      }
    >
      <div
        className={
          expanded
            ? 'mx-auto w-full max-w-[1080px] flex-1 min-h-0 flex flex-col gap-2.5'
            : 'mx-auto w-full max-w-[1080px] space-y-1'
        }
      >
        {!expanded && quickPrompts.length > 0 && (
          <QuickPromptsScroller
            prompts={quickPrompts}
            disabled={disabled}
            processingUpload={processingUpload}
            onQuickPrompt={onQuickPrompt}
            agentId={agentId}
            agentName={agentName}
          />
        )}

        <form
          ref={formRef}
          onSubmit={handleFormSubmit}
          className={`relative flex flex-col ${expanded ? 'flex-1 min-h-0' : ''}`}
        >
          {composerSurface}

          {linkPopover.shouldRender && (
            <div
              ref={linkPopoverRef}
              role="dialog"
              aria-label="插入链接"
              data-testid="composer-link-popover"
              data-popover-state={linkPopover.stateAttr}
              style={{ left: linkPopoverLeft }}
              className={`origin-top-left absolute top-[46px] w-72 rounded-xl bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] p-3 z-30 space-y-2.5 ${linkPopover.animClass}`}
            >
              <div className="space-y-1">
                <label
                  htmlFor="composer-link-text"
                  className="block text-[11px] font-medium text-t-text-2"
                >
                  链接文本
                </label>
                <input
                  ref={linkTextInputRef}
                  id="composer-link-text"
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      confirmInsertLink();
                    }
                  }}
                  placeholder="输入显示文字（可选）"
                  className="w-full px-2.5 py-1.5 text-xs bg-t-input text-t-text placeholder:text-t-muted/80 border border-t-border-strong rounded-md focus:outline-none focus:border-t-accent"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="composer-link-url"
                  className="block text-[11px] font-medium text-t-text-2"
                >
                  链接地址
                </label>
                <input
                  ref={linkUrlInputRef}
                  id="composer-link-url"
                  type="text"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      confirmInsertLink();
                    }
                  }}
                  placeholder="https://example.com"
                  className="w-full px-2.5 py-1.5 text-xs bg-t-input text-t-text placeholder:text-t-muted/80 border border-t-border-strong rounded-md focus:outline-none focus:border-t-accent"
                />
              </div>
              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                <div>
                  {editingExistingLink && (
                    <button
                      type="button"
                      data-testid="composer-link-remove"
                      onClick={handleRemoveLink}
                      className="px-2 py-1 text-xs text-t-danger hover:bg-t-danger-soft rounded-md transition-colors cursor-pointer"
                    >
                      移除链接
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLinkPopoverOpen(false);
                      editorRef.current?.focus();
                    }}
                    className="px-2.5 py-1 text-xs text-t-text-2 hover:bg-t-elevated rounded-md transition-colors cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    data-testid="composer-link-confirm"
                    disabled={!linkUrl.trim()}
                    onClick={confirmInsertLink}
                    className="px-2.5 py-1 text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover rounded-md transition-colors cursor-pointer disabled:opacity-40"
                  >
                    插入
                  </button>
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
