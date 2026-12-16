import {
  startTransition,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  ListFilter,
  Loader2,
  MessageSquare,
  MessageSquareShare,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Square,
  X,
} from 'lucide-react';
import type {
  KanbanStage,
  WorkbenchOverviewPayload,
  WorkflowQueryResponse,
  WorkflowSummaryItem,
} from '../types/workflow';
import { AgentBotAvatar } from './AgentBotAvatar';
import { AvatarWithFallback } from './AvatarWithFallback';
import { IsometricElevatorEmpty } from './IsometricElevatorEmpty';
import { OverlayScrollArea } from './OverlayScrollArea';
import { useVirtualWindow } from '../hooks/useVirtualWindow';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

export type BatchActionType =
  | 'batch_supervise'
  | 'batch_remind_approvers'
  | 'batch_complete_pending';

export interface KanbanQueryParams {
  stage: 'all' | KanbanStage;
  agentId: string;
  sortBy: 'urgency' | 'dwell' | 'recent';
  q: string;
  page: number;
  pageSize: number;
}

interface KanbanViewProps {
  overview: WorkbenchOverviewPayload;
  queryResult: WorkflowQueryResponse;
  queryParams: KanbanQueryParams;
  loadingQuery: boolean;
  selectedWorkflowId: string;
  onUpdateQuery: (patch: Partial<KanbanQueryParams>) => void;
  onSelectWorkflow: (id: string) => void;
  onOpenH5: (id: string) => void;
  onQuickSupervise: (id: string) => void;
  onBatchAction: (workflowIds: string[], actionType: BatchActionType) => Promise<number>;
}

const STAGE_COLUMNS: Array<{
  id: KanbanStage;
  title: string;
}> = [
  { id: 'pending_action', title: '待我执行' },
  { id: 'blocked', title: '异常阻塞' },
  { id: 'awaiting_approval', title: '待下游审批' },
  { id: 'completed', title: '已归档' },
];

function StageColumnIcon({ stage }: { stage: KanbanStage }) {
  if (stage === 'blocked') {
    return <AlertTriangle className="w-3.5 h-3.5 text-t-danger shrink-0" />;
  }
  if (stage === 'awaiting_approval') {
    return <BellRing className="w-3.5 h-3.5 text-t-warn shrink-0" />;
  }
  if (stage === 'completed') {
    return <CheckCircle2 className="w-3.5 h-3.5 text-t-ok shrink-0" />;
  }
  return <Clock className="w-3.5 h-3.5 text-t-accent shrink-0" />;
}

interface StageEmptyDescriptor {
  defaultFloor: 0 | 1 | 2 | 3;
  tone: 'accent' | 'ok' | 'warn' | 'muted';
  pagedTitle: string;
  emptyTitle: string;
  emptySub: string;
  jumpLabel: string;
}

const STAGE_EMPTY_META: Record<KanbanStage, StageEmptyDescriptor> = {
  pending_action: {
    defaultFloor: 3,
    tone: 'accent',
    pagedTitle: '本页暂无待我执行',
    emptyTitle: '暂无待我执行',
    emptySub: '在办节点已流转',
    jumpLabel: '查看待我执行',
  },
  blocked: {
    defaultFloor: 2,
    tone: 'ok',
    pagedTitle: '本页暂无异常阻塞',
    emptyTitle: '暂无异常阻塞',
    emptySub: 'SLA 运行正常',
    jumpLabel: '查看异常阻塞',
  },
  awaiting_approval: {
    defaultFloor: 1,
    tone: 'warn',
    pagedTitle: '本页暂无待下游审批',
    emptyTitle: '暂无待下游审批',
    emptySub: '提审后将流转至此',
    jumpLabel: '查看待下游审批',
  },
  completed: {
    defaultFloor: 0,
    tone: 'ok',
    pagedTitle: '本页暂无已归档',
    emptyTitle: '暂无已归档',
    emptySub: '结案卷宗沉淀于此',
    jumpLabel: '查看已归档',
  },
};

interface KanbanEmptyStateProps {
  mode: 'column' | 'table';
  stage?: KanbanStage;
  stageTitle?: string;
  isSingleStage?: boolean;
  hasActiveFilter: boolean;
  activeAgentLabel?: string;
  activeSearchQuery: string;
  sortLabel: string;
  sortBy: KanbanQueryParams['sortBy'];
  queryStage: 'all' | KanbanStage;
  currentPage: number;
  totalPages: number;
  totalMatchedCount: number;
  onResetFilters: () => void;
  onJumpToStage: (stage: 'all' | KanbanStage) => void;
  onGoFirstPage: () => void;
  onInspectDwell: () => void;
}

