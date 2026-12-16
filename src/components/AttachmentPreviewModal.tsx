import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  Maximize2,
  Minimize2,
  Paperclip,
  Receipt,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import type {
  AttachmentGroupCategory,
  AttachmentGroupItem,
} from '../types/workflow';
import { apiFetchJson } from '../utils/apiClient';
import {
  buildAttachmentTable,
  buildDocumentPreviewSummary,
  buildStructuredPreview,
  formatAttachmentText,
  getAttachmentFormatMeta,
  isImageAttachment,
  isPdfPreviewable,
  type PreviewWorkflowContext,
  type PreviewableAttachment,
} from '../utils/chatAttachments';
import { AttachmentFormatTag, AttachmentTypeIcon } from './AttachmentBits';
import { FileTypeIcon } from './FileTypeIcon';
import { OverlayScrollArea } from './OverlayScrollArea';

interface AttachmentPreviewModalProps {
  attachment: PreviewableAttachment | null;
  allAttachments?: PreviewableAttachment[];
  agentId?: string;
  agentName?: string;
  workflowContext?: PreviewWorkflowContext;
  onClose: () => void;
  onSelectAttachment?: (att: PreviewableAttachment) => void;
}

const CATEGORY_ORDER: AttachmentGroupCategory[] = ['合同', '发票', '证明', '其他'];

const CATEGORY_META: Record<
  AttachmentGroupCategory,
  { label: string; accentClass: string; Icon: LucideIcon }
> = {
  合同: {
    label: '合同',
    accentClass: 'text-t-accent',
    Icon: FileCheck2,
  },
  发票: {
    label: '发票',
    accentClass: 'text-t-warn',
    Icon: Receipt,
  },
  证明: {
    label: '证明',
    accentClass: 'text-t-ok',
    Icon: ShieldCheck,
  },
  其他: {
    label: '其他',
    accentClass: 'text-t-text-3',
    Icon: Paperclip,
  },
};

const groupResultCache = new Map<string, AttachmentGroupItem[]>();

export function getAttachmentPreviewKey(att: PreviewableAttachment): string {
  return `${att.name}::${att.sizeLabel || ''}`;
}

