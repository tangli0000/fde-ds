import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileCode2,
  GitBranch,
  Layers,
  LayoutGrid,
  Link2,
  MapPin,
  Pause,
  RotateCcw,
  Share2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  AgentActionType,
  AgentMessage,
  WorkbenchRole,
  WorkflowAttachment,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import type { PreviewableAttachment } from '../utils/chatAttachments';
import { usePopoverPresence } from '../hooks/usePopoverPresence';
import { AttachmentTypeIcon } from './AttachmentBits';

export type AgentCardVisualVariant = 'preview_link' | 'metric_trend' | 'multi_cards' | 'timeline_list';

interface AgentReplyCardProps {
  message: AgentMessage;
  workflow: WorkflowItem;
  currentStation: WorkflowStep;
  role: WorkbenchRole;
  isHighlighted?: boolean;
  narrativeNode: ReactNode;
  attachmentsNode?: ReactNode;
  actionCardNode?: ReactNode;
  onFocusStep?: (stepId: string) => void;
  onOpenExternalStep?: (step: WorkflowStep) => void;
  onPreviewAttachment?: (attachment: PreviewableAttachment) => void;
  onQuickSupervise?: (workflowId: string) => void;
  onToast?: (message: string) => void;
  isStepVisibleForRole: (step: WorkflowStep, role: WorkbenchRole, workflow: WorkflowItem) => boolean;
}

interface ResolvedCardPlan {
  variant: AgentCardVisualVariant;
  title: string;
  badge: string;
  thinkingSeconds: string;
}

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function resolveAgentCardPlan(
  message: AgentMessage,
  workflow: WorkflowItem,
  linkedStep: WorkflowStep
): ResolvedCardPlan {
  const msgText = `${message.content} ${message.actionReceipt?.summary ?? ''}`;
  const fullText = `${msgText} ${linkedStep.title}`;
  const agentId = workflow.superAgent.agentId;
  const seed = hashSeed(`${message.id}:${workflow.id}`);
  const thinkingSeconds = (3.2 + (seed % 56) / 10).toFixed(1);

  if (message.stepSimulation) {
    const isEnd = message.stepSimulation.phase === 'completed';
    return {
      variant: 'timeline_list',
      title: isEnd
        ? '全流程闭环推演完成'
        : `第 ${message.stepSimulation.stepIndex} 站 · ${message.stepSimulation.stepTitle}`,
      badge: isEnd ? '已闭环' : '节点推演',
      thinkingSeconds,
    };
  }

  // 图 1：高对比度摘要/规则校验预览 + 外部/站点直达链接（律所拦截、线索穿透、门店协同）
  if (
    agentId === 'agent-counsel' ||
    agentId === 'agent-store' ||
    /工行|账户|线索|冲突|红线|拦截|异常|驳回|链接|跳转/.test(msgText)
  ) {
    const title =
      agentId === 'agent-counsel'
        ? '律所比选与红线风控校验'
        : agentId === 'agent-store'
        ? '门店诉讼协办与材料核验'
        : `${linkedStep.title} · 线索核验`;
    return {
      variant: 'preview_link',
      title,
      badge: workflow.anomaly?.active ? '风控核验' : '线索摘要',
      thinkingSeconds,
    };
  }

  // 图 2：核心指标 + 平滑面积图（资金、台账、费率、覆盖率）
  if (
    agentId === 'agent-ledger' ||
    agentId === 'agent-expense' ||
    /覆盖率|回款|差额|违约金|拆账|¥|报销|受理费|预算|营收|比例/.test(msgText)
  ) {
    const title =
      agentId === 'agent-expense'
        ? '诉讼缴费与报销核销分析'
        : agentId === 'agent-ledger'
        ? '回款拆账与营收调整分析'
        : '标的覆盖率与执行态势分析';
    return {
      variant: 'metric_trend',
      title,
      badge: '台账报告',
      thinkingSeconds,
    };
  }

  // 图 3：横向多卡片预览条（用印借阅、举证材料、多文件、文书清单）
  const totalMaterialCount =
    (workflow.uploadedFiles?.length ?? 0) + (linkedStep.attachments?.length ?? 0);
  if (
    agentId === 'agent-seal' ||
    /举证|用印|档案|借阅|清单|文书|原件|比选|报价/.test(fullText) ||
    totalMaterialCount >= 2
  ) {
    return {
      variant: 'multi_cards',
      title:
        agentId === 'agent-seal'
          ? '用印与档案材料核验清单'
          : `${linkedStep.title} · 关联交付件`,
      badge: '材料清单',
      thinkingSeconds,
    };
  }

  // 图 4：节点时间轴日程与推进入口
  return {
    variant: 'timeline_list',
    title: `${linkedStep.title} · 时效与推进`,
    badge: '节点排期',
    thinkingSeconds,
  };
}

