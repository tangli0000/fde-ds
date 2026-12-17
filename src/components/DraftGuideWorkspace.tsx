import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Loader2,
  Pause,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  ChatAttachment,
  WorkflowDraftSession,
  WorkflowStep,
} from '../types/workflow';
import {
  buildChatAttachment,
  formatFileSize,
  isImageAttachment,
  MAX_CHAT_ATTACHMENTS,
  MAX_CHAT_FILE_BYTES,
  type PreviewableAttachment,
} from '../utils/chatAttachments';
import { AgentBotAvatar } from './AgentBotAvatar';
import { AgentThinkingCard } from './AgentThinkingCard';
import { AttachmentTypeIcon } from './AttachmentBits';
import { AttachmentPreviewModal } from './AttachmentPreviewModal';
import { AutoGrowTextarea } from './AutoGrowTextarea';
import { ChatComposer } from './ChatComposer';
import { CustomSelect } from './CustomSelect';
import { FileTypeIcon } from './FileTypeIcon';
import { FormattedText, type TextAnchorTarget } from './FormattedText';
import { OverlayScrollArea } from './OverlayScrollArea';
import { evaluateLitigationTriage } from '../mock/engine';
import {
  LITIGATION_PENDING_CONFIG,
  sumMergedDeductedArrears,
} from '../mock/litigationRules';

interface DraftGuideWorkspaceProps {
  draft: WorkflowDraftSession;
  sending: boolean;
  launching: boolean;
  draftError: string | null;
  onUpdateDraft: (updater: (prev: WorkflowDraftSession) => WorkflowDraftSession) => void;
  onSendDraftMessage: (text: string, attachments?: ChatAttachment[]) => Promise<void>;
  onLaunchWorkflow: () => Promise<void>;
  onCancelDraft: () => void;
  onFocusStep?: (stepId: string) => void;
  onOpenExternalStep?: (step: WorkflowStep) => void;
  onStopThinking?: () => void;
}

const STARTER_PROMPTS_BY_AGENT: Record<string, string[]> = {
  'agent-clock': [
    '帮苏州智造发起 260 万货款逾期诉讼时效监控与追偿',
    '先梳理诉讼立案与保全查封的关键期限节点',
    '按当前引导卡信息确认发起正式流程',
  ],
  'agent-counsel': [
    '为华东地区 300 万货款纠纷筛选无利冲律所并派单',
    '律所筛选派单需要校验哪些代理费红线与案由匹配项？',
    '按当前引导卡信息确认发起正式流程',
  ],
  'agent-seal': [
    '发起恒昌案起诉状与授权书用印及合同原件借阅流程',
    '用印与档案借阅需要准备哪些前置材料？',
    '按当前引导卡信息确认发起正式流程',
  ],
  'agent-expense': [
    '发起诉讼受理费垫缴与外聘律师费报销核销流程',
    '诉讼缴费与律师费报销需要关联哪些发票凭证？',
    '按当前引导卡信息确认发起正式流程',
  ],
  'agent-progress': [
    '发起涉诉案件阶段核验与执行进度同步流程',
    '案件进入强制执行或终本阶段需核验哪些节点？',
    '按当前引导卡信息确认发起正式流程',
  ],
  'agent-ledger': [
    '核对本季度结案未结清案件回款台账并生成营收调整依据',
    '法院回款池对账与营收调整依据需要哪些凭证？',
    '按当前引导卡信息确认发起正式流程',
  ],
  'agent-store': [
    '协助门店商务发起 96 万门店欠款诉讼立项与用印',
    '门店诉讼 026–032 阶段需要门店商务准备哪些材料？',
    '按当前引导卡信息确认发起正式流程',
  ],
};

