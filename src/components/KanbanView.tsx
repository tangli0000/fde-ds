import {
  startTransition,
  useDeferredValue,
  useEffect,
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
  Search,
  Send,
  Smartphone,
  Square,
} from 'lucide-react';
import type {
  KanbanStage,
  WorkbenchOverviewPayload,
  WorkflowQueryResponse,
  WorkflowSummaryItem,
} from '../types/workflow';
import { AgentBotAvatar } from './AgentBotAvatar';
import { AvatarWithFallback } from './AvatarWithFallback';
import { useVirtualWindow } from '../hooks/useVirtualWindow';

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
        className={`h-8 px-2.5 text-xs bg-t-surface border rounded-lg text-t-text inline-flex items-center justify-between gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none ${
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
          className={`w-3.5 h-3.5 text-t-muted shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-t-accent' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 top-full mt-1.5 min-w-full w-max max-w-[240px] z-30 rounded-xl bg-t-surface border border-t-border shadow-lg py-1 animate-panel-enter"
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

  const scaleMax = useMemo(() => {
    const rawMax = data.reduce(
      (max, item) => Math.max(max, item.dwellHours, item.expectedHours),
      1
    );
    return Math.ceil((rawMax * 1.1) / 5) * 5;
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

  const totalScope = Math.max(overview.myTotalCount, overview.pendingCount + overview.blockedCount, 1);
  const blockedPct = Math.min(100, Math.round((overview.blockedCount / totalScope) * 100));
  const pendingPct = Math.min(100 - blockedPct, Math.round((overview.pendingCount / totalScope) * 100));
  const healthyPct = Math.max(0, 100 - blockedPct - pendingPct);

  const avgDeltaHours = useMemo(() => {
    if (data.length === 0) return 0;
    const sum = data.reduce((acc, d) => acc + d.deltaHours, 0);
    return Number((sum / data.length).toFixed(1));
  }, [data]);

  const bottleneckAgents = useMemo(
    () =>
      [...overview.agents]
        .filter((a) => a.blockedCount > 0 || a.totalCount > 0)
        .sort((a, b) => b.blockedCount - a.blockedCount || b.avgDwellHours - a.avgDwellHours)
        .slice(0, 4),
    [overview.agents]
  );

  return (
    <section
      aria-label="瓶颈停留分析"
      className="bg-t-surface border-b border-t-border px-6 py-5"
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 xl:gap-0 items-stretch">
        {/* Left Column (5/12): Editorial KPI Overview + Queue Health + Bottleneck Agents + Spotlight */}
        <div className="xl:col-span-5 xl:pr-7 xl:border-r xl:border-t-border flex flex-col justify-between gap-4">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium tracking-wide text-t-muted">
                队列运行态势
              </span>
              <span className="text-[11px] font-mono tabular-nums text-t-muted">
                我的队列 {overview.myTotalCount}
              </span>
            </div>

            {/* Baseline-aligned Executive KPIs */}
            <div className="grid grid-cols-3 gap-3 divide-x divide-t-border">
              <div className="pr-2">
                <div className="text-[11px] text-t-muted leading-none">今日全司流转</div>
                <div className="mt-2 text-2xl font-semibold tracking-tight font-mono tabular-nums text-t-text leading-none">
                  {overview.companyDailyTotal.toLocaleString()}
                </div>
              </div>
              <div className="pl-3 pr-2">
                <div className="text-[11px] text-t-muted leading-none">待我处理</div>
                <div className="mt-2 text-2xl font-semibold tracking-tight font-mono tabular-nums text-t-accent leading-none">
                  {overview.pendingCount}
                </div>
              </div>
              <div className="pl-3">
                <div className="text-[11px] text-t-muted leading-none">异常阻塞</div>
                <div className="mt-2 text-2xl font-semibold tracking-tight font-mono tabular-nums text-t-danger leading-none">
                  {overview.blockedCount}
                </div>
              </div>
            </div>

            {/* Clean Proportional Distribution Bar */}
            <div className="space-y-2 pt-1">
              <div className="flex h-1.5 w-full rounded-full overflow-hidden bg-t-elevated">
                {blockedPct > 0 && (
                  <span
                    className="h-full bg-t-danger transition-all duration-300"
                    style={{ width: `${blockedPct}%` }}
                  />
                )}
                {pendingPct > 0 && (
                  <span
                    className="h-full bg-t-accent transition-all duration-300"
                    style={{ width: `${pendingPct}%` }}
                  />
                )}
                {healthyPct > 0 && (
                  <span
                    className="h-full bg-t-border-strong/65 transition-all duration-300"
                    style={{ width: `${healthyPct}%` }}
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-t-muted font-mono tabular-nums">
                <span>
                  阻塞 {blockedPct}% · 待处理 {pendingPct}%
                </span>
                <span>
                  均值偏差 {avgDeltaHours > 0 ? `+${avgDeltaHours}` : avgDeltaHours}h
                </span>
              </div>
            </div>
            {/* Bottleneck Agent Breakdown to balance left-column density & offer quick filtering */}
            {bottleneckAgents.length > 0 && (
              <div className="pt-2 border-t border-t-border/60 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-t-muted">
                  <span>阻塞负载分布</span>
                  <span className="font-mono tabular-nums">点击筛选队列</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {bottleneckAgents.map((agent) => {
                    const active = activeAgentFilter === agent.agentId;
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
                            deltaHours: Number(
                              (agent.avgDwellHours - agent.avgExpectedHours).toFixed(1)
                            ),
                            deltaPercent: 0,
                            isBottleneck: agent.blockedCount > 0,
                            isSevere: agent.blockedCount >= 2,
                            mode: 'agent_avg',
                          })
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          active
                            ? 'bg-t-accent-soft/75 border-t-accent/40 text-t-accent'
                            : 'bg-t-shell/55 border-t-border/70 hover:bg-t-elevated text-t-text'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <AgentBotAvatar
                            agentId={agent.agentId}
                            agentName={agent.name}
                            size={18}
                          />
                          <span className="text-[11px] font-medium truncate">
                            {agent.name}
                          </span>
                        </span>
                        <span
                          className={`text-[10.5px] font-mono tabular-nums shrink-0 ${
                            agent.blockedCount > 0 ? 'text-t-danger font-semibold' : 'text-t-muted'
                          }`}
                        >
                          {agent.blockedCount > 0 ? `${agent.blockedCount} 阻` : `${agent.totalCount} 件`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Primary Bottleneck Spotlight */}
          {topBottleneck && (
            <button
              type="button"
              onClick={() => onSelectWorkflow(topBottleneck.id)}
              className="group/spot w-full text-left px-3 py-2.5 rounded-xl bg-t-danger-soft/45 hover:bg-t-danger-soft/75 border border-t-danger-border/65 flex items-center justify-between gap-3 transition-colors cursor-pointer focus:outline-none"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-t-danger">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span className="font-mono tabular-nums">{topBottleneck.code}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">超预计 +{topBottleneck.delta}h</span>
                </div>
                <div className="text-xs font-medium text-t-text truncate group-hover/spot:text-t-accent transition-colors">
                  {topBottleneck.title}
                </div>
              </div>
              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-t-danger/85 group-hover/spot:text-t-accent shrink-0 transition-colors">
                <span>定位</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </span>
            </button>
          )}
        </div>

        {/* Right Column (7/12): Precision SVG Dumbbell Deviation Plot */}
        <div className="xl:col-span-7 xl:pl-7 flex flex-col justify-between gap-2.5 min-w-0">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <h2 className="text-[13px] font-semibold text-t-text tracking-tight whitespace-nowrap">
                {chartMode === 'top8' ? '停留偏差排行' : 'Agent 队列停留均值'}
              </h2>
              <span className="hidden sm:inline text-[11px] text-t-muted truncate">
                {hoveredItem
                  ? `${hoveredItem.keyLabel} · ${hoveredItem.subtitle}`
                  : chartMode === 'top8'
                  ? '空心圆为预计基准，实心点为实际停留'
                  : '对比各智能体队列平均耗时与基准时长'}
              </span>
            </div>

            <div className="flex items-center gap-4 text-[11px]">
              <div className="hidden md:flex items-center gap-3 text-t-muted">
                <span className="inline-flex items-center gap-1.5">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <circle cx="5" cy="5" r="3.2" fill="var(--t-surface)" stroke="var(--t-muted)" strokeWidth="1.6" />
                  </svg>
                  <span>预计</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <circle cx="5" cy="5" r="3.5" fill="var(--t-accent)" />
                  </svg>
                  <span>正常</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <circle cx="5" cy="5" r="3.5" fill="var(--t-warn)" />
                  </svg>
                  <span>超时</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <circle cx="5" cy="5" r="3.5" fill="var(--t-danger)" />
                  </svg>
                  <span>严重</span>
                </span>
              </div>

              <div className="flex items-center gap-0.5 p-0.5 bg-t-elevated border border-t-border rounded-lg">
                <button
                  type="button"
                  onClick={() => onChangeMode('top8')}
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
                  onClick={() => onChangeMode('agent_avg')}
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
            <div className="py-8 text-center text-xs text-t-muted">
              暂无停留偏差数据
            </div>
          ) : (
            <div className="relative">
              {/* Top X-Axis Scale Header */}
              <div className="flex items-center gap-3 px-2 pb-1 text-[10px] font-mono tabular-nums text-t-muted">
                <div className="w-[156px] sm:w-[200px] md:w-[228px] shrink-0">
                  {chartMode === 'top8' ? '流程实例' : '智能体'}
                </div>
                <div className="flex-1 flex items-center justify-between">
                  {ticks.map((tick) => (
                    <span key={tick}>{tick}h</span>
                  ))}
                </div>
                <div className="w-[124px] sm:w-[144px] shrink-0 text-right">
                  实际 · 偏差
                </div>
              </div>

              {/* Plot Rows */}
              <div className="divide-y divide-t-border/45 border-t border-t-border/60">
                {data.map((item) => {
                  const dwellPct = Math.min(98, Math.max(2, (item.dwellHours / scaleMax) * 100));
                  const expectedPct = Math.min(98, Math.max(2, (item.expectedHours / scaleMax) * 100));
                  const stemStart = Math.min(dwellPct, expectedPct);
                  const stemEnd = Math.max(dwellPct, expectedPct);
                  const isAgentFiltered =
                    chartMode === 'agent_avg' && activeAgentFilter === item.id;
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
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`deviation-row-${item.id}`}
                      onClick={() => onItemClick(item)}
                      onMouseEnter={() => setHoveredId(item.id)}
                      onMouseLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                      className={`group/plot w-full text-left px-2 py-1.5 flex items-center gap-3 transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:bg-t-accent-soft/60 ${
                        isAgentFiltered
                          ? 'bg-t-accent-soft/70'
                          : isRowHovered
                          ? 'bg-t-subtle'
                          : 'hover:bg-t-subtle'
                      }`}
                    >
                      {/* Left Entity Identity */}
                      <div className="w-[156px] sm:w-[200px] md:w-[228px] shrink-0 flex items-center gap-2 min-w-0">
                        <AgentBotAvatar
                          agentId={item.agentId}
                          agentName={item.agentName}
                          size={22}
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

                      {/* Middle SVG Precision Dumbbell Track */}
                      <div className="relative flex-1 min-w-[90px] h-6">
                        <svg
                          viewBox="0 0 240 24"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full overflow-visible"
                          aria-hidden="true"
                        >
                          {/* Vertical quartile grid hairlines */}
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

                          {/* Quiet Baseline Axis */}
                          <line
                            x1="0"
                            y1="12"
                            x2="240"
                            y2="12"
                            stroke="var(--t-border)"
                            strokeWidth="1"
                            vectorEffect="non-scaling-stroke"
                          />

                          {/* Range Connector Stem (Expected -> Actual) */}
                          <line
                            x1={(stemStart / 100) * 240}
                            y1="12"
                            x2={(stemEnd / 100) * 240}
                            y2="12"
                            stroke={toneColor}
                            strokeWidth={isRowHovered ? '4' : '3'}
                            strokeLinecap="round"
                            opacity={item.isBottleneck ? 0.92 : 0.75}
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>

                        {/* Crisp Non-Stretched Circular Nodes Overlay */}
                        <div className="absolute inset-0 pointer-events-none">
                          {/* Expected Baseline Ring */}
                          <span
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-t-surface border-[1.75px] border-t-muted transition-transform duration-150"
                            style={{ left: `${expectedPct}%` }}
                          />

                          {/* Actual Dwell Solid Node */}
                          <span
                            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition-transform duration-150 ${
                              isRowHovered ? 'w-3 h-3 scale-110' : 'w-2.5 h-2.5'
                            }`}
                            style={{
                              left: `${dwellPct}%`,
                              backgroundColor: toneColor,
                              boxShadow: isRowHovered
                                ? `0 0 0 3px color-mix(in srgb, ${toneColor} 20%, transparent)`
                                : 'none',
                            }}
                          />
                        </div>
                      </div>

                      {/* Right Tabular Figures */}
                      <div className="w-[124px] sm:w-[144px] shrink-0 flex items-center justify-end gap-2 font-mono text-[11px] tabular-nums whitespace-nowrap">
                        <span className="text-t-text font-semibold">
                          {item.dwellHours}h
                        </span>
                        <span className="text-t-muted/80">/ {item.expectedHours}h</span>
                        <span
                          className={`font-semibold min-w-[48px] text-right ${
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
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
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
              isDone
                ? 'bg-t-ok/80'
                : isCurrent
                ? activeFill
                : 'bg-t-elevated'
            }`}
          />
        );
      })}
    </div>
  );
}

interface VirtualizedKanbanColumnProps {
  stage: KanbanStage;
  title: string;
  items: WorkflowSummaryItem[];
  selectedWorkflowId: string;
  selectedIdSet: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleColumnSelect: (ids: string[]) => void;
  onSelectWorkflow: (id: string) => void;
  onOpenH5: (id: string) => void;
  onQuickSupervise: (id: string) => void;
}

function VirtualizedKanbanColumn({
  stage,
  title,
  items,
  selectedWorkflowId,
  selectedIdSet,
  onToggleSelect,
  onToggleColumnSelect,
  onSelectWorkflow,
  onOpenH5,
  onQuickSupervise,
}: VirtualizedKanbanColumnProps) {
  const virtual = useVirtualWindow({
    totalCount: items.length,
    itemSize: 186,
    overscan: 3,
    defaultViewportSize: 580,
    axis: 'vertical',
  });

  const visibleItems = useMemo(
    () => items.slice(virtual.startIndex, virtual.endIndex),
    [items, virtual.startIndex, virtual.endIndex]
  );

  const columnIds = useMemo(() => items.map((w) => w.id), [items]);
  const allColumnSelected =
    items.length > 0 && items.every((w) => selectedIdSet.has(w.id));

  return (
    <div className="flex flex-col min-h-[360px] bg-t-elevated/45 dark:bg-t-shell/55 border border-t-border/75 rounded-xl overflow-hidden">
      {/* Crisp Column Header */}
      <div className="px-3.5 py-2.5 border-b border-t-border/70 flex items-center justify-between gap-2 group/colhead">
        <div className="flex items-center gap-2 min-w-0">
          <StageColumnIcon stage={stage} />
          <span className="text-xs font-semibold text-t-text truncate">{title}</span>
          <span className="text-[11px] font-mono tabular-nums text-t-muted">
            {items.length}
          </span>
        </div>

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

      {items.length === 0 ? (
        <div className="flex-1 m-3 flex items-center justify-center p-6 border border-dashed border-t-border-strong/70 rounded-lg text-center text-[11px] text-t-muted">
          本页暂无该阶段实例
        </div>
      ) : (
        <div
          ref={virtual.containerRef}
          onScroll={virtual.onScroll}
          className="h-[580px] overflow-y-auto p-2.5"
        >
          <div
            className="space-y-2.5"
            style={{
              paddingTop: virtual.offsetBefore,
              paddingBottom: virtual.offsetAfter,
            }}
          >
            {visibleItems.map((wf) => {
              const isSelected = wf.id === selectedWorkflowId;
              const isChecked = selectedIdSet.has(wf.id);
              const isBlocked = wf.stage === 'blocked';

              return (
                <div
                  key={wf.id}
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
                  className={`group/card relative overflow-hidden p-3.5 rounded-xl bg-t-surface border transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer text-left space-y-2.5 ${
                    isSelected
                      ? 'border-t-accent ring-1 ring-t-accent/25 shadow-xs'
                      : isBlocked
                      ? 'border-t-danger-border/90 hover:border-t-danger'
                      : 'border-t-border hover:border-t-border-strong'
                  }`}
                >
                  {(isBlocked || isSelected) && (
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 top-0 h-[2px] ${
                        isSelected ? 'bg-t-accent' : 'bg-t-danger/85'
                      }`}
                    />
                  )}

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
                      <span className="font-mono tabular-nums truncate">
                        {wf.code}
                      </span>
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
                    <div className="px-2.5 py-1.5 rounded-lg bg-t-danger-soft/65 text-[11px] text-t-danger flex items-start gap-1.5">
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

                  {/* Row 5: Clear Bot Avatar + Non-Crowded Hover Action Mask */}
                  <div className="relative pt-1 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs text-t-text-2 min-w-0">
                      <AgentBotAvatar agentId={wf.agentId} agentName={wf.agentName} size={30} />
                      <span className="font-medium truncate">{wf.agentName}</span>
                      <span className="text-[11px] text-t-muted truncate">
                        · {wf.category}
                      </span>
                    </div>

                    {/* Idle subtle cue */}
                    <span
                      aria-hidden="true"
                      className="text-[11px] text-t-muted group-hover/card:opacity-0 transition-opacity duration-150 shrink-0 max-md:hidden"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>

                    {/* Hover-revealed smooth action cluster with surface scrim so text never collides */}
                    <div
                      className="md:absolute md:right-0 md:top-1/2 md:-translate-y-1/2 md:pl-5 md:bg-gradient-to-l md:from-t-surface md:via-t-surface md:to-transparent flex items-center gap-1 shrink-0 md:opacity-0 md:group-hover/card:opacity-100 md:group-focus-within/card:opacity-100 transition-opacity duration-150"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectWorkflow(wf.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-t-accent bg-t-accent-soft/80 hover:bg-t-accent-soft rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>对话</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenH5(wf.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#07C160] bg-[#ECFDF5] dark:bg-[#10B981]/15 hover:brightness-95 rounded-md transition-all whitespace-nowrap cursor-pointer"
                      >
                        <Smartphone className="w-3 h-3" />
                        <span>微信群</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickSupervise(wf.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-t-text-2 bg-t-elevated hover:bg-t-border rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ArrowRight className="w-3 h-3" />
                        <span>督办</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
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
    setSelectedIds(
      queryResult.items
        .filter((w) => w.stage === 'blocked' || w.slaState === 'overdue')
        .map((w) => w.id)
    );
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
    <div className="flex flex-col min-h-full bg-t-shell/80 dark:bg-t-input">
      {/* Module 1: Unified Executive KPI + Precision SVG Dumbbell Chart */}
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

      {/* Module 2 Toolbar: Clean Segmented Tabs + Unified Controls */}
      <div className="px-6 py-2.5 border-b border-t-border bg-t-surface/95 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 bg-t-elevated rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => onUpdateQuery({ stage: 'all', page: 1 })}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
          <div className="flex items-center gap-1 pr-1">
            <button
              type="button"
              onClick={selectAllOnPage}
              className={`h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedIds.length === queryResult.items.length && queryResult.items.length > 0
                  ? 'bg-t-accent-soft text-t-accent border border-t-accent/30 font-semibold'
                  : 'text-t-text-2 bg-t-elevated hover:bg-t-border'
              }`}
            >
              {selectedIds.length === queryResult.items.length && queryResult.items.length > 0 ? (
                <CheckSquare className="w-3.5 h-3.5 text-t-accent" />
              ) : (
                <Square className="w-3.5 h-3.5 text-t-muted" />
              )}
              <span>全选本页</span>
              {queryResult.items.length > 0 && (
                <span className="font-mono tabular-nums text-[11px] opacity-80">
                  ({queryResult.items.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={selectBlockedOnPage}
              className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium text-t-danger hover:bg-t-danger-soft rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>勾选阻塞</span>
            </button>
          </div>

          <div className="relative w-48 sm:w-52">
            <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索编号、名称..."
              className="w-full h-8 pl-8 pr-2.5 text-xs bg-t-subtle border border-t-border rounded-lg text-t-text placeholder:text-t-muted/80 focus:outline-none focus:border-t-accent"
            />
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-t-elevated rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => startTransition(() => setDisplayMode('kanban'))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

      {/* Batch Action Bar */}
      {(selectedIds.length > 0 || batchFeedback) && (
        <div className="bg-t-cta text-white px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-t-border">
          <div className="flex items-center gap-3 text-xs">
            {selectedIds.length > 0 ? (
              <>
                <span className="font-semibold font-mono tabular-nums">
                  已选 {selectedIds.length} 项
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-white/70 hover:text-white underline cursor-pointer whitespace-nowrap"
                >
                  清除
                </button>
              </>
            ) : (
              <span className="text-[#34D399] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{batchFeedback}</span>
              </span>
            )}
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={batchRunning !== null}
                onClick={() => handleTriggerBatch('batch_supervise')}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-white/10 hover:bg-white/20 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {batchRunning === 'batch_supervise' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MessageSquareShare className="w-3.5 h-3.5" />
                )}
                <span>批量群督办</span>
              </button>
              <button
                type="button"
                disabled={batchRunning !== null}
                onClick={() => handleTriggerBatch('batch_remind_approvers')}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-[#D97706] hover:bg-[#B45309] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-t-cta hover:bg-t-cta-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {batchRunning === 'batch_complete_pending' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>批量推进待执行</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Content: Refined Kanban Columns OR High-Density Table */}
      <div className="flex-1">
        {loadingQuery ? (
          <div className="p-12 flex items-center justify-center gap-2 text-xs text-t-muted">
            <Loader2 className="w-4 h-4 animate-spin text-t-accent" />
            <span>正在加载队列数据...</span>
          </div>
        ) : displayMode === 'table' ? (
          <div
            key="table"
            ref={tableVirtual.containerRef}
            onScroll={tableVirtual.onScroll}
            className="animate-panel-enter bg-t-surface border-b border-t-border max-h-[580px] overflow-y-auto overflow-x-auto"
          >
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
                    <td colSpan={7} className="py-12 text-center text-t-muted">
                      暂无符合条件的流程实例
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
                      const isBlocked = wf.stage === 'blocked';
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
                            isBlocked
                              ? 'bg-t-danger-soft/55 hover:bg-t-danger-soft/80'
                              : wf.id === selectedWorkflowId
                              ? 'bg-t-accent-soft'
                              : 'hover:bg-t-subtle'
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
                            <span className="text-t-muted">
                              {' '}
                              / {wf.avgExpectedStageHours}h
                            </span>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div
                              className={`font-medium ${
                                wf.stage === 'blocked'
                                  ? 'text-t-danger'
                                  : wf.stage === 'pending_action'
                                  ? 'text-t-accent'
                                  : wf.stage === 'awaiting_approval'
                                  ? 'text-t-warn'
                                  : 'text-t-ok'
                              }`}
                            >
                              {wf.stage === 'blocked'
                                ? '异常阻塞'
                                : wf.stage === 'pending_action'
                                ? '待我执行'
                                : wf.stage === 'awaiting_approval'
                                ? '待下游审批'
                                : '已归档'}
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
        ) : (
          <div
            className={`px-6 py-4 grid gap-3.5 ${
              visibleColumns.length === 1
                ? 'grid-cols-1 max-w-2xl'
                : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
            }`}
          >
            {visibleColumns.map((col) => (
              <VirtualizedKanbanColumn
                key={col.id}
                stage={col.id}
                title={col.title}
                items={itemsByStage[col.id]}
                selectedWorkflowId={selectedWorkflowId}
                selectedIdSet={selectedIdSet}
                onToggleSelect={toggleSelect}
                onToggleColumnSelect={toggleColumnSelect}
                onSelectWorkflow={onSelectWorkflow}
                onOpenH5={onOpenH5}
                onQuickSupervise={onQuickSupervise}
              />
            ))}
          </div>
        )}
      </div>

      {/* Slim Pagination Footer */}
      <div className="px-6 py-2.5 border-t border-t-border bg-t-surface flex flex-wrap items-center justify-between gap-3 text-xs text-t-muted">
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
    </div>
  );
}
