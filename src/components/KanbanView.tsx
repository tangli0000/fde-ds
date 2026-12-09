import { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BellRing,
  Bot,
  CheckCircle2,
  CheckSquare,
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
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  KanbanStage,
  WorkbenchOverviewPayload,
  WorkflowQueryResponse,
  WorkflowSummaryItem,
} from '../types/workflow';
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

interface CircularProgressRingProps {
  percent: number;
  stage: KanbanStage;
  size?: number;
}

function CircularProgressRing({ percent, stage, size = 40 }: CircularProgressRingProps) {
  const strokeWidth = size <= 34 ? 3.5 : 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    stage === 'blocked'
      ? '#F24822'
      : stage === 'completed' || clamped === 100
      ? '#14AE5C'
      : stage === 'awaiting_approval'
      ? '#FFA629'
      : '#0D99FF';

  const textColor =
    stage === 'blocked'
      ? 'text-[#F24822]'
      : stage === 'completed' || clamped === 100
      ? 'text-[#0E7A40]'
      : stage === 'awaiting_approval'
      ? 'text-[#B56900]'
      : 'text-[#007BE5]';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`流程完成进度 ${clamped}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#EBEBEB"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 200ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <span
        className={`absolute text-[10px] font-mono font-bold tabular-nums ${textColor}`}
      >
        {clamped}%
      </span>
    </div>
  );
}

interface ChartDatum {
  id: string;
  keyLabel: string;
  title: string;
  subtitle: string;
  dwellHours: number;
  expectedHours: number;
  deltaHours: number;
  isBottleneck: boolean;
  isSevere: boolean;
  mode: 'top8' | 'agent_avg';
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}

function BottleneckTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  const deltaSign = item.deltaHours > 0 ? '+' : '';

  return (
    <div className="bg-white border border-[#E6E6E6] rounded-md shadow-sm p-3 text-xs space-y-1.5 max-w-[260px]">
      <div className="font-mono text-[11px] text-[#8C8C8C]">{item.keyLabel}</div>
      <div className="font-semibold text-[#1E1E1E] leading-snug">{item.title}</div>
      <div className="text-[11px] text-[#5C5C5C]">{item.subtitle}</div>
      <div className="pt-1.5 border-t border-[#F0F0F0] space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#6E6E6E]">
            {item.mode === 'agent_avg' ? '队列平均停留' : '当前阶段停留'}
          </span>
          <span
            className={`font-semibold ${
              item.isSevere
                ? 'text-[#F24822]'
                : item.isBottleneck
                ? 'text-[#B56900]'
                : 'text-[#007BE5]'
            }`}
          >
            {item.dwellHours} h
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#6E6E6E]">平均预计时长</span>
          <span className="font-semibold text-[#1E1E1E]">{item.expectedHours} h</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#6E6E6E]">耗时偏差</span>
          <span
            className={`font-semibold ${
              item.deltaHours > 0 ? 'text-[#F24822]' : 'text-[#0E7A40]'
            }`}
          >
            {deltaSign}
            {item.deltaHours.toFixed(1)} h
          </span>
        </div>
      </div>
    </div>
  );
}

interface VirtualizedKanbanColumnProps {
  title: string;
  items: WorkflowSummaryItem[];
  selectedWorkflowId: string;
  selectedIdSet: Set<string>;
  onToggleSelect: (id: string) => void;
  onSelectWorkflow: (id: string) => void;
  onOpenH5: (id: string) => void;
  onQuickSupervise: (id: string) => void;
}

function VirtualizedKanbanColumn({
  title,
  items,
  selectedWorkflowId,
  selectedIdSet,
  onToggleSelect,
  onSelectWorkflow,
  onOpenH5,
  onQuickSupervise,
}: VirtualizedKanbanColumnProps) {
  const virtual = useVirtualWindow({
    totalCount: items.length,
    itemSize: 202,
    overscan: 3,
    defaultViewportSize: 560,
    axis: 'vertical',
  });

  const visibleItems = useMemo(
    () => items.slice(virtual.startIndex, virtual.endIndex),
    [items, virtual.startIndex, virtual.endIndex]
  );

  return (
    <div className="p-4 flex flex-col gap-3 min-h-[340px]">
      <div className="px-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#1E1E1E]">{title}</span>
        <span className="text-[11px] font-mono tabular-nums text-[#8C8C8C]">
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6 border border-dashed border-[#DCDCDC] rounded-lg text-center text-[11px] text-[#8C8C8C]">
          本页暂无该阶段实例
        </div>
      ) : (
        <div
          ref={virtual.containerRef}
          onScroll={virtual.onScroll}
          className="h-[560px] overflow-y-auto pr-0.5"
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
                  className={`p-3.5 rounded-lg bg-white border transition-all duration-150 hover:-translate-y-0.5 hover:shadow-xs cursor-pointer text-left space-y-2.5 ${
                    isBlocked
                      ? 'blocked-card-flash'
                      : isSelected
                      ? 'border-[#0D99FF] ring-1 ring-[#0D99FF]/30'
                      : 'border-[#E6E6E6] hover:border-[#CCCCCC]'
                  }`}
                >
                  {/* Metadata + Batch Checkbox */}
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#8C8C8C]">
                    <div
                      className="flex items-center gap-1.5 min-w-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelect(wf.id);
                      }}
                    >
                      <button
                        type="button"
                        className="text-[#A3A3A3] hover:text-[#0D99FF] shrink-0 cursor-pointer"
                        aria-label={`勾选 ${wf.code}`}
                      >
                        {isChecked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[#0D99FF]" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span className="font-mono tabular-nums truncate">
                        {wf.code} · {wf.category}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                        wf.slaState === 'overdue'
                          ? 'text-[#F24822]'
                          : wf.slaState === 'warning'
                          ? 'text-[#B56900]'
                          : 'text-[#0E7A40]'
                      }`}
                    >
                      {wf.slaState === 'overdue' ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : wf.slaState === 'warning' ? (
                        <Clock className="w-3 h-3" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      <span className="font-mono">{wf.slaRemainingText}</span>
                    </span>
                  </div>

                  {/* Title + Color-Coded Circular Progress Ring */}
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-[13px] font-semibold text-[#1E1E1E] leading-snug line-clamp-2">
                      {wf.title}
                    </h3>
                    <CircularProgressRing
                      percent={wf.progressPercent}
                      stage={wf.stage}
                    />
                  </div>

                  {/* Flat Step Line (CircularProgressRing already conveys %) */}
                  <div className="pt-2 border-t border-[#F0F0F0] flex items-center justify-between text-[11px] text-[#5C5C5C]">
                    <span className="truncate">
                      {wf.currentStepIndex}. {wf.currentStepTitle}
                    </span>
                    <span className="font-mono tabular-nums shrink-0 text-[#8C8C8C]">
                      {wf.currentStageDwellHours}h
                    </span>
                  </div>

                  {/* Anomaly or Awaiting Approver Line */}
                  {wf.anomalyTitle ? (
                    <div className="text-[11px] text-[#F24822] flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{wf.anomalyTitle}</span>
                    </div>
                  ) : wf.stage === 'awaiting_approval' ? (
                    <div className="text-[11px] text-[#B56900] flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <BellRing className="w-3 h-3 shrink-0" />
                        <span className="truncate">{wf.currentStepOwner}</span>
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

                  {/* Footer */}
                  <div className="pt-2 border-t border-[#F0F0F0] flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 text-[11px] text-[#6E6E6E] truncate">
                      <Bot className="w-3 h-3 text-[#0D99FF] shrink-0" />
                      <span className="truncate">{wf.agentName}</span>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectWorkflow(wf.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#0D99FF] hover:bg-[#EBF5FF] rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>对话</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenH5(wf.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#07C160] hover:bg-[#F2FBF6] rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Smartphone className="w-3 h-3" />
                        <span>微信群</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickSupervise(wf.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#4A4A4A] hover:bg-[#F5F5F5] rounded transition-colors whitespace-nowrap cursor-pointer"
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

  const chartData = useMemo<ChartDatum[]>(() => {
    if (chartMode === 'agent_avg') {
      return overview.agents.map((a) => {
        const delta = Number((a.avgDwellHours - a.avgExpectedHours).toFixed(1));
        const isBottleneck = a.avgExpectedHours > 0 && a.avgDwellHours > a.avgExpectedHours;
        const isSevere =
          a.avgExpectedHours > 0 && a.avgDwellHours >= a.avgExpectedHours * 1.35;
        return {
          id: a.agentId,
          keyLabel: a.name,
          title: `${a.name} · ${a.processType}`,
          subtitle: `当前阻塞 ${a.blockedCount} 实例`,
          dwellHours: a.avgDwellHours,
          expectedHours: a.avgExpectedHours,
          deltaHours: delta,
          isBottleneck,
          isSevere,
          mode: 'agent_avg',
        };
      });
    }

    return overview.topBottlenecks.map((item) => {
      const delta = Number((item.dwellHours - item.expectedHours).toFixed(1));
      const isBottleneck = item.expectedHours > 0 && item.dwellHours > item.expectedHours;
      return {
        id: item.id,
        keyLabel: item.code,
        title: item.title,
        subtitle: `${item.agentName} · ${item.currentStageTitle}`,
        dwellHours: item.dwellHours,
        expectedHours: item.expectedHours,
        deltaHours: delta,
        isBottleneck,
        isSevere: item.isSevere,
        mode: 'top8',
      };
    });
  }, [chartMode, overview.agents, overview.topBottlenecks]);

  const topBottleneck = useMemo(() => {
    if (overview.topBottlenecks.length === 0) return null;
    const first = overview.topBottlenecks[0];
    const delta = Number((first.dwellHours - first.expectedHours).toFixed(1));
    return { id: first.id, code: first.code, delta };
  }, [overview.topBottlenecks]);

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
    <div className="flex flex-col min-h-full bg-white">
      {/* Slim Unified Overview Strip (Minimalist stats, hairline divided) */}
      <div className="px-6 py-3 border-b border-[#E6E6E6] flex flex-wrap items-center justify-between gap-4 bg-white">
        <div className="flex flex-wrap items-center divide-x divide-[#E6E6E6] text-xs">
          <div className="pr-5">
            <span className="text-[#8C8C8C]">全公司今日流转</span>
            <span className="ml-2 font-mono font-semibold tabular-nums text-[#1E1E1E]">
              {overview.companyDailyTotal.toLocaleString()}
            </span>
          </div>
          <div className="px-5">
            <span className="text-[#8C8C8C]">待我处理</span>
            <span className="ml-2 font-mono font-semibold tabular-nums text-[#0D99FF]">
              {overview.pendingCount}
            </span>
          </div>
          <div className="pl-5">
            <span className="text-[#8C8C8C]">异常阻塞</span>
            <span className="ml-2 font-mono font-semibold tabular-nums text-[#F24822]">
              {overview.blockedCount}
            </span>
          </div>
        </div>

        {topBottleneck && (
          <button
            type="button"
            onClick={() => onSelectWorkflow(topBottleneck.id)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#F24822] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span className="font-mono tabular-nums">
              {topBottleneck.code} +{topBottleneck.delta}h
            </span>
          </button>
        )}
      </div>

      {/* Seamless Bottleneck Analysis Chart Section (Recharts) */}
      <section className="px-6 py-4 border-b border-[#E6E6E6] bg-white space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#0D99FF] shrink-0" />
            <h2 className="text-[13px] font-semibold text-[#1E1E1E]">
              {chartMode === 'top8' ? '瓶颈停留分析' : 'Agent 队列停留均值'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <div className="flex items-center gap-3 text-[#6E6E6E]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#0D99FF] inline-block" />
                <span>正常</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#FFA629] inline-block" />
                <span>超均值</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#F24822] inline-block" />
                <span>严重瓶颈</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#E0E0E0] inline-block" />
                <span>预计均值</span>
              </span>
            </div>

            <div className="flex items-center gap-0.5 p-0.5 bg-[#F5F5F5] border border-[#E6E6E6] rounded-md">
              <button
                type="button"
                onClick={() => setChartMode('top8')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === 'top8'
                    ? 'bg-white text-[#1E1E1E] shadow-xs'
                    : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                }`}
              >
                Top 8 实例
              </button>
              <button
                type="button"
                onClick={() => setChartMode('agent_avg')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === 'agent_avg'
                    ? 'bg-white text-[#1E1E1E] shadow-xs'
                    : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                }`}
              >
                Agent 均值
              </button>
            </div>
          </div>
        </div>

        <div className="h-[195px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 6, right: 12, left: -16, bottom: 2 }}
              barGap={5}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EEEEEE" />
              <XAxis
                dataKey="keyLabel"
                tick={{
                  fill: '#5C5C5C',
                  fontSize: 11,
                  fontFamily: 'JetBrains Mono, monospace',
                }}
                axisLine={{ stroke: '#E0E0E0' }}
                tickLine={false}
              />
              <YAxis
                unit="h"
                tick={{
                  fill: '#8C8C8C',
                  fontSize: 11,
                  fontFamily: 'JetBrains Mono, monospace',
                }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={<BottleneckTooltip />}
                cursor={{ fill: 'rgba(13, 153, 255, 0.05)' }}
              />
              <Bar
                dataKey="dwellHours"
                name="停留时长 (h)"
                radius={[3, 3, 0, 0]}
                maxBarSize={28}
                onClick={(data) => {
                  if (!data || typeof data.id !== 'string') return;
                  if (chartMode === 'agent_avg') {
                    onUpdateQuery({ agentId: data.id, page: 1 });
                  } else {
                    onSelectWorkflow(data.id);
                  }
                }}
                className="cursor-pointer"
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.id}
                    fill={
                      entry.isSevere
                        ? '#F24822'
                        : entry.isBottleneck
                        ? '#FFA629'
                        : '#0D99FF'
                    }
                  />
                ))}
              </Bar>
              <Bar
                dataKey="expectedHours"
                name="预计时长 (h)"
                fill="#E0E0E0"
                radius={[3, 3, 0, 0]}
                maxBarSize={28}
                onClick={(data) => {
                  if (!data || typeof data.id !== 'string') return;
                  if (chartMode === 'agent_avg') {
                    onUpdateQuery({ agentId: data.id, page: 1 });
                  } else {
                    onSelectWorkflow(data.id);
                  }
                }}
                className="cursor-pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Figma-Style Unified Filter & Action Property Bar */}
      <div className="px-6 py-2.5 border-b border-[#E6E6E6] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Stage Tabs (clean labels, no heavy counter spam) */}
          <div className="flex items-center gap-0.5 p-0.5 bg-[#EFEFEF] rounded-md overflow-x-auto">
            <button
              type="button"
              onClick={() => onUpdateQuery({ stage: 'all', page: 1 })}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                queryParams.stage === 'all'
                  ? 'bg-white text-[#1E1E1E] shadow-xs'
                  : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
              }`}
            >
              全部
            </button>
            {STAGE_COLUMNS.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => onUpdateQuery({ stage: col.id, page: 1 })}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  queryParams.stage === col.id
                    ? 'bg-white text-[#1E1E1E] shadow-xs'
                    : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                }`}
              >
                {col.title}
              </button>
            ))}
          </div>

          <select
            value={queryParams.agentId}
            onChange={(e) => onUpdateQuery({ agentId: e.target.value, page: 1 })}
            aria-label="按智能体筛选"
            className="px-2.5 py-1 text-xs bg-white border border-[#DCDCDC] rounded-md text-[#1E1E1E] focus:outline-none focus:border-[#0D99FF]"
          >
            <option value="all">全部智能体</option>
            {overview.agents.map((a) => (
              <option key={a.agentId} value={a.agentId}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            value={queryParams.sortBy}
            onChange={(e) =>
              onUpdateQuery({
                sortBy: e.target.value as KanbanQueryParams['sortBy'],
                page: 1,
              })
            }
            aria-label="排序方式"
            className="px-2.5 py-1 text-xs bg-white border border-[#DCDCDC] rounded-md text-[#1E1E1E] focus:outline-none focus:border-[#0D99FF]"
          >
            <option value="urgency">紧急优先</option>
            <option value="dwell">停留最久</option>
            <option value="recent">最近更新</option>
          </select>

          <button
            type="button"
            onClick={selectAllOnPage}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#3C3C3C] bg-white hover:bg-[#F5F5F5] border border-[#DCDCDC] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {selectedIds.length === queryResult.items.length && queryResult.items.length > 0 ? (
              <CheckSquare className="w-3.5 h-3.5 text-[#0D99FF]" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[#8C8C8C]" />
            )}
            <span>全选本页</span>
          </button>

          <button
            type="button"
            onClick={selectBlockedOnPage}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#F24822] bg-white hover:bg-[#FFF5F3] border border-[#FFD3CA] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>勾选阻塞</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-[#8C8C8C] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索编号、名称..."
              className="w-full pl-8 pr-2.5 py-1 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#0D99FF]"
            />
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-[#EFEFEF] rounded-md shrink-0">
            <button
              type="button"
              onClick={() => startTransition(() => setDisplayMode('kanban'))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                displayMode === 'kanban'
                  ? 'bg-white text-[#1E1E1E] shadow-xs'
                  : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>看板</span>
            </button>
            <button
              type="button"
              onClick={() => startTransition(() => setDisplayMode('table'))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                displayMode === 'table'
                  ? 'bg-white text-[#1E1E1E] shadow-xs'
                  : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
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
        <div className="bg-[#1E1E1E] text-white px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-[#333333]">
          <div className="flex items-center gap-3 text-xs">
            {selectedIds.length > 0 ? (
              <>
                <span className="font-semibold font-mono tabular-nums">
                  已选 {selectedIds.length} 项
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[#A3A3A3] hover:text-white underline cursor-pointer whitespace-nowrap"
                >
                  清除
                </button>
              </>
            ) : (
              <span className="text-[#7CE4AA] flex items-center gap-1.5">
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
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-[#333333] hover:bg-[#444444] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-[#D98200] hover:bg-[#B56900] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-[#0D99FF] hover:bg-[#007BE5] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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

      {/* Main Content: Seamless Kanban Columns OR High-Density Table */}
      <div className="flex-1 bg-[#FAFAFA]">
        {loadingQuery ? (
          <div className="p-12 flex items-center justify-center gap-2 text-xs text-[#6E6E6E]">
            <Loader2 className="w-4 h-4 animate-spin text-[#0D99FF]" />
            <span>正在加载队列数据...</span>
          </div>
        ) : displayMode === 'table' ? (
          <div
            key="table"
            ref={tableVirtual.containerRef}
            onScroll={tableVirtual.onScroll}
            className="animate-panel-enter bg-white border-b border-[#E6E6E6] max-h-[560px] overflow-y-auto overflow-x-auto"
          >
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#FAFAFA] shadow-[0_1px_0_#E6E6E6]">
                <tr className="border-b border-[#E6E6E6] bg-[#FAFAFA] text-[11px] font-semibold text-[#6E6E6E]">
                  <th className="py-2.5 px-4 w-10">
                    <button
                      type="button"
                      onClick={selectAllOnPage}
                      className="text-[#6E6E6E] hover:text-[#1E1E1E] cursor-pointer"
                      aria-label="全选本页"
                    >
                      {selectedIds.length === queryResult.items.length &&
                      queryResult.items.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-[#0D99FF]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">编号 / 实例名称</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">SuperAgent</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">整体进度</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">停留 / 预计</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">当前状态</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F0] text-xs">
                {deferredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-[#8C8C8C]">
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
                              ? 'bg-[#FFF5F3]/60 hover:bg-[#FFF5F3]'
                              : wf.id === selectedWorkflowId
                              ? 'bg-[#EBF5FF]/70'
                              : 'hover:bg-[#FAFAFA]'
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
                              className="text-[#8C8C8C] hover:text-[#0D99FF] cursor-pointer"
                              aria-label={`勾选 ${wf.code}`}
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#0D99FF]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-3 max-w-[320px]">
                            <div className="font-mono text-[11px] text-[#8C8C8C] truncate">
                              {wf.code} · {wf.currentStepIndex}. {wf.currentStepTitle}
                            </div>
                            <div className="font-medium text-[#1E1E1E] truncate">
                              {wf.title}
                            </div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-[#4A4A4A]">
                            {wf.agentName}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-2">
                              <CircularProgressRing
                                percent={wf.progressPercent}
                                stage={wf.stage}
                                size={34}
                              />
                              <span className="font-mono tabular-nums text-[11px] text-[#6E6E6E]">
                                {wf.completedSteps}/{wf.totalSteps}
                              </span>
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                delta > 0 ? 'text-[#F24822]' : 'text-[#1E1E1E]'
                              }`}
                            >
                              {wf.currentStageDwellHours}h
                            </span>
                            <span className="text-[#A3A3A3]">
                              {' '}
                              / {wf.avgExpectedStageHours}h
                            </span>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div
                              className={`font-medium ${
                                wf.stage === 'blocked'
                                  ? 'text-[#F24822]'
                                  : wf.stage === 'pending_action'
                                  ? 'text-[#007BE5]'
                                  : wf.stage === 'awaiting_approval'
                                  ? 'text-[#B56900]'
                                  : 'text-[#0E7A40]'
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
                            <div className="text-[11px] font-mono text-[#8C8C8C]">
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
                                className="px-2 py-1 text-[11px] font-medium text-[#0D99FF] hover:bg-[#EBF5FF] rounded cursor-pointer"
                              >
                                对话
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenH5(wf.id)}
                                className="px-2 py-1 text-[11px] font-medium text-[#07C160] hover:bg-[#F2FBF6] rounded cursor-pointer"
                              >
                                微信群
                              </button>
                              <button
                                type="button"
                                onClick={() => onQuickSupervise(wf.id)}
                                className="px-2 py-1 text-[11px] font-medium text-[#4A4A4A] hover:bg-[#F0F0F0] rounded cursor-pointer"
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
          /* Seamless Figma Columns separated by 1px vertical hairline dividers */
          <div
            className={`grid ${
              visibleColumns.length === 1
                ? 'grid-cols-1 max-w-2xl bg-white border-r border-[#E6E6E6]'
                : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4 xl:divide-x xl:divide-[#E6E6E6]'
            }`}
          >
            {visibleColumns.map((col) => (
              <VirtualizedKanbanColumn
                key={col.id}
                title={col.title}
                items={itemsByStage[col.id]}
                selectedWorkflowId={selectedWorkflowId}
                selectedIdSet={selectedIdSet}
                onToggleSelect={toggleSelect}
                onSelectWorkflow={onSelectWorkflow}
                onOpenH5={onOpenH5}
                onQuickSupervise={onQuickSupervise}
              />
            ))}
          </div>
        )}
      </div>

      {/* Slim Pagination Footer */}
      <div className="px-6 py-2.5 border-t border-[#E6E6E6] bg-white flex flex-wrap items-center justify-between gap-3 text-xs text-[#6E6E6E]">
        <div className="font-mono tabular-nums">
          第 <span className="font-semibold text-[#1E1E1E]">{queryResult.page}</span> /{' '}
          <span className="font-semibold text-[#1E1E1E]">{queryResult.totalPages}</span> 页 ·{' '}
          <span className="font-semibold text-[#1E1E1E]">
            {queryResult.total.toLocaleString()}
          </span>{' '}
          条结果
        </div>

        <div className="flex items-center gap-2">
          <select
            value={queryParams.pageSize}
            onChange={(e) =>
              onUpdateQuery({ pageSize: Number(e.target.value), page: 1 })
            }
            aria-label="每页显示条数"
            className="px-2 py-1 text-xs bg-[#FAFAFA] border border-[#DCDCDC] rounded-md text-[#1E1E1E] focus:outline-none focus:border-[#0D99FF]"
          >
            <option value={20}>20 条/页</option>
            <option value={60}>60 条/页</option>
            <option value={200}>200 条/页</option>
            <option value={500}>500 条/页</option>
          </select>

          <button
            type="button"
            disabled={queryResult.page <= 1}
            onClick={() => onUpdateQuery({ page: Math.max(1, queryResult.page - 1) })}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-[#DCDCDC] hover:bg-[#F5F5F5] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-[#DCDCDC] hover:bg-[#F5F5F5] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span>下一页</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
