import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Receipt,
  RefreshCw,
  ShieldCheck,
  X,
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
import { AgentBotAvatar } from './AgentBotAvatar';
import { AttachmentFormatTag, AttachmentTypeIcon } from './AttachmentBits';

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
  { label: string; accentClass: string; Icon: typeof FileText }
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
  agentId,
  agentName,
  workflowContext,
  onClose,
  onSelectAttachment,
}: AttachmentPreviewModalProps) {
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(
    null
  );
  const [imgBroken, setImgBroken] = useState(false);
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
  }, [activeAttachment]);

  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose]);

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

  const visibleSections = useMemo(() => {
    if (activeCategoryFilter === 'ALL') return groupedSections;
    return groupedSections.filter((s) => s.category === activeCategoryFilter);
  }, [groupedSections, activeCategoryFilter]);

  const activeGroupMeta = activeAttachment
    ? groupMetaByKey.get(getAttachmentPreviewKey(activeAttachment)) ?? null
    : null;

  const isImage = activeAttachment ? isImageAttachment(activeAttachment) : false;
  const hasImagePreview = Boolean(isImage && activeAttachment?.dataUrl && !imgBroken);

  const docSummary = useMemo(() => {
    if (!activeAttachment || hasImagePreview) return null;
    return buildDocumentPreviewSummary(activeAttachment, workflowContext);
  }, [activeAttachment, hasImagePreview, workflowContext]);

  if (!attachment || !activeAttachment) return null;

  const activeKey = getAttachmentPreviewKey(activeAttachment);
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

  const handleSelectItem = (att: PreviewableAttachment) => {
    setLocalActive(att);
    onSelectAttachment?.(att);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`预览附件 ${activeAttachment.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 dark:bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-4 animate-panel-enter"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${
          isMultiAttachment
            ? 'max-w-5xl'
            : hasImagePreview
            ? 'max-w-3xl'
            : 'max-w-2xl'
        } w-full bg-t-surface rounded-xl overflow-hidden border border-t-border-strong shadow-xl flex flex-col max-h-[88vh]`}
      >
        {/* Top Modal Header */}
        <div className="px-4 py-3 border-b border-t-border flex items-center justify-between gap-3 bg-t-shell shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            {isImage ? (
              <ImageIcon className="w-4 h-4 text-t-accent shrink-0" />
            ) : (
              <FileText className="w-4 h-4 text-t-accent shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-semibold text-t-text truncate">
                  {activeAttachment.name}
                </span>
                {activeFormatTag}
                {activeAttachment.origin === 'mention' && (
                  <span className="shrink-0 rounded bg-t-warn-soft px-1.5 py-0.5 text-[11px] font-medium text-t-warn">
                    正文提及
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-t-muted font-mono tabular-nums">
                <span>{activeAttachment.sizeLabel || '未知体积'}</span>
                {hasImagePreview && naturalSize && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {naturalSize.width} × {naturalSize.height} px
                    </span>
                  </>
                )}
                {!hasImagePreview && docSummary && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{docSummary.formatLabel}</span>
                  </>
                )}
                {activeGroupMeta && (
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
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {downloadHref && (
              <a
                href={downloadHref}
                download={activeAttachment.name}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-t-accent bg-t-accent-soft hover:bg-t-accent-soft border border-t-accent-border rounded-md transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{hasImagePreview ? '下载原图' : '下载文件'}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-t-muted hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.06] rounded-md transition-colors cursor-pointer"
              aria-label="关闭预览"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Main Area */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left AI Grouping Sidebar when multiple attachments exist */}
          {isMultiAttachment && (
            <aside
              aria-label="AI 附件自动分组列表"
              className="w-full md:w-[292px] max-h-[240px] md:max-h-none shrink-0 border-b md:border-b-0 md:border-r border-t-border bg-t-input flex flex-col min-h-0"
            >
              <div className="px-3.5 py-2.5 border-b border-t-border bg-t-surface flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-t-text min-w-0">
                  <AgentBotAvatar
                    agentId={agentId}
                    agentName={agentName}
                    size={18}
                    thinking={classifying}
                  />
                  <span className="truncate">AI 类型分组</span>
                  <span className="text-[11px] font-mono tabular-nums font-normal text-t-muted">
                    · {uniqueAttachments.length}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={classifying}
                  onClick={() => void runClassification(true)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-t-text-3 hover:text-t-accent hover:bg-t-elevated rounded transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  title="重新由 AI 分组"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${classifying ? 'animate-spin text-t-accent' : ''}`}
                  />
                  <span>重新分组</span>
                </button>
              </div>

              {/* Category Filter Strip (after classification completes) */}
              {groupedSections.length > 1 && (
                <div className="px-2.5 py-1.5 border-b border-t-border bg-t-input flex items-center gap-1 overflow-x-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveCategoryFilter('ALL')}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeCategoryFilter === 'ALL'
                        ? 'bg-t-cta text-white'
                        : 'text-t-text-3 hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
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
                        className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-t-cta text-white'
                            : 'text-t-text-3 hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {sec.category} {sec.items.length}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Grouped Attachment List */}
              <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
                {classifying && (
                  <div className="px-2.5 py-2 rounded-md bg-t-accent-soft border border-t-accent-border flex items-center gap-2 text-[11px] text-t-accent">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>正在按合同、发票、证明自动分组...</span>
                  </div>
                )}

                {classifyError && (
                  <div className="px-2.5 py-2 rounded-md bg-t-danger-soft border border-t-danger-border text-[11px] text-t-danger space-y-1.5">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span className="leading-snug">{classifyError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void runClassification(true)}
                      className="px-2 py-0.5 text-[11px] font-medium text-t-text bg-t-surface hover:bg-t-elevated border border-t-danger-border rounded cursor-pointer"
                    >
                      重试 AI 分组
                    </button>
                  </div>
                )}

                {visibleSections.length > 0 ? (
                  visibleSections.map((section) => {
                    const { label, accentClass, Icon } = CATEGORY_META[section.category];
                    return (
                      <div key={section.category} className="space-y-1">
                        <div className="px-1.5 pb-1 border-b border-t-border flex items-center justify-between text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${accentClass}`}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span>{label}</span>
                          </span>
                          <span className="font-mono tabular-nums text-t-muted">
                            {section.items.length}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {section.items.map(({ att, meta }) => {
                            const key = getAttachmentPreviewKey(att);
                            const isSelected = key === activeKey;
                            const thumbIsImage =
                              isImageAttachment(att) && Boolean(att.dataUrl);
                            return (
                              <button
                                key={key}
                                type="button"
                                onClick={() => handleSelectItem(att)}
                                className={`w-full text-left p-2 rounded-md border transition-colors cursor-pointer flex items-start gap-2 ${
                                  isSelected
                                    ? 'bg-t-accent-soft border-t-accent/40 text-t-text'
                                    : 'bg-t-surface border-t-border hover:border-t-accent/50 text-t-text-2'
                                }`}
                              >
                                {thumbIsImage ? (
                                  <img
                                    src={att.dataUrl}
                                    alt={att.name}
                                    className="w-8 h-8 rounded object-cover border border-t-border-strong shrink-0 mt-0.5"
                                  />
                                ) : (
                                  <AttachmentTypeIcon
                                    name={att.name}
                                    mimeType={att.mimeType}
                                    className="w-4 h-4 shrink-0 mt-0.5"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span
                                      className={`text-xs truncate ${
                                        isSelected ? 'font-semibold text-t-text' : 'font-medium'
                                      }`}
                                    >
                                      {att.name}
                                    </span>
                                    <AttachmentFormatTag name={att.name} mimeType={att.mimeType} />
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-t-muted line-clamp-2 leading-snug">
                                    {meta.reason}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="space-y-1">
                    {uniqueAttachments.map((att) => {
                      const key = getAttachmentPreviewKey(att);
                      const isSelected = key === activeKey;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectItem(att)}
                          className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-t-accent-soft border-t-accent/40 text-t-text'
                              : 'bg-t-surface border-t-border hover:border-t-accent/50 text-t-text-2'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <AttachmentTypeIcon name={att.name} mimeType={att.mimeType} className="w-3.5 h-3.5" />
                            <span className="text-xs font-medium truncate">{att.name}</span>
                            <AttachmentFormatTag name={att.name} mimeType={att.mimeType} />
                            {att.origin === 'mention' && (
                              <span className="shrink-0 rounded bg-t-warn-soft px-1 py-0.5 text-[11px] font-medium text-t-warn">
                                提及
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-t-muted shrink-0">
                            {att.sizeLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Right Active Attachment Content */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-t-surface">
            {hasImagePreview ? (
              <div className="flex-1 overflow-auto flex flex-col">
                {activeGroupMeta && (
                  <div className="px-4 py-2 border-b border-t-border bg-t-input flex items-center gap-2 text-[11px] text-t-text-3 shrink-0">
                    <span
                      className={`font-semibold ${
                        CATEGORY_META[activeGroupMeta.category].accentClass
                      }`}
                    >
                      {activeGroupMeta.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{activeGroupMeta.reason}</span>
                  </div>
                )}
                <div className="p-4 bg-[#0B0F17] flex items-center justify-center overflow-auto flex-1">
                  <img
                    src={activeAttachment.dataUrl}
                    alt={activeAttachment.name}
                    referrerPolicy="no-referrer"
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
                    className="max-w-full max-h-[68vh] object-contain rounded"
                  />
                </div>
              </div>
            ) : pdfPreviewable ? (
              <div className="flex-1 min-h-0 flex flex-col bg-[#1E293B]">
                <div className="px-4 py-2 bg-t-input border-b border-t-border flex items-center justify-between gap-2 text-[11px] text-t-text-3 shrink-0">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <FileText className="w-3.5 h-3.5 text-t-danger" />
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
            ) : activeTable ? (
              <div className="flex-1 overflow-auto bg-t-surface">
                <div className="sticky top-0 z-10 px-4 py-2 bg-t-input border-b border-t-border flex items-center justify-between gap-2 text-[11px] text-t-text-3">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <AttachmentTypeIcon name={activeAttachment.name} mimeType={activeAttachment.mimeType} className="w-3.5 h-3.5" />
                    表格预览
                  </span>
                  <span className="font-mono text-[11px] text-t-muted">
                    {activeTable.rows.length} 行 × {activeTable.columns.length} 列
                  </span>
                </div>
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-t-elevated text-t-text-3">
                      {activeTable.columns.map((col, idx) => (
                        <th
                          key={`${col}-${idx}`}
                          className="px-3 py-1.5 text-left font-medium border-b border-t-border whitespace-nowrap sticky top-[33px] bg-t-elevated"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeTable.rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="odd:bg-t-surface even:bg-t-subtle hover:bg-t-elevated">
                        {row.map((cell, cellIdx) => (
                          <td
                            key={cellIdx}
                            className="px-3 py-1.5 border-b border-t-border text-t-text align-top max-w-[260px] truncate"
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
            ) : plainTextPreview ? (
              <div className="flex-1 overflow-auto bg-t-input">
                <div className="sticky top-0 px-4 py-2 bg-t-surface border-b border-t-border text-[11px] text-t-text-3 font-medium">
                  文本预览 · {activeFormatMeta.fullLabel}
                </div>
                <pre className="px-4 py-3 text-xs leading-relaxed font-mono text-t-text whitespace-pre-wrap break-words">
                  {plainTextPreview}
                </pre>
              </div>
            ) : structuredPreview ? (
              <div className="flex-1 overflow-y-auto bg-t-surface">
                <div className="px-5 py-3 border-b border-t-border bg-t-accent-soft/60">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-t-text">{structuredPreview.title}</span>
                    {activeFormatTag}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-t-text-3">{structuredPreview.caption}</p>
                </div>
                {structuredPreview.table && (
                  <div className="overflow-x-auto border-b border-t-border">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-t-elevated text-t-text-3">
                          {structuredPreview.table.columns.map((col, idx) => (
                            <th key={`${col}-${idx}`} className="px-3 py-1.5 text-left font-medium border-b border-t-border whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {structuredPreview.table.rows.map((row, rowIdx) => (
                          <tr key={rowIdx} className="odd:bg-t-surface even:bg-t-subtle">
                            {row.map((cell, cellIdx) => (
                              <td key={cellIdx} className="px-3 py-1.5 border-b border-t-border text-t-text align-top max-w-[220px] truncate" title={cell}>
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="divide-y divide-t-border">
                  {structuredPreview.sections.map((section) => (
                    <section key={section.heading} className="px-5 py-3">
                      <h4 className="text-[11px] font-semibold text-t-text">{section.heading}</h4>
                      <dl className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                        {section.fields.map((field) => (
                          <div key={`${section.heading}-${field.label}`} className="flex items-baseline gap-2 text-[11px] min-w-0">
                            <dt className="w-[86px] shrink-0 text-t-muted">{field.label}</dt>
                            <dd className="min-w-0 flex-1 text-t-text break-words">{field.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  ))}
                </div>
              </div>
            ) : (
              docSummary && (
                <div className="flex-1 overflow-y-auto bg-t-surface">
                  {/* Key Attributes Strip */}
                  <div className="grid grid-cols-3 border-b border-t-border divide-x divide-t-border bg-t-surface">
                    {docSummary.metrics.map((m) => (
                      <div key={m.label} className="px-4 py-2.5 min-w-0">
                        <div className="text-[11px] text-t-muted">{m.label}</div>
                        <div className="mt-0.5 text-xs font-medium font-mono tabular-nums text-t-text truncate">
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* AI Group Rationale when grouped */}
                  {activeGroupMeta && (
                    <div className="px-5 py-2.5 border-b border-t-border bg-t-accent-soft/60 flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold shrink-0 ${
                          CATEGORY_META[activeGroupMeta.category].accentClass
                        }`}
                      >
                        AI 归类：{activeGroupMeta.category}
                      </span>
                      <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#475569]">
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
                      <pre className="text-xs text-t-text font-mono whitespace-pre-wrap break-words leading-relaxed max-h-[300px] overflow-y-auto">
                        {docSummary.excerpt}
                      </pre>
                    </div>
                  ) : (
                    <div className="px-5 py-3 border-t border-t-border bg-t-input text-[11px] text-t-muted">
                      本地轻量预览模式：已展示基础属性与摘要信息。
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