function KanbanEmptyState({
  mode,
  stage = 'pending_action',
  stageTitle,
  isSingleStage = false,
  hasActiveFilter,
  sortLabel,
  queryStage,
  currentPage,
  totalPages,
  onResetFilters,
  onJumpToStage,
  onGoFirstPage,
}: KanbanEmptyStateProps) {
  const meta = STAGE_EMPTY_META[stage];
  const isPagedSlice = !hasActiveFilter && queryStage === 'all' && totalPages > 1;

  if (mode === 'table') {
    const title = hasActiveFilter
      ? '无匹配流程实例'
      : queryStage !== 'all' && stageTitle
      ? `暂无${stageTitle}`
      : '暂无流程实例';
    const sub = hasActiveFilter ? '调整筛选条件后重试' : '新流程将展示于此';

    return (
      <div
        data-testid="kanban-empty-table"
        className="flex flex-col items-center justify-center px-6 py-8 text-center max-w-sm mx-auto"
      >
        <IsometricElevatorEmpty
          defaultFloor={queryStage === 'all' ? 2 : meta.defaultFloor}
          accentTone={hasActiveFilter ? 'muted' : queryStage === 'all' ? 'accent' : meta.tone}
          size="regular"
        />
        <h4 className="mt-1 text-[13px] font-semibold text-t-text tracking-tight">{title}</h4>
        <p className="mt-1 text-[11.5px] text-t-muted">{sub}</p>
        {(hasActiveFilter || queryStage !== 'all') && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="h-7 px-3 inline-flex items-center gap-1.5 text-[11.5px] font-medium rounded-lg bg-t-surface text-t-text-2 hover:text-t-text border border-t-border hover:border-t-border-strong shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 text-t-muted" />
                <span>清空筛选</span>
              </button>
            )}
            {queryStage !== 'all' && (
              <button
                type="button"
                onClick={() => onJumpToStage('all')}
                className="h-7 px-2.5 inline-flex items-center gap-1 text-[11.5px] font-medium rounded-lg text-t-accent hover:bg-t-accent-soft/70 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>全部阶段</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const resolvedTitle = hasActiveFilter
    ? `无匹配${stageTitle ?? '案件'}`
    : isPagedSlice
    ? meta.pagedTitle
    : meta.emptyTitle;

  return (
    <div
      data-testid={`kanban-empty-${stage}`}
      className={`flex-1 flex flex-col items-center justify-center px-3 pt-4 pb-8 text-center ${
        isSingleStage ? 'min-h-[300px]' : 'min-h-[260px]'
      }`}
    >
      <div className="flex flex-col items-center max-w-[200px]">
        <IsometricElevatorEmpty
          defaultFloor={meta.defaultFloor}
          accentTone={hasActiveFilter ? 'muted' : meta.tone}
          size={isSingleStage ? 'regular' : 'compact'}
        />

        <h4 className="mt-1 text-[13px] font-semibold text-t-text tracking-tight">
          {resolvedTitle}
        </h4>

        {(hasActiveFilter || isSingleStage) && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
            {hasActiveFilter ? (
              <>
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-medium rounded-lg bg-t-surface text-t-text-2 hover:text-t-text border border-t-border hover:border-t-border-strong shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-t-muted shrink-0" />
                  <span>清空筛选</span>
                </button>
                {isSingleStage && (
                  <button
                    type="button"
                    onClick={() => onJumpToStage('all')}
                    className="h-7 px-2 inline-flex items-center text-[11px] font-medium rounded-lg text-t-accent hover:bg-t-accent-soft/70 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    全部阶段
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => onJumpToStage('all')}
                className="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-medium rounded-lg bg-t-surface text-t-text-2 hover:text-t-text border border-t-border hover:border-t-border-strong shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>全部阶段</span>
                <ArrowRight className="w-3 h-3 text-t-muted shrink-0" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface FilterOption {
  value: string;
  label: string;
  agentId?: string;
}

interface BoardFilterSelectProps {
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  testId?: string;
  widthClass?: string;
}

function BoardFilterSelect({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
  widthClass = 'min-w-[126px]',
}: BoardFilterSelectProps) {
  const [open, setOpen] = useState(false);
  const menuPopover = usePopoverPresence(open);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeOption = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid={testId}
        onClick={() => setOpen((prev) => !prev)}
        className={`h-8 px-2.5 text-xs bg-t-surface border rounded-lg text-t-text inline-flex items-center justify-between gap-2 transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer focus:outline-none ${
          open
            ? 'border-t-accent ring-2 ring-t-accent/15'
            : 'border-t-border hover:border-t-border-strong'
        } ${widthClass}`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {activeOption?.agentId && (
            <AgentBotAvatar
              agentId={activeOption.agentId}
              agentName={activeOption.label}
              size={18}
            />
          )}
          <span className="truncate font-medium">{activeOption?.label}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-t-muted shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            open ? 'rotate-180 text-t-accent' : ''
          }`}
        />
      </button>

      {menuPopover.shouldRender && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          data-popover-state={menuPopover.stateAttr}
          className={`origin-top-left absolute left-0 top-full mt-1.5 min-w-full w-max max-w-[240px] z-30 rounded-xl bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] py-1 ${menuPopover.animClass}`}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-1.5 text-xs text-left flex items-center justify-between gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                  selected
                    ? 'bg-t-accent-soft text-t-accent font-medium'
                    : 'text-t-text hover:bg-t-elevated'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  {opt.agentId && (
                    <AgentBotAvatar agentId={opt.agentId} agentName={opt.label} size={20} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-t-accent shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface DeviationDatum {
  id: string;
  agentId: string;
  agentName: string;
  keyLabel: string;
  title: string;
  subtitle: string;
  dwellHours: number;
  expectedHours: number;
  deltaHours: number;
  deltaPercent: number;
  totalCount?: number;
  blockedCount?: number;
  isBottleneck: boolean;
  isSevere: boolean;
  mode: 'top8' | 'agent_avg';
}

interface TopAnalyticsSectionProps {
  overview: WorkbenchOverviewPayload;
  data: DeviationDatum[];
  chartMode: 'top8' | 'agent_avg';
  activeAgentFilter: string;
  topBottleneck: {
    id: string;
    code: string;
    title: string;
    agentName: string;
    delta: number;
  } | null;
  onChangeMode: (mode: 'top8' | 'agent_avg') => void;
  onItemClick: (item: DeviationDatum) => void;
  onSelectWorkflow: (id: string) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const safeSpan = Math.max(0.5, Math.min(359.5, endAngle - startAngle));
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, startAngle + safeSpan);
  const largeArc = safeSpan <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function TopAnalyticsSection({
  overview,
  data,
  chartMode,
  activeAgentFilter,
  topBottleneck,
  onChangeMode,
  onItemClick,
  onSelectWorkflow,
}: TopAnalyticsSectionProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredGaugeKey, setHoveredGaugeKey] = useState<string | null>(null);
  const [rowMouseX, setRowMouseX] = useState<number | null>(null);
  const svgUid = useId().replace(/:/g, '');

  const scaleMax = useMemo(() => {
    const rawMax = data.reduce(
      (max, item) => Math.max(max, item.dwellHours, item.expectedHours),
      1
    );
    return Math.ceil((rawMax * 1.12) / 5) * 5;
  }, [data]);

  const hoveredItem = useMemo(
    () => data.find((d) => d.id === hoveredId) ?? null,
    [data, hoveredId]
  );

  const ticks = useMemo(() => {
    const q1 = Math.round(scaleMax * 0.25);
    const q2 = Math.round(scaleMax * 0.5);
    const q3 = Math.round(scaleMax * 0.75);
    return [0, q1, q2, q3, scaleMax];
  }, [scaleMax]);

  const totalScope = Math.max(
    overview.myTotalCount,
    overview.pendingCount + overview.blockedCount,
    1
  );
  const blockedPct = Math.min(100, Math.round((overview.blockedCount / totalScope) * 100));
  const pendingPct = Math.min(
    100 - blockedPct,
    Math.round((overview.pendingCount / totalScope) * 100)
  );
  const healthyPct = Math.max(0, 100 - blockedPct - pendingPct);

  const avgDwellHours = useMemo(() => {
    if (data.length === 0) return 0;
    const sum = data.reduce((acc, d) => acc + d.dwellHours, 0);
    return Number((sum / data.length).toFixed(1));
  }, [data]);

  const avgExpectedHours = useMemo(() => {
    if (data.length === 0) return 0;
    const sum = data.reduce((acc, d) => acc + d.expectedHours, 0);
    return Number((sum / data.length).toFixed(1));
  }, [data]);

  const avgDeltaHours = useMemo(() => {
    if (data.length === 0) return 0;
    const sum = data.reduce((acc, d) => acc + d.deltaHours, 0);
    return Number((sum / data.length).toFixed(1));
  }, [data]);

  const overBudgetCount = useMemo(
    () => data.filter((d) => d.deltaHours > 0).length,
    [data]
  );

  const bottleneckAgents = useMemo(
    () =>
      [...overview.agents]
        .filter((a) => a.blockedCount > 0 || a.totalCount > 0)
        .sort((a, b) => b.blockedCount - a.blockedCount || b.avgDwellHours - a.avgDwellHours)
        .slice(0, 4),
    [overview.agents]
  );

  const maxAgentLoad = useMemo(
    () => Math.max(1, ...bottleneckAgents.map((a) => Math.max(a.totalCount, a.blockedCount, 1))),
    [bottleneckAgents]
  );

  // Dual-arc 250-degree precision telemetry gauge (top-centered -125deg to +125deg)
  const gaugeGeometry = useMemo(() => {
    const startDeg = -125;
    const totalSweep = 250;
    const cx = 74;
    const cy = 68;
    const outerR = 54;
    const innerR = 42;

    const raw = [
      { key: 'healthy', pct: healthyPct, color: 'var(--t-ok)', label: '正常流转' },
      { key: 'pending', pct: pendingPct, color: 'var(--t-accent)', label: '待我处理' },
      { key: 'blocked', pct: blockedPct, color: 'var(--t-danger)', label: '异常阻塞' },
    ].filter((s) => s.pct > 0);

    const gapDeg = raw.length > 1 ? 4.5 : 0;
    const usableSweep = totalSweep - gapDeg * Math.max(0, raw.length - 1);
    const pctSum = raw.reduce((s, r) => s + r.pct, 0) || 100;

    let cursor = startDeg;
    const segments = raw.map((seg, idx) => {
      const span = Math.max(4, (seg.pct / pctSum) * usableSweep);
      const sAngle = cursor;
      const eAngle =
        idx === raw.length - 1
          ? startDeg + totalSweep
          : Math.min(startDeg + totalSweep, sAngle + span);
      cursor = eAngle + gapDeg;
      return {
        ...seg,
        d: describeArc(cx, cy, outerR, sAngle, eAngle),
      };
    });

    const clampedHealthy = Math.max(2, Math.min(100, healthyPct));
    const innerEnd = startDeg + (clampedHealthy / 100) * totalSweep;

    return {
      startDeg,
      totalSweep,
      cx,
      cy,
      outerR,
      innerR,
      segments,
      outerTrackD: describeArc(cx, cy, outerR, startDeg, startDeg + totalSweep),
      innerTrackD: describeArc(cx, cy, innerR, startDeg, startDeg + totalSweep),
      innerFillD: describeArc(cx, cy, innerR, startDeg, innerEnd),
    };
  }, [blockedPct, healthyPct, pendingPct]);

  const activeGaugeSeg = hoveredGaugeKey
    ? gaugeGeometry.segments.find((s) => s.key === hoveredGaugeKey) ?? null
    : null;

  // Quadrant scaling for Agent 4D Scatter/Bubble chart
  const quadScale = useMemo(() => {
    const maxVal = data.reduce(
      (m, item) => Math.max(m, item.dwellHours, item.expectedHours),
      10
    );
    return Math.max(20, Math.ceil((maxVal * 1.2) / 5) * 5);
  }, [data]);

  const maxQuadTotal = useMemo(
    () => Math.max(1, ...data.map((d) => d.totalCount ?? 1)),
    [data]
  );

  const quadrantPoints = useMemo(() => {
    if (chartMode !== 'agent_avg') return [];
    const pts = data.map((item, idx) => {
      const rawX = 11 + Math.min(78, Math.max(0, (item.expectedHours / quadScale) * 78));
      const rawY = 82 - Math.min(68, Math.max(0, (item.dwellHours / quadScale) * 68));
      return {
        item,
        xPct: rawX,
        yPct: rawY,
        seedAngle: (idx * 137.5 * Math.PI) / 180,
      };
    });

    const minDx = 14;
    const minDy = 19;
    for (let iter = 0; iter < 18; iter++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          let dx = pts[j].xPct - pts[i].xPct;
          let dy = pts[j].yPct - pts[i].yPct;
          if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
            dx = Math.cos(pts[j].seedAngle) * 0.5;
            dy = Math.sin(pts[j].seedAngle) * 0.5;
          }
          const overlapX = minDx - Math.abs(dx);
          const overlapY = minDy - Math.abs(dy);
          if (overlapX > 0 && overlapY > 0) {
            if (overlapX / minDx < overlapY / minDy) {
              const push = (dx >= 0 ? 1 : -1) * overlapX * 0.52;
              pts[i].xPct -= push;
              pts[j].xPct += push;
            } else {
              const push = (dy >= 0 ? 1 : -1) * overlapY * 0.52;
              pts[i].yPct -= push;
              pts[j].yPct += push;
            }
          }
        }
      }
      for (const p of pts) {
        p.xPct = Math.min(89, Math.max(11, p.xPct));
        p.yPct = Math.min(82, Math.max(15, p.yPct));
      }
    }

    return pts.map(({ item, xPct, yPct }) => ({
      item,
      xPct: Number(xPct.toFixed(1)),
      yPct: Number(yPct.toFixed(1)),
    }));
  }, [chartMode, data, quadScale]);

  const avgDwellPct = Math.min(97, Math.max(3, (avgDwellHours / scaleMax) * 100));

  return (
    <div className="px-4 sm:px-6 pt-4">
      <section
        aria-label="瓶颈停留分析"
        className="rounded-xl border border-t-border bg-t-surface overflow-hidden grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-t-border"
      >
        {/* Left Column (5/12): Precision Engineering Command Deck */}
        <div
          data-testid="kanban-overview-left"
          className="xl:col-span-5 flow-canvas-dots flex flex-col justify-between"
        >
          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3.5">
            {/* Header Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold tracking-tight text-t-text">
                  队列运行态势
                </span>
                <span className="text-[11px] font-mono tabular-nums text-t-muted">
                  我的队列 {overview.myTotalCount}
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-t-muted">
                均值偏差{' '}
                <span
                  className={
                    avgDeltaHours > 0
                      ? 'text-t-danger font-semibold'
                      : 'text-t-ok font-semibold'
                  }
                >
                  {avgDeltaHours > 0 ? `+${avgDeltaHours}` : avgDeltaHours}h
                </span>
              </span>
            </div>

            {/* Hero Focal Anchor: Dual-Arc Telemetry Gauge + Crisp 3-Col KPI Readout */}
            <div
              data-testid="kanban-overview-hero"
              className="flex flex-col sm:flex-row items-center gap-4 py-1"
            >
              <div className="relative w-[144px] h-[116px] shrink-0 flex items-center justify-center">
                <svg
                  viewBox="0 0 148 122"
                  className="w-full h-full overflow-visible"
                  aria-hidden="true"
                >
                  {/* Precision calibration ticks */}
                  {[-125, -75, -25, 25, 75, 125].map((deg) => {
                    const p1 = polarToCartesian(
                      gaugeGeometry.cx,
                      gaugeGeometry.cy,
                      gaugeGeometry.outerR + 7.5,
                      deg
                    );
                    const p2 = polarToCartesian(
                      gaugeGeometry.cx,
                      gaugeGeometry.cy,
                      gaugeGeometry.outerR + 10.5,
                      deg
                    );
                    return (
                      <line
                        key={deg}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="var(--t-border-strong)"
                        strokeWidth="1.2"
                        strokeLinecap="round"
                      />
                    );
                  })}

                  {/* Outer base track */}
                  <path
                    d={gaugeGeometry.outerTrackD}
                    fill="none"
                    stroke="var(--t-elevated)"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                  />

                  {/* Outer segmented arcs */}
                  {gaugeGeometry.segments.map((seg) => {
                    const isActive = hoveredGaugeKey === seg.key;
                    const isDimmed = hoveredGaugeKey !== null && !isActive;
                    return (
                      <path
                        key={seg.key}
                        d={seg.d}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isActive ? '9.5' : '7.5'}
                        strokeLinecap="round"
                        style={{
                          opacity: isDimmed ? 0.3 : 1,
                          transition: 'opacity 160ms ease, stroke-width 160ms ease',
                          cursor: 'pointer',
                        }}
                        onMouseEnter={() => setHoveredGaugeKey(seg.key)}
                        onMouseLeave={() => setHoveredGaugeKey(null)}
                      />
                    );
                  })}

                  {/* Inner queue smoothness gauge track */}
                  <path
                    d={gaugeGeometry.innerTrackD}
                    fill="none"
                    stroke="var(--t-elevated)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <path
                    d={gaugeGeometry.innerFillD}
                    fill="none"
                    stroke="var(--t-ok)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </svg>

                <div className="absolute inset-0 flex flex-col items-center justify-center pt-2 pointer-events-none text-center">
                  <span className="text-[18px] font-bold tracking-tight font-mono tabular-nums text-t-text leading-none">
                    {activeGaugeSeg ? `${activeGaugeSeg.pct}%` : `${healthyPct}%`}
                  </span>
                  <span className="mt-1 text-[10px] font-medium text-t-muted leading-tight">
                    {activeGaugeSeg ? activeGaugeSeg.label : '队列顺畅率'}
                  </span>
                  <span className="mt-1 text-[10px] font-mono tabular-nums font-medium text-t-text-3">
                    在办 {overview.myTotalCount}
                  </span>
                </div>
              </div>

              {/* 3-Column Telemetry Strip */}
              <div className="flex-1 w-full min-w-0 grid grid-cols-3 divide-x divide-t-border/75">
                <div
                  onMouseEnter={() => setHoveredGaugeKey('blocked')}
                  onMouseLeave={() => setHoveredGaugeKey(null)}
                  className="pr-3 text-left cursor-default"
                >
                  <div className="text-[11px] font-medium text-t-text-3 whitespace-nowrap">
                    异常阻塞
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="text-[21px] font-bold tracking-tight font-mono tabular-nums text-t-danger leading-none">
                      {overview.blockedCount}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums font-medium text-t-danger/85">
                      {blockedPct}%
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] font-mono tabular-nums text-t-muted">
                    高优处置
                  </div>
                </div>

                <div
                  onMouseEnter={() => setHoveredGaugeKey('pending')}
                  onMouseLeave={() => setHoveredGaugeKey(null)}
                  className="px-3 text-left cursor-default"
                >
                  <div className="text-[11px] font-medium text-t-text-3 whitespace-nowrap">
                    待我处理
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="text-[21px] font-bold tracking-tight font-mono tabular-nums text-t-accent leading-none">
                      {overview.pendingCount}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums font-medium text-t-accent/85">
                      {pendingPct}%
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] font-mono tabular-nums text-t-muted">
                    活跃待办
                  </div>
                </div>

                <div
                  onMouseEnter={() => setHoveredGaugeKey('healthy')}
                  onMouseLeave={() => setHoveredGaugeKey(null)}
                  className="pl-3 text-left cursor-default"
                >
                  <div className="text-[11px] font-medium text-t-text-3 whitespace-nowrap">
                    今日全司流转
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-0.5">
                    <span className="text-[21px] font-bold tracking-tight font-mono tabular-nums text-t-text leading-none">
                      {overview.companyDailyTotal.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] font-mono tabular-nums text-t-ok">
                    顺畅 {healthyPct}%
                  </div>
                </div>
              </div>
            </div>

            {/* Seamless Hairline Agent Matrix (Zero nested cards-within-cards) */}
            {bottleneckAgents.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-t-muted">
                  <span className="font-medium text-t-text-2">智能体阻塞压力</span>
                  <span className="font-mono tabular-nums">环长=阻塞率 · 点击筛选</span>
                </div>
                <div className="grid grid-cols-2 rounded-xl bg-t-surface/90 ring-1 ring-t-border/75 overflow-hidden">
                  {bottleneckAgents.map((agent, idx) => {
                    const active = activeAgentFilter === agent.agentId;
                    const delta = Number((agent.avgDwellHours - agent.avgExpectedHours).toFixed(1));
                    const totalSafe = Math.max(1, agent.totalCount);
                    const ringCirc = 2 * Math.PI * 14;
                    const blockedFrac = Math.min(1, agent.blockedCount / totalSafe);
                    const loadFrac = Math.min(
                      1 - blockedFrac,
                      Math.max(0.12, (agent.totalCount / maxAgentLoad) * 0.65)
                    );
                    const blockedArc = blockedFrac * ringCirc;
                    const loadArc = loadFrac * ringCirc;
                    const isLeftCol = idx % 2 === 0;
                    const isTopRow = idx < 2 && bottleneckAgents.length > 2;

                    return (
                      <button
                        key={agent.agentId}
                        type="button"
                        onClick={() =>
                          onItemClick({
                            id: agent.agentId,
                            agentId: agent.agentId,
                            agentName: agent.name,
                            keyLabel: agent.name,
                            title: agent.processType,
                            subtitle: `当前阻塞 ${agent.blockedCount} 实例`,
                            dwellHours: agent.avgDwellHours,
                            expectedHours: agent.avgExpectedHours,
                            deltaHours: delta,
                            deltaPercent: 0,
                            totalCount: agent.totalCount,
                            blockedCount: agent.blockedCount,
                            isBottleneck: agent.blockedCount > 0,
                            isSevere: agent.blockedCount >= 2,
                            mode: 'agent_avg',
                          })
                        }
                        className={`group/ringcard px-2.5 py-2 flex items-center gap-2 transition-colors cursor-pointer text-left ${
                          isLeftCol ? 'border-r border-t-border/60' : ''
                        } ${isTopRow ? 'border-b border-t-border/60' : ''} ${
                          active
                            ? 'bg-t-accent-soft/85 text-t-accent'
                            : 'hover:bg-t-elevated/65 text-t-text'
                        }`}
                      >
                        <div className="relative w-8 h-8 shrink-0 flex items-center justify-center">
                          <svg
                            viewBox="0 0 34 34"
                            className="w-full h-full -rotate-90"
                            aria-hidden="true"
                          >
                            <circle
                              cx="17"
                              cy="17"
                              r="14"
                              fill="none"
                              stroke="var(--t-elevated)"
                              strokeWidth="2.75"
                            />
                            {loadArc > 0 && (
                              <circle
                                cx="17"
                                cy="17"
                                r="14"
                                fill="none"
                                stroke="var(--t-accent)"
                                strokeOpacity="0.35"
                                strokeWidth="2.75"
                                strokeLinecap="round"
                                strokeDasharray={`${loadArc.toFixed(1)} ${ringCirc.toFixed(1)}`}
                                strokeDashoffset={(-blockedArc).toFixed(1)}
                              />
                            )}
                            {blockedArc > 0 && (
                              <circle
                                cx="17"
                                cy="17"
                                r="14"
                                fill="none"
                                stroke="var(--t-danger)"
                                strokeWidth="2.75"
                                strokeLinecap="round"
                                strokeDasharray={`${Math.max(3.5, blockedArc).toFixed(1)} ${ringCirc.toFixed(1)}`}
                              />
                            )}
                          </svg>
                          <div className="absolute inset-0 flex items-center justify-center">
                            <AgentBotAvatar
                              agentId={agent.agentId}
                              agentName={agent.name}
                              size={20}
                            />
                          </div>
                        </div>

                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`text-[11.5px] font-semibold truncate ${
                                active ? 'text-t-accent' : 'text-t-text'
                              }`}
                            >
                              {agent.name}
                            </span>
                            <span
                              className={`text-[10px] font-mono tabular-nums font-semibold shrink-0 ${
                                delta > 0 ? 'text-t-danger' : 'text-t-ok'
                              }`}
                            >
                              {delta > 0 ? `+${delta}h` : `${delta}h`}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
                            {agent.blockedCount > 0 ? (
                              <span className="text-t-danger font-semibold">
                                {agent.blockedCount} 阻
                                <span className="text-t-muted font-normal">/{agent.totalCount}</span>
                              </span>
                            ) : (
                              <span className="text-t-muted">{agent.totalCount} 件</span>
                            )}
                            <span className="text-t-muted">均 {agent.avgDwellHours}h</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* High-Contrast Primary Bottleneck Sentry Callout */}
            {topBottleneck && (
              <button
                type="button"
                onClick={() => onSelectWorkflow(topBottleneck.id)}
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--t-danger) 5.5%, var(--t-surface))',
                  borderColor: 'color-mix(in srgb, var(--t-danger) 24%, transparent)',
                }}
                className="group/spot w-full text-left px-3 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors cursor-pointer focus:outline-none hover:brightness-[0.98]"
              >
                <div className="min-w-0 flex items-center gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-t-danger shrink-0">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>头号阻塞</span>
                  </span>
                  <span className="font-mono tabular-nums text-t-muted shrink-0">
                    {topBottleneck.code}
                  </span>
                  <span className="text-t-text font-medium truncate group-hover/spot:text-t-accent transition-colors">
                    {topBottleneck.title}
                  </span>
                  <span className="font-mono text-[10.5px] font-semibold tabular-nums text-t-danger shrink-0">
                    +{topBottleneck.delta}h
                  </span>
                </div>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-t-danger shrink-0">
                  <span>定位</span>
                  <ArrowUpRight className="w-3 h-3 transition-transform group-hover/spot:translate-x-0.5 group-hover/spot:-translate-y-0.5" />
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Right Column (7/12): Dual-Mode Telemetry Chart Stage */}
        <div className="xl:col-span-7 p-4 sm:p-5 flex flex-col justify-between gap-3 min-w-0 bg-t-surface">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
              <h2 className="text-[13px] font-semibold text-t-text tracking-tight whitespace-nowrap">
                {chartMode === 'top8' ? '停留偏差基准对比' : '智能体 SLA 效能四象限'}
              </h2>
              {data.length > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-t-muted truncate">
                  {chartMode === 'top8'
                    ? `超标 ${overBudgetCount}/${data.length} · 均耗 ${avgDwellHours}h vs 基准 ${avgExpectedHours}h`
                    : `${data.length} 个智能体 · 气泡尺寸代表队列实例量`}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              <div className="hidden md:flex items-center gap-3 text-t-muted">
                {chartMode === 'top8' ? (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-t-elevated border border-t-border-strong" />
                      <span>预计基准</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-1.5 rounded-full bg-t-accent" />
                      <span>正常区间</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-1.5 rounded-full bg-t-danger" />
                      <span>超期溢出</span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full border-2 border-t-ok bg-t-ok-soft" />
                      <span>达标</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full border-2 border-t-warn bg-t-warn-soft" />
                      <span>超时</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full border-2 border-t-danger bg-t-danger-soft" />
                      <span>重度阻塞</span>
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-t-elevated border border-t-border rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setHoveredId(null);
                    onChangeMode('top8');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartMode === 'top8'
                      ? 'bg-t-surface text-t-text shadow-xs'
                      : 'text-t-muted hover:text-t-text'
                  }`}
                >
                  Top 8 实例
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHoveredId(null);
                    onChangeMode('agent_avg');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartMode === 'agent_avg'
                      ? 'bg-t-surface text-t-text shadow-xs'
                      : 'text-t-muted hover:text-t-text'
                  }`}
                >
                  Agent 均值
                </button>
              </div>
            </div>
          </div>

          {data.length === 0 ? (
            <div
              data-testid="kanban-empty-chart"
              className="flex-1 py-10 px-4 flex flex-col items-center justify-center text-center"
            >
              <div className="w-8 h-8 rounded-lg bg-t-ok-soft/75 ring-1 ring-t-ok-border/80 flex items-center justify-center text-t-ok">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="mt-2.5 text-xs font-semibold text-t-text">暂无停留偏差数据</div>
              <p className="mt-1 text-[11px] text-t-muted">均在标准 SLA 工期内</p>
            </div>
          ) : chartMode === 'top8' ? (
            /* Mode A: Layered Bullet & Variance Telemetry Plot */
            <div className="relative flex-1 flex flex-col justify-center">
              {/* Top X-Axis Scale Header + Global Mean Marker */}
              <div className="flex items-center gap-3 px-2.5 pb-1.5 text-[10px] font-mono tabular-nums text-t-muted">
                <div className="w-[152px] sm:w-[196px] md:w-[224px] shrink-0">流程实例</div>
                <div className="relative flex-1 flex items-center justify-between">
                  {ticks.map((tick) => (
                    <span key={tick}>{tick}h</span>
                  ))}
                  <span
                    className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-t-accent-soft text-t-accent font-mono tabular-nums font-semibold text-[10px] -translate-x-1/2 absolute -top-0.5 pointer-events-none"
                    style={{ left: `${avgDwellPct}%` }}
                  >
                    均值 {avgDwellHours}h
                  </span>
                </div>
                <div className="w-[120px] sm:w-[140px] shrink-0 text-right">实际 · 偏差</div>
              </div>

              {/* Framed Plot Rows (airy telemetry spacing without heavy table grid lines) */}
              <div className="rounded-xl bg-t-subtle/60 ring-1 ring-t-border/70 p-1.5 space-y-0.5">
                {data.map((item, rowIdx) => {
                  const dwellPct = Math.min(97, Math.max(3, (item.dwellHours / scaleMax) * 100));
                  const expectedPct = Math.min(
                    97,
                    Math.max(3, (item.expectedHours / scaleMax) * 100)
                  );
                  const coreEndPct = Math.min(dwellPct, expectedPct);
                  const isRowHovered = hoveredId === item.id;
                  const deltaSign = item.deltaHours > 0 ? '+' : '';
                  const pctSign = item.deltaPercent > 0 ? '+' : '';

                  const toneColor = item.isSevere
                    ? 'var(--t-danger)'
                    : item.isBottleneck
                    ? 'var(--t-warn)'
                    : item.deltaHours <= 0
                    ? 'var(--t-ok)'
                    : 'var(--t-accent)';

                  return (
                    <div key={item.id} className={`relative ${isRowHovered ? 'z-40' : 'z-0'}`}>
                      <button
                        type="button"
                        data-testid={`deviation-row-${item.id}`}
                        onClick={() => onItemClick(item)}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHoveredId(item.id);
                          setRowMouseX(e.clientX - rect.left);
                        }}
                        onMouseMove={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setRowMouseX(e.clientX - rect.left);
                        }}
                        onMouseLeave={() => {
                          setHoveredId((prev) => (prev === item.id ? null : prev));
                          setRowMouseX(null);
                        }}
                        onFocus={() => {
                          setHoveredId(item.id);
                          setRowMouseX(null);
                        }}
                        onBlur={() => {
                          setHoveredId((prev) => (prev === item.id ? null : prev));
                          setRowMouseX(null);
                        }}
                        className={`silky-hover-card group/plot w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-3 cursor-pointer focus:outline-none focus-visible:bg-t-accent-soft/60 ${
                          isRowHovered
                            ? 'bg-t-surface shadow-[0_2px_8px_-2px_rgba(15,23,42,0.08)] ring-1 ring-t-border-strong/80 z-10'
                            : 'hover:bg-t-surface/90'
                        }`}
                      >
                      {/* Left Entity Identity */}
                      <div className="w-[152px] sm:w-[196px] md:w-[224px] shrink-0 flex items-center gap-2 min-w-0">
                        <AgentBotAvatar
                          agentId={item.agentId}
                          agentName={item.agentName}
                          size={20}
                          hovered={isRowHovered}
                        />
                        <span className="font-mono text-[11px] text-t-muted shrink-0 tabular-nums">
                          {item.keyLabel}
                        </span>
                        <span
                          className="text-xs font-medium text-t-text truncate group-hover/plot:text-t-accent transition-colors"
                          title={`${item.title} · ${item.subtitle}`}
                        >
                          {item.title}
                        </span>
                      </div>

                      {/* Middle Layered Bullet + Variance Bar */}
                      <div className="relative flex-1 min-w-[96px] h-6">
                        <svg
                          viewBox="0 0 240 24"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full overflow-visible"
                          aria-hidden="true"
                        >
                          <defs>
                            <linearGradient
                              id={`${svgUid}-warn-${item.id}`}
                              x1="0%"
                              y1="0%"
                              x2="100%"
                              y2="0%"
                            >
                              <stop offset="0%" stopColor="var(--t-accent)" stopOpacity="0.8" />
                              <stop offset="100%" stopColor="var(--t-warn)" stopOpacity="0.98" />
                            </linearGradient>
                            <linearGradient
                              id={`${svgUid}-danger-${item.id}`}
                              x1="0%"
                              y1="0%"
                              x2="100%"
                              y2="0%"
                            >
                              <stop offset="0%" stopColor="var(--t-warn)" stopOpacity="0.88" />
                              <stop offset="100%" stopColor="var(--t-danger)" stopOpacity="1" />
                            </linearGradient>
                          </defs>

                          {/* Vertical quartile gridlines */}
                          {[60, 120, 180].map((gx) => (
                            <line
                              key={gx}
                              x1={gx}
                              y1="2"
                              x2={gx}
                              y2="22"
                              stroke="var(--t-border)"
                              strokeWidth="0.75"
                              strokeDasharray="2 2"
                              vectorEffect="non-scaling-stroke"
                            />
                          ))}

                          {/* Global Avg Reference Line */}
                          <line
                            x1={(avgDwellPct / 100) * 240}
                            y1="0"
                            x2={(avgDwellPct / 100) * 240}
                            y2="24"
                            stroke="var(--t-accent)"
                            strokeWidth="1"
                            strokeDasharray="3 2"
                            opacity="0.55"
                            vectorEffect="non-scaling-stroke"
                          />

                          {/* Expected Benchmark Band [0, expected] */}
                          <rect
                            x="0"
                            y="6"
                            width={Math.max(4, (expectedPct / 100) * 240)}
                            height="12"
                            rx="2.5"
                            fill="var(--t-elevated)"
                            stroke="var(--t-border-strong)"
                            strokeWidth="0.75"
                            vectorEffect="non-scaling-stroke"
                          />

                          {/* Actual Core Bar [0, min(actual, expected)] */}
                          <rect
                            x="0"
                            y="9"
                            width={Math.max(3, (coreEndPct / 100) * 240)}
                            height="6"
                            rx="2"
                            fill={item.deltaHours <= 0 ? 'var(--t-ok)' : 'var(--t-accent)'}
                            opacity={isRowHovered ? '0.95' : '0.82'}
                          />

                          {/* Variance Overflow Gradient Segment [expected, actual] */}
                          {dwellPct > expectedPct && (
                            <rect
                              x={(expectedPct / 100) * 240}
                              y="8.5"
                              width={Math.max(2, ((dwellPct - expectedPct) / 100) * 240)}
                              height="7"
                              rx="2"
                              fill={
                                item.isSevere
                                  ? `url(#${svgUid}-danger-${item.id})`
                                  : `url(#${svgUid}-warn-${item.id})`
                              }
                            />
                          )}

                          {/* Crisp Expected Target Marker */}
                          <line
                            x1={(expectedPct / 100) * 240}
                            y1="4"
                            x2={(expectedPct / 100) * 240}
                            y2="20"
                            stroke="var(--t-text-3)"
                            strokeWidth="1.5"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>

                        {/* Circular Tip Node Overlay */}
                        <div className="absolute inset-0 pointer-events-none">
                          <span
                            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full border border-t-surface transition-transform duration-150 ${
                              isRowHovered ? 'w-2.5 h-2.5 scale-110' : 'w-2 h-2'
                            }`}
                            style={{
                              left: `${dwellPct}%`,
                              backgroundColor: toneColor,
                              boxShadow: isRowHovered
                                ? `0 0 0 3px color-mix(in srgb, ${toneColor} 22%, transparent)`
                                : 'none',
                            }}
                          />
                        </div>
                      </div>

                      {/* Right Tabular Figures */}
                      <div className="w-[120px] sm:w-[140px] shrink-0 flex items-center justify-end gap-2 font-mono text-[11px] tabular-nums whitespace-nowrap">
                        <span className="text-t-text font-semibold">{item.dwellHours}h</span>
                        <span className="text-t-muted/80">/ {item.expectedHours}h</span>
                        <span
                          className={`font-semibold min-w-[46px] text-right ${
                            item.isSevere
                              ? 'text-t-danger'
                              : item.isBottleneck
                              ? 'text-t-warn'
                              : 'text-t-ok'
                          }`}
                        >
                          {deltaSign}
                          {item.deltaHours.toFixed(1)}h
                          <span className="hidden lg:inline font-normal opacity-80 ml-0.5">
                            ({pctSign}
                            {item.deltaPercent}%)
                          </span>
                        </span>
                      </div>
                    </button>

                    {/* Interactive Tooltip anchored directly to this row with horizontal tracking */}
                    {isRowHovered && (
                      <div
                        data-testid="kanban-chart-tooltip"
                        className={`pointer-events-none absolute z-50 w-[270px] p-3 rounded-xl bg-t-surface/98 dark:bg-t-elevated/98 backdrop-blur-md border border-t-border-strong/90 shadow-xl text-xs space-y-1.5 animate-panel-enter ${
                          rowIdx < 2 ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
                        }`}
                        style={{
                          left: rowMouseX !== null
                            ? `${Math.max(140, Math.min(500, rowMouseX))}px`
                            : '50%',
                          transform: 'translateX(-50%)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-t-accent">
                            {item.keyLabel}
                          </span>
                          <span className="text-[11px] text-t-muted">{item.agentName}</span>
                        </div>
                        <div className="font-medium text-t-text line-clamp-1">{item.title}</div>
                        <div className="text-[11px] text-t-muted truncate">{item.subtitle}</div>
                        <div className="pt-1.5 border-t border-t-border/70 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                          <div>
                            <div className="text-[10px] text-t-muted">实际</div>
                            <div className="font-semibold text-t-text">{item.dwellHours}h</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-t-muted">预计</div>
                            <div className="font-medium text-t-text-2">{item.expectedHours}h</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-t-muted">偏差</div>
                            <div
                              className={`font-semibold ${
                                item.isSevere
                                  ? 'text-t-danger'
                                  : item.isBottleneck
                                  ? 'text-t-warn'
                                  : 'text-t-ok'
                              }`}
                            >
                              {item.deltaHours > 0
                                ? `+${item.deltaHours}`
                                : item.deltaHours}
                              h
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          ) : (
            /* Mode B: 4D Agent SLA Quadrant Bubble Plot (pill-free interactive footer) */
            <div className="flex-1 flex flex-col justify-between gap-2.5">
              <div className="relative w-full flex-1 min-h-[240px] rounded-xl border border-t-border/80 bg-t-subtle/65 overflow-hidden">
                <svg
                  viewBox="0 0 600 190"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={`${svgUid}-quad-risk`} x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="var(--t-danger)" stopOpacity="0.1" />
                      <stop offset="100%" stopColor="var(--t-warn)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  <polygon points="0,0 600,0 0,190" fill={`url(#${svgUid}-quad-risk)`} />

                  {[0.25, 0.5, 0.75].map((ratio) => (
                    <g key={ratio}>
                      <line
                        x1={ratio * 600}
                        y1="0"
                        x2={ratio * 600}
                        y2="190"
                        stroke="var(--t-border)"
                        strokeWidth="0.75"
                        strokeDasharray="2 3"
                        vectorEffect="non-scaling-stroke"
                      />
                      <line
                        x1="0"
                        y1={ratio * 190}
                        x2="600"
                        y2={ratio * 190}
                        stroke="var(--t-border)"
                        strokeWidth="0.75"
                        strokeDasharray="2 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  ))}

                  <line
                    x1="0"
                    y1="190"
                    x2="600"
                    y2="0"
                    stroke="var(--t-border-strong)"
                    strokeWidth="1.25"
                    strokeDasharray="4 4"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                <span className="pointer-events-none absolute top-2.5 left-3 text-[10px] font-medium text-t-danger/85">
                  超时滞留区 (实际 &gt; 预计)
                </span>
                <span className="pointer-events-none absolute bottom-2.5 right-3 text-[10px] font-medium text-t-ok/85">
                  SLA 达标区 (实际 ≤ 预计)
                </span>
                <span className="pointer-events-none absolute bottom-2.5 left-3 text-[10px] font-mono tabular-nums text-t-muted">
                  纵轴: 实际均耗 (0–{quadScale}h) · 横轴: 预计基准
                </span>

                {quadrantPoints.map(({ item, xPct, yPct }) => {
                  const isActive = activeAgentFilter === item.id;
                  const isHovered = hoveredId === item.id;
                  const total = item.totalCount ?? 1;
                  const sizePx = Math.round(24 + (total / maxQuadTotal) * 14);
                  const borderColor = item.isSevere
                    ? 'border-t-danger bg-t-danger-soft/90'
                    : item.isBottleneck
                    ? 'border-t-warn bg-t-warn-soft/90'
                    : 'border-t-ok bg-t-ok-soft/90';

                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`deviation-row-${item.id}`}
                      onClick={() => onItemClick(item)}
                      onMouseEnter={() => setHoveredId(item.id)}
                      onMouseLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                      onFocus={() => setHoveredId(item.id)}
                      onBlur={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                      style={{ left: `${xPct}%`, top: `${yPct}%` }}
                      className={`group/bubble absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 cursor-pointer focus:outline-none ${
                        isHovered ? 'z-40' : isActive ? 'z-20' : 'z-10'
                      }`}
                      aria-label={`${item.agentName} 实际均耗 ${item.dwellHours}h 预计 ${item.expectedHours}h`}
                    >
                      <span
                        style={{ width: sizePx, height: sizePx }}
                        className={`rounded-full border-2 flex items-center justify-center transition-transform duration-150 shadow-xs ${borderColor} ${
                          isActive
                            ? 'ring-3 ring-t-accent/35 scale-110'
                            : isHovered
                            ? 'scale-110 shadow-md'
                            : 'group-hover/bubble:scale-105'
                        }`}
                      >
                        <AgentBotAvatar
                          agentId={item.agentId}
                          agentName={item.agentName}
                          size={Math.max(18, sizePx - 10)}
                          hovered={isHovered}
                        />
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap leading-none border transition-colors ${
                          isActive
                            ? 'bg-t-accent text-white border-t-accent'
                            : 'bg-t-surface/95 text-t-text border-t-border/80'
                        }`}
                      >
                        {item.agentName}
                        <span className="ml-1 font-mono tabular-nums opacity-80">
                          {item.deltaHours > 0 ? `+${item.deltaHours}h` : `${item.deltaHours}h`}
                        </span>
                      </span>

                      {/* Interactive Tooltip anchored cleanly without covering sibling bubbles */}
                      {isHovered && (
                        <div
                          data-testid="kanban-chart-tooltip"
                          className="pointer-events-none absolute z-50 w-[242px] p-2.5 rounded-xl bg-t-surface/98 dark:bg-t-elevated/98 backdrop-blur-md border border-t-border-strong/90 shadow-xl text-xs space-y-1.5 animate-panel-enter text-left"
                          style={{
                            ...(xPct > 55
                              ? {
                                  right: 'calc(100% + 12px)',
                                  left: 'auto',
                                  ...(yPct > 65
                                    ? { bottom: '0' }
                                    : yPct < 35
                                    ? { top: '0' }
                                    : { top: '50%', transform: 'translateY(-50%)' }),
                                }
                              : xPct < 35
                              ? {
                                  left: 'calc(100% + 12px)',
                                  right: 'auto',
                                  ...(yPct > 65
                                    ? { bottom: '0' }
                                    : yPct < 35
                                    ? { top: '0' }
                                    : { top: '50%', transform: 'translateY(-50%)' }),
                                }
                              : {
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  ...(yPct < 45
                                    ? { top: '100%', marginTop: '8px' }
                                    : { bottom: '100%', marginBottom: '8px' }),
                                }),
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-t-text">{item.agentName}</span>
                            <span className="font-mono text-[10.5px] text-t-muted">
                              共 {item.totalCount ?? 0} 件 · 阻塞 {item.blockedCount ?? 0}
                            </span>
                          </div>
                          <div className="text-[11px] text-t-muted truncate">{item.title}</div>
                          <div className="pt-1 border-t border-t-border/70 flex items-center justify-between font-mono text-[11px] tabular-nums">
                            <span>实际 {item.dwellHours}h</span>
                            <span className="text-t-muted">基准 {item.expectedHours}h</span>
                            <span
                              className={
                                item.deltaHours > 0
                                  ? 'text-t-danger font-semibold'
                                  : 'text-t-ok font-semibold'
                              }
                            >
                              {item.deltaHours > 0
                                ? `+${item.deltaHours}`
                                : `${item.deltaHours}h`}
                            </span>
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Unboxed Interactive Agent Strip (Zero pill noise) */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 text-[11px]">
                {data.map((item) => {
                  const active = activeAgentFilter === item.id;
                  const dotTone = item.isSevere
                    ? 'bg-t-danger'
                    : item.isBottleneck
                    ? 'bg-t-warn'
                    : 'bg-t-ok';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onItemClick(item)}
                      onMouseEnter={() => setHoveredId(item.id)}
                      onMouseLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                      className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer ${
                        active
                          ? 'bg-t-accent-soft text-t-accent font-semibold'
                          : 'text-t-text-2 hover:text-t-text hover:bg-t-elevated/70'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotTone}`} />
                      <span>{item.agentName}</span>
                      <span className="font-mono tabular-nums text-[10.5px] text-t-muted">
                        {item.dwellHours}/{item.expectedHours}h
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

interface SegmentedStepMeterProps {
  totalSteps: number;
  completedSteps: number;
  currentStepIndex: number;
  percent: number;
  stage: KanbanStage;
}

function SegmentedStepMeter({
  totalSteps,
  completedSteps,
  currentStepIndex,
  percent,
  stage,
}: SegmentedStepMeterProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const safeTotal = Math.max(1, totalSteps || 5);
  const count = Math.max(1, Math.min(12, safeTotal));
  const rawActiveIdx = Math.max(
    0,
    Math.min(safeTotal - 1, (currentStepIndex || completedSteps + 1) - 1)
  );
  const currentSlot =
    count === safeTotal
      ? rawActiveIdx
      : Math.min(count - 1, Math.floor((rawActiveIdx / safeTotal) * count));
  const completedSlots =
    stage === 'completed'
      ? count
      : count === safeTotal
      ? Math.max(completedSteps, currentSlot)
      : Math.min(count, Math.round((completedSteps / safeTotal) * count));

  const activeFill =
    stage === 'blocked'
      ? 'bg-t-danger'
      : stage === 'awaiting_approval'
      ? 'bg-t-warn'
      : stage === 'completed' || clamped === 100
      ? 'bg-t-ok'
      : 'bg-t-accent';

  return (
    <div
      className="flex items-center gap-1"
      aria-label={`流程完成进度 ${clamped}%`}
      title={`当前第 ${currentStepIndex}/${safeTotal} 站（已完成 ${completedSteps}/${safeTotal} 站）`}
    >
      {Array.from({ length: count }, (_, idx) => {
        const isDone = stage === 'completed' || idx < Math.min(completedSlots, currentSlot);
        const isCurrent = stage !== 'completed' && idx === currentSlot;
        return (
          <span
            key={idx}
            className={`h-1 flex-1 rounded-full transition-colors ${
              isDone ? 'bg-t-ok/80' : isCurrent ? activeFill : 'bg-t-elevated'
            }`}
          />
        );
      })}
    </div>
  );
}

interface KanbanCardProps {
  wf: WorkflowSummaryItem;
  isSelected: boolean;
  isChecked: boolean;
  fullHeight?: boolean;
  onToggleSelect: (id: string) => void;
  onSelectWorkflow: (id: string) => void;
  onOpenH5: (id: string) => void;
  onQuickSupervise: (id: string) => void;
}

function KanbanCard({
  wf,
  isSelected,
  isChecked,
  fullHeight = false,
  onToggleSelect,
  onSelectWorkflow,
  onOpenH5,
  onQuickSupervise,
}: KanbanCardProps) {
  const isBlocked = wf.stage === 'blocked';
  const isCompleted = wf.stage === 'completed';

  return (
    <div
      data-workflow-id={wf.id}
      data-stage={wf.stage}
      onClick={() => onSelectWorkflow(wf.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectWorkflow(wf.id);
        }
      }}
      className={`silky-hover-card group/card relative overflow-hidden p-3.5 rounded-xl bg-t-surface border cursor-pointer text-left flex flex-col justify-between gap-2.5 ${
        fullHeight ? 'h-full' : ''
      } ${isCompleted ? 'opacity-[0.88] hover:opacity-100' : ''} ${
        isSelected
          ? 'border-t-accent ring-1 ring-t-accent/25 shadow-xs'
          : isBlocked
          ? 'border-t-danger-border/85 hover:border-t-danger'
          : 'border-t-border hover:border-t-border-strong'
      }`}
    >
      <div className="space-y-2.5">
        {/* Row 1: Quiet Kicker (Checkbox + Code) & SLA */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-t-muted">
          <div
            className="flex items-center gap-1.5 min-w-0"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect(wf.id);
            }}
          >
            <button
              type="button"
              className={`shrink-0 cursor-pointer transition-opacity ${
                isChecked
                  ? 'text-t-accent opacity-100'
                  : 'text-t-muted/65 hover:text-t-accent opacity-45 group-hover/card:opacity-100 focus-visible:opacity-100'
              }`}
              aria-label={`勾选 ${wf.code}`}
            >
              {isChecked ? (
                <CheckSquare className="w-3.5 h-3.5 text-t-accent" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
            </button>
            <span className="font-mono tabular-nums truncate">{wf.code}</span>
          </div>

          <span
            className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium shrink-0 ${
              wf.slaState === 'overdue'
                ? 'text-t-danger'
                : wf.slaState === 'warning'
                ? 'text-t-warn'
                : 'text-t-ok'
            }`}
          >
            {wf.slaState === 'overdue' ? (
              <AlertTriangle className="w-3 h-3" />
            ) : wf.slaState === 'warning' ? (
              <Clock className="w-3 h-3" />
            ) : (
              <CheckCircle2 className="w-3 h-3" />
            )}
            <span>{wf.slaRemainingText}</span>
          </span>
        </div>

        {/* Row 2: Clean Full-Width Title */}
        <h3
          className="text-[13px] font-semibold text-t-text leading-[1.42] line-clamp-2"
          title={wf.title || '未命名流程'}
        >
          {wf.title || '未命名流程'}
        </h3>

        {/* Row 3: Segmented Workflow Progress + Stage Telemetry */}
        <div className="space-y-1.5">
          <SegmentedStepMeter
            totalSteps={wf.totalSteps}
            completedSteps={wf.completedSteps}
            currentStepIndex={wf.currentStepIndex}
            percent={wf.progressPercent}
            stage={wf.stage}
          />
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-t-text-2 truncate">
              第 {wf.currentStepIndex} 站 · {wf.currentStepTitle}
            </span>
            <span className="font-mono tabular-nums shrink-0 text-t-muted">
              {wf.currentStageDwellHours}h
            </span>
          </div>
        </div>

        {/* Row 4: Contextual Anomaly or Approver */}
        {wf.anomalyTitle ? (
          <div className="pt-2 border-t border-t-danger-border/45 text-[11px] text-t-danger flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="line-clamp-2 leading-snug">{wf.anomalyTitle}</span>
          </div>
        ) : wf.stage === 'awaiting_approval' ? (
          <div className="text-[11px] text-t-warn flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 truncate">
              <BellRing className="w-3 h-3 shrink-0" />
              <span className="truncate">待 {wf.currentStepOwner} 审批</span>
            </span>
            {wf.currentStepAvatar && (
              <AvatarWithFallback
                src={wf.currentStepAvatar}
                name={wf.currentStepOwner}
                sizeClass="w-4 h-4"
              />
            )}
          </div>
        ) : null}
      </div>

      {/* Row 5: Clear Bot Avatar + Non-Colliding Hover Action Swap */}
      <div className="relative pt-1 flex items-center justify-between gap-2 min-h-[28px]">
        <div className="inline-flex items-center gap-2 text-xs text-t-text-2 min-w-0 flex-1">
          <AgentBotAvatar agentId={wf.agentId} agentName={wf.agentName} size={28} />
          <div className="min-w-0 flex-1 flex items-center gap-1 md:transition-opacity md:duration-150 md:group-hover/card:opacity-0 md:group-focus-within/card:opacity-0">
            <span className="font-medium truncate">{wf.agentName}</span>
            <span className="text-[11px] text-t-muted truncate">· {wf.category}</span>
          </div>
        </div>

        <span
          aria-hidden="true"
          className="text-[11px] text-t-muted group-hover/card:opacity-0 group-focus-within/card:opacity-0 transition-opacity duration-150 shrink-0 max-md:hidden"
        >
          <ArrowRight className="w-3.5 h-3.5" />
        </span>

        <div
          className="md:absolute md:right-0 md:top-1/2 md:-translate-y-1/2 flex items-center gap-1.5 shrink-0 md:opacity-0 md:pointer-events-none md:group-hover/card:opacity-100 md:group-hover/card:pointer-events-auto md:group-focus-within/card:opacity-100 md:group-focus-within/card:pointer-events-auto transition-opacity duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onSelectWorkflow(wf.id)}
            className="inline-flex items-center gap-1 h-[26px] px-2 text-[11px] font-semibold text-t-accent bg-t-surface border border-t-accent-border hover:bg-t-accent-soft rounded-md shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="w-3 h-3 shrink-0" />
            <span>对话</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenH5(wf.id)}
            className="inline-flex items-center gap-1 h-[26px] px-2 text-[11px] font-medium text-[#06964B] dark:text-[#34D399] bg-t-surface border border-[#07C160]/35 dark:border-[#10B981]/35 hover:bg-[#ECFDF5] dark:hover:bg-[#10B981]/15 rounded-md shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Smartphone className="w-3 h-3 shrink-0" />
            <span>微信群</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickSupervise(wf.id)}
            className="inline-flex items-center gap-1 h-[26px] px-2 text-[11px] font-medium text-t-text bg-t-surface border border-t-border-strong hover:bg-t-elevated rounded-md shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowRight className="w-3 h-3 shrink-0" />
            <span>督办</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface VirtualizedKanbanColumnProps {
  stage: KanbanStage;
  title: string;
  items: WorkflowSummaryItem[];
  totalVisibleCount: number;
  isSingleStage?: boolean;
  hasActiveFilter: boolean;
  activeAgentLabel?: string;
  activeSearchQuery: string;
  sortLabel: string;
  sortBy: KanbanQueryParams['sortBy'];
  queryStage: 'all' | KanbanStage;
  currentPage: number;
  totalPages: number;
  totalMatchedCount: number;
  selectedWorkflowId: string;
  selectedIdSet: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleColumnSelect: (ids: string[]) => void;
  onSelectWorkflow: (id: string) => void;
  onOpenH5: (id: string) => void;
  onQuickSupervise: (id: string) => void;
  onResetFilters: () => void;
  onJumpToStage: (stage: 'all' | KanbanStage) => void;
  onGoFirstPage: () => void;
  onInspectDwell: () => void;
}

function getGridColumnsForWidth(width: number): number {
  if (width >= 1220) return 4;
  if (width >= 900) return 3;
  if (width >= 580) return 2;
  return 1;
}

function VirtualizedKanbanColumn({
  stage,
  title,
  items,
  totalVisibleCount,
  isSingleStage = false,
  hasActiveFilter,
  activeAgentLabel,
  activeSearchQuery,
  sortLabel,
  sortBy,
  queryStage,
  currentPage,
  totalPages,
  totalMatchedCount,
  selectedWorkflowId,
  selectedIdSet,
  onToggleSelect,
  onToggleColumnSelect,
  onSelectWorkflow,
  onOpenH5,
  onQuickSupervise,
  onResetFilters,
  onJumpToStage,
  onGoFirstPage,
  onInspectDwell,
}: VirtualizedKanbanColumnProps) {
  const [gridCols, setGridCols] = useState(4);
  const gridMeasureRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSingleStage || items.length <= 60) return;
    const node = gridMeasureRef.current;
    if (!node) return;
    const updateCols = () => {
      if (node.clientWidth > 0) {
        setGridCols(getGridColumnsForWidth(node.clientWidth));
      }
    };
    updateCols();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateCols);
    observer.observe(node);
    return () => observer.disconnect();
  }, [isSingleStage, items.length]);

  const useRowVirtual = isSingleStage && items.length > 60;
  const virtualCount = useRowVirtual ? Math.ceil(items.length / gridCols) : items.length;

  const virtual = useVirtualWindow({
    totalCount: virtualCount,
    itemSize: useRowVirtual ? 196 : 186,
    overscan: 3,
    defaultViewportSize: 580,
    axis: 'vertical',
  });

  const visibleItems = useMemo(() => {
    if (isSingleStage && !useRowVirtual) {
      return items;
    }
    if (useRowVirtual) {
      return items.slice(virtual.startIndex * gridCols, virtual.endIndex * gridCols);
    }
    return items.slice(virtual.startIndex, virtual.endIndex);
  }, [gridCols, isSingleStage, items, useRowVirtual, virtual.endIndex, virtual.startIndex]);

  const columnIds = useMemo(() => items.map((w) => w.id), [items]);
  const allColumnSelected = items.length > 0 && items.every((w) => selectedIdSet.has(w.id));
  const overdueCount = useMemo(
    () => items.filter((w) => w.slaState === 'overdue').length,
    [items]
  );
  const laneSharePct =
    totalVisibleCount > 0 && items.length > 0
      ? Math.max(8, Math.round((items.length / totalVisibleCount) * 100))
      : 0;

  const laneMeterTone =
    stage === 'blocked'
      ? 'bg-t-danger'
      : stage === 'awaiting_approval'
      ? 'bg-t-warn'
      : stage === 'completed'
      ? 'bg-t-ok'
      : 'bg-t-accent';

  return (
    <div
      data-testid={`kanban-column-${stage}`}
      className="flex flex-col min-h-[360px] w-full rounded-2xl bg-t-subtle/80 dark:bg-t-surface/40 ring-1 ring-t-border/75 p-2.5"
    >
      {/* Telemetry Swimlane Header */}
      <div className="px-1 pb-2.5 mb-2 group/colhead">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <StageColumnIcon stage={stage} />
            <span className="text-xs font-semibold text-t-text truncate">{title}</span>
            <span className="text-[11px] font-mono tabular-nums text-t-muted">
              {items.length}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {overdueCount > 0 && stage !== 'completed' && (
              <span className="text-[10.5px] font-mono tabular-nums font-medium text-t-danger">
                超期 {overdueCount}
              </span>
            )}
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => onToggleColumnSelect(columnIds)}
                className={`text-[11px] font-medium transition-opacity whitespace-nowrap cursor-pointer ${
                  allColumnSelected
                    ? 'text-t-accent opacity-100'
                    : 'text-t-muted hover:text-t-text opacity-0 group-hover/colhead:opacity-100 focus-visible:opacity-100'
                }`}
              >
                {allColumnSelected ? '取消全选' : '全选列'}
              </button>
            )}
          </div>
        </div>

        {/* Hairline Stage Volume Share Bar (multi-column comparison only) */}
        {isSingleStage ? (
          <div className="mt-2.5 h-px w-full bg-t-border/70" aria-hidden="true" />
        ) : (
          <div
            data-testid={`kanban-lane-meter-${stage}`}
            className="mt-2 h-[3px] w-full rounded-full bg-t-elevated overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${laneMeterTone}`}
              style={{ width: `${laneSharePct}%`, opacity: items.length > 0 ? 0.85 : 0 }}
            />
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <KanbanEmptyState
          mode="column"
          stage={stage}
          stageTitle={title}
          isSingleStage={isSingleStage}
          hasActiveFilter={hasActiveFilter}
          activeAgentLabel={activeAgentLabel}
          activeSearchQuery={activeSearchQuery}
          sortLabel={sortLabel}
          sortBy={sortBy}
          queryStage={queryStage}
          currentPage={currentPage}
          totalPages={totalPages}
          totalMatchedCount={totalMatchedCount}
          onResetFilters={onResetFilters}
          onJumpToStage={onJumpToStage}
          onGoFirstPage={onGoFirstPage}
          onInspectDwell={onInspectDwell}
        />
      ) : isSingleStage ? (
        <OverlayScrollArea
          autoHeight
          viewportRef={(node) => {
            gridMeasureRef.current = node;
            if (useRowVirtual) {
              virtual.containerRef(node);
            }
          }}
          onViewportScroll={useRowVirtual ? virtual.onScroll : undefined}
          viewportClassName="min-h-[320px] max-h-[620px] px-0.5 py-0.5"
        >
          <div
            data-testid="single-stage-card-grid"
            className={
              useRowVirtual
                ? 'grid gap-3'
                : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3'
            }
            style={
              useRowVirtual
                ? {
                    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                    paddingTop: virtual.offsetBefore,
                    paddingBottom: virtual.offsetAfter,
                  }
                : undefined
            }
          >
            {visibleItems.map((wf) => (
              <KanbanCard
                key={wf.id}
                wf={wf}
                fullHeight
                isSelected={wf.id === selectedWorkflowId}
                isChecked={selectedIdSet.has(wf.id)}
                onToggleSelect={onToggleSelect}
                onSelectWorkflow={onSelectWorkflow}
                onOpenH5={onOpenH5}
                onQuickSupervise={onQuickSupervise}
              />
            ))}
          </div>
        </OverlayScrollArea>
      ) : (
        <OverlayScrollArea
          className="h-[580px]"
          viewportRef={virtual.containerRef}
          onViewportScroll={virtual.onScroll}
          viewportClassName="px-0.5 py-0.5 pr-2.5"
        >
          <div
            className="space-y-2.5"
            style={{
              paddingTop: virtual.offsetBefore,
              paddingBottom: virtual.offsetAfter,
            }}
          >
            {visibleItems.map((wf) => (
              <KanbanCard
                key={wf.id}
                wf={wf}
                isSelected={wf.id === selectedWorkflowId}
                isChecked={selectedIdSet.has(wf.id)}
                onToggleSelect={onToggleSelect}
                onSelectWorkflow={onSelectWorkflow}
                onOpenH5={onOpenH5}
                onQuickSupervise={onQuickSupervise}
              />
            ))}
          </div>
        </OverlayScrollArea>
      )}
    </div>
  );
}

export function KanbanView({
  overview,
  queryResult,
  queryParams,
  loadingQuery,
  selectedWorkflowId,
  onUpdateQuery,
  onSelectWorkflow,
  onOpenH5,
  onQuickSupervise,
  onBatchAction,
}: KanbanViewProps) {
  const [chartMode, setChartMode] = useState<'top8' | 'agent_avg'>('top8');
  const [displayMode, setDisplayMode] = useState<'kanban' | 'table'>('kanban');
  const [searchInput, setSearchInput] = useState(queryParams.q);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchRunning, setBatchRunning] = useState<BatchActionType | null>(null);
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(queryParams.q);
  }, [queryParams.q]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== queryParams.q) {
        onUpdateQuery({ q: searchInput, page: 1 });
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [searchInput, queryParams.q, onUpdateQuery]);

  useEffect(() => {
    const visibleSet = new Set(queryResult.items.map((i) => i.id));
    setSelectedIds((prev) => prev.filter((id) => visibleSet.has(id)));
  }, [queryResult.items]);

  useEffect(() => {
    if (!batchFeedback) return;
    const timer = window.setTimeout(() => {
      setBatchFeedback(null);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [batchFeedback]);

  const agentIdByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const agent of overview.agents) {
      map.set(agent.name, agent.agentId);
    }
    return map;
  }, [overview.agents]);

  const chartData = useMemo<DeviationDatum[]>(() => {
    if (chartMode === 'agent_avg') {
      return overview.agents.map((a) => {
        const delta = Number((a.avgDwellHours - a.avgExpectedHours).toFixed(1));
        const deltaPercent =
          a.avgExpectedHours > 0
            ? Math.round((delta / a.avgExpectedHours) * 100)
            : 0;
        const isBottleneck = a.avgExpectedHours > 0 && a.avgDwellHours > a.avgExpectedHours;
        const isSevere =
          a.avgExpectedHours > 0 && a.avgDwellHours >= a.avgExpectedHours * 1.35;
        return {
          id: a.agentId,
          agentId: a.agentId,
          agentName: a.name,
          keyLabel: a.name,
          title: a.processType,
          subtitle: `当前阻塞 ${a.blockedCount} 实例`,
          dwellHours: a.avgDwellHours,
          expectedHours: a.avgExpectedHours,
          deltaHours: delta,
          deltaPercent,
          totalCount: a.totalCount,
          blockedCount: a.blockedCount,
          isBottleneck,
          isSevere,
          mode: 'agent_avg',
        };
      });
    }

    return overview.topBottlenecks.map((item) => {
      const delta = Number((item.dwellHours - item.expectedHours).toFixed(1));
      const deltaPercent =
        item.expectedHours > 0 ? Math.round((delta / item.expectedHours) * 100) : 0;
      const isBottleneck = item.expectedHours > 0 && item.dwellHours > item.expectedHours;
      return {
        id: item.id,
        agentId: agentIdByName.get(item.agentName) ?? 'agent-clock',
        agentName: item.agentName,
        keyLabel: item.code,
        title: item.title,
        subtitle: `${item.agentName} · ${item.currentStageTitle}`,
        dwellHours: item.dwellHours,
        expectedHours: item.expectedHours,
        deltaHours: delta,
        deltaPercent,
        isBottleneck,
        isSevere: item.isSevere,
        mode: 'top8',
      };
    });
  }, [agentIdByName, chartMode, overview.agents, overview.topBottlenecks]);

  const topBottleneck = useMemo(() => {
    if (overview.topBottlenecks.length === 0) return null;
    const first = overview.topBottlenecks[0];
    const delta = Number((first.dwellHours - first.expectedHours).toFixed(1));
    return {
      id: first.id,
      code: first.code,
      title: first.title,
      agentName: first.agentName,
      delta,
    };
  }, [overview.topBottlenecks]);

  const agentOptions = useMemo<FilterOption[]>(
    () => [
      { value: 'all', label: '全部智能体' },
      ...overview.agents.map((a) => ({
        value: a.agentId,
        label: a.name,
        agentId: a.agentId,
      })),
    ],
    [overview.agents]
  );

  const sortOptions = useMemo<FilterOption[]>(
    () => [
      { value: 'urgency', label: '紧急优先' },
      { value: 'dwell', label: '停留最久' },
      { value: 'recent', label: '最近更新' },
    ],
    []
  );

  const pageSizeOptions = useMemo<FilterOption[]>(
    () => [
      { value: '20', label: '20 条/页' },
      { value: '60', label: '60 条/页' },
      { value: '200', label: '200 条/页' },
      { value: '500', label: '500 条/页' },
    ],
    []
  );

  const deferredItems = useDeferredValue(queryResult.items);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const itemsByStage = useMemo<Record<KanbanStage, WorkflowSummaryItem[]>>(() => {
    const grouped: Record<KanbanStage, WorkflowSummaryItem[]> = {
      pending_action: [],
      blocked: [],
      awaiting_approval: [],
      completed: [],
    };
    for (const item of deferredItems) {
      grouped[item.stage].push(item);
    }
    return grouped;
  }, [deferredItems]);

  const tableVirtual = useVirtualWindow({
    totalCount: deferredItems.length,
    itemSize: 56,
    overscan: 5,
    defaultViewportSize: 540,
    axis: 'vertical',
  });

  const visibleTableItems = useMemo(
    () => deferredItems.slice(tableVirtual.startIndex, tableVirtual.endIndex),
    [deferredItems, tableVirtual.startIndex, tableVirtual.endIndex]
  );

  const visibleColumns =
    queryParams.stage === 'all'
      ? STAGE_COLUMNS
      : STAGE_COLUMNS.filter((col) => col.id === queryParams.stage);

  const isSingleStage = visibleColumns.length === 1;
  const hasActiveFilter = Boolean(queryParams.q.trim() || queryParams.agentId !== 'all');
  const activeAgentLabel = useMemo(
    () => agentOptions.find((opt) => opt.value === queryParams.agentId)?.label,
    [agentOptions, queryParams.agentId]
  );
  const sortLabel = useMemo(
    () => sortOptions.find((opt) => opt.value === queryParams.sortBy)?.label ?? '紧急优先',
    [queryParams.sortBy, sortOptions]
  );
  const activeStageTitle = useMemo(
    () => STAGE_COLUMNS.find((col) => col.id === queryParams.stage)?.title,
    [queryParams.stage]
  );
  const resetAllFilters = () => {
    setSearchInput('');
    onUpdateQuery({ q: '', agentId: 'all', page: 1 });
  };
  const totalOnPage = queryResult.items.length;
  const isAllPageSelected = totalOnPage > 0 && selectedIds.length === totalOnPage;
  const isPartialPageSelected = selectedIds.length > 0 && selectedIds.length < totalOnPage;
  const blockedOnPageIds = useMemo(
    () =>
      queryResult.items
        .filter((w) => w.stage === 'blocked' || w.slaState === 'overdue')
        .map((w) => w.id),
    [queryResult.items]
  );
  const blockedOnPageCount = blockedOnPageIds.length;
  const isAllBlockedSelected =
    blockedOnPageCount > 0 && blockedOnPageIds.every((id) => selectedIdSet.has(id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleColumnSelect = (ids: string[]) => {
    if (ids.length === 0) return;
    setSelectedIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected = ids.every((id) => prevSet.has(id));
      if (allSelected) {
        const removeSet = new Set(ids);
        return prev.filter((id) => !removeSet.has(id));
      }
      const next = [...prev];
      for (const id of ids) {
        if (!prevSet.has(id)) next.push(id);
      }
      return next;
    });
  };

  const selectAllOnPage = () => {
    if (selectedIds.length === queryResult.items.length && queryResult.items.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(queryResult.items.map((w) => w.id));
    }
  };

  const selectBlockedOnPage = () => {
    if (blockedOnPageIds.length === 0) return;
    if (isAllBlockedSelected) {
      const blockedSet = new Set(blockedOnPageIds);
      setSelectedIds((prev) => prev.filter((id) => !blockedSet.has(id)));
    } else {
      setSelectedIds(blockedOnPageIds);
    }
  };

  const handleTriggerBatch = async (actionType: BatchActionType) => {
    if (selectedIds.length === 0 || batchRunning) return;
    setBatchRunning(actionType);
    setBatchFeedback(null);
    try {
      const processed = await onBatchAction(selectedIds, actionType);
      setBatchFeedback(
        actionType === 'batch_complete_pending'
          ? `已批量推进 ${processed} 条待办/阻塞流程至下游审批。`
          : actionType === 'batch_remind_approvers'
          ? `已集中向 ${processed} 条流程的审批人发送企微催办卡片。`
          : `已合并生成 ${processed} 条流程的钉钉群批量督办卡片。`
      );
      setSelectedIds([]);
    } finally {
      setBatchRunning(null);
    }
  };

  return (
    <div className="flex flex-col min-h-full bg-t-shell/55 dark:bg-t-input">
      {/* Stage 1: Unified Precision Command Stage */}
      <TopAnalyticsSection
        overview={overview}
        data={chartData}
        chartMode={chartMode}
        activeAgentFilter={queryParams.agentId}
        topBottleneck={topBottleneck}
        onChangeMode={setChartMode}
        onSelectWorkflow={onSelectWorkflow}
        onItemClick={(item) => {
          if (item.mode === 'agent_avg') {
            onUpdateQuery({
              agentId: queryParams.agentId === item.id ? 'all' : item.id,
              page: 1,
            });
          } else {
            onSelectWorkflow(item.id);
          }
        }}
      />

      {/* Stage 2: Cohesive Workstation Toolbar */}
      <div
        data-testid="kanban-toolbar"
        className="px-4 sm:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 h-8 bg-t-elevated/90 border border-t-border/75 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => onUpdateQuery({ stage: 'all', page: 1 })}
              className={`px-2.5 h-full text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                queryParams.stage === 'all'
                  ? 'bg-t-surface text-t-text shadow-xs'
                  : 'text-t-muted hover:text-t-text'
              }`}
            >
              全部
            </button>
            {STAGE_COLUMNS.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => onUpdateQuery({ stage: col.id, page: 1 })}
                className={`px-2.5 h-full text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  queryParams.stage === col.id
                    ? 'bg-t-surface text-t-text shadow-xs'
                    : 'text-t-muted hover:text-t-text'
                }`}
              >
                {col.title}
              </button>
            ))}
          </div>

          <BoardFilterSelect
            value={queryParams.agentId}
            options={agentOptions}
            onChange={(val) => onUpdateQuery({ agentId: val, page: 1 })}
            ariaLabel="按智能体筛选"
            testId="kanban-agent-filter"
            widthClass="min-w-[128px]"
          />

          <BoardFilterSelect
            value={queryParams.sortBy}
            options={sortOptions}
            onChange={(val) =>
              onUpdateQuery({
                sortBy: val as KanbanQueryParams['sortBy'],
                page: 1,
              })
            }
            ariaLabel="排序方式"
            testId="kanban-sort-filter"
            widthClass="min-w-[104px]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="kanban-select-all-btn"
              onClick={selectAllOnPage}
              disabled={totalOnPage === 0}
              aria-pressed={isAllPageSelected}
              className={`group/selectall h-8 inline-flex items-center gap-1.5 pl-2.5 pr-1.5 text-xs font-medium rounded-full border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isAllPageSelected
                  ? 'bg-t-accent-soft text-t-accent border-t-accent/45 font-semibold'
                  : isPartialPageSelected
                  ? 'bg-t-accent-soft/45 text-t-accent border-t-accent/35 hover:bg-t-accent-soft/80'
                  : 'bg-t-surface/90 text-t-text-2 border-t-border hover:border-t-border-strong hover:text-t-text'
              }`}
            >
              {isAllPageSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-t-accent shrink-0" />
              ) : (
                <Square className="w-3.5 h-3.5 text-t-muted group-hover/selectall:text-t-accent transition-colors shrink-0" />
              )}
              <span>全选本页</span>
              {totalOnPage > 0 && (
                <span
                  data-testid="kanban-select-all-badge"
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10.5px] font-mono font-semibold tabular-nums transition-colors ${
                    isAllPageSelected
                      ? 'bg-t-accent text-white'
                      : isPartialPageSelected
                      ? 'bg-t-accent/20 text-t-accent'
                      : 'bg-t-elevated text-t-text-3 group-hover/selectall:bg-t-accent/15 group-hover/selectall:text-t-accent'
                  }`}
                >
                  {isPartialPageSelected ? `${selectedIds.length}/${totalOnPage}` : totalOnPage}
                </span>
              )}
            </button>

            <button
              type="button"
              data-testid="kanban-select-blocked-btn"
              onClick={selectBlockedOnPage}
              disabled={blockedOnPageCount === 0}
              aria-pressed={isAllBlockedSelected}
              className={`group/selectblocked h-8 inline-flex items-center gap-1.5 pl-2.5 pr-1.5 text-xs font-medium rounded-full border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isAllBlockedSelected
                  ? 'bg-t-danger-soft text-t-danger border-t-danger/45 font-semibold'
                  : 'bg-t-surface/90 text-t-danger border-t-border hover:border-t-danger/45 hover:bg-t-danger-soft/50'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>勾选阻塞</span>
              {blockedOnPageCount > 0 && (
                <span
                  data-testid="kanban-select-blocked-badge"
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-mono font-semibold tabular-nums transition-colors ${
                    isAllBlockedSelected
                      ? 'bg-t-danger text-white'
                      : 'bg-t-danger/12 text-t-danger group-hover/selectblocked:bg-t-danger group-hover/selectblocked:text-white'
                  }`}
                >
                  {blockedOnPageCount}
                </span>
              )}
            </button>
          </div>

          <div className="relative w-44 sm:w-52">
            <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索编号、名称..."
              className="w-full h-8 pl-8 pr-2.5 text-xs bg-t-surface border border-t-border rounded-lg text-t-text placeholder:text-t-muted/80 focus:outline-none focus:border-t-accent"
            />
          </div>

          <div className="flex items-center gap-0.5 p-0.5 h-8 bg-t-elevated/90 border border-t-border/75 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => startTransition(() => setDisplayMode('kanban'))}
              className={`inline-flex items-center gap-1 px-2.5 h-full text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                displayMode === 'kanban'
                  ? 'bg-t-surface text-t-text shadow-xs'
                  : 'text-t-muted hover:text-t-text'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>看板</span>
            </button>
            <button
              type="button"
              onClick={() => startTransition(() => setDisplayMode('table'))}
              className={`inline-flex items-center gap-1 px-2.5 h-full text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                displayMode === 'table'
                  ? 'bg-t-surface text-t-text shadow-xs'
                  : 'text-t-muted hover:text-t-text'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>列表</span>
            </button>
          </div>
        </div>
      </div>

      {/* Stage 3: Weighted Priority Swimlanes OR High-Density Table */}
      <div className="flex-1">
        {loadingQuery ? (
          <div className="p-12 flex items-center justify-center gap-2 text-xs text-t-muted">
            <Loader2 className="w-4 h-4 animate-spin text-t-accent" />
            <span>正在加载队列数据...</span>
          </div>
        ) : displayMode === 'table' ? (
          <OverlayScrollArea
            key="table"
            autoHeight
            className="animate-panel-enter mx-4 sm:mx-6 mt-1 mb-4 rounded-xl bg-t-surface border border-t-border overflow-hidden"
            viewportRef={tableVirtual.containerRef}
            onViewportScroll={tableVirtual.onScroll}
            viewportClassName="max-h-[580px]"
          >
            <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-t-shell border-b border-t-border">
                <tr className="border-b border-t-border bg-t-shell text-[11px] font-semibold text-t-muted">
                  <th className="py-2.5 px-4 w-10">
                    <button
                      type="button"
                      onClick={selectAllOnPage}
                      className="text-t-muted hover:text-t-text cursor-pointer"
                      aria-label="全选本页"
                    >
                      {selectedIds.length === queryResult.items.length &&
                      queryResult.items.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-t-accent" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">编号 / 实例名称</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">SuperAgent</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">阶段进度</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">停留 / 预计</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">当前状态</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-t-border text-xs">
                {deferredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <KanbanEmptyState
                        mode="table"
                        stage={queryParams.stage === 'all' ? 'pending_action' : queryParams.stage}
                        stageTitle={activeStageTitle}
                        hasActiveFilter={hasActiveFilter}
                        activeAgentLabel={activeAgentLabel}
                        activeSearchQuery={queryParams.q}
                        sortLabel={sortLabel}
                        sortBy={queryParams.sortBy}
                        queryStage={queryParams.stage}
                        currentPage={queryResult.page}
                        totalPages={queryResult.totalPages}
                        totalMatchedCount={queryResult.total}
                        onResetFilters={resetAllFilters}
                        onJumpToStage={(nextStage) => onUpdateQuery({ stage: nextStage, page: 1 })}
                        onGoFirstPage={() => onUpdateQuery({ page: 1 })}
                        onInspectDwell={() => onUpdateQuery({ sortBy: 'dwell', page: 1 })}
                      />
                    </td>
                  </tr>
                ) : (
                  <>
                    {tableVirtual.offsetBefore > 0 && (
                      <tr aria-hidden="true">
                        <td
                          colSpan={7}
                          className="p-0 border-0"
                          style={{ height: tableVirtual.offsetBefore }}
                        />
                      </tr>
                    )}
                    {visibleTableItems.map((wf: WorkflowSummaryItem) => {
                      const checked = selectedIdSet.has(wf.id);
                      const delta = Number(
                        (wf.currentStageDwellHours - wf.avgExpectedStageHours).toFixed(1)
                      );

                      return (
                        <tr
                          key={wf.id}
                          data-workflow-id={wf.id}
                          data-stage={wf.stage}
                          onClick={() => onSelectWorkflow(wf.id)}
                          className={`h-[56px] transition-colors cursor-pointer ${
                            wf.id === selectedWorkflowId
                              ? 'bg-t-accent-soft/70 hover:bg-t-accent-soft'
                              : checked
                              ? 'bg-t-accent-soft/35 hover:bg-t-accent-soft/50'
                              : 'bg-t-surface hover:bg-t-subtle'
                          }`}
                        >
                          <td
                            className="py-2 px-4"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelect(wf.id);
                            }}
                          >
                            <button
                              type="button"
                              className="text-t-muted hover:text-t-accent cursor-pointer"
                              aria-label={`勾选 ${wf.code}`}
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-t-accent" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-3 max-w-[320px]">
                            <div className="font-mono text-[11px] text-t-muted truncate">
                              {wf.code} · {wf.currentStepIndex}. {wf.currentStepTitle}
                            </div>
                            <div
                              className="font-medium text-t-text truncate"
                              title={wf.title || '未命名流程'}
                            >
                              {wf.title || '未命名流程'}
                            </div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-t-text-2">
                            <span className="inline-flex items-center gap-2">
                              <AgentBotAvatar agentId={wf.agentId} agentName={wf.agentName} size={28} />
                              <span>{wf.agentName}</span>
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <div className="w-28 space-y-1">
                              <div className="flex items-center justify-between font-mono tabular-nums text-[11px]">
                                <span className="text-t-text font-medium">{wf.progressPercent}%</span>
                                <span className="text-t-muted">
                                  {wf.completedSteps}/{wf.totalSteps}
                                </span>
                              </div>
                              <SegmentedStepMeter
                                totalSteps={wf.totalSteps}
                                completedSteps={wf.completedSteps}
                                currentStepIndex={wf.currentStepIndex}
                                percent={wf.progressPercent}
                                stage={wf.stage}
                              />
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                delta > 0 ? 'text-t-danger' : 'text-t-text'
                              }`}
                            >
                              {wf.currentStageDwellHours}h
                            </span>
                            <span className="text-t-muted"> / {wf.avgExpectedStageHours}h</span>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div
                              className={`inline-flex items-center gap-1.5 font-medium ${
                                wf.stage === 'blocked'
                                  ? 'text-t-danger'
                                  : wf.stage === 'pending_action'
                                  ? 'text-t-accent'
                                  : wf.stage === 'awaiting_approval'
                                  ? 'text-t-warn'
                                  : 'text-t-ok'
                              }`}
                            >
                              <StageColumnIcon stage={wf.stage} />
                              <span>
                                {wf.stage === 'blocked'
                                  ? '异常阻塞'
                                  : wf.stage === 'pending_action'
                                  ? '待我执行'
                                  : wf.stage === 'awaiting_approval'
                                  ? '待下游审批'
                                  : '已归档'}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-t-muted">
                              {wf.slaRemainingText}
                            </div>
                          </td>
                          <td
                            className="py-2 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onSelectWorkflow(wf.id)}
                                className="px-2 py-1 text-[11px] font-medium text-t-accent hover:bg-t-accent-soft rounded cursor-pointer"
                              >
                                对话
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenH5(wf.id)}
                                className="px-2 py-1 text-[11px] font-medium text-[#07C160] hover:bg-[#ECFDF5] dark:hover:bg-[#10B981]/15 rounded cursor-pointer"
                              >
                                微信群
                              </button>
                              <button
                                type="button"
                                onClick={() => onQuickSupervise(wf.id)}
                                className="px-2 py-1 text-[11px] font-medium text-t-text-2 hover:bg-t-elevated rounded cursor-pointer"
                              >
                                督办
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {tableVirtual.offsetAfter > 0 && (
                      <tr aria-hidden="true">
                        <td
                          colSpan={7}
                          className="p-0 border-0"
                          style={{ height: tableVirtual.offsetAfter }}
                        />
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
            </div>
          </OverlayScrollArea>
        ) : (
          <div
            data-testid="kanban-board-grid"
            className={`px-4 sm:px-6 pb-5 grid gap-3.5 w-full ${
              isSingleStage
                ? 'grid-cols-1'
                : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-[1.15fr_1.18fr_1fr_0.8fr]'
            }`}
          >
            {visibleColumns.map((col) => (
              <VirtualizedKanbanColumn
                key={col.id}
                stage={col.id}
                title={col.title}
                items={itemsByStage[col.id]}
                totalVisibleCount={deferredItems.length}
                isSingleStage={isSingleStage}
                hasActiveFilter={hasActiveFilter}
                activeAgentLabel={activeAgentLabel}
                activeSearchQuery={queryParams.q}
                sortLabel={sortLabel}
                sortBy={queryParams.sortBy}
                queryStage={queryParams.stage}
                currentPage={queryResult.page}
                totalPages={queryResult.totalPages}
                totalMatchedCount={queryResult.total}
                selectedWorkflowId={selectedWorkflowId}
                selectedIdSet={selectedIdSet}
                onToggleSelect={toggleSelect}
                onToggleColumnSelect={toggleColumnSelect}
                onSelectWorkflow={onSelectWorkflow}
                onOpenH5={onOpenH5}
                onQuickSupervise={onQuickSupervise}
                onResetFilters={resetAllFilters}
                onJumpToStage={(nextStage) => onUpdateQuery({ stage: nextStage, page: 1 })}
                onGoFirstPage={() => onUpdateQuery({ page: 1 })}
                onInspectDwell={() => onUpdateQuery({ sortBy: 'dwell', page: 1 })}
              />
            ))}
          </div>
        )}
      </div>

      {/* Slim Pagination Footer */}
      <div className="px-4 sm:px-6 py-2.5 border-t border-t-border/80 bg-t-surface/85 flex flex-wrap items-center justify-between gap-3 text-xs text-t-muted">
        <div className="font-mono tabular-nums">
          第 <span className="font-semibold text-t-text">{queryResult.page}</span> /{' '}
          <span className="font-semibold text-t-text">{queryResult.totalPages}</span> 页 ·{' '}
          <span className="font-semibold text-t-text">
            {queryResult.total.toLocaleString()}
          </span>{' '}
          条结果
        </div>

        <div className="flex items-center gap-2">
          <BoardFilterSelect
            value={String(queryParams.pageSize)}
            options={pageSizeOptions}
            onChange={(val) => onUpdateQuery({ pageSize: Number(val), page: 1 })}
            ariaLabel="每页显示条数"
            testId="kanban-pagesize-filter"
            widthClass="min-w-[96px]"
          />

          <button
            type="button"
            disabled={queryResult.page <= 1}
            onClick={() => onUpdateQuery({ page: Math.max(1, queryResult.page - 1) })}
            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium bg-t-surface text-t-text-2 border border-t-border hover:bg-t-elevated rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>上一页</span>
          </button>

          <button
            type="button"
            disabled={queryResult.page >= queryResult.totalPages}
            onClick={() =>
              onUpdateQuery({
                page: Math.min(queryResult.totalPages, queryResult.page + 1),
              })
            }
            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium bg-t-surface text-t-text-2 border border-t-border hover:bg-t-elevated rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span>下一页</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Floating Batch Action Dock */}
      {(selectedIds.length > 0 || batchFeedback) && (
        <div className="sticky bottom-4 z-30 px-6 pb-2 pointer-events-none flex justify-center">
          {selectedIds.length > 0 ? (
            <div
              data-testid="kanban-floating-batch-bar"
              className="pointer-events-auto animate-panel-enter flex flex-wrap items-center justify-center gap-2 sm:gap-3 px-3.5 py-2 rounded-2xl sm:rounded-full bg-t-surface/95 dark:bg-t-elevated/95 backdrop-blur-md border border-t-border-strong/85 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14),0_2px_8px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_14px_34px_-8px_rgba(0,0,0,0.55)]"
            >
              <div className="flex items-center gap-2 pl-1 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-t-text whitespace-nowrap">
                  <span>已选</span>
                  <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-t-accent-soft text-t-accent text-[11px] font-mono font-semibold tabular-nums">
                    {selectedIds.length}
                  </span>
                  <span className="text-t-text-2">项</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-t-muted hover:text-t-text hover:bg-t-elevated rounded-full transition-colors cursor-pointer whitespace-nowrap"
                >
                  <X className="w-3 h-3" />
                  <span>清除</span>
                </button>
              </div>

              <span className="hidden sm:block w-px h-4 bg-t-border shrink-0" aria-hidden="true" />

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  disabled={batchRunning !== null}
                  onClick={() => handleTriggerBatch('batch_supervise')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-t-text-2 bg-t-subtle hover:bg-t-elevated hover:text-t-text border border-t-border-strong/80 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {batchRunning === 'batch_supervise' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-t-accent" />
                  ) : (
                    <MessageSquareShare className="w-3.5 h-3.5 text-t-text-3" />
                  )}
                  <span>批量群督办</span>
                </button>
                <button
                  type="button"
                  disabled={batchRunning !== null}
                  onClick={() => handleTriggerBatch('batch_remind_approvers')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-t-warn bg-t-warn-soft/75 hover:bg-t-warn-soft border border-t-warn-border rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {batchRunning === 'batch_remind_approvers' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <BellRing className="w-3.5 h-3.5" />
                  )}
                  <span>批量催办审批</span>
                </button>
                <button
                  type="button"
                  disabled={batchRunning !== null}
                  onClick={() => handleTriggerBatch('batch_complete_pending')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-t-accent hover:brightness-105 shadow-xs rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {batchRunning === 'batch_complete_pending' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>批量推进待执行</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              data-testid="kanban-floating-batch-feedback"
              className="pointer-events-auto animate-panel-enter inline-flex items-center gap-2 px-4 py-2 rounded-full bg-t-surface/95 dark:bg-t-elevated/95 backdrop-blur-md border border-t-ok-border text-xs font-medium text-t-text shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14)]"
            >
              <CheckCircle2 className="w-4 h-4 text-t-ok shrink-0" />
              <span>{batchFeedback}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