function buildSparklinePaths(workflow: WorkflowItem, seed: number) {
  const steps = workflow.steps;
  const rawPoints =
    steps.length >= 3
      ? steps.slice(0, 7).map((s, idx) => {
          const base = s.status === 'completed' ? 68 : s.status === 'active' ? 54 : 36;
          const dwellBoost = Math.min(24, (s.dwellHours ?? (idx + 2) * 3) * 0.65);
          const wave = ((seed + idx * 17) % 15) - 6;
          return Math.max(18, Math.min(92, base + dwellBoost * 0.45 + wave));
        })
      : [28, 34, 48, 52, 66, 74, 86];

  const width = 280;
  const height = 56;
  const padX = 4;
  const padY = 6;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const coords = rawPoints.map((val, i) => {
    const x = padX + (i / Math.max(1, rawPoints.length - 1)) * usableW;
    const y = padY + (1 - val / 100) * usableH;
    return { x, y };
  });

  if (coords.length === 0) {
    return { linePath: '', areaPath: '', lastPoint: null as { x: number; y: number } | null };
  }

  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    linePath += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  const last = coords[coords.length - 1];
  const first = coords[0];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height} L ${first.x.toFixed(1)} ${height} Z`;

  return { linePath, areaPath, lastPoint: last };
}

function getHeaderIcon(variant: AgentCardVisualVariant) {
  switch (variant) {
    case 'preview_link':
      return <FileCode2 className="w-3.5 h-3.5 text-t-accent shrink-0" aria-hidden="true" />;
    case 'metric_trend':
      return <BarChart3 className="w-3.5 h-3.5 text-t-accent shrink-0" aria-hidden="true" />;
    case 'multi_cards':
      return <Layers className="w-3.5 h-3.5 text-t-accent shrink-0" aria-hidden="true" />;
    case 'timeline_list':
      return <CalendarClock className="w-3.5 h-3.5 text-t-accent shrink-0" aria-hidden="true" />;
  }
}

function getReceiptIcon(action: AgentActionType) {
  if (action === 'PAUSE_STEP') return <Pause className="w-3 h-3 shrink-0" />;
  if (action === 'ROLLBACK_STEP') return <RotateCcw className="w-3 h-3 shrink-0" />;
  if (action === 'FLAG_ANOMALY') return <AlertTriangle className="w-3 h-3 shrink-0" />;
  return <CheckCircle2 className="w-3 h-3 shrink-0" />;
}

const DISLIKE_REASONS = [
  '误解了我的问题',
  '上下文理解错误',
  '回答模糊/不具体',
  '逻辑或数据有误',
  '回答不专业',
  '分析格式问题',
  '其他原因',
];

export function AgentReplyCard({
  message,
  workflow,
  currentStation,
  role,
  isHighlighted = false,
  narrativeNode,
  attachmentsNode,
  actionCardNode,
  onFocusStep,
  onOpenExternalStep,
  onPreviewAttachment,
  onQuickSupervise,
  onToast,
  isStepVisibleForRole,
}: AgentReplyCardProps) {
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  const [pulseAction, setPulseAction] = useState<{
    type: 'up' | 'down' | 'share';
    nonce: number;
  } | null>(null);
  const [showDislikeModal, setShowDislikeModal] = useState(false);
  const dislikePopover = usePopoverPresence(showDislikeModal);
  const [selectedReasons, setSelectedReasons] = useState<string[]>([]);
  const [customReason, setCustomReason] = useState('');
  const [popoverPos, setPopoverPos] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  }>({
    top: 16,
    left: 16,
    placement: 'top',
  });
  const dislikeBtnRef = useRef<HTMLButtonElement>(null);
  const dislikeModalRef = useRef<HTMLDivElement>(null);

  const triggerPulse = (type: 'up' | 'down' | 'share') => {
    setPulseAction((prev) => ({ type, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  useLayoutEffect(() => {
    if (!showDislikeModal) return;

    const updatePosition = () => {
      const btn = dislikeBtnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const modalWidth = 320;
      const measuredHeight = dislikeModalRef.current?.offsetHeight || 292;
      const margin = 12;

      const left = Math.min(
        Math.max(margin, rect.left - 80),
        Math.max(margin, window.innerWidth - modalWidth - margin)
      );
      const fitsAbove = rect.top - measuredHeight - 8 >= margin;
      const top = fitsAbove
        ? rect.top - measuredHeight - 8
        : Math.min(
            rect.bottom + 8,
            Math.max(margin, window.innerHeight - measuredHeight - margin)
          );

      setPopoverPos({
        top,
        left,
        placement: fitsAbove ? 'top' : 'bottom',
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [showDislikeModal]);

  useEffect(() => {
    if (!showDislikeModal) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dislikeModalRef.current?.contains(target) ||
        dislikeBtnRef.current?.contains(target)
      ) {
        return;
      }
      setShowDislikeModal(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDislikeModal(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showDislikeModal]);

  const linkedStep = useMemo(() => {
    const targetId = message.stepSimulation?.stepId || message.targetStepId;
    return (
      (targetId ? workflow.steps.find((s) => s.id === targetId) : undefined) || currentStation
    );
  }, [message.stepSimulation?.stepId, message.targetStepId, workflow.steps, currentStation]);

  const plan = useMemo(
    () => resolveAgentCardPlan(message, workflow, linkedStep),
    [message, workflow, linkedStep]
  );

  const seed = useMemo(() => hashSeed(`${message.id}:${workflow.id}`), [message.id, workflow.id]);
  const sparkline = useMemo(() => buildSparklinePaths(workflow, seed), [workflow, seed]);

  const materialPool = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      id: string;
      name: string;
      subtitle: string;
      tag: string;
      statusTone: 'ok' | 'accent' | 'warn';
      attachment?: WorkflowAttachment;
      stepId?: string;
    }> = [];

    for (const f of workflow.uploadedFiles ?? []) {
      if (seen.has(f.name)) continue;
      seen.add(f.name);
      list.push({
        id: `uf-${f.name}`,
        name: f.name,
        subtitle: `${f.sizeLabel} · ${f.uploadedAt}`,
        tag: f.stepTitle || '已上传材料',
        statusTone: 'ok',
        attachment: f,
      });
    }

    for (const step of workflow.steps) {
      for (const att of step.attachments ?? []) {
        if (seen.has(att.name)) continue;
        seen.add(att.name);
        list.push({
          id: `sa-${step.id}-${att.name}`,
          name: att.name,
          subtitle: `第 ${step.index} 站 · ${att.sizeLabel}`,
          tag: step.title,
          statusTone: step.status === 'completed' ? 'ok' : 'accent',
          attachment: att,
          stepId: step.id,
        });
      }
    }

    if (list.length < 2) {
      for (const step of workflow.steps.slice(0, 4)) {
        if (list.length >= 3) break;
        const summary = step.aiOutput || step.outputSummary || step.humanTask || step.assigneeRole;
        list.push({
          id: `st-${step.id}`,
          name: `第 ${step.index} 站 · ${step.title}`,
          subtitle: summary,
          tag: `${step.assigneeName} · ${step.status === 'completed' ? '已完成' : '待处理'}`,
          statusTone:
            step.status === 'completed'
              ? 'ok'
              : step.status === 'blocked'
              ? 'warn'
              : 'accent',
          stepId: step.id,
        });
      }
    }

    return list.slice(0, 4);
  }, [workflow.uploadedFiles, workflow.steps]);

  const timelineSteps = useMemo(() => {
    const idx = workflow.steps.findIndex((s) => s.id === linkedStep.id);
    const start = Math.max(0, Math.min(Math.max(0, workflow.steps.length - 3), idx - 1));
    return workflow.steps.slice(start, start + 3);
  }, [workflow.steps, linkedStep.id]);

  const artifactCount = Math.max(
    1,
    (message.attachments?.length ?? 0) +
      (workflow.uploadedFiles?.length ?? 0) +
      (linkedStep.attachments?.length ?? 0)
  );

  const primaryMetric = workflow.metrics[0] ?? {
    label: '当前阶段耗时',
    value: `${workflow.currentStageDwellHours}h`,
    highlight: workflow.slaState === 'overdue' ? 'critical' : 'normal',
  };
  const secondaryMetric = workflow.metrics[1];

  const receiptAction = message.actionReceipt?.action;
  const isPausedMessage = Boolean(message.pausedTrace);

  const renderGenerativeBlock = () => {
    if (isPausedMessage) return null;

    if (plan.variant === 'preview_link') {
      const codeTag = `${workflow.code.replace(/[^A-Z0-9-]/gi, '')} · #${String(
        linkedStep.index
      ).padStart(2, '0')}`;
      const turnAddressesAnomaly =
        Boolean(workflow.anomaly?.active) &&
        (message.actionReceipt?.action === 'FLAG_ANOMALY' ||
          /异常|阻塞|冲突|红线|拦截|风控/.test(message.content));
      const detailLine = turnAddressesAnomaly
        ? workflow.anomaly!.suggestedAction || workflow.anomaly!.title
        : linkedStep.aiOutput ||
          linkedStep.outputSummary ||
          message.actionReceipt?.summary ||
          workflow.instanceSummary;
      const actionUrl =
        linkedStep.externalAction?.url ||
        `flowpulse://${workflow.code.toLowerCase()}/step-${linkedStep.index}`;
      const actionLabel = linkedStep.externalAction
        ? `${linkedStep.externalAction.label} · ${actionUrl}`
        : `直达节点：第 ${linkedStep.index} 站「${linkedStep.title}」`;

      return (
        <div className="space-y-2">
          <div className="rounded-xl bg-[#16181D] dark:bg-[#111113] border border-black/10 dark:border-white/10 p-3 text-white space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#EF4444]" />
                <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
                <span className="w-2 h-2 rounded-full bg-[#10B981]" />
              </div>
              <span className="text-[10px] font-mono tracking-wider text-white/55 uppercase truncate">
                {codeTag}
              </span>
            </div>

            <div className="font-mono text-[11px] leading-relaxed space-y-0.5 text-white/85">
              <div className="truncate">
                <span className="text-sky-300">node</span>{' '}
                <span className="text-white/95">{linkedStep.title}</span>{' '}
                <span className="text-white/45">// {linkedStep.assigneeName}</span>
              </div>
              <div className="text-amber-200/90 line-clamp-2 font-sans text-[11.5px]">
                {detailLine}
              </div>
            </div>

            <div className="rounded-lg bg-white/[0.05] px-2.5 py-2 flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-t-cta text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[11px] font-medium text-white/95 truncate">
                  {turnAddressesAnomaly
                    ? workflow.anomaly!.title
                    : `${workflow.superAgent.name} · 规则研判就绪`}
                </div>
                <div className="text-[10.5px] text-white/60 truncate">
                  {turnAddressesAnomaly
                    ? workflow.anomaly!.suggestedAction
                    : secondaryMetric
                    ? `${secondaryMetric.label}：${secondaryMetric.value}`
                    : workflow.slaRemainingText}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (linkedStep.externalAction && onOpenExternalStep) {
                onOpenExternalStep(linkedStep);
              } else {
                onFocusStep?.(linkedStep.id);
              }
            }}
            className="w-full rounded-xl bg-t-subtle/85 hover:bg-t-elevated/80 border border-t-border/60 px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer group/ext"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Link2 className="w-3.5 h-3.5 text-t-accent shrink-0" aria-hidden="true" />
              <span className="text-[11.5px] font-medium text-t-text truncate group-hover/ext:text-t-accent transition-colors">
                {actionLabel}
              </span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 text-t-muted group-hover/ext:text-t-accent shrink-0 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/ext:translate-x-[1.5px] group-hover/ext:-translate-y-[1.5px]" />
          </button>
        </div>
      );
    }

    if (plan.variant === 'metric_trend') {
      const completedCount = workflow.steps.filter((s) => s.status === 'completed').length;
      const pct = workflow.steps.length
        ? Math.round((completedCount / workflow.steps.length) * 100)
        : 0;
      const deltaLabel =
        secondaryMetric?.value ??
        (workflow.slaState === 'overdue' ? workflow.slaRemainingText : `进度 ${pct}%`);
      const gradId = `agent-spark-${message.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

      return (
        <div className="rounded-xl bg-t-subtle/85 border border-t-border/60 px-4 py-3 space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-t-muted truncate">
                {primaryMetric.label}
              </div>
              <div className="mt-0.5 text-[22px] font-semibold font-mono tabular-nums tracking-tight text-t-text leading-tight">
                {primaryMetric.value}
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 text-[11.5px] font-mono font-medium text-t-accent shrink-0">
              <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[190px]">{deltaLabel}</span>
            </div>
          </div>

          <div className="w-full h-11 overflow-hidden">
            <svg
              viewBox="0 0 280 56"
              preserveAspectRatio="none"
              className="w-full h-full block"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--t-accent)" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="var(--t-accent)" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {sparkline.areaPath && <path d={sparkline.areaPath} fill={`url(#${gradId})`} />}
              {sparkline.linePath && (
                <path
                  d={sparkline.linePath}
                  fill="none"
                  stroke="var(--t-accent)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {sparkline.lastPoint && (
                <circle
                  cx={sparkline.lastPoint.x}
                  cy={sparkline.lastPoint.y}
                  r="3"
                  fill="var(--t-accent)"
                />
              )}
            </svg>
          </div>
        </div>
      );
    }

    if (plan.variant === 'multi_cards') {
      return (
        <div className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {materialPool.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.attachment && onPreviewAttachment) {
                  onPreviewAttachment(item.attachment);
                } else if (item.stepId) {
                  onFocusStep?.(item.stepId);
                }
              }}
              className="min-w-[152px] flex-1 rounded-xl bg-t-subtle/80 hover:bg-t-elevated/70 border border-t-border/75 hover:border-t-accent/55 p-2.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  {item.attachment && (
                    <AttachmentTypeIcon
                      name={item.attachment.name}
                      mimeType={item.attachment.mimeType}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                  )}
                  <span className="text-[11.5px] font-semibold text-t-text truncate">
                    {item.name}
                  </span>
                </div>
                <div className="text-[10.5px] text-t-text-3 line-clamp-2 leading-snug">
                  {item.subtitle}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-t-border/50">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    item.statusTone === 'ok'
                      ? 'bg-t-ok'
                      : item.statusTone === 'warn'
                      ? 'bg-t-warn'
                      : 'bg-t-accent'
                  }`}
                />
                <span className="text-[10px] font-medium text-t-muted truncate">
                  {item.attachment ? `材料 ${idx + 1}` : `站点 ${idx + 1}`}
                </span>
              </div>
            </button>
          ))}
        </div>
      );
    }

    // 图 4：节点时间轴日程与底部入口条
    return (
      <div className="rounded-xl bg-t-subtle/75 border border-t-border/65 overflow-hidden">
        <div className="px-3.5 py-2.5 space-y-2.5">
          {timelineSteps.map((step) => {
            const isCurrent = step.id === linkedStep.id;
            const statusText =
              step.status === 'completed'
                ? `已完成 · ${step.completedAt || step.durationLabel || '已归档'}`
                : step.status === 'blocked'
                ? `异常阻塞 · ${step.assigneeName}`
                : step.status === 'awaiting_approval'
                ? `待 ${step.assigneeName} 审批`
                : `进行中 · ${step.assigneeName}${
                    step.dwellHours ? ` (${step.dwellHours}h/${step.expectedHours ?? 24}h)` : ''
                  }`;

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => onFocusStep?.(step.id)}
                className="w-full text-left flex items-start justify-between gap-2 group/tl cursor-pointer"
              >
                <div className="min-w-0">
                  <div
                    className={`text-[12px] font-semibold truncate transition-colors ${
                      isCurrent
                        ? 'text-t-accent'
                        : 'text-t-text group-hover/tl:text-t-accent'
                    }`}
                  >
                    第 {step.index} 站 · {step.title}
                  </div>
                  <div className="text-[11px] font-mono text-t-muted truncate mt-0.5">
                    {statusText}
                  </div>
                </div>
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    step.status === 'completed'
                      ? 'bg-t-ok'
                      : step.status === 'blocked'
                      ? 'bg-t-danger'
                      : isCurrent
                      ? 'bg-t-accent'
                      : 'bg-t-border-strong'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onFocusStep?.(linkedStep.id)}
          className="w-full px-3.5 py-2 bg-t-surface/85 hover:bg-t-accent-soft/45 border-t border-t-border/60 flex items-center justify-between gap-2 transition-colors cursor-pointer group/more"
        >
          <span className="flex items-center gap-2 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-t-accent shrink-0" aria-hidden="true" />
            <span className="text-[11.5px] font-medium text-t-text truncate group-hover/more:text-t-accent transition-colors">
              查看第 {linkedStep.index} 站详情与流转链路
            </span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-t-muted group-hover/more:text-t-accent shrink-0 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/more:translate-x-0.5" />
        </button>
      </div>
    );
  };

  return (
    <div
      data-testid="agent-reply-card"
      data-card-variant={plan.variant}
      className={`relative overflow-hidden w-full max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] rounded-2xl rounded-tl-sm bg-t-surface border transition-all duration-300 ${
        isHighlighted
          ? 'border-t-accent ring-2 ring-t-accent/25 shadow-sm'
          : 'border-t-border-strong/75 shadow-[0_1px_3px_rgba(15,23,42,0.05),0_8px_22px_-4px_rgba(15,23,42,0.04)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.34)]'
      }`}
    >
      {/* Top Editorial Header */}
      <div
        className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 ${
          isPausedMessage
            ? 'bg-t-subtle/80 border-t-border/70'
            : 'bg-t-subtle/60 border-t-border/60'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isPausedMessage ? (
            <Pause className="w-3.5 h-3.5 text-t-muted shrink-0" aria-hidden="true" />
          ) : (
            getHeaderIcon(plan.variant)
          )}
          <span className="text-[12.5px] font-semibold text-t-text truncate tracking-[-0.01em]">
            {isPausedMessage
              ? `思考已暂停 · 第 ${linkedStep.index} 站「${linkedStep.title}」`
              : plan.title}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-medium whitespace-nowrap text-t-text-3">
            {isPausedMessage ? '已暂停' : plan.badge}
          </span>
          {onFocusStep && (
            <button
              type="button"
              onClick={() => onFocusStep(linkedStep.id)}
              title={`定位至第 ${linkedStep.index} 站：${linkedStep.title}`}
              aria-label={`定位至第 ${linkedStep.index} 站`}
              className="icon-anim-btn icon-anim-external w-6 h-6 rounded-md inline-flex items-center justify-center text-t-muted hover:text-t-accent hover:bg-t-accent-soft/65 active:scale-95 transition-all cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="px-4 py-3.5 space-y-3.5 text-[13px] leading-[1.68] text-t-text">
        {message.stepSimulation && (() => {
          const simStepObj = message.stepSimulation.stepId
            ? workflow.steps.find((s) => s.id === message.stepSimulation?.stepId)
            : undefined;
          return (
            <div className="pb-2 border-b border-t-border/75 flex items-center justify-between gap-3 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  if (message.stepSimulation?.stepId) {
                    onFocusStep?.(message.stepSimulation.stepId);
                  }
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-t-text hover:text-t-accent transition-colors min-w-0 cursor-pointer"
              >
                <span
                  className={`font-mono tabular-nums shrink-0 ${
                    message.stepSimulation.phase === 'completed'
                      ? 'text-t-ok'
                      : message.stepSimulation.phase === 'init'
                      ? 'text-t-muted'
                      : 'text-t-accent'
                  }`}
                >
                  {String(message.stepSimulation.stepIndex).padStart(2, '0')}/
                  {String(message.stepSimulation.totalSteps).padStart(2, '0')}
                </span>
                <span className="truncate">{message.stepSimulation.stepTitle}</span>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                {simStepObj?.externalAction && onOpenExternalStep && (
                  <button
                    type="button"
                    onClick={() => onOpenExternalStep(simStepObj)}
                    className="icon-anim-btn icon-anim-external inline-flex items-center gap-0.5 text-[11px] font-medium text-t-accent hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                    <span>{simStepObj.externalAction.label}</span>
                  </button>
                )}
                <span className="text-[11px] text-t-muted whitespace-nowrap">
                  {message.stepSimulation.nodeType === 'AI'
                    ? 'AI 自动'
                    : message.stepSimulation.nodeType === 'AI_HUMAN'
                    ? 'AI+人'
                    : message.stepSimulation.nodeType === 'HUMAN'
                    ? '人工'
                    : '起点'}
                  {message.stepSimulation.actorName ? ` · ${message.stepSimulation.actorName}` : ''}
                </span>
              </div>
            </div>
          );
        })()}

        {narrativeNode}

        {attachmentsNode}

        {message.actionReceipt && receiptAction && (
          <div
            data-testid="agent-action-receipt"
            className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-medium ${
              receiptAction === 'PAUSE_STEP'
                ? 'bg-t-subtle border-t-border/70 text-t-text-2'
                : receiptAction === 'ROLLBACK_STEP'
                ? 'bg-t-accent-soft/80 border-t-accent-border/70 text-t-accent'
                : receiptAction === 'FLAG_ANOMALY'
                ? 'bg-t-danger-soft/90 border-t-danger-border/70 text-t-danger'
                : 'bg-t-ok-soft/90 border-t-ok-border/70 text-t-ok'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              {getReceiptIcon(receiptAction)}
              <span className="font-semibold shrink-0">动作回执</span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span className="truncate">{message.actionReceipt.summary}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {message.actionReceipt.notifiedTarget && (
                <span className="text-[10.5px] opacity-85 whitespace-nowrap">
                  已通知 {message.actionReceipt.notifiedTarget}
                </span>
              )}
              {(role === 'manager' || isStepVisibleForRole(currentStation, role, workflow)) && (
                <button
                  type="button"
                  onClick={() => onFocusStep?.(currentStation.id)}
                  className="icon-anim-btn icon-anim-external text-[11px] font-semibold hover:underline inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                >
                  <span>定位站点</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {message.pausedTrace && (
          <div
            data-testid="agent-paused-trace"
            className="rounded-xl bg-t-subtle/85 border border-t-border/60 px-3.5 py-2.5 space-y-1.5 text-[11.5px] text-t-text-2"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1 font-semibold text-t-text">
                <Pause className="w-3 h-3 text-t-accent shrink-0" />
                <span>已暂停思考</span>
              </span>
              <span aria-hidden="true" className="text-t-muted/50">·</span>
              <span>停在：{message.pausedTrace.stoppedPhase}</span>
              {message.pausedTrace.totalAttachments ? (
                <>
                  <span aria-hidden="true" className="text-t-muted/50">·</span>
                  <span className="font-mono tabular-nums text-t-text">
                    已读 {message.pausedTrace.readAttachmentNames?.length ?? 0}/
                    {message.pausedTrace.totalAttachments} 份材料
                  </span>
                </>
              ) : null}
              <span className="ml-auto font-mono tabular-nums text-t-muted">
                {message.pausedTrace.elapsedLabel}
              </span>
            </div>
            {message.pausedTrace.readAttachmentNames &&
              message.pausedTrace.readAttachmentNames.length > 0 && (
                <div className="text-[10.5px] text-t-muted truncate">
                  已解析材料：{message.pausedTrace.readAttachmentNames.join('、')}
                </div>
              )}
          </div>
        )}

        {renderGenerativeBlock()}

        {actionCardNode}
      </div>

      {/* Deliverable & Thinking Meta Bar */}
      {!isPausedMessage && (
        <>
          <div className="px-4 py-2 border-t border-t-border/55 bg-t-surface flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-t-muted min-w-0">
              <span className="font-medium text-t-text-2 tabular-nums">
                {artifactCount} 份关联材料
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-t-text-2">v1</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">思考了 {plan.thinkingSeconds} 秒</span>
              <button
                type="button"
                data-testid="agent-card-thinking-toggle"
                aria-expanded={thinkingOpen}
                onClick={() => setThinkingOpen((prev) => !prev)}
                className="font-medium text-t-accent hover:underline cursor-pointer ml-0.5"
              >
                {thinkingOpen ? '收起思考过程' : '查看我的思考过程'}
              </button>
            </div>

            {onFocusStep && (
              <button
                type="button"
                onClick={() => onFocusStep(linkedStep.id)}
                className="icon-anim-btn icon-anim-dashboard inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] font-medium text-t-accent hover:bg-t-accent-soft/65 active:scale-[0.97] transition-all cursor-pointer shrink-0 whitespace-nowrap"
              >
                <LayoutGrid className="w-3 h-3" aria-hidden="true" />
                <span>定位第 {linkedStep.index} 站</span>
              </button>
            )}
          </div>

          {thinkingOpen && (
            <div
              data-testid="agent-card-thinking-drawer"
              className="px-4 py-2.5 bg-t-subtle/70 border-t border-t-border/55 text-[11.5px] text-t-text-2 space-y-1.5 animate-panel-enter"
            >
              <div className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-t-ok shrink-0 mt-0.5" />
                <span>
                  识别关联站点「第 {linkedStep.index} 站 · {linkedStep.title}」（负责人：
                  {linkedStep.assigneeName}）
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-t-ok shrink-0 mt-0.5" />
                <span>
                  交叉校验 {artifactCount} 份材料与流程指标「{primaryMetric.label}：{primaryMetric.value}」
                </span>
              </div>
              <div className="flex items-start gap-2">
                <GitBranch className="w-3.5 h-3.5 text-t-accent shrink-0 mt-0.5" />
                <span>
                  {workflow.anomaly?.active
                    ? `触发异常策略提醒：${workflow.anomaly.title}`
                    : `生成当前阶段结论，可直接联动右侧轨道图推进或督办`}
                </span>
              </div>
            </div>
          )}

          {/* Feedback & Collaboration Footer */}
          <div className="px-4 py-1.5 border-t border-t-border/40 bg-t-subtle/45 flex items-center justify-between gap-2 text-[11.5px] text-t-muted">
            <div className="flex items-center gap-1.5">
              <span>这有帮助吗？</span>
              <button
                type="button"
                aria-label="有帮助"
                aria-pressed={feedback === 'up'}
                onClick={() => {
                  setFeedback((prev) => (prev === 'up' ? null : 'up'));
                  triggerPulse('up');
                }}
                className={`relative p-1.5 rounded-lg transition-all duration-150 active:scale-90 cursor-pointer ${
                  feedback === 'up'
                    ? 'bg-t-accent-soft text-t-accent'
                    : 'hover:bg-t-elevated hover:text-t-text'
                }`}
              >
                {pulseAction?.type === 'up' && (
                  <span
                    key={`ring-up-${pulseAction.nonce}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-lg border border-t-accent/60 animate-action-ring"
                  />
                )}
                <ThumbsUp
                  key={pulseAction?.type === 'up' ? `up-${pulseAction.nonce}` : 'up-base'}
                  className={`w-3.5 h-3.5 transition-transform ${
                    pulseAction?.type === 'up' ? 'animate-action-like' : ''
                  }`}
                />
              </button>
              <button
                ref={dislikeBtnRef}
                type="button"
                aria-label="无帮助"
                aria-pressed={feedback === 'down'}
                onClick={() => {
                  const nextDown = feedback !== 'down';
                  setFeedback(nextDown ? 'down' : null);
                  triggerPulse('down');
                  setShowDislikeModal(nextDown);
                }}
                className={`relative p-1.5 rounded-lg transition-all duration-150 active:scale-90 cursor-pointer ${
                  feedback === 'down'
                    ? 'bg-t-danger-soft text-t-danger'
                    : 'hover:bg-t-elevated hover:text-t-text'
                }`}
              >
                {pulseAction?.type === 'down' && (
                  <span
                    key={`ring-down-${pulseAction.nonce}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-lg border border-t-danger/60 animate-action-ring"
                  />
                )}
                <ThumbsDown
                  key={pulseAction?.type === 'down' ? `down-${pulseAction.nonce}` : 'down-base'}
                  className={`w-3.5 h-3.5 transition-transform ${
                    pulseAction?.type === 'down' ? 'animate-action-dislike' : ''
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center gap-1">
              {onQuickSupervise && (
                <button
                  type="button"
                  aria-label="推送至协同群"
                  onClick={() => {
                    triggerPulse('share');
                    onQuickSupervise(workflow.id);
                  }}
                  className="relative p-1.5 rounded-lg hover:bg-t-elevated hover:text-t-accent transition-all duration-150 active:scale-90 cursor-pointer"
                  title="生成协同群推进卡片"
                >
                  {pulseAction?.type === 'share' && (
                    <span
                      key={`ring-sh-${pulseAction.nonce}`}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-lg border border-t-accent/60 animate-action-ring"
                    />
                  )}
                  <Share2
                    key={pulseAction?.type === 'share' ? `sh-${pulseAction.nonce}` : 'sh-base'}
                    className={`w-3.5 h-3.5 ${
                      pulseAction?.type === 'share' ? 'animate-action-share' : ''
                    }`}
                  />
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {dislikePopover.shouldRender &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dislikeModalRef}
            role="dialog"
            aria-label="请选择不满意的原因"
            data-testid="agent-dislike-popover"
            data-popover-state={dislikePopover.stateAttr}
            style={{ top: `${popoverPos.top}px`, left: `${popoverPos.left}px` }}
            className={`fixed z-[9999] w-[320px] rounded-2xl bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.22),0_4px_14px_-2px_rgba(15,23,42,0.08)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.7),0_0_0_1px_rgba(255,255,255,0.06)] p-4 space-y-3 ${
              popoverPos.placement === 'top' ? 'origin-bottom' : 'origin-top'
            } ${dislikePopover.animClass}`}
          >
            <div className="flex items-center justify-between pb-2 border-b border-t-border">
              <span className="text-xs font-bold text-t-text">请选择不满意的原因</span>
              <button
                type="button"
                aria-label="关闭反馈弹窗"
                onClick={() => setShowDislikeModal(false)}
                className="icon-anim-btn icon-anim-close p-1 rounded-lg text-t-muted hover:text-t-text hover:bg-t-elevated cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {DISLIKE_REASONS.map((reason) => {
                const selected = selectedReasons.includes(reason);
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      setSelectedReasons((prev) =>
                        selected ? prev.filter((r) => r !== reason) : [...prev, reason]
                      );
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-t-accent-soft border-t-accent text-t-accent'
                        : 'bg-t-subtle border-t-border text-t-text hover:border-t-border-strong'
                    }`}
                  >
                    {reason}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder="其他补充说明（选填）..."
              className="w-full px-2.5 py-1.5 text-xs bg-t-input text-t-text border border-t-border-strong rounded-lg focus:outline-none focus:border-t-accent"
            />

            <div className="pt-1 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedReasons([]);
                  setCustomReason('');
                  setShowDislikeModal(false);
                }}
                className="px-3 py-1.5 text-xs font-medium text-t-muted hover:text-t-text rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDislikeModal(false);
                  setSelectedReasons([]);
                  setCustomReason('');
                  onToast?.('感谢反馈，我们会持续优化回答质量');
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg shadow-sm cursor-pointer"
              >
                提交反馈
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
