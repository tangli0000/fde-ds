import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UIEventHandler } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronsDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileWarning,
  Info,
  Loader2,
  MessageSquareShare,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  Search,
  Smartphone,
  StepForward,
  Upload,
  UserCheck,
  UserPlus,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import type {
  AgentMessage,
  ChatAttachment,
  ChatCardKind,
  EngineTransitionAction,
  ConversationParticipant,
  LitigationNodeActionPayload,
  WorkbenchRole,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import { isApproverStation, isStepVisibleForRole } from '../utils/roleScope';
import {
  buildChatAttachment,
  buildMentionedPreview,
  extractMentionedAttachments,
  formatFileSize,
  isImageAttachment,
  MAX_CHAT_ATTACHMENTS,
  MAX_CHAT_FILE_BYTES,
  type PreviewableAttachment,
} from '../utils/chatAttachments';
import {
  AttachmentFormatTag,
  AttachmentTypeIcon,
  ConversationFileSummary,
} from './AttachmentBits';
import { AttachmentPreviewModal } from './AttachmentPreviewModal';
import { AgentBotAvatar } from './AgentBotAvatar';
import { AgentReplyCard } from './AgentReplyCard';
import { AgentThinkingCard } from './AgentThinkingCard';
import { AutoGrowTextarea } from './AutoGrowTextarea';
import { AvatarWithFallback } from './AvatarWithFallback';
import { ChatComposer } from './ChatComposer';
import { CustomSelect } from './CustomSelect';
import { FileTypeIcon } from './FileTypeIcon';
import { FormattedText, type TextAnchorTarget } from './FormattedText';
import { GlobalExceptionDrawer } from './GlobalExceptionDrawer';
import { LitigationNodeGatePanel } from './LitigationNodeGatePanel';
import { OverlayScrollArea } from './OverlayScrollArea';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

function isStoreManager002Step(step: WorkflowStep | null | undefined): boolean {
  if (!step) return false;
  return Boolean(
    step.stageTag?.startsWith('002') ||
      step.title.includes('门店店长审批') ||
      step.triageGate === '6000_threshold'
  );
}

function isHiddenMetricOn002(label: string, value: string | number): boolean {
  const combined = `${label} ${String(value)}`;
  return /6000|分诊|评分|AI\s*评分|阈值/i.test(combined);
}

function hasLitigationGateStep(steps: WorkflowStep[]): boolean {
  return steps.some((step) => {
    const tag = step.stageTag || '';
    const title = step.title || '';
    return (
      tag.startsWith('005') ||
      tag.startsWith('007') ||
      tag.startsWith('008') ||
      tag.startsWith('009') ||
      tag.startsWith('010') ||
      tag.startsWith('011') ||
      tag.startsWith('012') ||
      tag.startsWith('013') ||
      tag.startsWith('014') ||
      tag.startsWith('015') ||
      tag.startsWith('016') ||
      tag.startsWith('017') ||
      tag.startsWith('018') ||
      tag.startsWith('019') ||
      tag.startsWith('020') ||
      tag.startsWith('023') ||
      tag.startsWith('024') ||
      tag.startsWith('025') ||
      tag.startsWith('028') ||
      tag.startsWith('029') ||
      tag.startsWith('030') ||
      tag.startsWith('032') ||
      title.includes('确认案件需求') ||
      title.includes('补充资料') ||
      title.includes('补充对应资料') ||
      title.includes('用印') ||
      title.includes('发起立案申请') ||
      title.includes('审核案件申请') ||
      title.includes('缴费') ||
      title.includes('垫缴') ||
      title.includes('传票') ||
      title.includes('判决') ||
      title.includes('调解') ||
      title.includes('开庭') ||
      title.includes('回款') ||
      title.includes('领款') ||
      title.includes('核销') ||
      title.includes('终本') ||
      title.includes('结案') ||
      title.includes('营收') ||
      title.includes('调账')
    );
  });
}

interface AttachmentDraft {
  id?: string;
  name: string;
  sizeLabel: string;
  kind?: 'image' | 'file';
  mimeType?: string;
  dataUrl?: string;
  textSnippet?: string;
  status?: 'queued' | 'uploading' | 'ready';
  uploadProgress?: number;
}

function parseReminderLogEntry(raw: string): {
  time: string | null;
  tag: string | null;
  body: string;
} {
  const trimmed = raw.trim();
  const sepIdx = trimmed.indexOf(' · ');
  let time: string | null = null;
  let rest = trimmed;
  if (sepIdx > 0 && sepIdx <= 20) {
    time = trimmed.slice(0, sepIdx).trim();
    rest = trimmed.slice(sepIdx + 3).trim();
  }
  const tagMatch = rest.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (tagMatch) {
    return { time, tag: tagMatch[1].trim(), body: tagMatch[2].trim() };
  }
  return { time, tag: null, body: rest };
}

interface SuperAgentWorkspaceProps {
  workflow: WorkflowItem;
  messages: AgentMessage[];
  role: WorkbenchRole;
  participants: ConversationParticipant[];
  sending: boolean;
  simulatingStep?: boolean;
  chatError: string | null;
  onSendMessage: (
    workflowId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => Promise<void>;
  onCompleteStep: (
    workflowId: string,
    formData: Record<string, string>,
    attachments?: AttachmentDraft[]
  ) => Promise<void>;
  onEngineTransition: (
    workflowId: string,
    payload: {
      action: EngineTransitionAction;
      stepId?: string;
      targetStepId?: string;
      reason?: string;
      signPersonName?: string;
    }
  ) => Promise<void>;
  onSimulateStep?: (
    workflowId: string,
    mode: 'reset_zero' | 'next' | 'jump',
    targetStep?: number
  ) => Promise<void>;
  onOpenH5: (workflowId: string) => void;
  onQuickSupervise: (workflowId: string) => void;
  onFocusStep?: (stepId: string) => void;
  onOpenExternalStep?: (step: WorkflowStep) => void;
  onJumpToRoleSample?: (targetRole: WorkbenchRole) => void;
  guidedAnchor?: {
    stepId: string;
    stepTitle: string;
    nonce: number;
    mode?: 'ask' | 'focus';
  } | null;
  onClearGuidedAnchor?: () => void;
  onStopThinking?: () => void;
  onExecuteLitigationAction?: (
    workflowId: string,
    payload: LitigationNodeActionPayload
  ) => Promise<{ ok?: boolean; message?: string } | void>;
}

function ProgressiveAgentText({
  text,
  animate,
  onPreview,
  seed,
  resolveStationAnchor,
  resolveMentionAnchor,
  onFocusStep,
}: {
  text: string;
  animate: boolean;
  onPreview: (att: PreviewableAttachment) => void;
  seed: string;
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
    const stepSize = Math.max(3, Math.ceil(text.length / 26));
    const timer = typeof window !== 'undefined' ? window.setInterval(() => {
      if (typeof window === 'undefined') {
        clearInterval(timer);
        return;
      }
      setVisibleCount((prev) => {
        const next = prev + stepSize;
        if (next >= text.length) {
          clearInterval(timer);
          return text.length;
        }
        return next;
      });
    }, 18) : undefined;
    return () => {
      if (timer !== undefined) clearInterval(timer);
    };
  }, [text, animate]);

  const isTyping = animate && visibleCount < text.length;

  return (
    <div>
      <FormattedText
        text={text.slice(0, visibleCount)}
        onPreview={onPreview}
        parseMentions={!isTyping}
        seed={seed}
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

export function SuperAgentWorkspace({
  workflow,
  messages,
  role,
  participants = [],
  sending,
  simulatingStep = false,
  chatError,
  onSendMessage,
  onCompleteStep,
  onEngineTransition,
  onSimulateStep,
  onOpenH5,
  onQuickSupervise,
  onFocusStep,
  onOpenExternalStep,
  onJumpToRoleSample,
  guidedAnchor,
  onClearGuidedAnchor,
  onStopThinking,
  onExecuteLitigationAction,
}: SuperAgentWorkspaceProps) {
  const [input, setInput] = useState('');
  const [showLogs, setShowLogs] = useState(false);
  const logsPopover = usePopoverPresence(showLogs);
  const [showExceptionDrawer, setShowExceptionDrawer] = useState(false);
  const exceptionPopover = usePopoverPresence(showExceptionDrawer);
  const [logQuery, setLogQuery] = useState('');
  const [showSimulationBar, setShowSimulationBar] = useState(false);
  const [animatedMsgIds, setAnimatedMsgIds] = useState<Set<string>>(new Set());
  const [anchorPulseActive, setAnchorPulseActive] = useState(false);
  const [autoSimulating, setAutoSimulating] = useState(false);
  const [hoveredSpeakerRole, setHoveredSpeakerRole] = useState<WorkbenchRole | null>(null);
  const [dismissedAnomalyKeys, setDismissedAnomalyKeys] = useState<Record<string, boolean>>({});
  const [dismissedExceptionKeys, setDismissedExceptionKeys] = useState<Record<string, boolean>>({});
  const logsPopoverRef = useRef<HTMLDivElement>(null);

  // Inline Executor Card state
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [submittingExec, setSubmittingExec] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Conversational Composer File & Image Upload state
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [processingUpload, setProcessingUpload] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [previewAttachment, setPreviewAttachment] =
    useState<PreviewableAttachment | null>(null);
  const chatImageInputRef = useRef<HTMLInputElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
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

  // Inline Approver Card state
  const [approvalComment, setApprovalComment] = useState('');
  const [approverPanelMode, setApproverPanelMode] = useState<
    null | 'rollback' | 'pre_sign' | 'post_sign' | 'reject'
  >(null);
  const [rejectReasonError, setRejectReasonError] = useState<string | null>(null);
  const [rollbackTargetId, setRollbackTargetId] = useState<string>('');
  const [signerName, setSignerName] = useState('');
  const [busyCardAction, setBusyCardAction] = useState<string | null>(null);
  const [aiCheckHovered, setAiCheckHovered] = useState(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showWorkspaceToast = (text: string) => {
    setToastNotice(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastNotice(null);
      toastTimerRef.current = null;
    }, 2400);
  };

  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const lastWorkflowIdRef = useRef<string>(workflow.id);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatViewportRef = useRef<HTMLDivElement | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const handleChatScroll: UIEventHandler<HTMLDivElement> = useCallback((e) => {
    const el = e.currentTarget;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(distanceToBottom > 180);
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = chatViewportRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    setShowScrollToBottom(false);
  }, [workflow.id]);

  useEffect(() => {
    const defaults: Record<string, string> = {};
    for (const f of workflow.h5Fields) {
      defaults[f.key] = workflow.h5SubmittedData?.[f.key] ?? f.defaultValue ?? '';
    }
    setFormValues(defaults);
    setAttachments([]);
    setPendingAttachments([]);
    setUploadNotice(null);
    setComposerExpanded(false);
    setApprovalComment('');
    setApproverPanelMode(null);
    setSignerName('');
    setShowLogs(false);
    setShowExceptionDrawer(false);
    setLogQuery('');
  }, [workflow.id, workflow.h5Fields, workflow.h5SubmittedData]);

  useEffect(() => {
    if (!showLogs && !showExceptionDrawer) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (logsPopoverRef.current && !logsPopoverRef.current.contains(e.target as Node)) {
        setShowLogs(false);
        setShowExceptionDrawer(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowLogs(false);
        setShowExceptionDrawer(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showLogs, showExceptionDrawer]);

  useEffect(() => {
    if (lastWorkflowIdRef.current !== workflow.id) {
      lastWorkflowIdRef.current = workflow.id;
      seenMsgIdsRef.current = new Set(messages.map((m) => m.id));
      setAnimatedMsgIds(new Set());
      return;
    }

    const newlyArrived: string[] = [];
    for (const m of messages) {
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
  }, [messages, workflow.id]);

  useEffect(() => {
    if (!guidedAnchor) return;
    setComposerExpanded(false);
    setAnchorPulseActive(true);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const timer = window.setTimeout(() => setAnchorPulseActive(false), 1800);
    return () => window.clearTimeout(timer);
  }, [guidedAnchor]);

  const totalSteps = workflow.steps.length;
  const completedStepCount = useMemo(
    () => workflow.steps.filter((s) => s.status === 'completed').length,
    [workflow.steps]
  );
  const allStepsPending = useMemo(
    () => totalSteps > 0 && workflow.steps.every((s) => s.status === 'pending'),
    [totalSteps, workflow.steps]
  );
  // 推演只跑 AI 自动站：当前卡在需要人处理/审批的站点时，推演停在这里等那个人。
  const gateStep = useMemo(
    () => workflow.steps.find((s) => s.status !== 'completed'),
    [workflow.steps]
  );
  const blockedByHuman = Boolean(gateStep && gateStep.nodeType !== 'AI');
  const gateOrderIndex = gateStep ? workflow.steps.indexOf(gateStep) : -1;
  const gateTitle = gateStep
    ? `第 ${gateStep.index} 站「${gateStep.title}」需要 ${gateStep.assigneeName} 处理，推演在此停靠`
    : '';

  useEffect(() => {
    setAutoSimulating(false);
  }, [workflow.id, role]);

  useEffect(() => {
    if (!autoSimulating || !onSimulateStep) return;
    if (completedStepCount >= totalSteps || blockedByHuman) {
      setAutoSimulating(false);
      return;
    }
    if (simulatingStep) return;
    const timer = window.setTimeout(() => {
      void onSimulateStep(workflow.id, 'next');
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    autoSimulating,
    blockedByHuman,
    completedStepCount,
    totalSteps,
    simulatingStep,
    onSimulateStep,
    workflow.id,
  ]);

  const handleToggleAutoSimulation = async () => {
    if (!onSimulateStep) return;
    if (autoSimulating) {
      setAutoSimulating(false);
      return;
    }
    if (blockedByHuman) return;
    if (completedStepCount >= totalSteps) {
      await onSimulateStep(workflow.id, 'jump', 0);
    }
    setAutoSimulating(true);
  };

  const currentStation = useMemo(
    () =>
      workflow.steps.find(
        (s) =>
          s.status === 'active' ||
          s.status === 'blocked' ||
          s.status === 'stalled' ||
          s.status === 'paused' ||
          s.status === 'rolled_back' ||
          s.status === 'awaiting_approval'
      ) ||
      (allStepsPending ? workflow.steps[0] : workflow.steps[workflow.steps.length - 1]),
    [workflow.steps, allStepsPending]
  );

  const resolveStationAnchor = useCallback(
    (stationIndex: number): TextAnchorTarget | undefined => {
      const step = workflow.steps.find((s) => s.index === stationIndex);
      if (!step) return undefined;
      return {
        stepId: step.id,
        label: `点击定位至第 ${step.index} 站「${step.title}」`,
      };
    },
    [workflow.steps]
  );

  const resolveMentionAnchor = useCallback(
    (name: string): TextAnchorTarget | undefined => {
      const normalized = name.trim();
      if (!normalized) return undefined;
      const directStep =
        workflow.steps.find((s) => s.assigneeName === normalized) ||
        workflow.steps.find(
          (s) => s.assigneeName.includes(normalized) || normalized.includes(s.assigneeName)
        );
      if (directStep) {
        return {
          stepId: directStep.id,
          label: `点击定位 @${normalized} 负责的第 ${directStep.index} 站「${directStep.title}」`,
        };
      }
      const participant = participants.find((p) => p.name === normalized);
      if (participant) {
        const roleStep = workflow.steps.find((s) => s.assigneeRole === participant.roleLabel);
        if (roleStep) {
          return {
            stepId: roleStep.id,
            label: `点击定位 @${normalized} 负责的第 ${roleStep.index} 站「${roleStep.title}」`,
          };
        }
      }
      if (
        normalized === workflow.superAgent.name ||
        normalized.toLowerCase() === 'superagent' ||
        normalized === 'AI'
      ) {
        const aiStep =
          workflow.steps.find((s) => s.nodeType === 'AI' || s.nodeType === 'AI_HUMAN') ||
          currentStation;
        if (aiStep) {
          return {
            stepId: aiStep.id,
            label: `点击定位 ${workflow.superAgent.name} 协同站点「第 ${aiStep.index} 站」`,
          };
        }
      }
      return undefined;
    },
    [workflow.steps, workflow.superAgent.name, participants, currentStation]
  );

  const myActionableStep = useMemo(
    () =>
      workflow.steps.find(
        (s) =>
          s.isMyStep &&
          (s.status === 'active' ||
            s.status === 'blocked' ||
            s.status === 'stalled' ||
            s.status === 'rolled_back' ||
            s.status === 'paused')
      ),
    [workflow.steps]
  );

  const myApproverSteps = useMemo(
    () => workflow.steps.filter((s) => isApproverStation(s)),
    [workflow.steps]
  );

  const approvalTargetStep = useMemo(() => {
    if (role === 'approver') {
      return (
        workflow.steps.find((s) => s.status === 'awaiting_approval') ||
        myApproverSteps.find((s) => s.status !== 'completed') ||
        myApproverSteps[0] ||
        null
      );
    }
    return (
      workflow.steps.find((s) => s.status === 'awaiting_approval') ||
      currentStation
    );
  }, [role, workflow.steps, myApproverSteps, currentStation]);

  const rollbackCandidates = useMemo(() => {
    if (!approvalTargetStep) return [];
    return workflow.steps.filter((s) => s.index < approvalTargetStep.index);
  }, [workflow.steps, approvalTargetStep]);

  useEffect(() => {
    if (!approvalTargetStep) return;
    const defaultTarget =
      approvalTargetStep.rollbackToStepId ||
      rollbackCandidates[rollbackCandidates.length - 1]?.id ||
      '';
    setRollbackTargetId(defaultTarget);
  }, [approvalTargetStep, rollbackCandidates]);

  const upstreamEvidenceSteps = useMemo(() => {
    return workflow.steps
      .filter(
        (s) =>
          s.status === 'completed' &&
          (Boolean(s.outputSummary) ||
            Boolean(s.aiOutput) ||
            (s.attachments && s.attachments.length > 0))
      )
      .slice(-3);
  }, [workflow.steps]);

  const compactMetrics = useMemo(() => workflow.metrics.slice(0, 3), [workflow.metrics]);

  // One case, one conversation: every participant reads the same thread and keeps talking in it.
  // Switching identity changes who "我" is and which actions I can take, never the history.
  const visibleMessages = messages;

  const allWorkspaceAttachments = useMemo<PreviewableAttachment[]>(() => {
    const list: PreviewableAttachment[] = [];
    for (const msg of visibleMessages) {
      if (msg.attachments && msg.attachments.length > 0) {
        list.push(...msg.attachments.map((att) => ({ ...att, origin: att.origin ?? 'attachment' as const })));
      }
    }
    if (pendingAttachments.length > 0) {
      list.push(...pendingAttachments.map((att) => ({ ...att, origin: 'upload' as const })));
    }
    if (attachments.length > 0) {
      list.push(...attachments.map((att) => ({ ...att, origin: 'upload' as const })));
    }
    if (workflow.uploadedFiles && workflow.uploadedFiles.length > 0) {
      list.push(...workflow.uploadedFiles.map((att) => ({ ...att, origin: att.origin ?? 'upload' as const })));
    }
    return list;
  }, [visibleMessages, pendingAttachments, attachments, workflow.uploadedFiles]);

  // 正文里写到的文件名也算会话文件：即使没有附件实体，也能点开流程上下文预览。
  const mentionedWorkspaceAttachments = useMemo<PreviewableAttachment[]>(() => {
    const list: PreviewableAttachment[] = [];
    for (const msg of visibleMessages) {
      for (const mention of extractMentionedAttachments(msg.content)) {
        list.push(buildMentionedPreview(mention, msg.id));
      }
    }
    return list;
  }, [visibleMessages]);

  const conversationFiles = useMemo<PreviewableAttachment[]>(() => {
    const map = new Map<string, PreviewableAttachment>();
    for (const file of [...allWorkspaceAttachments, ...mentionedWorkspaceAttachments]) {
      const key = file.name.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, file);
      } else if (!existing.dataUrl && file.dataUrl) {
        map.set(key, { ...existing, ...file, origin: existing.origin ?? file.origin });
      }
    }
    return Array.from(map.values());
  }, [allWorkspaceAttachments, mentionedWorkspaceAttachments]);

  const activeCardKind: ChatCardKind =
    role === 'executor'
      ? 'executor_task'
      : role === 'approver'
      ? 'approver_decision'
      : 'manager_dispatch';

  const lastAgentMessage = useMemo(
    () => [...visibleMessages].reverse().find((m) => m.role === 'agent'),
    [visibleMessages]
  );

  // The newest open turn carries an action card when it was addressed to me. The manager
  // supervises the whole case rather than waiting for a turn, so the console card is always open.
  const cardMessageId = useMemo(() => {
    const last = lastAgentMessage;
    if (!last || last.actionReceipt) return null;
    if (role === 'manager') return last.id;
    return last.ownerRole === role ? last.id : null;
  }, [lastAgentMessage, role]);

  const awaitingApprovalStep = useMemo(
    () => workflow.steps.find((s) => s.status === 'awaiting_approval') ?? null,
    [workflow.steps]
  );

  // After someone acts, the newest turn is a receipt rather than a question to me. The card
  // still has to appear when the station now needs me: the approver must see 审批 right after
  // the executor submits, not wait for the next Agent turn.
  const cardNeedsMeNow =
    role === 'manager' ||
    (role === 'executor' && Boolean(myActionableStep)) ||
    (role === 'approver' && Boolean(awaitingApprovalStep || myActionableStep));
  const showTrailingCard = !cardMessageId && !autoSimulating && cardNeedsMeNow;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [cardMessageId, messages.length, role, sending, workflow.id]);

  // A card can appear on its own (the station just reached me) without a new message. Jump to it
  // so the approval controls are not left below the fold.
  useEffect(() => {
    if (!showTrailingCard) return;
    const timer = window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ block: 'end' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [showTrailingCard, workflow.id]);

  const guidedStep = useMemo(() => {
    if (!guidedAnchor || guidedAnchor.mode === 'ask') return null;
    return workflow.steps.find((s) => s.id === guidedAnchor.stepId) ?? null;
  }, [guidedAnchor, workflow.steps]);

  const isGuidedHistoricalOrPending = Boolean(
    guidedStep &&
      guidedStep.id !== currentStation.id &&
      guidedStep.id !== approvalTargetStep?.id &&
      guidedStep.id !== myActionableStep?.id
  );

  const quickPromptsForRole = useMemo(() => {
    if (role === 'executor') {
      const docName =
        workflow.category === '诉讼追偿' ? '法院立案通知书' : '交付签收凭证';
      return [
        `核对第 ${myActionableStep?.index ?? currentStation.index} 站需要上传的${docName}要求`,
        '当前卡点是否有前置 AI 核验提示？',
        '帮我确认当前关键案号与金额信息',
      ];
    }
    if (role === 'approver') {
      const targetForPrompt = approvalTargetStep ?? currentStation;
      return [
        `结合已有材料，对第 ${targetForPrompt.index} 站「${targetForPrompt.title}」做审批风险研判`,
        '如果要驳回或前加签，建议退回或加签哪位负责人？',
        '列出本案尚待补齐的关键证据项',
      ];
    }
    return workflow.superAgent.quickPrompts.slice(0, 3);
  }, [role, workflow.category, workflow.superAgent.quickPrompts, myActionableStep, currentStation, approvalTargetStep]);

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

      // 1. Immediately create placeholders: first item starts uploading, rest enter queue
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

          // Process sequentially 1-by-1 through the queue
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

  const handleChatFilesPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await processChatFiles(files);
    }
    e.target.value = '';
  };

  const handleComposerPaste = async (e: React.ClipboardEvent<HTMLElement>) => {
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

  const submitChatMessage = async () => {
    const trimmed = input.trim();
    if ((!trimmed && pendingAttachmentsRef.current.length === 0) || sending) {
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
    // 不在这里清掉上传提示：如果附件因超限/读取失败被拒，用户发送后仍要看到原因。
    await onSendMessage(
      workflow.id,
      outgoingText,
      outgoingAttachments.length > 0 ? outgoingAttachments : undefined
    );
  };

  // 快捷问题/快捷入口也走同一套发送逻辑，已上传的附件不能被丢掉。
  const submitPrompt = async (prompt: string) => {
    if (sending) return;
    if (activeUploadPromiseRef.current) {
      await activeUploadPromiseRef.current;
    }
    const outgoingAttachments = pendingAttachmentsRef.current;
    setPendingAttachments([]);
    // 同上：附件失败原因保留到用户主动关闭或重新选择文件。
    await onSendMessage(
      workflow.id,
      prompt,
      outgoingAttachments.length > 0 ? outgoingAttachments : undefined
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    const isTestEnv =
      (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
      (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test');

    const placeholders: AttachmentDraft[] = files.map((file, idx) => {
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
      return {
        id: `deliverable-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        sizeLabel: formatFileSize(file.size),
        kind: isImage ? 'image' : 'file',
        mimeType: file.type || (isImage ? 'image/png' : 'application/octet-stream'),
        status: idx === 0 ? 'uploading' : 'queued',
        uploadProgress: idx === 0 ? 15 : 0,
      };
    });

    setAttachments((prev) => [...prev, ...placeholders]);

    const progressSteps = isTestEnv ? [] : [28, 56, 84, 100];
    const stepInterval = 135;

    for (let i = 0; i < files.length; i++) {
      const targetId = placeholders[i].id;
      const file = files[i];
      if (!isMountedRef.current) return;

      setAttachments((prev) =>
        prev.map((att) =>
          att.id === targetId
            ? {
                ...att,
                status: 'uploading',
                uploadProgress: Math.max(18, att.uploadProgress ?? 18),
              }
            : att
        )
      );

      const buildPromise = buildChatAttachment(file)
        .then((built) => ({ status: 'fulfilled' as const, value: built }))
        .catch(() => ({ status: 'rejected' as const }));

      for (const pct of progressSteps) {
        await new Promise((resolve) => setTimeout(resolve, stepInterval));
        if (!isMountedRef.current) return;
        setAttachments((prev) =>
          prev.map((att) =>
            att.id === targetId && att.status === 'uploading'
              ? { ...att, uploadProgress: pct }
              : att
          )
        );
      }

      const result = await buildPromise;
      if (!isMountedRef.current) return;

      setAttachments((prev) =>
        prev.map((att) => {
          if (att.id !== targetId) return att;
          if (result.status === 'fulfilled') {
            const built = result.value;
            return {
              ...att,
              name: built.name,
              sizeLabel: built.sizeLabel,
              kind: built.kind,
              mimeType: built.mimeType,
              dataUrl: built.dataUrl,
              textSnippet: built.textSnippet,
              status: 'ready',
              uploadProgress: 100,
            };
          }
          return { ...att, status: 'ready', uploadProgress: 100 };
        })
      );
    }
  };

  const handleAddSampleDocument = () => {
    const sampleName =
      workflow.category === '诉讼追偿'
        ? `法院立案通知书_${workflow.code}.pdf`
        : `${workflow.code}_交付凭证回执.pdf`;
    if (attachments.some((a) => a.name === sampleName)) return;
    const sampleSnippet =
      workflow.category === '诉讼追偿'
        ? `文书编号：${workflow.code}\n关联案件：${workflow.title}\n摘要说明：确认立案管辖与财产保全基础材料齐全，支持追加保全及庭前举证核验。`
        : `凭证编号：${workflow.code}\n关联流程：${workflow.title}\n摘要说明：交付签收与验收核验回执示例文档，用于推进当前环节审批流转。`;
    setAttachments((prev) => [
      ...prev,
      {
        name: sampleName,
        sizeLabel: '428 KB',
        kind: 'file',
        mimeType: 'application/pdf',
        textSnippet: sampleSnippet,
      },
    ]);
  };

  const handleExecuteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingExec) return;
    setSubmittingExec(true);
    try {
      await onCompleteStep(workflow.id, formValues, attachments);
      setAttachments([]);
    } finally {
      setSubmittingExec(false);
    }
  };

  const handleEngineCardAction = async (
    action: EngineTransitionAction,
    opts?: { stepId?: string; targetStepId?: string; reason?: string; signPersonName?: string }
  ) => {
    if (busyCardAction) return;
    setBusyCardAction(action);
    try {
      await onEngineTransition(workflow.id, {
        action,
        stepId: opts?.stepId ?? approvalTargetStep?.id ?? currentStation.id,
        targetStepId: opts?.targetStepId,
        reason: opts?.reason,
        signPersonName: opts?.signPersonName,
      });
      setApproverPanelMode(null);
      setApprovalComment('');
      setSignerName('');
    } finally {
      setBusyCardAction(null);
    }
  };

  const renderExecutorCard = (standalone = false, cardKey = 'live') => {
    const targetStep = myActionableStep;

    return (
      <div
        className={`w-full animate-panel-enter ${
          standalone
            ? `overflow-hidden max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] rounded-2xl border bg-t-surface shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.32)] transition-all duration-300 ${
                anchorPulseActive && guidedAnchor?.mode !== 'ask'
                  ? 'border-t-accent ring-2 ring-t-accent/35'
                  : 'border-t-border-strong/70'
              }`
            : 'pt-3 border-t border-t-border/60 space-y-2.5'
        }`}
      >
        <div
          className={
            standalone
              ? 'px-4 py-2.5 border-b border-t-border/60 bg-t-subtle/60'
              : ''
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-t-accent shrink-0" />
              <span className="text-[12.5px] font-semibold text-t-text truncate">
                {standalone
                  ? `第 ${(targetStep ?? currentStation).index} 站 · ${(targetStep ?? currentStation).title}`
                  : targetStep
                  ? `第 ${targetStep.index} 站待交付 · ${targetStep.title}`
                  : '本节点状态'}
              </span>
              {standalone && (
                <span className="text-[11px] font-medium text-t-text-3 shrink-0 whitespace-nowrap">
                  · {targetStep ? '待确认交付' : '只读'}
                </span>
              )}
            </div>
            {(targetStep ?? currentStation).externalAction && onOpenExternalStep && (
              <button
                type="button"
                onClick={() => onOpenExternalStep(targetStep ?? currentStation)}
                className="icon-anim-btn icon-anim-external text-[11.5px] font-medium text-t-accent hover:bg-t-accent-soft/65 px-2.5 py-1 rounded-lg border border-t-border-strong/70 inline-flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{(targetStep ?? currentStation).externalAction?.label}</span>
              </button>
            )}
          </div>
        </div>

        {targetStep ? (
          <form onSubmit={handleExecuteSubmit} className={standalone ? 'p-4 bg-t-surface space-y-4' : 'space-y-3.5'}>
            {(targetStep.humanTask || targetStep.aiRoleTask) && (
              <p className="text-xs text-t-text-2 leading-relaxed">
                {targetStep.humanTask || targetStep.aiRoleTask}
              </p>
            )}

            {/* File upload zone inside chat card */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 h-9 px-3 rounded-lg border border-dashed border-t-border-strong/80 hover:border-t-accent/70 hover:bg-t-accent-soft/40 bg-t-subtle/60 transition-colors flex items-center justify-center gap-2 text-xs font-medium text-t-text-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-t-text-2" />
                  <span>上传交付文书</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddSampleDocument}
                  className="h-9 px-3 text-xs font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border-strong/75 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                >
                  + 示例文书
                </button>
              </div>

              {(attachments.length > 0 || (workflow.uploadedFiles && workflow.uploadedFiles.length > 0)) && (() => {
                const savedFiles = workflow.uploadedFiles ?? [];
                const totalFiles = attachments.length + savedFiles.length;
                const uploadingCount = attachments.filter(
                  (a) => a.status === 'uploading' || a.status === 'queued'
                ).length;
                const readyDraftCount = attachments.length - uploadingCount;
                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-t-muted">
                      <span>交付附件（{totalFiles}）</span>
                      <span className="font-mono tabular-nums">
                        {uploadingCount > 0 ? `上传中 ${uploadingCount}` : ''}
                        {uploadingCount > 0 && (readyDraftCount > 0 || savedFiles.length > 0) ? ' · ' : ''}
                        {readyDraftCount > 0 ? `待提交 ${readyDraftCount}` : ''}
                        {readyDraftCount > 0 && savedFiles.length > 0 ? ' · ' : ''}
                        {savedFiles.length > 0 ? `已归档 ${savedFiles.length}` : ''}
                      </span>
                    </div>
                    <OverlayScrollArea
                      autoHeight
                      viewportClassName={`grid gap-1.5 max-h-[172px] pr-0.5 ${
                        totalFiles > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {attachments.map((file, idx) => {
                        const isUploading = file.status === 'uploading';
                        const isQueued = file.status === 'queued';
                        const isBusy = isUploading || isQueued;
                        const pct = Math.round(file.uploadProgress ?? 0);
                        return (
                          <div
                            key={file.id || `${file.name}-${idx}`}
                            data-upload-status={file.status ?? 'ready'}
                            className={`group/file relative overflow-hidden h-8 flex items-center justify-between gap-2 px-2.5 rounded-lg border text-xs transition-colors ${
                              isUploading
                                ? 'bg-t-accent-soft/35 border-t-accent-border/80 text-t-text'
                                : 'bg-t-subtle/90 hover:bg-t-elevated/85 border-t-border/80 text-t-text'
                            } ${totalFiles > 1 && file.name.length > 24 ? 'sm:col-span-2' : ''}`}
                          >
                            {isUploading && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 bottom-0 h-[2px] bg-t-accent transition-all duration-150"
                                style={{ width: `${Math.max(12, pct)}%` }}
                              />
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => !isBusy && setPreviewAttachment(file)}
                              className="inline-flex items-center gap-1.5 min-w-0 flex-1 text-left hover:text-t-accent transition-colors cursor-pointer disabled:cursor-default disabled:hover:text-t-text"
                              title={
                                isUploading
                                  ? `正在上传 ${file.name}`
                                  : isQueued
                                  ? `等待上传 ${file.name}`
                                  : `预览 ${file.name}`
                              }
                            >
                              {isUploading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-t-accent shrink-0" />
                              ) : isQueued ? (
                                <Clock className="w-3.5 h-3.5 text-t-muted shrink-0" />
                              ) : (
                                <AttachmentTypeIcon
                                  name={file.name}
                                  mimeType={file.mimeType}
                                  className="w-3.5 h-3.5 shrink-0"
                                />
                              )}
                              <span className="truncate text-[11.5px] font-medium">
                                {file.name}
                              </span>
                              {isUploading ? (
                                <span className="text-[10.5px] font-mono tabular-nums text-t-accent shrink-0">
                                  {pct}%
                                </span>
                              ) : isQueued ? (
                                <span className="text-[10.5px] text-t-muted shrink-0">
                                  排队中
                                </span>
                              ) : (
                                <>
                                  <span className="text-[10.5px] font-mono text-t-muted shrink-0">
                                    {file.sizeLabel}
                                  </span>
                                  <Eye className="w-3 h-3 shrink-0 text-t-text-3 opacity-0 group-hover/file:opacity-100 transition-opacity" />
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="icon-anim-btn icon-anim-close p-0.5 rounded text-t-muted hover:text-t-danger hover:bg-t-danger-soft/60 cursor-pointer shrink-0 transition-colors"
                              aria-label={`移除 ${file.name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                      {savedFiles.map((uf, idx) => (
                        <button
                          key={`saved-${uf.name}-${idx}`}
                          type="button"
                          onClick={() => setPreviewAttachment(uf)}
                          className={`group/file h-8 w-full flex items-center justify-between gap-2 px-2.5 rounded-lg bg-t-subtle/60 hover:bg-t-elevated/75 border border-t-border/75 text-xs text-t-text-2 hover:text-t-text transition-colors cursor-pointer text-left ${
                            totalFiles > 1 && uf.name.length > 24 ? 'sm:col-span-2' : ''
                          }`}
                          title={`预览已归档文件 ${uf.name}`}
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0 flex-1">
                            <AttachmentTypeIcon name={uf.name} mimeType={uf.mimeType} className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate text-[11.5px] font-medium">
                              {uf.name}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-t-muted shrink-0">
                            <Eye className="w-3 h-3 opacity-0 group-hover/file:opacity-100 text-t-text-3 transition-opacity" />
                            <Check className="w-3 h-3 text-t-ok shrink-0" aria-hidden="true" />
                            <span>{uf.uploadedAt}</span>
                          </span>
                        </button>
                      ))}
                    </OverlayScrollArea>
                  </div>
                );
              })()}
            </div>

            {/* Key Form Fields */}
            {workflow.h5Fields.length > 0 && (() => {
              const nonTextareaFields = workflow.h5Fields.filter((f) => f.type !== 'textarea');
              const hasNumberAndSelect =
                nonTextareaFields.length === 2 &&
                nonTextareaFields.some((f) => f.type === 'number') &&
                nonTextareaFields.some((f) => f.type === 'select');
              const inputShell =
                'w-full px-3 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border hover:border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent focus:ring-2 focus:ring-t-accent/12 transition-all';

              return (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-x-3 gap-y-3.5 pt-3.5 border-t border-t-border/70">
                  {workflow.h5Fields.map((field) => {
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
                          htmlFor={`card-${cardKey}-${workflow.id}-${field.key}`}
                          className="block text-[11px] font-medium text-t-text-3 leading-none"
                        >
                          {field.label}
                          {field.required && <span className="text-t-danger ml-0.5">*</span>}
                        </label>
                        {field.type === 'select' && field.options ? (
                          <CustomSelect
                            id={`card-${cardKey}-${workflow.id}-${field.key}`}
                            ariaLabel={field.label}
                            value={formValues[field.key] ?? ''}
                            options={field.options}
                            onChange={(nextVal) =>
                              setFormValues((prev) => ({ ...prev, [field.key]: nextVal }))
                            }
                          />
                        ) : field.type === 'textarea' ? (
                          <AutoGrowTextarea
                            id={`card-${cardKey}-${workflow.id}-${field.key}`}
                            minRows={2}
                            maxHeight={128}
                            value={formValues[field.key] ?? ''}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            className={`${inputShell} py-2 leading-relaxed`}
                          />
                        ) : (
                          <input
                            id={`card-${cardKey}-${workflow.id}-${field.key}`}
                            type={field.type === 'number' ? 'number' : 'text'}
                            value={formValues[field.key] ?? ''}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            className={`${inputShell} h-9 ${field.type === 'number' ? 'font-mono tabular-nums' : ''}`}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {(() => {
              const hasUploadingDeliverables = attachments.some(
                (a) => a.status === 'uploading' || a.status === 'queued'
              );
              return (
                <div className="pt-3 border-t border-t-border/70 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-t-muted">
                    {hasUploadingDeliverables
                      ? '文书上传中，请稍候...'
                      : '核验无误后提交，流转至下一站点'}
                  </span>
                  <button
                    type="submit"
                    disabled={submittingExec || hasUploadingDeliverables}
                    className="h-8 px-3.5 text-[12px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover dark:ring-1 dark:ring-white/[0.12] rounded-lg shadow-[0_1px_3px_color-mix(in_srgb,var(--t-cta)_24%,transparent)] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {submittingExec || hasUploadingDeliverables ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {hasUploadingDeliverables ? '上传文书中...' : '提交交付件并推进'}
                    </span>
                  </button>
                </div>
              );
            })()}
          </form>
        ) : (
          <div className={standalone ? 'p-3.5 bg-t-surface flex flex-wrap items-center justify-between gap-2 text-xs' : 'flex flex-wrap items-center justify-between gap-2 text-xs'}>
            <span className="text-t-text-3">
              当前：<span className="font-medium text-t-text">{currentStation.assigneeName}</span>
            </span>
            {onJumpToRoleSample && (
              <button
                type="button"
                onClick={() => onJumpToRoleSample('executor')}
                className="h-8 px-3 text-[11.5px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
              >
                待我执行 →
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderApproverCard = (standalone = false) => {
    if (!approvalTargetStep) {
      return (
        <div className="mt-1.5 w-full max-w-[580px] @[720px]/chat:max-w-[880px] rounded-2xl border border-t-border-strong/75 bg-t-surface overflow-hidden animate-panel-enter">
          <div className="px-3.5 py-2.5 bg-t-subtle border-b border-t-border flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-t-text">暂无待审批节点</span>
            <div className="flex items-center gap-2 shrink-0">
              {onJumpToRoleSample && (
                <button
                  type="button"
                  onClick={() => onJumpToRoleSample('approver')}
                  className="text-[11px] font-medium text-t-accent hover:underline shrink-0 whitespace-nowrap cursor-pointer"
                >
                  跳转待审批案例 →
                </button>
              )}
            </div>
          </div>
          <div className="p-3.5 text-xs text-t-muted">
            当前实例暂无分配给你的审批节点
          </div>
        </div>
      );
    }

    const isCompleted = approvalTargetStep.status === 'completed';
    const isStore002 = isStoreManager002Step(approvalTargetStep);
    const visibleMetrics = isStore002
      ? compactMetrics.filter((metric) => !isHiddenMetricOn002(metric.label, metric.value))
      : compactMetrics;

    return (
      <div
        data-testid={isStore002 ? 'approver-002-minimal-card' : undefined}
        className={`w-full animate-panel-enter ${
          standalone
            ? `overflow-hidden max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] rounded-2xl border bg-t-surface shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.32)] transition-all duration-300 ${
                anchorPulseActive && guidedAnchor?.mode !== 'ask'
                  ? 'border-t-accent ring-2 ring-t-accent/35'
                  : 'border-t-border-strong/70'
              }`
            : 'pt-3 border-t border-t-border/60 space-y-2.5'
        }`}
      >
        <div
          className={
            standalone
              ? 'px-4 py-2.5 border-b border-t-border/60 bg-t-subtle/60'
              : ''
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-t-accent shrink-0" />
              <span className="text-[12.5px] font-semibold text-t-text truncate">
                {standalone
                  ? `第 ${approvalTargetStep.index} 站 · ${approvalTargetStep.title}`
                  : `本节点审批 · 第 ${approvalTargetStep.index} 站「${approvalTargetStep.title}」`}
              </span>
              {approvalTargetStep.isAddedSign && (
                <span className="text-[11px] font-medium text-t-warn shrink-0">
                  · {approvalTargetStep.isAddedSign === 'pre' ? '前加签' : '后加签'}
                </span>
              )}
              {approvalTargetStep.status !== 'awaiting_approval' ? (
                <span className="inline-flex items-center gap-1 text-t-ok text-[11px] font-medium shrink-0 whitespace-nowrap">
                  · <Check className="w-3 h-3 shrink-0" />
                  <span>已处理</span>
                </span>
              ) : isStore002 ? (
                <span className="inline-flex items-center text-t-warn text-[11px] font-medium shrink-0 whitespace-nowrap">
                  · 店长极简审批 · 无审批时效约束
                </span>
              ) : (
                <span className="inline-flex items-center text-t-warn text-[11px] font-medium shrink-0 whitespace-nowrap">
                  · 待确认审批
                </span>
              )}
            </div>
            {approvalTargetStep.status !== 'awaiting_approval' && onJumpToRoleSample && (
              <button
                type="button"
                onClick={() => onJumpToRoleSample('approver')}
                className="icon-anim-btn icon-anim-arrow-right text-[11.5px] font-medium text-t-accent hover:bg-t-accent-soft/65 px-2.5 py-1 rounded-lg border border-t-border-strong/70 inline-flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer transition-colors"
              >
                <span>跳转待审批</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className={standalone ? 'p-4 bg-t-surface space-y-3' : 'space-y-2.5'}>
          {/* Compact Key Metrics (standalone only so embedded card stays uncrowded) */}
          {standalone && visibleMetrics.length > 0 && (
            <div
              className={`grid pb-2.5 border-b border-t-border divide-x divide-t-border ${
                visibleMetrics.length === 1
                  ? 'grid-cols-1'
                  : visibleMetrics.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-3'
              }`}
            >
              {visibleMetrics.map((metric, idx) => (
                <div key={metric.label} className={`min-w-0 ${idx > 0 ? 'pl-2.5' : ''} pr-2.5`}>
                  <div className="text-[11px] text-t-muted truncate">{metric.label}</div>
                  <div
                    className={`text-[13px] font-semibold font-mono tabular-nums truncate mt-0.5 ${
                      metric.highlight === 'critical'
                        ? 'text-t-danger'
                        : metric.highlight === 'warning'
                        ? 'text-t-warn'
                        : 'text-t-text'
                    }`}
                  >
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Existing Files & Form Inputs (flat hairline separated, no nested box) */}
          {(workflow.uploadedFiles?.length || workflow.h5SubmittedData) && (
            <div className="pb-2.5 border-b border-t-border space-y-1.5 text-[11px]">
              {workflow.uploadedFiles && workflow.uploadedFiles.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {workflow.uploadedFiles.map((f, i) => (
                    <button
                      key={`${f.name}-${i}`}
                      type="button"
                      onClick={() => setPreviewAttachment(f)}
                      className="group/file inline-flex items-center gap-1 text-t-accent hover:underline font-medium cursor-pointer"
                      title="点击查看文件预览"
                    >
                      <AttachmentTypeIcon name={f.name} mimeType={f.mimeType} className="w-3.5 h-3.5" />
                      <span>{f.name}</span>
                      <Eye className="w-3 h-3 opacity-0 group-hover/file:opacity-100" />
                    </button>
                  ))}
                </div>
              )}
              {workflow.h5SubmittedData && (
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-t-text-2">
                  {Object.entries(workflow.h5SubmittedData).map(([k, v]) => (
                    <span key={k}>
                      <span className="text-t-muted">{k}：</span>
                      {v}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Upstream Outputs + AI Brief (002 hides AI review / score / triage threshold) */}
          <div className="space-y-1 text-[11px]">
            {upstreamEvidenceSteps.map((s) => (
              <div key={s.id} className="flex items-start gap-1.5 text-t-text-2">
                <span className="font-mono text-t-muted shrink-0">
                  #{String(s.index).padStart(2, '0')}
                </span>
                <span className="truncate">
                  <span className="font-medium text-t-text">{s.title}：</span>
                  {s.aiOutput || s.outputSummary}
                </span>
              </div>
            ))}
            {isStore002 ? (
              <div className="pt-1 text-t-muted">
                请核对申请原因与合并合同清单；通过免填意见，不通过须填写原因并作废退回。
              </div>
            ) : (
              <div className="pt-1 text-t-accent">
                <span className="font-semibold">AI 审查：</span>
                <span>
                  {workflow.anomaly?.active
                    ? `${workflow.anomaly.title}——${workflow.anomaly.suggestedAction}`
                    : workflow.instanceSummary}
                </span>
              </div>
            )}
          </div>

          {isStore002 ? (
            <div className="pt-3 border-t border-t-border/70 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="approver-002-pass"
                  disabled={busyCardAction !== null || isCompleted}
                  onClick={() => {
                    setRejectReasonError(null);
                    setApproverPanelMode(null);
                    void handleEngineCardAction('approve', { reason: undefined });
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 text-[12px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover dark:ring-1 dark:ring-white/[0.12] rounded-lg shadow-[0_1px_3px_color-mix(in_srgb,var(--t-cta)_24%,transparent)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {busyCardAction === 'approve' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>通过（免填意见）</span>
                </button>

                <button
                  type="button"
                  data-testid="approver-002-reject-toggle"
                  disabled={busyCardAction !== null || isCompleted}
                  onClick={() => {
                    setRejectReasonError(null);
                    setApproverPanelMode((p) => (p === 'reject' ? null : 'reject'));
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium rounded-lg border active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    approverPanelMode === 'reject'
                      ? 'bg-t-danger-soft border-t-danger text-t-danger'
                      : 'bg-t-surface border-t-border-strong/70 text-t-danger hover:bg-t-danger-soft/70'
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>不通过（作废退回）</span>
                </button>
              </div>

              {approverPanelMode === 'reject' && (
                <div className="p-2.5 rounded-lg bg-t-danger-soft border border-t-danger-border space-y-2 animate-panel-enter">
                  <div className="text-[11px] font-medium text-t-danger">
                    不通过将直接作废本申请并退回发起人，必须填写原因：
                  </div>
                  <AutoGrowTextarea
                    minRows={2}
                    maxHeight={120}
                    aria-label="002 不通过原因"
                    data-testid="approver-002-reject-reason"
                    value={approvalComment}
                    onChange={(e) => {
                      setApprovalComment(e.target.value);
                      if (rejectReasonError) setRejectReasonError(null);
                    }}
                    placeholder="请填写不通过原因（必填）..."
                    className="w-full px-3 py-2 text-xs leading-relaxed bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-danger-border rounded-lg focus:outline-none focus:border-t-danger transition-all"
                  />
                  {rejectReasonError && (
                    <div
                      data-testid="approver-002-reject-error"
                      className="text-[11px] font-medium text-t-danger"
                    >
                      {rejectReasonError}
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setApproverPanelMode(null);
                        setRejectReasonError(null);
                      }}
                      className="px-2.5 py-1 text-[11.5px] font-medium text-t-text-2 hover:text-t-text cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      data-testid="approver-002-reject-confirm"
                      disabled={busyCardAction !== null}
                      onClick={() => {
                        const trimmed = approvalComment.trim();
                        if (!trimmed) {
                          setRejectReasonError('002 审批不通过必须填写原因');
                          return;
                        }
                        setRejectReasonError(null);
                        void handleEngineCardAction('reject', { reason: trimmed });
                      }}
                      className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-t-danger hover:opacity-90 rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      确认不通过并作废
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Comment + 5 Core Approval Operations */
            <div className="pt-3 border-t border-t-border/70 space-y-2.5">
              <AutoGrowTextarea
                minRows={1}
                maxHeight={120}
                aria-label="审批意见"
                value={approvalComment}
                onChange={(e) => setApprovalComment(e.target.value)}
                placeholder="填写审批意见（支持多行展开）..."
                className="w-full px-3 py-2 text-xs leading-relaxed bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border hover:border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent focus:ring-2 focus:ring-t-accent/12 transition-all"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyCardAction !== null || isCompleted}
                  onClick={() =>
                    handleEngineCardAction('approve', {
                      reason: approvalComment.trim() || undefined,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 text-[12px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover dark:ring-1 dark:ring-white/[0.12] rounded-lg shadow-[0_1px_3px_color-mix(in_srgb,var(--t-cta)_24%,transparent)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {busyCardAction === 'approve' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>通过</span>
                </button>

                <button
                  type="button"
                  disabled={busyCardAction !== null || isCompleted}
                  onClick={() =>
                    setApproverPanelMode((p) => (p === 'reject' ? null : 'reject'))
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium rounded-lg border active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    approverPanelMode === 'reject'
                      ? 'bg-t-danger-soft border-t-danger text-t-danger'
                      : 'bg-t-surface border-t-border-strong/70 text-t-danger hover:bg-t-danger-soft/70'
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>不通过</span>
                </button>

                <button
                  type="button"
                  disabled={busyCardAction !== null || rollbackCandidates.length === 0}
                  onClick={() =>
                    setApproverPanelMode((p) => (p === 'rollback' ? null : 'rollback'))
                  }
                  className={`icon-anim-btn icon-anim-reset inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium rounded-lg border active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    approverPanelMode === 'rollback'
                      ? 'bg-t-accent-soft border-t-accent text-t-accent'
                      : 'bg-t-surface border-t-border-strong/70 text-t-text-2 hover:text-t-text hover:bg-t-elevated'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 text-t-muted" />
                  <span>驳回</span>
                </button>

                <button
                  type="button"
                  disabled={busyCardAction !== null || isCompleted}
                  onClick={() =>
                    setApproverPanelMode((p) => (p === 'pre_sign' ? null : 'pre_sign'))
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium rounded-lg border active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    approverPanelMode === 'pre_sign'
                      ? 'bg-t-accent-soft border-t-accent text-t-accent'
                      : 'bg-t-surface border-t-border-strong/70 text-t-text-2 hover:text-t-text hover:bg-t-elevated'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5 text-t-muted" />
                  <span>前加签</span>
                </button>

                <button
                  type="button"
                  disabled={busyCardAction !== null || isCompleted}
                  onClick={() =>
                    setApproverPanelMode((p) => (p === 'post_sign' ? null : 'post_sign'))
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium rounded-lg border active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    approverPanelMode === 'post_sign'
                      ? 'bg-t-accent-soft border-t-accent text-t-accent'
                      : 'bg-t-surface border-t-border-strong/70 text-t-text-2 hover:text-t-text hover:bg-t-elevated'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5 text-t-muted" />
                  <span>后加签</span>
                </button>
              </div>

              {approverPanelMode === 'reject' && (
                <div className="p-2.5 rounded-lg bg-t-danger-soft border border-t-danger-border flex flex-wrap items-center justify-between gap-2 animate-panel-enter">
                  <span className="text-[11px] text-t-danger">
                    标记「{approvalTargetStep.title}」为不通过并阻塞
                  </span>
                  <button
                    type="button"
                    disabled={busyCardAction !== null}
                    onClick={() =>
                      handleEngineCardAction('reject', {
                        reason: approvalComment.trim() || undefined,
                      })
                    }
                    className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-t-danger hover:opacity-90 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    确认不通过
                  </button>
                </div>
              )}

              {approverPanelMode === 'rollback' && (
                <div className="p-2.5 rounded-lg bg-t-accent-soft border border-t-accent-border flex flex-wrap items-center justify-between gap-2 animate-panel-enter">
                  <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                    <span className="text-[11px] font-medium text-t-accent shrink-0">
                      驳回至
                    </span>
                    <div className="flex-1 min-w-0">
                      <CustomSelect
                        ariaLabel="驳回目标站点"
                        size="sm"
                        value={rollbackTargetId}
                        options={rollbackCandidates.map((cand) => ({
                          value: cand.id,
                          label: `第 ${cand.index} 站 · ${cand.title}（${cand.assigneeName}）`,
                        }))}
                        onChange={setRollbackTargetId}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyCardAction !== null || !rollbackTargetId}
                    onClick={() =>
                      handleEngineCardAction('rollback', {
                        targetStepId: rollbackTargetId,
                        reason: approvalComment.trim() || undefined,
                      })
                    }
                    className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    确认驳回
                  </button>
                </div>
              )}

              {(approverPanelMode === 'pre_sign' || approverPanelMode === 'post_sign') && (
                <div className="p-2.5 rounded-lg bg-t-accent-soft border border-t-accent-border space-y-2 animate-panel-enter">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-medium text-t-accent">
                      {approverPanelMode === 'pre_sign' ? '前加签' : '后加签'}
                    </span>
                    <div className="flex items-center gap-2">
                      {['王法务总监', '顾明远', '风控合规委'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setSignerName(preset)}
                          className="text-[11px] text-t-accent hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label="加签人姓名"
                      value={signerName}
                      onChange={(e) => setSignerName(e.target.value)}
                      placeholder="加签人姓名"
                      className="flex-1 px-2.5 py-1 text-xs bg-t-input text-t-text placeholder:text-t-muted/80 border border-t-border-strong rounded-lg focus:outline-none focus:border-t-accent"
                    />
                    <button
                      type="button"
                      disabled={busyCardAction !== null}
                      onClick={() =>
                        handleEngineCardAction(approverPanelMode, {
                          reason: approvalComment.trim() || undefined,
                          signPersonName:
                            signerName.trim() ||
                            (approverPanelMode === 'pre_sign' ? '王法务总监' : '顾明远'),
                        })
                      }
                      className="px-3 py-1.5 text-[11.5px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      {approverPanelMode === 'pre_sign' ? '确认前加签' : '确认后加签'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderManagerDispatchCard = (standalone = false) => {
    const isPaused = currentStation.status === 'paused';
    const isAwaiting = currentStation.status === 'awaiting_approval';
    const isBlocked = currentStation.status === 'blocked';
    const isDone = workflow.stage === 'completed';

    return (
      <div
        className={`w-full animate-panel-enter ${
          standalone
            ? `overflow-hidden max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] rounded-2xl border bg-t-surface shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.32)] transition-all duration-300 ${
                anchorPulseActive && guidedAnchor?.mode !== 'ask'
                  ? 'border-t-accent ring-2 ring-t-accent/35'
                  : 'border-t-border-strong/70'
              }`
            : 'pt-3 border-t border-t-border/60 space-y-2.5'
        }`}
      >
        <div
          className={
            standalone
              ? 'px-4 py-2.5 border-b border-t-border/60 bg-t-subtle/60'
              : ''
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-t-accent shrink-0" />
              <span className="text-[12.5px] font-semibold text-t-text truncate">
                {isDone
                  ? '全流程已闭环归档'
                  : `第 ${currentStation.index} 站 · ${currentStation.title}（${currentStation.assigneeName}）`}
              </span>
            </div>
            {currentStation.externalAction && onOpenExternalStep && (
              <button
                type="button"
                onClick={() => onOpenExternalStep(currentStation)}
                className="icon-anim-btn icon-anim-external text-[11.5px] font-medium text-t-accent hover:bg-t-accent-soft/65 px-2.5 py-1 rounded-lg border border-t-border-strong/70 inline-flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{currentStation.externalAction.label}</span>
              </button>
            )}
          </div>
        </div>

        <div className={standalone ? 'p-4 bg-t-surface space-y-3' : 'space-y-2'}>
          {standalone && (
            <div className="grid grid-cols-3 pb-2.5 border-b border-t-border divide-x divide-t-border">
              {compactMetrics.map((metric, idx) => (
                <div key={metric.label} className={`min-w-0 ${idx > 0 ? 'pl-2.5' : ''} pr-2.5`}>
                  <div className="text-[11px] text-t-muted truncate">{metric.label}</div>
                  <div
                    className={`text-[13px] font-semibold font-mono tabular-nums truncate mt-0.5 ${
                      metric.highlight === 'critical'
                        ? 'text-t-danger'
                        : metric.highlight === 'warning'
                        ? 'text-t-warn'
                        : 'text-t-text'
                    }`}
                  >
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isDone && (
            <div className="flex flex-wrap items-center gap-2">
              {isPaused || isBlocked ? (
                <button
                  type="button"
                  disabled={busyCardAction !== null}
                  onClick={() =>
                    handleEngineCardAction('resume', { stepId: currentStation.id })
                  }
                  className="icon-anim-btn icon-anim-play inline-flex items-center gap-1.5 h-8 px-3.5 text-[12px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover dark:ring-1 dark:ring-white/[0.12] rounded-lg shadow-[0_1px_3px_color-mix(in_srgb,var(--t-cta)_24%,transparent)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isBlocked ? '解除阻塞' : '恢复运行'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyCardAction !== null}
                  onClick={() =>
                    handleEngineCardAction(isAwaiting ? 'approve' : 'advance', {
                      stepId: currentStation.id,
                    })
                  }
                  className="icon-anim-btn icon-anim-arrow-right inline-flex items-center gap-1.5 h-8 px-3.5 text-[12px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover dark:ring-1 dark:ring-white/[0.12] rounded-lg shadow-[0_1px_3px_color-mix(in_srgb,var(--t-cta)_24%,transparent)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>{isAwaiting ? '审批通过' : '推进节点'}</span>
                </button>
              )}

              {!isPaused && (
                <button
                  type="button"
                  disabled={busyCardAction !== null}
                  onClick={() =>
                    handleEngineCardAction('pause', {
                      stepId: currentStation.id,
                      reason: '管理员于对话操作卡发起临时挂起',
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border-strong/70 rounded-lg active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Pause className="w-3.5 h-3.5 text-t-muted" />
                  <span>挂起</span>
                </button>
              )}

              {currentStation.rollbackToStepId && (
                <button
                  type="button"
                  disabled={busyCardAction !== null}
                  onClick={() =>
                    handleEngineCardAction('rollback', {
                      stepId: currentStation.id,
                      targetStepId: currentStation.rollbackToStepId,
                      reason: currentStation.rollbackLabel || '退回上游复核',
                    })
                  }
                  className="icon-anim-btn icon-anim-reset inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border-strong/70 rounded-lg active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-t-muted" />
                  <span>回退</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onQuickSupervise(workflow.id)}
                className="icon-anim-btn icon-anim-supervise inline-flex items-center gap-1.5 h-8 px-2.5 text-[12px] font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border-strong/70 rounded-lg active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
              >
                <MessageSquareShare className="w-3.5 h-3.5 text-t-muted" />
                <span>督办</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCardByKind = (
    kind: ChatCardKind,
    standalone = false,
    cardKey = 'live'
  ) => {
    if (kind === 'executor_task') return renderExecutorCard(standalone, cardKey);
    if (kind === 'approver_decision') return renderApproverCard(standalone);
    return renderManagerDispatchCard(standalone);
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
            松开添加至对话
          </div>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
        onChange={handleFileChange}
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
      {/* Compact Unified Workspace Header */}
      <div
        ref={logsPopoverRef}
        className="relative z-30 px-4 py-2 border-b border-t-border shrink-0 bg-t-subtle"
      >
        <div className="mx-auto w-full max-w-[1080px] space-y-1.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <h1 className="text-[14px] font-semibold text-t-text leading-tight truncate shrink-0 max-w-[240px] sm:max-w-[340px]" title={workflow.title || '未命名流程'}>
                {workflow.title || '未命名流程'}
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-medium tabular-nums shrink-0 ${
                  workflow.slaState === 'overdue'
                    ? 'text-t-danger bg-t-danger-soft'
                    : workflow.slaState === 'warning'
                    ? 'text-t-warn bg-t-warn-soft'
                    : 'text-t-ok bg-t-ok-soft'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    workflow.slaState === 'overdue'
                      ? 'bg-t-danger'
                      : workflow.slaState === 'warning'
                      ? 'bg-t-warn'
                      : 'bg-t-ok'
                  }`}
                />
                <span>{workflow.slaRemainingText}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {role === 'manager' && (
                <div
                  role="group"
                  aria-label="流程操作控制"
                  className="inline-flex items-center h-7 rounded-lg border border-t-border-strong/75 bg-t-surface p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                >
                  {onSimulateStep && totalSteps > 0 && (
                    <>
                      <button
                        type="button"
                        aria-expanded={showSimulationBar || autoSimulating}
                        onClick={() => setShowSimulationBar((prev) => !prev)}
                        className={`icon-anim-btn icon-anim-play inline-flex items-center gap-1.5 h-full px-2 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          showSimulationBar || autoSimulating
                            ? 'bg-t-accent-soft text-t-accent font-semibold'
                            : 'text-t-text-2 hover:text-t-text hover:bg-t-subtle/85 font-medium'
                        }`}
                        title="展开或收起 0→N 步流程推演控制条"
                      >
                        <Play className="w-3 h-3 shrink-0" />
                        <span>推演</span>
                        <span
                          className={`font-mono text-[10.5px] tabular-nums ${
                            showSimulationBar || autoSimulating
                              ? 'text-t-accent'
                              : 'text-t-muted'
                          }`}
                        >
                          {completedStepCount}/{totalSteps}
                        </span>
                      </button>
                      <span
                        aria-hidden="true"
                        className="h-3 w-px bg-t-border/75 mx-0.5 shrink-0"
                      />
                    </>
                  )}
                  <button
                    type="button"
                    aria-expanded={showLogs}
                    aria-haspopup="dialog"
                    onClick={() => {
                      setShowExceptionDrawer(false);
                      setShowLogs((prev) => !prev);
                    }}
                    className={`icon-anim-btn icon-anim-logs inline-flex items-center gap-1.5 h-full px-2 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      showLogs
                        ? 'bg-t-elevated text-t-text font-semibold'
                        : 'text-t-text-2 hover:text-t-text hover:bg-t-subtle/85 font-medium'
                    }`}
                  >
                    <ScrollText className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    <span>日志</span>
                    <span className="font-mono text-[10.5px] tabular-nums text-t-muted">
                      {workflow.autoReminderLog.length}
                    </span>
                  </button>
                  <span
                    aria-hidden="true"
                    className="h-3 w-px bg-t-border/75 mx-0.5 shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => onQuickSupervise(workflow.id)}
                    className="icon-anim-btn icon-anim-supervise inline-flex items-center gap-1.5 h-full px-2 text-[11px] font-semibold text-t-accent hover:bg-t-accent-soft/80 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MessageSquareShare className="w-3.5 h-3.5 shrink-0" />
                    <span>督办</span>
                  </button>
                </div>
              )}
              {role === 'executor' && (
                <button
                  type="button"
                  onClick={() => onOpenH5(workflow.id)}
                  className="icon-anim-btn icon-anim-h5 inline-flex items-center gap-1.5 h-7 px-2.5 text-[11.5px] font-medium text-t-ok bg-t-ok-soft hover:brightness-97 border border-t-ok-border rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Smartphone className="w-3 h-3" />
                  <span>微信群卡片</span>
                </button>
              )}
              {role === 'approver' && (
                <button
                  type="button"
                  disabled={sending}
                  onMouseEnter={() => setAiCheckHovered(true)}
                  onMouseLeave={() => setAiCheckHovered(false)}
                  onClick={() => {
                    const target = approvalTargetStep ?? currentStation;
                    void submitPrompt(
                      `我是当前审批人，请结合已有材料对第 ${target.index} 站「${target.title}」做简明审批风险研判，并附带审批操作卡`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 h-7 pl-1 pr-2.5 text-[11.5px] font-medium leading-none text-t-accent bg-t-surface hover:bg-t-accent-soft/75 border border-t-accent-border/85 hover:border-t-accent/55 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <span className="w-5 h-5 rounded-full overflow-hidden bg-t-accent-soft/80 ring-1 ring-t-accent-border/75 flex items-center justify-center shrink-0">
                    <AgentBotAvatar
                      agentId={workflow.superAgent.agentId}
                      agentName={workflow.superAgent.name}
                      size={20}
                      hovered={aiCheckHovered}
                      activeOnHover={false}
                      slotClassName="translate-y-[1.5px] scale-[1.2]"
                    />
                  </span>
                  <span className="leading-none">AI 研判</span>
                </button>
              )}
              {onExecuteLitigationAction && (
                <button
                  type="button"
                  data-testid="open-global-exception-drawer"
                  aria-expanded={showExceptionDrawer}
                  aria-haspopup="dialog"
                  onClick={() => {
                    setShowLogs(false);
                    setShowExceptionDrawer((prev) => !prev);
                  }}
                  title="撤诉 / 随时回款 / 111 报销退费 / 009 多场景用印（任意节点随时触发）"
                  className={`inline-flex items-center gap-1 h-7 px-2 text-[11px] rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showExceptionDrawer
                      ? 'bg-t-warn-soft border-t-warn text-t-warn font-semibold'
                      : 'bg-t-surface border-t-border-strong/75 text-t-text-2 hover:text-t-text hover:bg-t-subtle/85 font-medium'
                  }`}
                >
                  <FileWarning className="w-3.5 h-3.5 shrink-0 text-t-warn" />
                  <span>全局例外</span>
                  {(workflow.globalExceptions?.length ?? 0) > 0 && (
                    <span className="font-mono text-[10.5px] tabular-nums text-t-warn">
                      {workflow.globalExceptions?.length}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          {workflow.anomaly?.active &&
            (role === 'manager' || isStepVisibleForRole(currentStation, role, workflow)) && (() => {
              const anomalyKey = `${workflow.id}:${workflow.anomaly.title}`;
              if (dismissedAnomalyKeys[anomalyKey]) return null;
              const isCritical = workflow.anomaly.severity === 'critical';
              const alertTone = isCritical ? 'var(--t-danger)' : 'var(--t-warn)';
              return (
                <div
                  data-testid="workspace-anomaly-banner"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${alertTone} 6.5%, var(--t-surface))`,
                    borderColor: `color-mix(in srgb, ${alertTone} 26%, var(--t-border))`,
                  }}
                  className="w-full px-2.5 py-1 rounded-md border flex items-center gap-2 text-xs transition-all"
                >
                  <button
                    type="button"
                    onClick={() => onFocusStep?.(currentStation.id)}
                    className="group/alert flex-1 min-w-0 text-left flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: alertTone }}
                      />
                      <span className="min-w-0 truncate text-[11px] leading-tight">
                        <span
                          className="font-semibold"
                          style={{ color: alertTone }}
                        >
                          {isCritical ? '阻断告警：' : '风险提示：'}
                        </span>
                        <span className="font-medium text-t-text">
                          {workflow.anomaly.title}
                        </span>
                      </span>
                    </span>
                    <span
                      className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold opacity-80 group-hover/alert:opacity-100 transition-opacity shrink-0 whitespace-nowrap"
                      style={{ color: alertTone }}
                    >
                      <span>定位节点</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0 transition-transform duration-150 group-hover/alert:translate-x-0.5 group-hover/alert:-translate-y-0.5" />
                    </span>
                  </button>
                  <span
                    aria-hidden="true"
                    className="w-px h-3 shrink-0 opacity-25"
                    style={{ backgroundColor: alertTone }}
                  />
                  <button
                    type="button"
                    data-testid="dismiss-anomaly-banner"
                    aria-label="关闭风险提示"
                    title="关闭提示"
                    onClick={() =>
                      setDismissedAnomalyKeys((prev) => ({ ...prev, [anomalyKey]: true }))
                    }
                    className="icon-anim-btn icon-anim-close w-5 h-5 -mr-1 rounded inline-flex items-center justify-center text-t-muted hover:text-t-text hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })()}

          {onExecuteLitigationAction &&
            (workflow.globalExceptions?.length ?? 0) > 0 &&
            (() => {
              const latest = workflow.globalExceptions![0];
              const exceptionKey = `${workflow.id}:${latest.id}:${workflow.globalExceptions!.length}`;
              if (dismissedExceptionKeys[exceptionKey]) return null;
              return (
                <div className="w-full px-2.5 py-1 rounded-md border border-t-warn/30 bg-t-warn-soft/55 hover:bg-t-warn-soft/75 flex items-center gap-2 text-[11px] transition-colors">
                  <button
                    type="button"
                    data-testid="workspace-global-exception-banner"
                    onClick={() => {
                      setShowLogs(false);
                      setShowExceptionDrawer(true);
                    }}
                    className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <FileWarning className="w-3.5 h-3.5 text-t-warn shrink-0" />
                      <span className="font-semibold text-t-warn shrink-0">
                        {latest.actorName} 本人已提交：
                      </span>
                      <span className="font-medium text-t-text truncate">{latest.summary}</span>
                      <span className="text-t-muted shrink-0 hidden sm:inline">
                        · Agent 已校验留痕（共 {workflow.globalExceptions!.length} 条）
                      </span>
                    </span>
                    <span className="text-[10.5px] font-semibold text-t-warn shrink-0 whitespace-nowrap">
                      查看详情 →
                    </span>
                  </button>
                  <span aria-hidden="true" className="w-px h-3 bg-t-warn/25 shrink-0" />
                  <button
                    type="button"
                    data-testid="dismiss-global-exception-banner"
                    aria-label="关闭全局例外提示"
                    title="关闭提示"
                    onClick={() =>
                      setDismissedExceptionKeys((prev) => ({ ...prev, [exceptionKey]: true }))
                    }
                    className="icon-anim-btn icon-anim-close w-5 h-5 -mr-1 rounded inline-flex items-center justify-center text-t-muted hover:text-t-text hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })()}
        </div>

        {/* Anchored Scrollable & Searchable Log Drawer Popover */}
        {logsPopover.shouldRender &&
          (() => {
            const orderedLogs = [...workflow.autoReminderLog]
              .reverse()
              .map((raw, idx) => ({
                id: `${workflow.autoReminderLog.length - idx}-${raw}`,
                order: workflow.autoReminderLog.length - idx,
                raw,
                ...parseReminderLogEntry(raw),
              }));
            const q = logQuery.trim().toLowerCase();
            const filteredLogs = q
              ? orderedLogs.filter((item) => item.raw.toLowerCase().includes(q))
              : orderedLogs;

            return (
              <div
                role="dialog"
                aria-label="流程流转日志"
                data-popover-state={logsPopover.stateAttr}
                className={`origin-top-right absolute right-5 top-full mt-1.5 z-40 w-[min(560px,calc(100vw-2.5rem))] ${logsPopover.animClass}`}
              >
                <div className="rounded-2xl border border-t-border-strong/75 dark:border-white/[0.1] bg-t-surface/96 backdrop-blur-xl shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-t-border bg-t-subtle/85 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-t-text min-w-0">
                      <ScrollText className="w-3.5 h-3.5 text-t-accent shrink-0" />
                      <span className="truncate">流程流转日志</span>
                      <span className="font-mono text-[11px] font-normal tabular-nums text-t-muted shrink-0">
                        {q
                          ? `${filteredLogs.length} / ${orderedLogs.length} 条`
                          : `共 ${orderedLogs.length} 条`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {orderedLogs.length > 4 && (
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-t-muted absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={logQuery}
                            onChange={(e) => setLogQuery(e.target.value)}
                            aria-label="筛选日志"
                            placeholder="筛选日志..."
                            className="w-32 sm:w-40 pl-6 pr-2 py-1 text-[11px] bg-t-surface border border-t-border rounded-md text-t-text placeholder:text-t-muted focus:outline-none focus:border-t-accent"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label="关闭日志列表"
                        onClick={() => setShowLogs(false)}
                        className="icon-anim-btn icon-anim-close p-1 rounded-md text-t-muted hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <OverlayScrollArea
                    autoHeight
                    viewportClassName="max-h-[300px] divide-y divide-t-border/45"
                  >
                    {filteredLogs.length === 0 ? (
                      <div className="py-8 px-4 text-center text-xs text-t-muted">
                        {orderedLogs.length === 0
                          ? '暂无流转与催办记录'
                          : '未匹配到相关日志'}
                      </div>
                    ) : (
                      filteredLogs.map((item) => (
                        <div
                          key={item.id}
                          className="px-3.5 py-2.5 flex items-start gap-3 hover:bg-t-subtle/50 transition-colors"
                        >
                          <span className="w-[82px] shrink-0 pt-[1px] font-mono text-[11px] tabular-nums text-t-muted truncate">
                            {item.time ?? `#${String(item.order).padStart(2, '0')}`}
                          </span>
                          <div className="min-w-0 flex-1 text-xs leading-relaxed text-t-text">
                            {item.tag && (
                              <>
                                <span className="font-medium text-t-accent">
                                  {item.tag}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="mx-1.5 text-t-muted"
                                >
                                  ·
                                </span>
                              </>
                            )}
                            <span>{item.body}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </OverlayScrollArea>
                </div>
              </div>
            );
          })()}

        {/* Anchored Global Exception Drawer (any stage insert: withdraw / ad-hoc repayment / 111 refund / 009 seal) */}
        {exceptionPopover.shouldRender && onExecuteLitigationAction && (
          <GlobalExceptionDrawer
            workflow={workflow}
            currentStep={currentStation}
            stateAttr={exceptionPopover.stateAttr}
            animClass={exceptionPopover.animClass}
            onClose={() => setShowExceptionDrawer(false)}
            onExecuteLitigationAction={onExecuteLitigationAction}
          />
        )}
      </div>

      {/* Collapsible 0 → N Step Simulation Strip (opened from header toggle or while running) */}
      {onSimulateStep && totalSteps > 0 && role === 'manager' && (showSimulationBar || autoSimulating) && (
        <div
          aria-label="0 至 N 步流程推演控制条"
          className="px-5 py-1.5 border-b border-t-border bg-t-subtle shrink-0 animate-panel-enter"
        >
          <div className="mx-auto w-full max-w-[1080px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-[11px] font-mono font-semibold tabular-nums text-t-text shrink-0">
              {String(completedStepCount).padStart(2, '0')}/{String(totalSteps).padStart(2, '0')}
            </span>
            <div className="flex items-center gap-1 overflow-x-auto py-0.5 min-w-0">
              {Array.from({ length: totalSteps + 1 }, (_, stepIdx) => {
                const isCurrent = stepIdx === completedStepCount;
                const isDone = stepIdx > 0 && stepIdx < completedStepCount;
                const stepMeta = stepIdx > 0 ? workflow.steps[stepIdx - 1] : null;
                return (
                  <button
                    key={stepIdx}
                    type="button"
                    disabled={
                      simulatingStep ||
                      (gateOrderIndex >= 0 && stepIdx > gateOrderIndex)
                    }
                    title={
                      gateOrderIndex >= 0 && stepIdx > gateOrderIndex
                        ? gateTitle
                        : stepIdx === 0
                        ? '第 0 步 · 待启动'
                        : `第 ${stepIdx} 步 · ${stepMeta?.title || ''}`
                    }
                    onClick={() => {
                      setAutoSimulating(false);
                      void onSimulateStep(
                        workflow.id,
                        stepIdx === 0 ? 'reset_zero' : 'jump',
                        stepIdx
                      );
                    }}
                    className={`h-6 min-w-[22px] px-1.5 rounded text-[11px] font-mono tabular-nums font-medium border transition-colors shrink-0 cursor-pointer disabled:opacity-60 ${
                      isCurrent
                        ? stepIdx === totalSteps
                          ? 'bg-t-ok border-t-ok text-white font-semibold'
                          : 'bg-t-cta border-t-cta text-white font-semibold'
                        : isDone
                        ? 'bg-t-accent-soft border-t-accent-border text-t-accent hover:bg-t-accent-soft'
                        : 'bg-t-surface border-t-border-strong text-t-muted hover:border-t-accent hover:text-t-text'
                    } disabled:cursor-default`}
                  >
                    {stepIdx}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={simulatingStep || (completedStepCount === 0 && allStepsPending)}
              onClick={() => {
                setAutoSimulating(false);
                void onSimulateStep(workflow.id, 'reset_zero');
              }}
              className="icon-anim-btn icon-anim-reset inline-flex items-center gap-1 px-2.5 py-1 text-xs font-normal text-t-text-2 bg-t-surface hover:bg-t-elevated border border-t-border-strong rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45"
            >
              <RotateCcw className="w-3 h-3" />
              <span>归零</span>
            </button>
            <button
              type="button"
              disabled={
                simulatingStep ||
                autoSimulating ||
                blockedByHuman ||
                completedStepCount >= totalSteps
              }
              title={blockedByHuman ? gateTitle : '推进到下一个需要人处理的站点之前'}
              onClick={() => void onSimulateStep(workflow.id, 'next')}
              className="icon-anim-btn icon-anim-play inline-flex items-center gap-1 px-2.5 py-1 text-xs font-normal text-t-text bg-t-surface hover:bg-t-accent-soft hover:text-t-accent border border-t-border-strong rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45"
            >
              <StepForward className="w-3 h-3" />
              <span>单步</span>
            </button>
            <button
              type="button"
              disabled={blockedByHuman || (simulatingStep && !autoSimulating)}
              title={blockedByHuman ? gateTitle : '连续推演 AI 站点，遇到人工站自动停靠'}
              onClick={() => void handleToggleAutoSimulation()}
              className={`icon-anim-btn icon-anim-play inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                autoSimulating
                  ? 'bg-t-danger-soft border-t-danger-border text-t-danger hover:bg-t-danger-soft'
                  : 'bg-t-cta border-t-cta text-white hover:bg-t-cta-hover'
              }`}
            >
              {autoSimulating ? (
                <>
                  <Pause className="w-3 h-3" />
                  <span>暂停</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3" />
                  <span>
                    {completedStepCount >= totalSteps
                      ? '重演 0→N'
                      : completedStepCount === 0
                      ? '推演 0→N'
                      : '继续推演'}
                  </span>
                </>
              )}
            </button>
          </div>
          </div>
        </div>
      )}

      <ConversationFileSummary files={conversationFiles} onPreview={setPreviewAttachment} />

      {/* Conversational Feed Container */}
      <div className={composerExpanded ? 'hidden' : 'flex-1 relative flex flex-col min-h-0'}>
        <OverlayScrollArea
          viewportRef={chatViewportRef}
          onViewportScroll={handleChatScroll}
          className="flex-1"
          viewportClassName="px-5 py-4 bg-t-subtle"
        >
        <div className="mx-auto w-full max-w-[1080px] space-y-5">
        {visibleMessages.length === 0 && (
          <div className="animate-message-enter">
            {renderCardByKind(activeCardKind, true, 'empty')}
          </div>
        )}

        {visibleMessages.map((msg) => {
          const isUser = msg.role === 'user';
          const isMine = isUser && msg.ownerRole === role;
          const author = participants.find((p) => p.role === msg.ownerRole);
          const isLatestAgentMsg = !isUser && msg.id === lastAgentMessage?.id;
          const shouldTypewrite = !isUser && animatedMsgIds.has(msg.id);

          if (isMine) {
            const attachments = msg.attachments ?? [];
            const hasAttachments = attachments.length > 0;
            const imageAtts = attachments.filter((a) => isImageAttachment(a));
            const fileAtts = attachments.filter((a) => !isImageAttachment(a));
            const hasHeaderBody = Boolean(msg.stepSimulation || msg.content);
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
                data-message-id={msg.id}
                data-author-role={msg.ownerRole}
                data-speaker-kind="me"
                data-message-status={isPendingMsg ? 'sending' : msg.status === 'sending' ? 'sent' : msg.status || 'sent'}
                onMouseEnter={() => setHoveredSpeakerRole(msg.ownerRole ?? null)}
                onMouseLeave={() =>
                  setHoveredSpeakerRole((prev) =>
                    prev && prev === msg.ownerRole ? null : prev
                  )
                }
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
                      : 'px-3.5 py-2.5 bg-t-cta text-white dark:ring-1 dark:ring-white/[0.08] shadow-[0_1px_3px_rgba(15,23,42,0.12)]'
                  } ${
                    isPendingMsg
                      ? 'ring-2 ring-t-accent/25 border-t-accent/40 shadow-sm'
                      : hoveredSpeakerRole && hoveredSpeakerRole === msg.ownerRole
                      ? 'ring-2 ring-t-accent/25'
                      : ''
                  }`}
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
                  {(hasHeaderBody || hasAttachments) && (
                    <div className={hasAttachments ? 'px-3.5 py-2.5 bg-t-cta text-white' : ''}>
                      {msg.stepSimulation && (() => {
                        const simStepObj = msg.stepSimulation.stepId
                          ? workflow.steps.find((s) => s.id === msg.stepSimulation?.stepId)
                          : undefined;
                        return (
                          <div className="pb-1.5 mb-1.5 border-b border-white/20 flex items-center justify-between gap-3 text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                if (msg.stepSimulation?.stepId) {
                                  onFocusStep?.(msg.stepSimulation.stepId);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 font-semibold text-white hover:underline min-w-0 cursor-pointer"
                            >
                              <span className="font-mono tabular-nums shrink-0">
                                {String(msg.stepSimulation.stepIndex).padStart(2, '0')}/
                                {String(msg.stepSimulation.totalSteps).padStart(2, '0')}
                              </span>
                              <span className="truncate">{msg.stepSimulation.stepTitle}</span>
                            </button>
                            {simStepObj?.externalAction && onOpenExternalStep && (
                              <button
                                type="button"
                                onClick={() => onOpenExternalStep(simStepObj)}
                                className="icon-anim-btn icon-anim-external inline-flex items-center gap-0.5 text-[11px] font-medium text-white/90 hover:underline whitespace-nowrap cursor-pointer"
                              >
                                <ExternalLink className="w-2.5 h-2.5" />
                                <span>{simStepObj.externalAction.label}</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {msg.content ? (
                        <FormattedText
                          text={msg.content}
                          onPreview={setPreviewAttachment}
                          seed={msg.id}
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
                                className={`group/file relative overflow-hidden flex items-center justify-between gap-1 rounded-lg border border-t-border/90 bg-t-surface/95 text-t-text hover:border-t-accent hover:bg-t-accent-soft/30 text-xs max-w-full transition-colors shadow-2xs ${
                                  fileAtts.length >= 2 ? 'w-full min-w-0' : 'inline-flex'
                                } ${isFileQueued ? 'opacity-75' : ''}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(att)}
                                  className="flex flex-1 items-center gap-1.5 px-2.5 py-1.5 min-w-0 cursor-pointer text-left"
                                  title="点击查看附件预览"
                                >
                                  <AttachmentTypeIcon
                                    name={att.name}
                                    mimeType={att.mimeType}
                                    className="w-4 h-4"
                                  />
                                  <span className="truncate font-medium text-t-text">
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
                                    className="icon-anim-btn icon-anim-download mr-1 p-1 rounded-md transition-colors shrink-0 text-t-muted hover:text-t-accent hover:bg-t-elevated"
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

          const attachmentNodes =
            msg.attachments && msg.attachments.length > 0 ? (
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
                            isMine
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
                              isMine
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
                          className={`group/file inline-flex items-center gap-1 rounded-md border text-xs max-w-full transition-colors ${
                            isMine
                              ? 'bg-white/15 border-white/25 text-white hover:bg-white/20'
                              : 'bg-t-surface border-t-border text-t-text hover:border-t-accent'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewAttachment(att)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-w-0 cursor-pointer text-left"
                            title="点击查看附件预览"
                          >
                            <AttachmentTypeIcon
                              name={att.name}
                              mimeType={att.mimeType}
                              className="w-4 h-4"
                              tone={isMine ? 'inverse' : 'default'}
                            />
                            <span className="truncate max-w-[180px] font-medium">
                              {att.name}
                            </span>
                            <AttachmentFormatTag name={att.name} mimeType={att.mimeType} />
                            <span
                              className={`text-[11px] font-mono shrink-0 ${
                                isMine ? 'text-white/75' : 'text-t-muted'
                              }`}
                            >
                              {att.sizeLabel}
                            </span>
                            <Eye
                              className={`w-3 h-3 shrink-0 transition-opacity ${
                                isMine
                                  ? 'text-white opacity-75'
                                  : 'text-t-accent opacity-0 group-hover/file:opacity-100'
                              }`}
                            />
                          </button>
                          {att.dataUrl && (
                            <a
                              href={att.dataUrl}
                              download={att.name}
                              className={`icon-anim-btn icon-anim-download mr-1 p-1 rounded transition-colors shrink-0 ${
                                isMine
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
            ) : null;

          return (
            <div
              key={msg.id}
              data-message-id={msg.id}
              data-author-role={msg.ownerRole}
              data-speaker-kind={isUser ? 'colleague' : 'agent'}
              onMouseEnter={() => {
                if (isUser) setHoveredSpeakerRole(msg.ownerRole ?? null);
              }}
              onMouseLeave={() => {
                if (isUser) {
                  setHoveredSpeakerRole((prev) =>
                    prev && prev === msg.ownerRole ? null : prev
                  );
                }
              }}
              className="flex items-start gap-2.5 animate-message-enter"
            >
              {isUser ? (
                <AvatarWithFallback
                  src={author?.avatarUrl}
                  name={author?.name ?? '同事'}
                  shape="circle"
                  sizeClass="w-8 h-8"
                  textSizeClass="text-xs"
                  className="mt-0.5"
                />
              ) : (
                <AgentBotAvatar
                  agentId={workflow.superAgent.agentId}
                  agentName={workflow.superAgent.name}
                  size={32}
                  thinking={isLatestAgentMsg && autoSimulating}
                  slotClassName="mt-0.5"
                />
              )}

              <div className="min-w-0 flex-1 flex flex-col items-start">
                <div className="flex items-center gap-1.5 mb-1.5 min-w-0 max-w-full text-[11px] text-t-muted">
                  <span className="text-xs font-semibold text-t-text shrink-0">
                    {isUser ? author?.name ?? '同事' : workflow.superAgent.name}
                  </span>
                  {isUser ? (
                    <>
                      {author?.roleLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-t-text-3 truncate">{author.roleLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span
                        data-testid="message-header-timestamp"
                        className="font-mono tabular-nums shrink-0"
                      >
                        {msg.timestamp}
                      </span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-t-accent shrink-0">SuperAgent</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {msg.timestamp}
                      </span>
                    </>
                  )}
                </div>

                {!isUser ? (
                  <AgentReplyCard
                    message={msg}
                    workflow={workflow}
                    currentStation={currentStation}
                    role={role}
                    isHighlighted={isLatestAgentMsg && anchorPulseActive}
                    narrativeNode={
                      <ProgressiveAgentText
                        text={msg.content}
                        animate={shouldTypewrite}
                        onPreview={setPreviewAttachment}
                        seed={msg.id}
                        resolveStationAnchor={resolveStationAnchor}
                        resolveMentionAnchor={resolveMentionAnchor}
                        onFocusStep={onFocusStep}
                      />
                    }
                    attachmentsNode={attachmentNodes}
                    actionCardNode={
                      isLatestAgentMsg && cardMessageId === msg.id && !autoSimulating ? (
                        <div data-slot="turn-action-card">
                          {renderCardByKind(activeCardKind, false, `live-${msg.id}`)}
                        </div>
                      ) : undefined
                    }
                    onFocusStep={onFocusStep}
                    onOpenExternalStep={onOpenExternalStep}
                    onPreviewAttachment={setPreviewAttachment}
                    onQuickSupervise={onQuickSupervise}
                    onToast={showWorkspaceToast}
                    isStepVisibleForRole={isStepVisibleForRole}
                  />
                ) : (
                  <div
                    data-testid="colleague-message-bubble"
                    className={`max-w-[min(82%,500px)] @[720px]/chat:max-w-[min(76%,640px)] rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-[13px] leading-relaxed transition-all duration-300 bg-t-elevated border text-t-text shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                      hoveredSpeakerRole && hoveredSpeakerRole === msg.ownerRole
                        ? 'border-t-accent/45 ring-1 ring-t-accent/20'
                        : 'border-t-border/80'
                    }`}
                  >
                    <FormattedText
                      text={msg.content}
                      onPreview={setPreviewAttachment}
                      seed={msg.id}
                      resolveStationAnchor={resolveStationAnchor}
                      resolveMentionAnchor={resolveMentionAnchor}
                      onFocusStep={onFocusStep}
                    />
                    {attachmentNodes}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {visibleMessages.length > 0 && showTrailingCard && (
          <div data-slot="turn-action-card" className="pl-[42px] animate-message-enter">
            {renderCardByKind(activeCardKind, true, 'trailing')}
          </div>
        )}

        {onExecuteLitigationAction && hasLitigationGateStep(workflow.steps) && (
          <div className="pl-[42px] animate-message-enter">
            <LitigationNodeGatePanel
              workflow={workflow}
              focusedStep={guidedStep ?? currentStation}
              onExecuteLitigationAction={onExecuteLitigationAction}
            />
          </div>
        )}

        {/* Guided Historical / Pending Station Context Card when user anchors a non-current station */}
        {isGuidedHistoricalOrPending && guidedStep && (
          <div className="pl-[42px] flex flex-col items-start animate-message-enter">
            <div
              className={`max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] w-full rounded-lg px-3.5 py-2.5 bg-t-surface border transition-all duration-300 space-y-2 ${
                anchorPulseActive
                  ? 'border-t-accent ring-2 ring-t-accent/25'
                  : 'border-t-border-strong'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-t-text truncate">
                  第 {guidedStep.index} 站 · {guidedStep.title}（{guidedStep.assigneeName}）
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      submitPrompt(
                        `请结合流程上下文，解读第 ${guidedStep.index} 站「${guidedStep.title}」的产出详情与对当前进度的影响`
                      )
                    }
                    className="text-[11px] font-medium text-t-accent hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    解读此站 →
                  </button>
                  {onClearGuidedAnchor && (
                    <button
                      type="button"
                      onClick={onClearGuidedAnchor}
                      className="icon-anim-btn icon-anim-close text-t-muted hover:text-t-text cursor-pointer"
                      aria-label="关闭站点锚点卡片"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {(guidedStep.aiOutput || guidedStep.outputSummary || guidedStep.humanTask) && (
                <div className="text-xs text-t-text-2 leading-relaxed">
                  {guidedStep.outputSummary || guidedStep.aiOutput || guidedStep.humanTask}
                </div>
              )}
            </div>
          </div>
        )}

        {sending && (() => {
          const lastVisibleMsg = visibleMessages[visibleMessages.length - 1];
          const activeTurnAttachments =
            lastVisibleMsg?.role === 'user' ? lastVisibleMsg.attachments ?? [] : [];
          const isUploadingTurnAttachments = Boolean(
            lastVisibleMsg?.role === 'user' &&
              lastVisibleMsg.status !== 'sent' &&
              (lastVisibleMsg.status === 'sending' ||
                lastVisibleMsg.id.startsWith('u-pending-') ||
                activeTurnAttachments.some(
                  (a) => a.status === 'queued' || a.status === 'uploading'
                ))
          );

          return (
            <AgentThinkingCard
              agentId={workflow.superAgent.agentId}
              agentName={workflow.superAgent.name}
              attachments={activeTurnAttachments}
              isUploadingAttachments={isUploadingTurnAttachments}
              contextLabel={currentStation.title}
            />
          );
        })()}

        {chatError && (
          <div className="px-3 py-2 rounded-md bg-t-danger-soft border border-t-danger-border text-xs text-t-danger flex items-center justify-between gap-2">
            <span className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{chatError}</span>
            </span>
            {(chatError.includes('刷新') || chatError.includes('Cookie') || chatError.includes('网页')) && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-2 py-1 text-[11px] font-medium text-t-text bg-t-surface hover:bg-t-elevated border border-t-danger-border rounded shrink-0 whitespace-nowrap cursor-pointer"
              >
                刷新页面
              </button>
            )}
          </div>
        )}

        <div ref={messagesEndRef} />
        </div>
      </OverlayScrollArea>

        {showScrollToBottom && !composerExpanded && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-4 right-6 z-20 w-8 h-8 rounded-lg bg-t-surface/90 backdrop-blur-xs border border-t-border/80 shadow-sm flex items-center justify-center text-t-muted hover:bg-t-elevated hover:text-t-text hover:border-t-border-strong transition-all cursor-pointer animate-message-enter"
            title="一键回到最底部"
            aria-label="一键回到最底部"
          >
            <ChevronsDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Bottom Conversational Composer */}
      <ChatComposer
        input={input}
        onInputChange={setInput}
        ariaLabel="对话输入框"
        placeholder={
          role === 'executor'
            ? '咨询要求或上传交付材料...'
            : role === 'approver'
            ? '追问风险或上传补充材料...'
            : '询问进展、下发指令或上传附件...'
        }
        disabled={sending}
        thinking={sending}
        onStopThinking={onStopThinking}
        processingUpload={processingUpload}
        quickPrompts={quickPromptsForRole}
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
        onSubmit={submitChatMessage}
        onQuickPrompt={submitPrompt}
        agentId={workflow.superAgent.agentId}
        agentName={workflow.superAgent.name}
      />

      <AttachmentPreviewModal
        attachment={previewAttachment}
        allAttachments={conversationFiles}
        agentId={workflow.superAgent.agentId}
        agentName={workflow.superAgent.name}
        workflowContext={{
          workflowCode: workflow.code,
          workflowTitle: workflow.title,
          workflowCategory: workflow.category,
          instanceSummary: workflow.instanceSummary,
          priority: workflow.priority,
          stage: workflow.stage,
          slaText: workflow.slaRemainingText,
          currentStepTitle: currentStation.title,
          metrics: workflow.metrics.map((m) => ({
            label: m.label,
            value: String(m.value),
          })),
        }}
        onClose={() => setPreviewAttachment(null)}
        onSelectAttachment={(att) => setPreviewAttachment(att)}
      />

      {toastNotice && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-6 z-[60] px-3.5 py-1.5 rounded-lg bg-t-cta text-white text-xs font-medium shadow-lg border border-white/10 flex items-center gap-1.5 animate-panel-enter pointer-events-none whitespace-nowrap"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{toastNotice}</span>
        </div>
      )}
    </div>
  );
}