export function AttachmentPreviewModal({
  attachment,
  allAttachments = [],
  workflowContext,
  onClose,
  onSelectAttachment,
}: AttachmentPreviewModalProps) {
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(
    null
  );
  const [imgBroken, setImgBroken] = useState(false);
  const [imageZoomed, setImageZoomed] = useState(false);
  const [localActive, setLocalActive] = useState<PreviewableAttachment | null>(attachment);
  const [classifying, setClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);
  const [groupItems, setGroupItems] = useState<AttachmentGroupItem[]>([]);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<
    'ALL' | AttachmentGroupCategory
  >('ALL');

  useEffect(() => {
    setLocalActive(attachment);
  }, [attachment]);

  const activeAttachment = localActive ?? attachment;

  const uniqueAttachments = useMemo(() => {
    const map = new Map<string, PreviewableAttachment>();
    const pushItem = (item: PreviewableAttachment | null | undefined) => {
      if (!item || !item.name) return;
      const key = getAttachmentPreviewKey(item);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, item);
      } else {
        // Merge richer client fields (e.g. dataUrl / textSnippet) when duplicate exists
        map.set(key, {
          ...existing,
          ...item,
          dataUrl: item.dataUrl || existing.dataUrl,
          textSnippet: item.textSnippet || existing.textSnippet,
          mimeType: item.mimeType || existing.mimeType,
          kind: item.kind || existing.kind,
        });
      }
    };
    for (const item of allAttachments) {
      pushItem(item);
    }
    if (attachment) {
      pushItem(attachment);
    }
    return Array.from(map.values());
  }, [allAttachments, attachment]);

  const isMultiAttachment = Boolean(attachment && uniqueAttachments.length > 1);

  const cacheKey = useMemo(() => {
    if (!isMultiAttachment) return '';
    const sig = uniqueAttachments
      .map(
        (a) =>
          `${getAttachmentPreviewKey(a)}:${a.name}:${a.textSnippet?.length || 0}:${
            a.dataUrl ? 1 : 0
          }`
      )
      .sort()
      .join('|');
    return `${workflowContext?.workflowCode || ''}::${sig}`;
  }, [isMultiAttachment, uniqueAttachments, workflowContext?.workflowCode]);

  const runClassification = useCallback(
    async (bypassCache = false) => {
      if (!isMultiAttachment || !cacheKey) return;
      if (!bypassCache) {
        const cached = groupResultCache.get(cacheKey);
        if (cached) {
          setGroupItems(cached);
          setClassifyError(null);
          return;
        }
      }

      setClassifying(true);
      setClassifyError(null);
      try {
        const payload = uniqueAttachments.map((att) => ({
          attachmentKey: getAttachmentPreviewKey(att),
          name: att.name,
          kind: att.kind,
          mimeType: att.mimeType,
          sizeLabel: att.sizeLabel,
          textSnippet: att.textSnippet,
          dataUrl: att.dataUrl,
        }));
        const data = await apiFetchJson<{ groups: AttachmentGroupItem[] }>(
          '/api/attachments/classify-groups',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              attachments: payload,
              workflowContext,
            }),
          },
          'AI 附件分组失败'
        );
        const groups = Array.isArray(data.groups) ? data.groups : [];
        groupResultCache.set(cacheKey, groups);
        setGroupItems(groups);
      } catch (err) {
        setClassifyError(
          err instanceof Error ? err.message : 'AI 附件分组暂不可用，请重试。'
        );
      } finally {
        setClassifying(false);
      }
    },
    [isMultiAttachment, cacheKey, uniqueAttachments, workflowContext]
  );

  useEffect(() => {
    if (!attachment) {
      setGroupItems((prev) => (prev.length === 0 ? prev : []));
      setClassifyError((prev) => (prev === null ? prev : null));
      setActiveCategoryFilter('ALL');
      return;
    }
    if (isMultiAttachment) {
      void runClassification(false);
    } else {
      // Keep the same empty references; a fresh [] here re-renders and, because
      // runClassification changes identity with the default allAttachments array,
      // would re-run this effect forever.
      setGroupItems((prev) => (prev.length === 0 ? prev : []));
      setClassifyError((prev) => (prev === null ? prev : null));
    }
  }, [attachment, isMultiAttachment, runClassification]);

  useEffect(() => {
    setNaturalSize(null);
    setImgBroken(false);
    setImageZoomed(false);
  }, [activeAttachment]);

  const groupMetaByKey = useMemo(() => {
    const map = new Map<string, AttachmentGroupItem>();
    for (const item of groupItems) {
      map.set(item.attachmentKey, item);
    }
    return map;
  }, [groupItems]);

  const groupedSections = useMemo(() => {
    if (!isMultiAttachment || groupItems.length === 0) return [];
    const buckets: Record<
      AttachmentGroupCategory,
      Array<{ att: PreviewableAttachment; meta: AttachmentGroupItem }>
    > = {
      合同: [],
      发票: [],
      证明: [],
      其他: [],
    };
    for (const att of uniqueAttachments) {
      const key = getAttachmentPreviewKey(att);
      const meta = groupMetaByKey.get(key) || {
        attachmentKey: key,
        name: att.name,
        category: '其他',
        reason: '辅助参考材料',
      };
      buckets[meta.category].push({ att, meta });
    }
    return CATEGORY_ORDER.map((category) => ({
      category,
      items: buckets[category],
    })).filter((section) => section.items.length > 0);
  }, [isMultiAttachment, groupItems.length, uniqueAttachments, groupMetaByKey]);

  const displayedAttachments = useMemo(() => {
    if (activeCategoryFilter === 'ALL' || groupedSections.length <= 1) {
      return uniqueAttachments;
    }
    const targetSection = groupedSections.find((s) => s.category === activeCategoryFilter);
    return targetSection ? targetSection.items.map((item) => item.att) : uniqueAttachments;
  }, [activeCategoryFilter, groupedSections, uniqueAttachments]);

  const activeKey = activeAttachment ? getAttachmentPreviewKey(activeAttachment) : '';
  const activeNavIdx = useMemo(() => {
    if (!activeKey) return -1;
    const idx = displayedAttachments.findIndex(
      (item) => getAttachmentPreviewKey(item) === activeKey
    );
    return idx >= 0 ? idx : 0;
  }, [displayedAttachments, activeKey]);

  const handleSelectItem = useCallback(
    (att: PreviewableAttachment) => {
      setLocalActive(att);
      onSelectAttachment?.(att);
    },
    [onSelectAttachment]
  );

  const canGoPrev = isMultiAttachment && activeNavIdx > 0;
  const canGoNext =
    isMultiAttachment && activeNavIdx >= 0 && activeNavIdx < displayedAttachments.length - 1;

  const handleGoPrev = useCallback(() => {
    if (!canGoPrev) return;
    const target = displayedAttachments[activeNavIdx - 1];
    if (target) handleSelectItem(target);
  }, [canGoPrev, displayedAttachments, activeNavIdx, handleSelectItem]);

  const handleGoNext = useCallback(() => {
    if (!canGoNext) return;
    const target = displayedAttachments[activeNavIdx + 1];
    if (target) handleSelectItem(target);
  }, [canGoNext, displayedAttachments, activeNavIdx, handleSelectItem]);

  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (canGoPrev) {
          e.preventDefault();
          handleGoPrev();
        }
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (canGoNext) {
          e.preventDefault();
          handleGoNext();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose, canGoPrev, canGoNext, handleGoPrev, handleGoNext]);

  const activeGroupMeta = activeAttachment
    ? groupMetaByKey.get(getAttachmentPreviewKey(activeAttachment)) ?? null
    : null;

  const isImage = activeAttachment ? isImageAttachment(activeAttachment) : false;
  const hasImagePreview = Boolean(isImage && activeAttachment?.dataUrl && !imgBroken);

  const docSummary = useMemo(() => {
    if (!activeAttachment || hasImagePreview) return null;
    return buildDocumentPreviewSummary(activeAttachment, workflowContext);
  }, [activeAttachment, hasImagePreview, workflowContext]);

  if (!attachment || !activeAttachment || typeof document === 'undefined') return null;

  const downloadHref =
    activeAttachment.dataUrl ||
    (activeAttachment.textSnippet
      ? `data:text/plain;charset=utf-8,${encodeURIComponent(activeAttachment.textSnippet)}`
      : undefined);

  const activeFormatMeta = getAttachmentFormatMeta(
    activeAttachment.name,
    activeAttachment.mimeType
  );
  const activeFormatTag = (
    <AttachmentFormatTag name={activeAttachment.name} mimeType={activeAttachment.mimeType} />
  );
  const pdfPreviewable = isPdfPreviewable(activeAttachment);
  const activeTable = buildAttachmentTable(activeAttachment);
  const structuredPreview =
    !hasImagePreview && !pdfPreviewable && !activeTable
      ? buildStructuredPreview(activeAttachment, workflowContext)
      : null;
  const plainTextPreview =
    activeFormatMeta.format === 'text' ||
    activeFormatMeta.format === 'markdown' ||
    activeFormatMeta.format === 'json'
      ? formatAttachmentText(activeAttachment)
      : null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`预览附件 ${activeAttachment.name}`}
      data-testid="attachment-preview-sheet"
      onClick={onClose}
      className="fixed inset-0 z-[9990] bg-transparent pt-8 sm:pt-9 flex flex-col"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex-1 min-h-0 w-full bg-t-surface rounded-t-2xl border-t border-t-border-strong/80 shadow-[0_-10px_38px_-10px_rgba(15,23,42,0.14)] dark:shadow-[0_-14px_44px_-8px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col animate-panel-enter"
      >
        {/* Clean Near-Fullscreen Top Header */}
        <header className="h-12 px-4 sm:px-5 border-b border-t-border/80 flex items-center justify-between gap-3 bg-t-surface shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <AttachmentTypeIcon
              name={activeAttachment.name}
              mimeType={activeAttachment.mimeType}
              className="w-5 h-5 shrink-0"
            />
            <div className="min-w-0 flex items-center gap-2 flex-wrap">
              <span className="text-[13px] font-semibold text-t-text truncate max-w-[36vw]">
                {activeAttachment.name}
              </span>
              {activeFormatTag}
              {activeAttachment.origin === 'mention' && (
                <span className="shrink-0 rounded bg-t-warn-soft px-1.5 py-0.5 text-[11px] font-medium text-t-warn">
                  正文提及
                </span>
              )}
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-t-muted font-mono tabular-nums">
                <span>{activeAttachment.sizeLabel || '未知体积'}</span>
                {hasImagePreview && naturalSize && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {naturalSize.width} × {naturalSize.height}
                    </span>
                  </>
                )}
                {!hasImagePreview && docSummary && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{docSummary.formatLabel}</span>
                  </>
                )}
                {activeGroupMeta && groupedSections.length > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-sans font-medium ${
                        CATEGORY_META[activeGroupMeta.category].accentClass
                      }`}
                    >
                      {activeGroupMeta.category}
                    </span>
                  </>
                )}
                {activeAttachment.uploadedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeAttachment.uploadedAt}</span>
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isMultiAttachment && (
              <span
                data-testid="attachment-preview-counter"
                className="px-2 py-0.5 text-xs font-mono tabular-nums text-t-muted select-none"
              >
                {activeNavIdx + 1}/{displayedAttachments.length}
              </span>
            )}

            {hasImagePreview && (
              <button
                type="button"
                onClick={() => setImageZoomed((z) => !z)}
                aria-label={imageZoomed ? '适应屏幕大小' : '查看原图尺寸'}
                title={imageZoomed ? '适应屏幕大小' : '查看原图尺寸'}
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer"
              >
                {imageZoomed ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            )}

            {downloadHref && (
              <a
                href={downloadHref}
                download={activeAttachment.name}
                title={hasImagePreview ? '下载原图' : '下载文件'}
                aria-label={hasImagePreview ? '下载原图' : '下载文件'}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 text-[11.5px] font-medium text-t-text-2 hover:text-t-accent bg-t-subtle hover:bg-t-accent-soft border border-t-border rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {hasImagePreview ? '下载原图' : '下载文件'}
                </span>
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 inline-flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated rounded-lg transition-colors cursor-pointer"
              aria-label="关闭预览"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Streamlined Left Quick Switcher */}
          {isMultiAttachment && (
            <aside
              aria-label="附件快速切换列表"
              data-testid="attachment-preview-sidebar"
              className="w-full md:w-[208px] lg:w-[224px] max-h-[140px] md:max-h-none shrink-0 border-b md:border-b-0 md:border-r border-t-border/75 bg-t-subtle/60 flex flex-col min-h-0"
            >
              <div className="px-2.5 py-2 border-b border-t-border/65 flex items-center justify-between gap-1.5 shrink-0">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-t-text-2 min-w-0">
                  <span className="truncate">全部文件</span>
                  <span className="font-mono text-[11px] font-normal tabular-nums text-t-muted">
                    {uniqueAttachments.length}
                  </span>
                </div>
              </div>

              {/* Compact Category Filter Strip (only shown when > 1 distinct category exists) */}
              {groupedSections.length > 1 && (
                <div className="px-2 py-1.5 border-b border-t-border/60 flex items-center gap-1 overflow-x-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveCategoryFilter('ALL')}
                    className={`px-2 py-0.5 text-[10.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeCategoryFilter === 'ALL'
                        ? 'bg-t-cta text-white'
                        : 'text-t-text-3 hover:text-t-text hover:bg-t-elevated'
                    }`}
                  >
                    全部 {uniqueAttachments.length}
                  </button>
                  {groupedSections.map((sec) => {
                    const active = activeCategoryFilter === sec.category;
                    return (
                      <button
                        key={sec.category}
                        type="button"
                        onClick={() => setActiveCategoryFilter(sec.category)}
                        className={`px-2 py-0.5 text-[10.5px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-t-cta text-white'
                            : 'text-t-text-3 hover:text-t-text hover:bg-t-elevated'
                        }`}
                      >
                        {sec.category} {sec.items.length}
                      </button>
                    );
                  })}
                </div>
              )}

              {classifyError && (
                <div className="mx-2 mt-2 px-2 py-1.5 rounded-lg bg-t-danger-soft border border-t-danger-border text-[10.5px] text-t-danger flex items-center justify-between gap-1.5 shrink-0">
                  <span className="inline-flex items-center gap-1 truncate">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span className="truncate">分类失败</span>
                  </span>
                  <button
                    type="button"
                    disabled={classifying}
                    onClick={() => void runClassification(true)}
                    className="font-medium underline cursor-pointer disabled:opacity-45 shrink-0"
                  >
                    重试
                  </button>
                </div>
              )}

              {/* Compact Single-Line Item List */}
              <OverlayScrollArea className="flex-1" viewportClassName="p-1.5 space-y-0.5">
                {displayedAttachments.map((att) => {
                  const key = getAttachmentPreviewKey(att);
                  const isSelected = key === activeKey;
                  const thumbIsImage = isImageAttachment(att) && Boolean(att.dataUrl);
                  const meta = groupMetaByKey.get(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => handleSelectItem(att)}
                      title={`${att.name}${att.sizeLabel ? ` (${att.sizeLabel})` : ''}`}
                      className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-2 ${
                        isSelected
                          ? 'bg-t-accent-soft text-t-accent font-semibold'
                          : 'text-t-text-2 hover:bg-t-elevated/75 hover:text-t-text'
                      }`}
                    >
                      {thumbIsImage ? (
                        <img
                          src={att.dataUrl}
                          alt=""
                          className={`w-6 h-6 rounded object-cover shrink-0 border ${
                            isSelected ? 'border-t-accent/50' : 'border-t-border'
                          }`}
                        />
                      ) : (
                        <AttachmentTypeIcon
                          name={att.name}
                          mimeType={att.mimeType}
                          className="w-4 h-4 shrink-0"
                        />
                      )}
                      <span className="text-xs truncate flex-1">{att.name}</span>
                      {groupedSections.length > 1 && meta && (
                        <span className="text-[10px] text-t-muted shrink-0">
                          {meta.category}
                        </span>
                      )}
                    </button>
                  );
                })}
              </OverlayScrollArea>
            </aside>
          )}

          {/* Right Stage: Airy Canvas + Floating Prev/Next Arrows */}
          <div className="relative flex-1 min-w-0 flex flex-col overflow-hidden bg-t-surface">
            {canGoPrev && (
              <button
                type="button"
                onClick={handleGoPrev}
                aria-label="上一个文件"
                title="上一个 (←)"
                data-testid="attachment-preview-prev"
                className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-t-surface/95 hover:bg-t-surface text-t-text-2 hover:text-t-text border border-t-border-strong/80 shadow-[0_4px_14px_rgba(15,23,42,0.10)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.45)] items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}

            {canGoNext && (
              <button
                type="button"
                onClick={handleGoNext}
                aria-label="下一个文件"
                title="下一个 (→)"
                data-testid="attachment-preview-next"
                className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-t-surface/95 hover:bg-t-surface text-t-text-2 hover:text-t-text border border-t-border-strong/80 shadow-[0_4px_14px_rgba(15,23,42,0.10)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.45)] items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}

            {hasImagePreview ? (
              <div
                className={`flex-1 overflow-auto bg-t-surface flex ${
                  imageZoomed
                    ? 'items-start justify-start p-6 sm:p-10'
                    : 'items-center justify-center p-6 sm:p-12'
                }`}
              >
                <img
                  src={activeAttachment.dataUrl}
                  alt={activeAttachment.name}
                  referrerPolicy="no-referrer"
                  onClick={() => setImageZoomed((z) => !z)}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth && img.naturalHeight) {
                      setNaturalSize({
                        width: img.naturalWidth,
                        height: img.naturalHeight,
                      });
                    }
                  }}
                  onError={() => setImgBroken(true)}
                  title={imageZoomed ? '点击适应屏幕' : '点击放大原图'}
                  className={`rounded-lg transition-transform duration-150 ${
                    imageZoomed
                      ? 'max-w-none max-h-none cursor-zoom-out shadow-md'
                      : 'max-w-full max-h-full object-contain cursor-zoom-in shadow-[0_2px_20px_rgba(15,23,42,0.06)] dark:shadow-[0_4px_26px_rgba(0,0,0,0.4)]'
                  }`}
                />
              </div>
            ) : pdfPreviewable ? (
              <div className="flex-1 min-h-0 flex flex-col bg-t-subtle/60 p-3 sm:p-5">
                <div className="flex-1 min-h-0 rounded-xl border border-t-border bg-t-surface overflow-hidden flex flex-col shadow-2xs">
                  <div className="px-4 py-2 bg-t-subtle/80 border-b border-t-border flex items-center justify-between gap-2 text-[11px] text-t-text-3 shrink-0">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <FileTypeIcon kind="pdf" className="w-4 h-4" />
                      PDF 原件预览
                    </span>
                    <span className="font-mono text-[11px] text-t-muted">内嵌渲染 · 可滚动</span>
                  </div>
                  <iframe
                    src={activeAttachment.dataUrl}
                    title={activeAttachment.name}
                    className="flex-1 w-full bg-white"
                  />
                </div>
              </div>
            ) : activeTable ? (
              <div className="flex-1 overflow-auto bg-t-subtle/45 p-4 sm:p-6">
                <div className="mx-auto w-full max-w-[1120px] rounded-xl border border-t-border bg-t-surface overflow-hidden shadow-2xs">
                  <div className="px-4 py-2.5 bg-t-shell/70 border-b border-t-border flex items-center justify-between gap-2 text-[11px] text-t-text-3">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <AttachmentTypeIcon
                        name={activeAttachment.name}
                        mimeType={activeAttachment.mimeType}
                        className="w-4 h-4"
                      />
                      表格预览
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-t-muted">
                      {activeTable.rows.length} 行 × {activeTable.columns.length} 列
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-t-elevated/85 text-t-text-3 text-[11px]">
                          {activeTable.columns.map((col, idx) => (
                            <th
                              key={`${col}-${idx}`}
                              className="px-3.5 py-2 text-left font-semibold border-b border-t-border whitespace-nowrap"
                            >
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeTable.rows.map((row, rowIdx) => (
                          <tr
                            key={rowIdx}
                            className="odd:bg-t-surface even:bg-t-subtle/60 hover:bg-t-elevated/60 transition-colors"
                          >
                            {row.map((cell, cellIdx) => (
                              <td
                                key={cellIdx}
                                className="px-3.5 py-2 border-b border-t-border/70 text-t-text align-top max-w-[280px] truncate"
                                title={cell}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : plainTextPreview ? (
              <OverlayScrollArea className="flex-1" viewportClassName="bg-t-subtle/45 p-4 sm:p-6">
                <div className="mx-auto w-full max-w-[920px] rounded-2xl border border-t-border bg-t-surface overflow-hidden shadow-2xs">
                  <div className="px-4 py-2.5 bg-t-shell/70 border-b border-t-border text-[11px] text-t-text-3 font-medium">
                    文本预览 · {activeFormatMeta.fullLabel}
                  </div>
                  <pre className="px-5 py-4 text-xs leading-relaxed font-mono text-t-text whitespace-pre-wrap break-words">
                    {plainTextPreview}
                  </pre>
                </div>
              </OverlayScrollArea>
            ) : structuredPreview ? (
              <OverlayScrollArea className="flex-1" viewportClassName="bg-t-subtle/45 p-4 sm:p-6">
                <div className="mx-auto w-full max-w-[880px] rounded-2xl border border-t-border bg-t-surface overflow-hidden shadow-2xs">
                  <div className="px-5 py-3.5 border-b border-t-border bg-t-accent-soft/50">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-t-text">
                        {structuredPreview.title}
                      </span>
                      {activeFormatTag}
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-t-text-3">
                      {structuredPreview.caption}
                    </p>
                  </div>
                  {structuredPreview.table && (
                    <div className="overflow-x-auto border-b border-t-border">
                      <table className="w-full text-[11.5px] border-collapse">
                        <thead>
                          <tr className="bg-t-elevated/80 text-t-text-3">
                            {structuredPreview.table.columns.map((col, idx) => (
                              <th
                                key={`${col}-${idx}`}
                                className="px-4 py-2 text-left font-medium border-b border-t-border whitespace-nowrap"
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {structuredPreview.table.rows.map((row, rowIdx) => (
                            <tr key={rowIdx} className="odd:bg-t-surface even:bg-t-subtle/60">
                              {row.map((cell, cellIdx) => (
                                <td
                                  key={cellIdx}
                                  className="px-4 py-2 border-b border-t-border/70 text-t-text align-top max-w-[240px] truncate"
                                  title={cell}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="divide-y divide-t-border/75">
                    {structuredPreview.sections.map((section) => (
                      <section key={section.heading} className="px-5 py-3.5">
                        <h4 className="text-xs font-semibold text-t-text">{section.heading}</h4>
                        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
                          {section.fields.map((field) => (
                            <div
                              key={`${section.heading}-${field.label}`}
                              className="flex items-baseline gap-2.5 text-xs min-w-0"
                            >
                              <dt className="w-[86px] shrink-0 text-t-muted">{field.label}</dt>
                              <dd className="min-w-0 flex-1 text-t-text break-words">
                                {field.value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    ))}
                  </div>
                </div>
              </OverlayScrollArea>
            ) : (
              docSummary && (
                <OverlayScrollArea className="flex-1" viewportClassName="bg-t-subtle/45 p-4 sm:p-6">
                  <div className="mx-auto w-full max-w-[880px] rounded-2xl border border-t-border bg-t-surface overflow-hidden shadow-2xs">
                    {/* Key Attributes Strip */}
                    <div className="grid grid-cols-3 border-b border-t-border divide-x divide-t-border bg-t-surface">
                      {docSummary.metrics.map((m) => (
                        <div key={m.label} className="px-4 py-3 min-w-0">
                          <div className="text-[11px] text-t-muted">{m.label}</div>
                          <div className="mt-0.5 text-xs font-medium font-mono tabular-nums text-t-text truncate">
                            {m.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* AI Group Rationale when grouped */}
                    {activeGroupMeta && (
                      <div className="px-5 py-2.5 border-b border-t-border bg-t-accent-soft/50 flex items-center gap-2 text-xs">
                        <span
                          className={`font-semibold shrink-0 ${
                            CATEGORY_META[activeGroupMeta.category].accentClass
                          }`}
                        >
                          AI 归类：{activeGroupMeta.category}
                        </span>
                        <span aria-hidden="true" className="text-t-muted/50">
                          ·
                        </span>
                        <span className="text-t-text-3">{activeGroupMeta.reason}</span>
                      </div>
                    )}

                    {/* Concise Summary */}
                    <div className="px-5 py-4 space-y-2.5">
                      <div className="text-xs font-semibold text-t-text">文档摘要</div>
                      <ul className="space-y-1.5 text-xs text-t-text-2 leading-relaxed">
                        {docSummary.summaryLines.map((line, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span
                              aria-hidden="true"
                              className="mt-1.5 w-1 h-1 rounded-full bg-t-accent shrink-0"
                            />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Local Text Excerpt */}
                    {docSummary.excerpt ? (
                      <div className="px-5 py-3.5 border-t border-t-border bg-t-input space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-t-muted">
                          <span className="font-medium text-t-text">正文片段预览</span>
                          <span className="font-mono tabular-nums">
                            {docSummary.excerpt.length} 字符
                          </span>
                        </div>
                        <OverlayScrollArea autoHeight viewportClassName="max-h-[340px]">
                          <pre className="text-xs text-t-text font-mono whitespace-pre-wrap break-words leading-relaxed">
                            {docSummary.excerpt}
                          </pre>
                        </OverlayScrollArea>
                      </div>
                    ) : (
                      <div className="px-5 py-3 border-t border-t-border bg-t-input text-[11px] text-t-muted">
                        本地轻量预览模式：已展示基础属性与摘要信息。
                      </div>
                    )}
                  </div>
                </OverlayScrollArea>
              )
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