function ProgressiveDraftText({
  text,
  animate,
  resolveStationAnchor,
  resolveMentionAnchor,
  onFocusStep,
}: {
  text: string;
  animate: boolean;
  resolveStationAnchor?: (stationIndex: number) => TextAnchorTarget | undefined;
  resolveMentionAnchor?: (name: string) => TextAnchorTarget | undefined;
  onFocusStep?: (stepId: string) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(animate ? 0 : text.length);

  useEffect(() => {
    if (!animate) {
      setVisibleCount(text.length);
      return;
    }
    setVisibleCount(0);
    const stepSize = Math.max(3, Math.ceil(text.length / 24));
    const timer = window.setInterval(() => {
      setVisibleCount((prev) => {
        const next = prev + stepSize;
        if (next >= text.length) {
          window.clearInterval(timer);
          return text.length;
        }
        return next;
      });
    }, 18);
    return () => window.clearInterval(timer);
  }, [text, animate]);

  const isTyping = animate && visibleCount < text.length;

  return (
    <div>
      <FormattedText
        text={text.slice(0, visibleCount)}
        parseMentions={!isTyping}
        resolveStationAnchor={resolveStationAnchor}
        resolveMentionAnchor={resolveMentionAnchor}
        onFocusStep={onFocusStep}
      />
      {isTyping && (
        <span
          aria-hidden="true"
          className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-t-accent rounded-xs animate-pulse"
        />
      )}
    </div>
  );
}

export function DraftGuideWorkspace({
  draft,
  sending,
  launching,
  draftError,
  onUpdateDraft,
  onSendDraftMessage,
  onLaunchWorkflow,
  onCancelDraft,
  onFocusStep,
  onOpenExternalStep,
  onStopThinking,
}: DraftGuideWorkspaceProps) {
  const resolveStationAnchor = useCallback(
    (stationIndex: number): TextAnchorTarget | undefined => {
      const step = draft.templateWorkflow.steps.find((s) => s.index === stationIndex);
      if (!step) return undefined;
      return {
        stepId: step.id,
        label: `点击定位至第 ${step.index} 站「${step.title}」`,
      };
    },
    [draft.templateWorkflow.steps]
  );

  const resolveMentionAnchor = useCallback(
    (name: string): TextAnchorTarget | undefined => {
      const normalized = name.trim();
      if (!normalized) return undefined;
      const directStep =
        draft.templateWorkflow.steps.find((s) => s.assigneeName === normalized) ||
        draft.templateWorkflow.steps.find(
          (s) => s.assigneeName.includes(normalized) || normalized.includes(s.assigneeName)
        );
      if (directStep) {
        return {
          stepId: directStep.id,
          label: `点击定位 @${normalized} 负责的第 ${directStep.index} 站「${directStep.title}」`,
        };
      }
      if (normalized === draft.agentName || normalized.toLowerCase() === 'superagent') {
        const firstStep = draft.templateWorkflow.steps[0];
        if (firstStep) {
          return {
            stepId: firstStep.id,
            label: `点击预览第 ${firstStep.index} 站「${firstStep.title}」`,
          };
        }
      }
      return undefined;
    },
    [draft.templateWorkflow.steps, draft.agentName]
  );
  const [input, setInput] = useState('');
  const [animatedMsgIds, setAnimatedMsgIds] = useState<Set<string>>(new Set());
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [processingUpload, setProcessingUpload] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [previewAttachment, setPreviewAttachment] =
    useState<PreviewableAttachment | null>(null);
  const [localCardPreviews, setLocalCardPreviews] = useState<
    Record<string, PreviewableAttachment>
  >({});
  const [uploadingCardFiles, setUploadingCardFiles] = useState<
    Array<{
      id: string;
      name: string;
      status: 'uploading' | 'queued';
      uploadProgress: number;
    }>
  >([]);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const activeUploadPromiseRef = useRef<Promise<void> | null>(null);
  const pendingAttachmentsRef = useRef<ChatAttachment[]>([]);
  pendingAttachmentsRef.current = pendingAttachments;
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const seenMsgIdsRef = useRef<Set<string>>(new Set(draft.messages.map((m) => m.id)));
  const lastDraftIdRef = useRef<string>(draft.draftId);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const cardFileInputRef = useRef<HTMLInputElement>(null);
  const chatImageInputRef = useRef<HTMLInputElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (lastDraftIdRef.current !== draft.draftId) {
      lastDraftIdRef.current = draft.draftId;
      seenMsgIdsRef.current = new Set(draft.messages.map((m) => m.id));
      setAnimatedMsgIds(new Set());
      setInput('');
      setPendingAttachments([]);
      setLocalCardPreviews({});
      setUploadNotice(null);
      setComposerExpanded(false);
      return;
    }

    const newlyArrived: string[] = [];
    for (const m of draft.messages) {
      if (!seenMsgIdsRef.current.has(m.id)) {
        seenMsgIdsRef.current.add(m.id);
        if (m.role === 'agent') {
          newlyArrived.push(m.id);
        }
      }
    }
    if (newlyArrived.length > 0) {
      setAnimatedMsgIds((prev) => {
        const next = new Set(prev);
        for (const id of newlyArrived) next.add(id);
        return next;
      });
    }
  }, [draft.draftId, draft.messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [draft.messages.length, sending, draft.draftId]);

  const firstStep = draft.templateWorkflow.steps[0];
  const isManual001 = draft.litigationEntry === 'entry_1_manual';
  const entryTrackLabel =
    draft.litigationTrack === 'store' ? '发起门店自诉' : '发起法务诉讼';
  const selectedContracts = useMemo(() => {
    const pool = draft.candidateContracts ?? [];
    const chosen = new Set(draft.selectedContractCodes ?? []);
    return pool.filter((c) => chosen.has(c.contractCode));
  }, [draft.candidateContracts, draft.selectedContractCodes]);
  const mergedDeductedArrears = useMemo(
    () => sumMergedDeductedArrears(selectedContracts),
    [selectedContracts]
  );
  const previewTriage = useMemo(() => {
    if (!isManual001) return null;
    return evaluateLitigationTriage({
      entry: 'entry_1_manual',
      track: draft.litigationTrack ?? 'legal',
      deductedArrearsAmount: mergedDeductedArrears,
    });
  }, [isManual001, draft.litigationTrack, mergedDeductedArrears]);

  const starterPrompts = useMemo(
    () =>
      STARTER_PROMPTS_BY_AGENT[draft.agentId] || [
        `发起新的${draft.templateWorkflow.category}流程`,
        '先梳理第 1 站需要填报哪些信息',
        '按当前引导卡信息确认发起正式流程',
      ],
    [draft.agentId, draft.templateWorkflow.category]
  );

  const allDraftAttachments = useMemo<PreviewableAttachment[]>(() => {
    const list: PreviewableAttachment[] = [];
    for (const msg of draft.messages) {
      if (msg.attachments && msg.attachments.length > 0) {
        list.push(...msg.attachments);
      }
    }
    if (pendingAttachments.length > 0) {
      list.push(...pendingAttachments);
    }
    for (const file of draft.attachments) {
      list.push(localCardPreviews[file.name] || file);
    }
    return list;
  }, [draft.messages, pendingAttachments, draft.attachments, localCardPreviews]);

  const processChatFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploadNotice(null);

    const remainingSlots = MAX_CHAT_ATTACHMENTS - pendingAttachments.length;
    if (remainingSlots <= 0) {
      setUploadNotice(`单条消息最多上传 ${MAX_CHAT_ATTACHMENTS} 个文件或图片。`);
      return;
    }

    const accepted: File[] = [];
    const warnings: string[] = [];

    for (const f of files) {
      if (accepted.length >= remainingSlots) {
        warnings.push(`超出单次最多 ${MAX_CHAT_ATTACHMENTS} 个附件上限，多余文件已跳过`);
        break;
      }
      if (f.size > MAX_CHAT_FILE_BYTES) {
        warnings.push(`「${f.name}」超过 ${formatFileSize(MAX_CHAT_FILE_BYTES)} 单文件限制，未添加`);
        continue;
      }
      accepted.push(f);
    }

    if (accepted.length > 0) {
      setProcessingUpload(true);
      const isTestEnv =
        (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
        (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test');

      const initialAttachments: ChatAttachment[] = accepted.map((file, idx) => {
        const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
        let previewUrl: string | undefined = undefined;
        if (isImage && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          try {
            previewUrl = URL.createObjectURL(file);
          } catch {
            // ignore
          }
        }
        const isFirst = idx === 0;
        return {
          id: `chat-att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          kind: isImage ? 'image' : 'file',
          mimeType: file.type || (isImage ? 'image/png' : 'application/octet-stream'),
          sizeLabel: formatFileSize(file.size),
          dataUrl: previewUrl,
          uploadProgress: isFirst ? 18 : 0,
          isUploading: true,
          status: isFirst ? 'uploading' : 'queued',
        };
      });

      setPendingAttachments((prev) => [...prev, ...initialAttachments].slice(0, MAX_CHAT_ATTACHMENTS));

      const uploadTask = (async () => {
        try {
          const progressSteps = isTestEnv ? [] : [42, 76, 100];
          const stepInterval = 45;

          for (let i = 0; i < accepted.length; i++) {
            const targetId = initialAttachments[i].id;
            const file = accepted[i];

            if (!isMountedRef.current) return;
            setPendingAttachments((prev) =>
              prev.map((att) =>
                att.id === targetId
                  ? {
                      ...att,
                      status: 'uploading',
                      isUploading: true,
                      uploadProgress: Math.max(20, att.uploadProgress ?? 20),
                    }
                  : att
              )
            );

            const buildPromise = buildChatAttachment(file)
              .then((built) => ({ status: 'fulfilled' as const, value: built }))
              .catch((err) => ({ status: 'rejected' as const, reason: err }));

            for (const pct of progressSteps) {
              await new Promise((resolve) => setTimeout(resolve, stepInterval));
              if (!isMountedRef.current) return;
              setPendingAttachments((prev) =>
                prev.map((att) =>
                  att.id === targetId && att.isUploading
                    ? { ...att, status: 'uploading', uploadProgress: pct }
                    : att
                )
              );
            }

            const result = await buildPromise;
            if (!isMountedRef.current) return;

            if (result.status === 'rejected') {
              warnings.push(`「${file.name}」读取失败，请重试`);
            }

            setPendingAttachments((prev) =>
              prev.map((att) => {
                if (att.id !== targetId) return att;
                if (result.status === 'fulfilled') {
                  const built = result.value;
                  if (att.dataUrl && att.dataUrl.startsWith('blob:') && built.dataUrl && built.dataUrl !== att.dataUrl) {
                    try {
                      URL.revokeObjectURL(att.dataUrl);
                    } catch {
                      // ignore
                    }
                  }
                  return {
                    ...built,
                    id: att.id,
                    uploadProgress: 100,
                    isUploading: false,
                    status: 'ready',
                  };
                }
                return {
                  ...att,
                  uploadProgress: 100,
                  isUploading: false,
                  status: 'ready',
                };
              })
            );
          }
        } finally {
          if (isMountedRef.current) {
            setProcessingUpload(false);
          }
          activeUploadPromiseRef.current = null;
        }
      })();

      activeUploadPromiseRef.current = uploadTask;
      await uploadTask;
    }

    if (warnings.length > 0) {
      setUploadNotice(warnings[0]);
    }
  };

  const handleChatFilesPicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await processChatFiles(files);
    }
    e.target.value = '';
  };

  const handleComposerPaste = async (e: ClipboardEvent<HTMLElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) pastedFiles.push(file);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await processChatFiles(pastedFiles);
    }
  };

  const submitDraftChat = async () => {
    const trimmed = input.trim();
    if (
      (!trimmed && pendingAttachmentsRef.current.length === 0) ||
      sending ||
      launching
    ) {
      return;
    }
    const outgoingText = trimmed;
    setInput('');
    setComposerExpanded(false);

    if (activeUploadPromiseRef.current) {
      await activeUploadPromiseRef.current;
    }
    const outgoingAttachments = pendingAttachmentsRef.current;
    setPendingAttachments([]);
    // 附件被拒或读取失败时，原因保留到用户关闭提示或重新选文件。
    await onSendDraftMessage(
      outgoingText,
      outgoingAttachments.length > 0 ? outgoingAttachments : undefined
    );
  };

  // 快捷开场白也要带上已选附件，不能静默丢弃。
  const submitDraftPrompt = async (prompt: string) => {
    if (sending || launching) return;
    if (activeUploadPromiseRef.current) {
      await activeUploadPromiseRef.current;
    }
    const outgoingAttachments = pendingAttachmentsRef.current;
    setPendingAttachments([]);
    await onSendDraftMessage(
      prompt,
      outgoingAttachments.length > 0 ? outgoingAttachments : undefined
    );
  };

  const handleCardFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    const isTestEnv =
      (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
      (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test');

    const placeholders = files.map((file, idx) => ({
      id: `draft-card-att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      status: (idx === 0 ? 'uploading' : 'queued') as 'uploading' | 'queued',
      uploadProgress: idx === 0 ? 15 : 0,
    }));
    setUploadingCardFiles((prev) => [...prev, ...placeholders]);

    const progressSteps = isTestEnv ? [] : [28, 56, 84, 100];
    const stepInterval = 135;

    for (let i = 0; i < files.length; i++) {
      const targetId = placeholders[i].id;
      const file = files[i];
      if (!isMountedRef.current) return;

      setUploadingCardFiles((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, status: 'uploading', uploadProgress: Math.max(18, item.uploadProgress) }
            : item
        )
      );

      const buildPromise = buildChatAttachment(file)
        .then((built) => ({ status: 'fulfilled' as const, value: built }))
        .catch(() => ({ status: 'rejected' as const }));

      for (const pct of progressSteps) {
        await new Promise((resolve) => setTimeout(resolve, stepInterval));
        if (!isMountedRef.current) return;
        setUploadingCardFiles((prev) =>
          prev.map((item) =>
            item.id === targetId && item.status === 'uploading'
              ? { ...item, uploadProgress: pct }
              : item
          )
        );
      }

      const result = await buildPromise;
      if (!isMountedRef.current) return;

      setUploadingCardFiles((prev) => prev.filter((item) => item.id !== targetId));

      if (result.status === 'fulfilled') {
        const att = result.value;
        const nowTime = new Date().toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        const previewItem: PreviewableAttachment = {
          ...att,
          stepTitle: firstStep?.title || '流程发起',
          uploadedAt: nowTime,
        };
        setLocalCardPreviews((prev) => ({ ...prev, [att.name]: previewItem }));
        onUpdateDraft((prev) => ({
          ...prev,
          attachments: [
            ...prev.attachments,
            {
              name: att.name,
              sizeLabel: att.sizeLabel,
              stepTitle: firstStep?.title || '流程发起',
              uploadedAt: nowTime,
            },
          ],
        }));
      }
    }
  };

  const handleAddSampleAttachment = () => {
    const sampleName =
      draft.templateWorkflow.category === '诉讼追偿'
        ? '起诉状与欠款对账单_初稿.pdf'
        : `${draft.templateWorkflow.category}_立项申请材料.pdf`;
    if (draft.attachments.some((a) => a.name === sampleName)) return;
    const nowTime = new Date().toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const sampleSnippet =
      draft.templateWorkflow.category === '诉讼追偿'
        ? `立项材料：${sampleName}\n适用模板：${draft.templateWorkflow.title}\n摘要说明：包含起诉请求草稿、应收欠款对账明细及催款回执要点，可用于辅助预填立项字段。`
        : `立项材料：${sampleName}\n适用模板：${draft.templateWorkflow.title}\n摘要说明：包含发起申请背景、核心业务指标与交付验收依据，支持快速核对立项要素。`;
    setLocalCardPreviews((prev) => ({
      ...prev,
      [sampleName]: {
        name: sampleName,
        sizeLabel: '384 KB',
        kind: 'file',
        mimeType: 'application/pdf',
        stepTitle: firstStep?.title || '流程发起',
        uploadedAt: nowTime,
        textSnippet: sampleSnippet,
      },
    }));
    onUpdateDraft((prev) => ({
      ...prev,
      attachments: [
        ...prev.attachments,
        {
          name: sampleName,
          sizeLabel: '384 KB',
          stepTitle: firstStep?.title || '流程发起',
          uploadedAt: nowTime,
        },
      ],
    }));
  };

  const handleCardLaunchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (launching || sending) return;
    await onLaunchWorkflow();
  };

  return (
    <div
      className="@container/chat flex flex-col h-full bg-t-subtle relative"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setIsDraggingOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={async (e) => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setIsDraggingOver(false);
          await processChatFiles(e.dataTransfer.files);
        } else {
          setIsDraggingOver(false);
        }
      }}
    >
      {isDraggingOver && (
        <div className="absolute inset-3 z-30 rounded-xl border-2 border-dashed border-t-accent bg-t-surface/95 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-7 h-7 text-t-accent" />
          <div className="text-sm font-semibold text-t-accent">
            松开添加材料至临时发起对话
          </div>
        </div>
      )}

      <input
        ref={cardFileInputRef}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx"
        onChange={handleCardFileChange}
        className="hidden"
      />
      <input
        ref={chatImageInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={handleChatFilesPicked}
        className="hidden"
      />
      <input
        ref={chatFileInputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.json,.zip,image/*"
        onChange={handleChatFilesPicked}
        className="hidden"
      />

      {/* Draft Header */}
      <div className="px-5 py-3 border-b border-t-border shrink-0 bg-t-subtle">
        <div className="mx-auto w-full max-w-[1080px] space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-semibold text-t-text leading-snug truncate" title={draft.title || `发起新的${draft.templateWorkflow.category}流程`}>
              {draft.title || `发起新的${draft.templateWorkflow.category}流程`}
            </h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-t-muted min-w-0">
              <span className="font-medium text-t-text-2 shrink-0">
                {draft.templateWorkflow.category}
              </span>
              <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#475569] shrink-0">
                ·
              </span>
              <span className="font-mono text-t-muted shrink-0">
                共 {draft.templateWorkflow.steps.length} 站
              </span>
              <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#475569] shrink-0">
                ·
              </span>
              <p className="truncate min-w-0">
                尚未写入正式队列，可通过对话自动提取要素或完善引导卡后发起
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={launching}
              onClick={onCancelDraft}
              className="px-2.5 py-1.5 text-xs font-normal text-t-text-2 bg-t-surface hover:bg-t-elevated border border-t-border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              取消草稿
            </button>
            <button
              type="button"
              disabled={launching || sending}
              onClick={() => void onLaunchWorkflow()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {launching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>确认发起</span>
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* Conversational Feed + Guided Launch Card */}
      <OverlayScrollArea
        className={composerExpanded ? 'hidden' : 'flex-1'}
        viewportClassName="px-5 py-4 bg-t-subtle"
      >
        <div className="mx-auto w-full max-w-[1080px] space-y-4">
        {draft.messages.map((msg) => {
          const isUser = msg.role === 'user';
          const shouldTypewrite = !isUser && animatedMsgIds.has(msg.id);

          if (isUser) {
            const attachments = msg.attachments ?? [];
            const hasAttachments = attachments.length > 0;
            const imageAtts = attachments.filter((a) => isImageAttachment(a));
            const fileAtts = attachments.filter((a) => !isImageAttachment(a));
            const hasQueueStatus = attachments.some(
              (a) => a.status === 'queued' || a.status === 'uploading' || a.status === 'ready'
            );
            const readyCount = attachments.filter((a) => a.status === 'ready').length;
            const activeIdx = attachments.findIndex((a) => a.status === 'uploading');
            const queuedCount = attachments.filter((a) => a.status === 'queued').length;

            const hasActiveQueue =
              hasAttachments && hasQueueStatus && (activeIdx >= 0 || queuedCount > 0);
            const isPendingMsg = hasActiveQueue;
            const isErrorMsg = msg.status === 'error';

            return (
              <div
                key={msg.id}
                data-message-status={isPendingMsg ? 'sending' : msg.status || 'sent'}
                className={`flex flex-col items-end ${
                  isPendingMsg ? 'animate-bubble-send-up' : 'animate-message-enter'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-1 text-[11px] text-t-muted">
                  <span className="font-semibold text-t-text">我</span>
                  <span aria-hidden="true">·</span>
                  <span data-testid="message-header-timestamp" className="font-mono tabular-nums">
                    {msg.timestamp}
                  </span>
                  {hasActiveQueue && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-t-accent font-medium px-2 py-0.5 rounded-full bg-t-accent-soft text-[10px] shadow-2xs border border-t-accent-border/50">
                        <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0 text-t-accent" />
                        <span>
                          {`排队上传 ${Math.min(attachments.length, activeIdx >= 0 ? activeIdx + 1 : readyCount)}/${attachments.length}...`}
                        </span>
                      </span>
                    </>
                  )}
                  {!hasActiveQueue && isErrorMsg && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-t-danger font-medium px-2 py-0.5 rounded-full bg-t-danger-soft text-[10px] border border-t-danger-border/50">
                        <span>发送异常</span>
                      </span>
                    </>
                  )}
                </div>
                <div
                  className={`max-w-[min(86%,540px)] @[720px]/chat:max-w-[min(80%,800px)] rounded-2xl rounded-tr-sm text-[13px] leading-relaxed transition-all duration-300 ${
                    hasAttachments
                      ? 'overflow-hidden border shadow-[0_2px_10px_-3px_rgba(15,23,42,0.10)]'
                      : 'px-3.5 py-2.5 bg-t-cta text-white dark:ring-1 dark:ring-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.14)]'
                  } ${isPendingMsg ? 'ring-2 ring-t-accent/25 border-t-accent/40 shadow-sm' : ''}`}
                  style={
                    hasAttachments
                      ? {
                          borderColor: isPendingMsg
                            ? 'var(--t-accent)'
                            : 'color-mix(in srgb, var(--t-accent) 18%, var(--t-border))',
                        }
                      : undefined
                  }
                >
                  {(msg.content || hasAttachments) && (
                    <div className={hasAttachments ? 'px-3.5 py-2.5 bg-t-cta text-white' : ''}>
                      {msg.content ? (
                        <FormattedText
                          text={msg.content}
                          tone="inverse"
                          resolveStationAnchor={resolveStationAnchor}
                          resolveMentionAnchor={resolveMentionAnchor}
                          onFocusStep={onFocusStep}
                        />
                      ) : hasAttachments ? (
                        <div className="text-[12px] font-medium text-white/90 flex items-center gap-1.5">
                          {isPendingMsg && <Loader2 className="w-3 h-3 animate-spin text-white/80" />}
                          <span>
                            {isPendingMsg
                              ? attachments.length > 1
                                ? `排队上传并同步 ${readyCount}/${attachments.length} 份材料`
                                : '正在上传并同步材料'
                              : `已发送 ${attachments.length} 份材料`}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  )}
                  {hasAttachments && (
                    <div
                      className="p-2.5 space-y-2 border-t text-t-text"
                      style={{
                        backgroundImage:
                          'linear-gradient(180deg, color-mix(in srgb, var(--t-accent-soft) 52%, var(--t-surface)) 0%, var(--t-surface) 100%)',
                        borderTopColor: 'color-mix(in srgb, var(--t-accent) 14%, var(--t-border))',
                      }}
                    >
                      {imageAtts.length > 0 && (
                        <div
                          className={
                            imageAtts.length === 1
                              ? 'flex flex-wrap gap-2'
                              : 'grid grid-cols-2 @[640px]/chat:grid-cols-3 gap-2'
                          }
                        >
                          {imageAtts.map((att) => {
                            const attState = isPendingMsg
                              ? att.status ?? (hasQueueStatus ? 'ready' : 'uploading')
                              : 'sent';
                            const isTileQueued = attState === 'queued';
                            const isTileUploading = attState === 'uploading';
                            const isTileReady = isPendingMsg && attState === 'ready';
                            const pct = Math.min(100, Math.max(12, Math.round(att.uploadProgress ?? 45)));

                            return (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => setPreviewAttachment(att)}
                                className={`group relative overflow-hidden rounded-xl border border-t-border bg-t-surface text-left hover:border-t-accent transition-all cursor-pointer shadow-2xs ${
                                  imageAtts.length === 1 ? 'w-48' : 'w-full'
                                }`}
                                title={`点击查看大图：${att.name}`}
                              >
                                <div className="relative aspect-[16/10] w-full bg-t-elevated overflow-hidden">
                                  {att.dataUrl ? (
                                    <img
                                      src={att.dataUrl}
                                      alt={att.name}
                                      className={`w-full h-full object-cover block transition-all duration-200 group-hover:scale-[1.03] ${
                                        isTileQueued ? 'opacity-55' : ''
                                      }`}
                                    />
                                  ) : (
                                    <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-t-elevated/70 text-t-muted">
                                      <FileTypeIcon kind="image" className="w-7 h-7 opacity-85" />
                                      <span className="text-[10px] font-mono tabular-nums text-t-muted/90">
                                        {att.sizeLabel}
                                      </span>
                                    </div>
                                  )}
                                  <span className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                    <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                                  </span>

                                  {isTileQueued && (
                                    <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px] flex flex-col items-center justify-center text-white z-10">
                                      <Clock className="w-4 h-4 text-white/90 mb-0.5" />
                                      <span className="text-[10px] font-medium tracking-tight text-white/95">
                                        排队中
                                      </span>
                                    </div>
                                  )}

                                  {isTileUploading && (
                                    <div className="absolute inset-0 bg-black/55 backdrop-blur-[1.5px] flex flex-col items-center justify-center text-white z-10">
                                      <div className="relative w-9 h-9 flex items-center justify-center">
                                        <svg className="w-9 h-9 -rotate-90 transform" viewBox="0 0 32 32">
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
                                            strokeDashoffset={75.4 - (75.4 * pct) / 100}
                                            strokeLinecap="round"
                                            className="text-white transition-all duration-150 ease-out"
                                          />
                                        </svg>
                                        <span className="absolute text-[9px] font-mono font-bold tabular-nums text-white">
                                          {pct}%
                                        </span>
                                      </div>
                                      <span className="text-[9px] text-white/95 mt-0.5 tracking-tight font-medium">
                                        上传中
                                      </span>
                                    </div>
                                  )}

                                  {isTileReady && (
                                    <div
                                      title="已上传"
                                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-emerald-500/95 backdrop-blur-xs text-white flex items-center justify-center shadow-xs ring-1 ring-white/30 z-10"
                                    >
                                      <Check className="w-3 h-3 stroke-[2.5]" />
                                      <span className="sr-only">已上传</span>
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px] text-t-text-2 bg-t-surface border-t border-t-border/75">
                                  <span className="truncate font-medium">{att.name}</span>
                                  <Eye className="w-3 h-3 shrink-0 text-t-muted group-hover:text-t-accent transition-colors" />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {fileAtts.length > 0 && (
                        <div
                          className={
                            fileAtts.length >= 2
                              ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5'
                              : 'flex flex-wrap gap-1.5'
                          }
                        >
                          {fileAtts.map((att) => {
                            const attState = isPendingMsg
                              ? att.status ?? (hasQueueStatus ? 'ready' : 'uploading')
                              : 'sent';
                            const isFileQueued = attState === 'queued';
                            const isFileUploading = attState === 'uploading';
                            const isFileReady = isPendingMsg && attState === 'ready';
                            const pct = Math.min(100, Math.max(12, Math.round(att.uploadProgress ?? 45)));

                            return (
                              <div
                                key={att.id}
                                className={`group/file relative overflow-hidden flex items-center justify-between gap-1 rounded-lg border border-t-border/90 bg-t-surface/95 text-t-text hover:border-t-accent hover:bg-t-accent-soft/30 text-[11px] max-w-full transition-colors shadow-2xs ${
                                  fileAtts.length >= 2 ? 'w-full min-w-0' : 'inline-flex'
                                } ${isFileQueued ? 'opacity-75' : ''}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(att)}
                                  className="flex flex-1 items-center gap-1.5 px-2.5 py-1.5 min-w-0 cursor-pointer text-left"
                                  title="点击查看附件摘要"
                                >
                                  <AttachmentTypeIcon
                                    name={att.name}
                                    mimeType={att.mimeType}
                                    className="w-4 h-4"
                                  />
                                  <span className="truncate font-medium">
                                    {att.name}
                                  </span>
                                  <span className="ml-auto pl-1 text-[11px] font-mono shrink-0 text-t-muted">
                                    {att.sizeLabel}
                                  </span>
                                  {isFileQueued ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-t-muted font-mono shrink-0 ml-1">
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>排队中</span>
                                    </span>
                                  ) : isFileUploading ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-t-accent font-mono shrink-0 ml-1">
                                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                      <span>{pct}%</span>
                                    </span>
                                  ) : isFileReady ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium shrink-0 ml-1">
                                      <CheckCircle2 className="w-2.5 h-2.5" />
                                      <span>已上传</span>
                                    </span>
                                  ) : (
                                    <Eye className="w-3 h-3 shrink-0 text-t-muted group-hover/file:text-t-accent transition-colors" />
                                  )}
                                </button>
                                {att.dataUrl && (
                                  <a
                                    href={att.dataUrl}
                                    download={att.name}
                                    className="mr-1 p-1 rounded-md transition-colors shrink-0 text-t-muted hover:text-t-accent hover:bg-t-elevated"
                                    title={`下载 ${att.name}`}
                                    aria-label={`下载 ${att.name}`}
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                {isFileUploading && (
                                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-black/5 dark:bg-white/10">
                                    <div
                                      className="h-full bg-t-accent transition-all duration-150"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              data-speaker-kind="agent"
              className="flex items-start gap-2.5 animate-message-enter"
            >
              <AgentBotAvatar
                agentId={draft.agentId}
                agentName={draft.agentName}
                size={32}
                slotClassName="mt-0.5"
              />

              <div className="min-w-0 flex-1 flex flex-col items-start">
                <div className="flex items-center gap-1.5 mb-1.5 text-[11px] text-t-muted">
                  <span className="text-xs font-semibold text-t-text">
                    {draft.agentName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-t-accent">SuperAgent · 发起引导</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {msg.timestamp}
                  </span>
                </div>

                <div
                  data-testid="draft-agent-stream"
                  className="max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] rounded-2xl rounded-tl-sm px-4 py-3 text-[13px] leading-relaxed bg-t-surface border border-t-border-strong/75 text-t-text shadow-[0_1px_3px_rgba(15,23,42,0.05),0_6px_18px_rgba(15,23,42,0.03)]"
                >
                  <ProgressiveDraftText
                    text={msg.content}
                    animate={shouldTypewrite}
                    resolveStationAnchor={resolveStationAnchor}
                    resolveMentionAnchor={resolveMentionAnchor}
                    onFocusStep={onFocusStep}
                  />

                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mt-2.5 space-y-2">
                    {msg.attachments.some((a) => isImageAttachment(a)) && (
                      <div className="flex flex-wrap gap-2">
                        {msg.attachments
                          .filter((a) => isImageAttachment(a))
                          .map((att) => (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => setPreviewAttachment(att)}
                              className={`group relative overflow-hidden rounded-xl border text-left cursor-pointer w-44 shadow-2xs transition-all hover:border-t-accent ${
                                isUser
                                  ? 'border-white/30 bg-black/10'
                                  : 'border-t-border bg-t-surface'
                              }`}
                              title={`点击查看大图：${att.name}`}
                            >
                              <div className="relative aspect-[16/10] w-full bg-t-elevated overflow-hidden">
                                {att.dataUrl ? (
                                  <img
                                    src={att.dataUrl}
                                    alt={att.name}
                                    className="w-full h-full object-cover block transition-transform duration-200 group-hover:scale-[1.03]"
                                  />
                                ) : (
                                  <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-t-elevated/70 text-t-muted">
                                    <FileTypeIcon kind="image" className="w-7 h-7 opacity-85" />
                                    <span className="text-[10px] font-mono tabular-nums text-t-muted/90">
                                      {att.sizeLabel}
                                    </span>
                                  </div>
                                )}
                                <span className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                  <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                                </span>
                              </div>
                              <div
                                className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px] border-t ${
                                  isUser
                                    ? 'text-white/90 bg-black/25 border-white/15'
                                    : 'text-t-text-2 bg-t-surface border-t-border/75'
                                }`}
                              >
                                <span className="truncate font-medium">{att.name}</span>
                                <Eye className="w-3 h-3 shrink-0 text-t-muted group-hover:text-t-accent transition-colors" />
                              </div>
                            </button>
                          ))}
                      </div>
                    )}

                    {msg.attachments.some((a) => !isImageAttachment(a)) && (
                      <div className="flex flex-wrap gap-1.5">
                        {msg.attachments
                          .filter((a) => !isImageAttachment(a))
                          .map((att) => (
                            <div
                              key={att.id}
                              className={`inline-flex items-center gap-1 rounded-md border text-[11px] max-w-full transition-colors ${
                                isUser
                                  ? 'bg-white/15 border-white/25 text-white hover:bg-white/20'
                                  : 'bg-t-surface border-t-border text-t-text hover:border-t-accent'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setPreviewAttachment(att)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-w-0 cursor-pointer text-left"
                                title="点击查看附件摘要"
                              >
                                <AttachmentTypeIcon
                                  name={att.name}
                                  mimeType={att.mimeType}
                                  className="w-4 h-4"
                                  tone={isUser ? 'inverse' : 'default'}
                                />
                                <span className="truncate max-w-[180px] font-medium">
                                  {att.name}
                                </span>
                                <span
                                  className={`text-[11px] font-mono shrink-0 ${
                                    isUser ? 'text-white/75' : 'text-t-muted'
                                  }`}
                                >
                                  {att.sizeLabel}
                                </span>
                                <Eye
                                  className={`w-3 h-3 shrink-0 opacity-75 ${
                                    isUser ? 'text-white' : 'text-t-accent'
                                  }`}
                                />
                              </button>
                              {att.dataUrl && (
                                <a
                                  href={att.dataUrl}
                                  download={att.name}
                                  className={`icon-anim-btn icon-anim-download mr-1 p-1 rounded transition-colors shrink-0 ${
                                    isUser
                                      ? 'text-white/85 hover:text-white hover:bg-white/15'
                                      : 'text-t-accent hover:bg-t-accent-soft'
                                  }`}
                                  title={`下载 ${att.name}`}
                                  aria-label={`下载 ${att.name}`}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {msg.pausedTrace && (
                  <div
                    data-testid="agent-paused-trace"
                    className="mt-2 pt-2 border-t border-t-border/70 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-t-text-3"
                  >
                    <span className="inline-flex items-center gap-1 font-medium text-t-text-2">
                      <Pause className="w-3 h-3 text-t-muted shrink-0" />
                      <span>已暂停思考</span>
                    </span>
                    <span aria-hidden="true" className="text-t-muted/50">·</span>
                    <span>停在：{msg.pausedTrace.stoppedPhase}</span>
                    {msg.pausedTrace.totalAttachments ? (
                      <>
                        <span aria-hidden="true" className="text-t-muted/50">·</span>
                        <span className="font-mono tabular-nums">
                          已读 {msg.pausedTrace.readAttachmentNames?.length ?? 0}/{msg.pausedTrace.totalAttachments} 份材料
                        </span>
                      </>
                    ) : null}
                    <span className="ml-auto font-mono tabular-nums text-t-muted">
                      {msg.pausedTrace.elapsedLabel}
                    </span>
                  </div>
                )}
              </div>
              </div>
            </div>
          );
        })}

        {/* Inline Guided Workflow Initiation Card */}
        <div className="pl-[42px]">
        <div className="w-full max-w-[600px] @[720px]/chat:max-w-[880px] rounded-lg border border-t-border-strong bg-t-surface overflow-hidden animate-panel-enter">
          <div className="px-3.5 py-2.5 bg-t-subtle border-b border-t-border flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-t-text truncate">
              {isManual001
                ? `001 独立入口 · ${entryTrackLabel}（不在本页切换轨别）`
                : `发起引导卡 · ${firstStep ? `第 1 站 ${firstStep.title}` : draft.templateWorkflow.category}`}
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {firstStep?.externalAction && onOpenExternalStep && (
                <button
                  type="button"
                  onClick={() => onOpenExternalStep(firstStep)}
                  className="icon-anim-btn icon-anim-external text-[11px] font-medium text-t-accent hover:underline inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{firstStep.externalAction.label}</span>
                </button>
              )}
              {firstStep && onFocusStep && (
                <button
                  type="button"
                  onClick={() => onFocusStep(firstStep.id)}
                  className="icon-anim-btn icon-anim-external text-[11px] font-medium text-t-accent hover:underline inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                >
                  <span>预览起点</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleCardLaunchSubmit} className="p-3.5 space-y-3">
            {isManual001 ? (
              <div data-testid="intake-001-panel" className="space-y-3.5">
                {/* Auto-populated read-only system fields */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3 border-b border-t-border/70">
                  <div className="min-w-0">
                    <div className="text-[11px] text-t-muted">被诉客户（自动带出）</div>
                    <div className="mt-0.5 text-xs font-semibold text-t-text truncate">
                      {draft.autoIntakeMeta?.debtorName || '苏州华泰机电有限公司'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-t-muted">合同履行地（只读）</div>
                    <div className="mt-0.5 text-xs font-medium text-t-text truncate">
                      {draft.autoIntakeMeta?.fulfillmentCity || '苏州'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-t-muted">归属门店（只读）</div>
                    <div className="mt-0.5 text-xs font-medium text-t-text truncate">
                      {draft.autoIntakeMeta?.storeName || '华东苏州高新店'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-t-muted">减免后欠款合计（自动汇总）</div>
                    <div className="mt-0.5 text-xs font-semibold font-mono tabular-nums text-t-accent">
                      ¥{mergedDeductedArrears.toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Manual input 1: 发起原因 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="intake-001-reason"
                      className="text-[11px] font-medium text-t-text-2"
                    >
                      手填项 1 · 发起原因 <span className="text-t-danger">*</span>
                    </label>
                    <span className="text-[11px] text-t-muted">
                      状态：{LITIGATION_PENDING_CONFIG.reasonOptions001.status}
                    </span>
                  </div>
                  <CustomSelect
                    id="intake-001-reason"
                    ariaLabel="001 发起原因"
                    value={
                      draft.reason001 || LITIGATION_PENDING_CONFIG.reasonOptions001.options[0]
                    }
                    options={LITIGATION_PENDING_CONFIG.reasonOptions001.options}
                    onChange={(val) =>
                      onUpdateDraft((prev) => ({
                        ...prev,
                        reason001: val,
                        formData: { ...prev.formData, reason001: val },
                      }))
                    }
                  />
                </div>

                {/* Manual input 2: 合并欠款合同 */}
                <div className="space-y-2 pt-2.5 border-t border-t-border/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-t-text-2">
                      手填项 2 · 勾选合并欠款合同（一单多合同） <span className="text-t-danger">*</span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-t-muted">
                      已选 {selectedContracts.length}/{(draft.candidateContracts ?? []).length} 份
                    </span>
                  </div>
                  <div className="divide-y divide-t-border/70 border border-t-border rounded-lg overflow-hidden bg-t-subtle/40">
                    {(draft.candidateContracts ?? []).map((contract) => {
                      const checked = (draft.selectedContractCodes ?? []).includes(
                        contract.contractCode
                      );
                      return (
                        <label
                          key={contract.contractCode}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-t-elevated/60 transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              data-testid={`contract-merge-${contract.contractCode}`}
                              checked={checked}
                              onChange={() => {
                                onUpdateDraft((prev) => {
                                  const current = new Set(prev.selectedContractCodes ?? []);
                                  if (current.has(contract.contractCode)) {
                                    current.delete(contract.contractCode);
                                  } else {
                                    current.add(contract.contractCode);
                                  }
                                  const nextCodes = Array.from(current);
                                  return {
                                    ...prev,
                                    selectedContractCodes: nextCodes,
                                    formData: {
                                      ...prev.formData,
                                      contractCodes: nextCodes.join('、'),
                                    },
                                  };
                                });
                              }}
                              className="w-3.5 h-3.5 accent-t-accent cursor-pointer shrink-0"
                            />
                            <span className="font-mono text-t-text font-medium shrink-0">
                              {contract.contractCode}
                            </span>
                            <span className="text-[11px] text-t-muted truncate">
                              签署 {contract.signedDate}
                              {contract.lastExitSignedDate
                                ? ` · 退场 ${contract.lastExitSignedDate}`
                                : ''}
                            </span>
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-t-text shrink-0">
                            ¥{contract.deductedArrears.toLocaleString()}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {previewTriage && (
                    <div className="text-[11px] text-t-text-2 leading-relaxed">
                      <span className="font-medium text-t-text">下游分流预检：</span>
                      <span>{previewTriage.reason}</span>
                    </div>
                  )}
                </div>

                {/* 001 rule: hide file upload inputs */}
                <div
                  data-testid="intake-001-no-upload-note"
                  className="pt-2 border-t border-t-border/70 text-[11px] text-t-muted"
                >
                  001 发起页已隐藏附件上传入口（避免业务误传）；证据材料由律所在 006 自取或经 007/008 结构化补件。
                </div>
              </div>
            ) : (
              <>
            {/* Title & Priority */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="draft-workflow-title"
                  className="block text-[11px] font-medium text-t-text-2"
                >
                  流程实例名称
                </label>
                <input
                  id="draft-workflow-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) =>
                    onUpdateDraft((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder={`例如：${draft.templateWorkflow.title}`}
                  className="w-full px-2.5 py-1.5 text-xs bg-t-input text-t-text placeholder:text-t-muted/80 border border-t-border-strong rounded-md focus:outline-none focus:border-t-accent"
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-t-text-2">
                  优先级
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(['常规', '高优', '紧急'] as const).map((level) => {
                    const active = draft.priority === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() =>
                          onUpdateDraft((prev) => ({ ...prev, priority: level }))
                        }
                        className={`py-1.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                          active
                            ? level === '紧急'
                              ? 'bg-t-danger-soft border-t-danger text-t-danger'
                              : level === '高优'
                              ? 'bg-t-warn-soft border-[#D97706] dark:border-[#FBBF24] text-t-warn'
                              : 'bg-t-accent-soft border-t-accent text-t-accent'
                            : 'bg-t-input border-t-border text-t-text-3 hover:bg-t-elevated'
                        }`}
                      >
                        {level}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Starter Materials */}
            <div className="space-y-2.5 pt-3 border-t border-t-border/70">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => cardFileInputRef.current?.click()}
                  className="flex-1 h-9 px-3 rounded-lg border border-dashed border-t-border-strong/80 hover:border-t-accent/70 hover:bg-t-accent-soft/40 bg-t-subtle/60 transition-colors flex items-center justify-center gap-2 text-xs font-medium text-t-text-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-t-text-2" />
                  <span>添加立项材料</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddSampleAttachment}
                  className="h-9 px-3 text-xs font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border-strong/75 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                >
                  + 示例材料
                </button>
              </div>

              {(draft.attachments.length > 0 || uploadingCardFiles.length > 0) && (() => {
                const totalCardFiles = draft.attachments.length + uploadingCardFiles.length;
                return (
                  <OverlayScrollArea
                    autoHeight
                    viewportClassName={`grid gap-1.5 max-h-[172px] pr-0.5 ${
                      totalCardFiles > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {uploadingCardFiles.map((item) => {
                      const isUploading = item.status === 'uploading';
                      const pct = Math.round(item.uploadProgress);
                      return (
                        <div
                          key={item.id}
                          data-upload-status={item.status}
                          className={`relative overflow-hidden h-8 flex items-center justify-between gap-2 px-2.5 rounded-lg border text-xs transition-colors ${
                            isUploading
                              ? 'bg-t-accent-soft/35 border-t-accent-border/80 text-t-text'
                              : 'bg-t-subtle/80 border-t-border/80 text-t-text-2'
                          } ${totalCardFiles > 1 && item.name.length > 24 ? 'sm:col-span-2' : ''}`}
                        >
                          {isUploading && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 bottom-0 h-[2px] bg-t-accent transition-all duration-150"
                              style={{ width: `${Math.max(12, pct)}%` }}
                            />
                          )}
                          <span className="inline-flex items-center gap-1.5 min-w-0 flex-1">
                            {isUploading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-t-accent shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 text-t-muted shrink-0" />
                            )}
                            <span className="truncate text-[11.5px] font-medium">
                              {item.name}
                            </span>
                          </span>
                          <span
                            className={`text-[10.5px] font-mono tabular-nums shrink-0 ${
                              isUploading ? 'text-t-accent' : 'text-t-muted'
                            }`}
                          >
                            {isUploading ? `${pct}%` : '排队中'}
                          </span>
                        </div>
                      );
                    })}
                    {draft.attachments.map((file, idx) => {
                    const matchedMsgAtt = draft.messages
                      .flatMap((m) => m.attachments || [])
                      .find((a) => a.name === file.name);
                    const previewTarget =
                      localCardPreviews[file.name] ||
                      (matchedMsgAtt
                        ? { ...matchedMsgAtt, uploadedAt: file.uploadedAt, stepTitle: file.stepTitle }
                        : file);
                    return (
                      <div
                        key={`${file.name}-${idx}`}
                        className={`group/file h-8 flex items-center justify-between gap-2 px-2.5 rounded-lg bg-t-subtle/90 hover:bg-t-elevated/85 border border-t-border/80 text-xs text-t-text transition-colors ${
                          totalCardFiles > 1 && file.name.length > 24 ? 'sm:col-span-2' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewAttachment(previewTarget)}
                          className="inline-flex items-center gap-1.5 min-w-0 flex-1 text-left hover:text-t-accent transition-colors cursor-pointer"
                          title={`预览 ${file.name}`}
                        >
                          <AttachmentTypeIcon
                            name={file.name}
                            mimeType={file.mimeType}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span className="truncate text-[11.5px] font-medium">
                            {file.name}
                          </span>
                          <span className="text-[10.5px] font-mono text-t-muted shrink-0">
                            {file.sizeLabel}
                          </span>
                          <Eye className="w-3 h-3 shrink-0 text-t-text-3 opacity-0 group-hover/file:opacity-100 transition-opacity" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDraft((prev) => ({
                              ...prev,
                              attachments: prev.attachments.filter((_, i) => i !== idx),
                            }))
                          }
                          className="icon-anim-btn icon-anim-close p-0.5 rounded text-t-muted hover:text-t-danger hover:bg-t-danger-soft/60 cursor-pointer shrink-0 transition-colors"
                          aria-label={`移除 ${file.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  </OverlayScrollArea>
                );
              })()}
            </div>

            {/* Dynamic Template Fields */}
            {draft.templateWorkflow.h5Fields.length > 0 && (() => {
              const fields = draft.templateWorkflow.h5Fields;
              const nonTextareaFields = fields.filter((f) => f.type !== 'textarea');
              const hasNumberAndSelect =
                nonTextareaFields.length === 2 &&
                nonTextareaFields.some((f) => f.type === 'number') &&
                nonTextareaFields.some((f) => f.type === 'select');
              const inputShell =
                'w-full px-3 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border hover:border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent focus:ring-2 focus:ring-t-accent/12 transition-all';

              return (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-x-3 gap-y-3.5 pt-3.5 border-t border-t-border/70">
                  {fields.map((field) => {
                    const colSpan =
                      field.type === 'textarea' || nonTextareaFields.length === 1
                        ? 'sm:col-span-12'
                        : hasNumberAndSelect
                        ? field.type === 'number'
                          ? 'sm:col-span-4'
                          : 'sm:col-span-8'
                        : 'sm:col-span-6';
                    return (
                      <div key={field.key} className={`${colSpan} space-y-1.5 min-w-0`}>
                        <label
                          htmlFor={`draft-field-${field.key}`}
                          className="block text-[11px] font-medium text-t-text-3 leading-none"
                        >
                          {field.label}
                          {field.required && <span className="text-t-danger ml-0.5">*</span>}
                        </label>
                        {field.type === 'select' && field.options ? (
                          <CustomSelect
                            id={`draft-field-${field.key}`}
                            ariaLabel={field.label}
                            value={draft.formData[field.key] ?? field.defaultValue ?? ''}
                            options={field.options}
                            onChange={(val) => {
                              onUpdateDraft((prev) => ({
                                ...prev,
                                formData: { ...prev.formData, [field.key]: val },
                              }));
                            }}
                          />
                        ) : field.type === 'textarea' ? (
                          <AutoGrowTextarea
                            id={`draft-field-${field.key}`}
                            minRows={2}
                            maxHeight={128}
                            value={draft.formData[field.key] ?? ''}
                            placeholder={field.placeholder || field.defaultValue}
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateDraft((prev) => ({
                                ...prev,
                                formData: { ...prev.formData, [field.key]: val },
                              }));
                            }}
                            className={`${inputShell} py-2 leading-relaxed`}
                          />
                        ) : (
                          <input
                            id={`draft-field-${field.key}`}
                            type={field.type === 'number' ? 'number' : 'text'}
                            value={draft.formData[field.key] ?? ''}
                            placeholder={field.placeholder || field.defaultValue}
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateDraft((prev) => ({
                                ...prev,
                                formData: { ...prev.formData, [field.key]: val },
                              }));
                            }}
                            className={`${inputShell} h-9 ${field.type === 'number' ? 'font-mono tabular-nums' : ''}`}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* Close non-001 wrapper */}
            </>
            )}

            <div className="pt-3 border-t border-t-border/70 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={launching}
                onClick={onCancelDraft}
                className="px-3 py-1.5 text-xs font-normal text-t-text-3 hover:text-t-text hover:bg-t-elevated rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                放弃草稿
              </button>
              <button
                type="submit"
                disabled={
                  launching ||
                  sending ||
                  uploadingCardFiles.length > 0 ||
                  (isManual001 && selectedContracts.length === 0)
                }
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {launching || uploadingCardFiles.length > 0 ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {uploadingCardFiles.length > 0
                    ? '上传材料中...'
                    : isManual001
                    ? `${entryTrackLabel}并送 002 审批`
                    : '确认发起正式流程'}
                </span>
              </button>
            </div>
          </form>
        </div>
        </div>

        {sending && (() => {
          const lastMsg = draft.messages[draft.messages.length - 1];
          const activeTurnAttachments =
            lastMsg?.role === 'user' ? lastMsg.attachments ?? [] : [];
          const isUploadingTurnAttachments = Boolean(
            lastMsg?.role === 'user' &&
              lastMsg.status !== 'sent' &&
              (lastMsg.status === 'sending' ||
                activeTurnAttachments.some(
                  (a) => a.status === 'queued' || a.status === 'uploading'
                ))
          );

          return (
            <AgentThinkingCard
              agentId={draft.agentId}
              agentName={draft.agentName}
              attachments={activeTurnAttachments}
              isUploadingAttachments={isUploadingTurnAttachments}
              contextLabel={firstStep?.title || draft.templateWorkflow.category}
            />
          );
        })()}

        {draftError && (
          <div className="px-3 py-2 rounded-md bg-t-danger-soft border border-t-danger-border text-xs text-t-danger flex items-center justify-between gap-2">
            <span className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{draftError}</span>
            </span>
          </div>
        )}

        <div ref={messagesEndRef} />
        </div>
      </OverlayScrollArea>

      {/* Bottom Conversational Composer */}
      <ChatComposer
        input={input}
        onInputChange={setInput}
        ariaLabel="临时引导对话输入框"
        placeholder={`向 ${draft.agentName} 描述要发起的${draft.templateWorkflow.category}事项，或上传合同/账单自动提取字段...`}
        disabled={sending || launching}
        thinking={sending}
        onStopThinking={onStopThinking}
        processingUpload={processingUpload}
        quickPrompts={starterPrompts}
        pendingAttachments={pendingAttachments}
        uploadNotice={uploadNotice}
        expanded={composerExpanded}
        onToggleExpanded={() => setComposerExpanded((prev) => !prev)}
        onDismissNotice={() => setUploadNotice(null)}
        onRemoveAttachment={(id) =>
          setPendingAttachments((prev) => prev.filter((p) => p.id !== id))
        }
        onPreviewAttachment={setPreviewAttachment}
        onPickImages={() => chatImageInputRef.current?.click()}
        onPickFiles={() => chatFileInputRef.current?.click()}
        onPaste={handleComposerPaste}
        onSubmit={submitDraftChat}
        onQuickPrompt={submitDraftPrompt}
        agentId={draft.agentId}
        agentName={draft.agentName}
      />

      <AttachmentPreviewModal
        attachment={previewAttachment}
        allAttachments={allDraftAttachments}
        agentId={draft.agentId}
        agentName={draft.agentName}
        workflowContext={{
          workflowTitle: draft.title || draft.templateWorkflow.title,
          workflowCategory: draft.templateWorkflow.category,
        }}
        onClose={() => setPreviewAttachment(null)}
        onSelectAttachment={(att) => setPreviewAttachment(att)}
      />
    </div>
  );
}
