import { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Search,
  X,
} from 'lucide-react';
import type { StepStatus, WorkflowItem, WorkflowStep } from '../types/workflow';
import { useActivePalette, useIsDark } from '../hooks/useTheme';
import { OverlayScrollArea } from './OverlayScrollArea';

interface WorkflowGanttPanelProps {
  workflow: WorkflowItem;
  steps: WorkflowStep[];
  lineColor: string;
  branchColors: string[];
  isOpen: boolean;
  onToggleOpen: () => void;
  activeStepId?: string | null;
  onSelectStep: (step: WorkflowStep) => void;
  mode?: 'panel' | 'full';
}

export interface WorkflowDurationSummary {
  totalPlannedHours: number;
  totalActualHours: number;
  overrunCount: number;
}

export function computeWorkflowDurationSummary(
  workflow: WorkflowItem,
  steps: WorkflowStep[]
): WorkflowDurationSummary {
  let totalPlannedHours = 0;
  let totalActualHours = 0;
  let overrunCount = 0;
  let i = 0;

  while (i < steps.length) {
    const s = steps[i];
    if (s.routeKind === 'parallel_branch' && s.branchGroupId) {
      const groupId = s.branchGroupId;
      const groupSteps: WorkflowStep[] = [s];
      let j = i + 1;
      while (
        j < steps.length &&
        steps[j].routeKind === 'parallel_branch' &&
        steps[j].branchGroupId === groupId
      ) {
        groupSteps.push(steps[j]);
        j++;
      }

      let maxPlanned = 0;
      let maxActual = 0;
      for (const br of groupSteps) {
        const exp = parseStepExpectedHours(br, workflow.avgExpectedStageHours || 12);
        const act =
          br.status === 'completed'
            ? typeof br.dwellHours === 'number' && br.dwellHours > 0
              ? br.dwellHours
              : exp
            : isWorkingStatus(br.status)
            ? typeof br.dwellHours === 'number' && br.dwellHours > 0
              ? br.dwellHours
              : workflow.currentStageDwellHours > 0
              ? workflow.currentStageDwellHours
              : Number((exp * 0.5).toFixed(1))
            : 0;
        if (act > exp) overrunCount += 1;
        maxPlanned = Math.max(maxPlanned, exp);
        maxActual = Math.max(maxActual, act);
      }
      totalPlannedHours += maxPlanned;
      totalActualHours += maxActual;
      i = j;
    } else {
      const exp = parseStepExpectedHours(s, workflow.avgExpectedStageHours || 12);
      const act =
        s.status === 'completed'
          ? typeof s.dwellHours === 'number' && s.dwellHours > 0
            ? s.dwellHours
            : exp
          : isWorkingStatus(s.status)
          ? typeof s.dwellHours === 'number' && s.dwellHours > 0
            ? s.dwellHours
            : workflow.currentStageDwellHours > 0
            ? workflow.currentStageDwellHours
            : Number((exp * 0.5).toFixed(1))
          : 0;
      if (act > exp) overrunCount += 1;
      totalPlannedHours += exp;
      totalActualHours += act;
      i++;
    }
  }

  return {
    totalPlannedHours: Number(totalPlannedHours.toFixed(1)),
    totalActualHours: Number(totalActualHours.toFixed(1)),
    overrunCount,
  };
}

interface GanttRowItem {
  step: WorkflowStep;
  startHours: number;
  prevEndHours: number;
  expectedHours: number;
  actualHours: number;
  displaySpanHours: number;
  plannedEndHours: number;
  actualEndHours: number;
  progressPct: number;
  isOverrun: boolean;
  startLabel: string;
  barColor: string;
  isParallel: boolean;
  branchSlot: number;
}

function parseStepExpectedHours(step: WorkflowStep, fallback = 12): number {
  if (typeof step.expectedHours === 'number' && step.expectedHours > 0) {
    return step.expectedHours;
  }
  const label = step.durationLabel || '';
  const dayMatch = label.match(/(\d+(?:\.\d+)?)\s*天/);
  if (dayMatch) return Number(dayMatch[1]) * 24;
  const hourMatch = label.match(/(?:均值|预计|约)?\s*(\d+(?:\.\d+)?)\s*(?:h|小时)/i);
  if (hourMatch) return Number(hourMatch[1]);
  if (label.includes('自动')) return 0.5;
  return fallback;
}

function parseAnchorTimestampMs(steps: WorkflowStep[]): number | null {
  let cumulativeBeforeAnchor = 0;
  for (const s of steps) {
    if (s.completedAt) {
      const m = s.completedAt.match(/^(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
      if (m) {
        const month = Number(m[1]) - 1;
        const day = Number(m[2]);
        const hour = Number(m[3]);
        const min = Number(m[4]);
        const completedMs = new Date(2026, month, day, hour, min).getTime();
        const selfHours =
          typeof s.dwellHours === 'number' && s.dwellHours > 0
            ? s.dwellHours
            : parseStepExpectedHours(s, 6);
        return completedMs - (cumulativeBeforeAnchor + selfHours) * 3600 * 1000;
      }
    }
    const est =
      typeof s.dwellHours === 'number' && s.dwellHours > 0
        ? s.dwellHours
        : parseStepExpectedHours(s, 6);
    cumulativeBeforeAnchor += est;
  }
  return null;
}

function formatClockFromOffset(anchorMs: number | null, offsetHours: number): string {
  if (anchorMs !== null) {
    const dt = new Date(anchorMs + offsetHours * 3600 * 1000);
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const hh = String(dt.getHours()).padStart(2, '0');
    const min = String(dt.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${min}`;
  }
  if (offsetHours < 24) return `T+${Number(offsetHours.toFixed(1))}h`;
  return `D${Math.floor(offsetHours / 24) + 1} ${Math.round(offsetHours % 24)}h`;
}

function formatCompactDuration(hours: number, unit: 'h' | 'd'): string {
  if (hours <= 0) return '0h';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (unit === 'd') return `${Number((hours / 24).toFixed(1))}d`;
  return `${Number(hours.toFixed(1))}h`;
}

function isWorkingStatus(status: StepStatus): boolean {
  return (
    status === 'active' ||
    status === 'blocked' ||
    status === 'stalled' ||
    status === 'paused' ||
    status === 'rolled_back' ||
    status === 'awaiting_approval'
  );
}

function getTraceBarColor(
  step: WorkflowStep,
  lineColor: string,
  branchColor: string | undefined,
  isDark: boolean,
  paletteTokens: { accent: string; danger: string; warn: string; ok: string; muted: string }
): string {
  if (step.status === 'blocked') return paletteTokens.danger;
  if (step.status === 'stalled' || step.status === 'awaiting_approval') {
    return paletteTokens.warn;
  }
  if (step.status === 'paused') return paletteTokens.muted;
  if (step.status === 'pending') return isDark ? '#475569' : '#94A3B8';
  if (branchColor) return branchColor;
  if (step.nodeType === 'AI') return paletteTokens.accent;
  if (step.nodeType === 'AI_HUMAN') return isDark ? '#38BDF8' : '#0284C7';
  if (step.status === 'completed') return lineColor;
  return paletteTokens.accent;
}

function getNiceAxisMax(rawMax: number): number {
  const safe = Math.max(12, rawMax);
  const stepCandidates = [4, 6, 8, 12, 24, 36, 48, 72, 96];
  const step =
    stepCandidates.find((c) => safe / c <= 4) ??
    Math.ceil(safe / 4 / 24) * 24;
  return Math.max(step * 4, Math.ceil(safe / step) * step);
}

export function WorkflowGanttPanel({
  workflow,
  steps,
  lineColor,
  branchColors,
  isOpen,
  onToggleOpen,
  activeStepId,
  onSelectStep,
  mode = 'panel',
}: WorkflowGanttPanelProps) {
  const isDark = useIsDark();
  const activePalette = useActivePalette();
  const paletteTokens = isDark ? activePalette.tokens.dark : activePalette.tokens.light;
  const [unit, setUnit] = useState<'h' | 'd'>('h');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'attention'>('all');
  const [treeExpanded, setTreeExpanded] = useState(true);
  const [hoveredRow, setHoveredRow] = useState<GanttRowItem | null>(null);

  useEffect(() => {
    setHoveredRow(null);
    setSearchQuery('');
    setStatusFilter('all');
    setTreeExpanded(true);
  }, [workflow.id]);

  const schedule = useMemo(() => {
    const anchorMs = parseAnchorTimestampMs(steps);
    const rows: GanttRowItem[] = [];
    let cursorHours = 0;
    let prevEndHours = 0;
    let nowHours = 0;
    let totalPlannedHours = 0;
    let totalActualHours = 0;
    let parallelLaneCount = 0;
    let overrunCount = 0;

    let i = 0;
    while (i < steps.length) {
      const s = steps[i];
      if (s.routeKind === 'parallel_branch' && s.branchGroupId) {
        const groupId = s.branchGroupId;
        const groupSteps: WorkflowStep[] = [s];
        let j = i + 1;
        while (
          j < steps.length &&
          steps[j].routeKind === 'parallel_branch' &&
          steps[j].branchGroupId === groupId
        ) {
          groupSteps.push(steps[j]);
          j++;
        }

        const groupStart = cursorHours;
        let maxGroupSpan = 0;
        let maxPlannedSpan = 0;
        let maxActualSpan = 0;
        parallelLaneCount = Math.max(parallelLaneCount, groupSteps.length);

        groupSteps.forEach((br, bIdx) => {
          const expected = parseStepExpectedHours(br, workflow.avgExpectedStageHours || 12);
          const actual =
            br.status === 'completed'
              ? typeof br.dwellHours === 'number' && br.dwellHours > 0
                ? br.dwellHours
                : expected
              : isWorkingStatus(br.status)
              ? typeof br.dwellHours === 'number' && br.dwellHours > 0
                ? br.dwellHours
                : workflow.currentStageDwellHours > 0
                ? workflow.currentStageDwellHours
                : Number((expected * 0.5).toFixed(1))
              : 0;

          const isOverrun = actual > expected;
          if (isOverrun) overrunCount += 1;

          const progressPct =
            br.status === 'completed'
              ? 100
              : br.status === 'pending'
              ? 0
              : expected > 0
              ? Math.min(100, Math.round((actual / expected) * 100))
              : 50;

          const spanForNext =
            br.status === 'completed'
              ? Math.max(0.5, actual)
              : Math.max(expected, actual, 0.5);

          maxGroupSpan = Math.max(maxGroupSpan, spanForNext);
          maxPlannedSpan = Math.max(maxPlannedSpan, expected);
          maxActualSpan = Math.max(maxActualSpan, actual);

          if (br.status === 'completed' || isWorkingStatus(br.status)) {
            nowHours = Math.max(nowHours, groupStart + actual);
          }

          const bColor = branchColors[bIdx % branchColors.length];
          rows.push({
            step: br,
            startHours: groupStart,
            prevEndHours,
            expectedHours: expected,
            actualHours: actual,
            displaySpanHours: actual > 0 ? actual : expected,
            plannedEndHours: groupStart + expected,
            actualEndHours: groupStart + actual,
            progressPct,
            isOverrun,
            startLabel: formatClockFromOffset(anchorMs, groupStart),
            barColor: getTraceBarColor(br, lineColor, bColor, isDark, paletteTokens),
            isParallel: true,
            branchSlot: bIdx,
          });
        });

        totalPlannedHours += maxPlannedSpan;
        totalActualHours += maxActualSpan;
        prevEndHours = groupStart + (maxActualSpan > 0 ? maxActualSpan : maxGroupSpan);
        cursorHours = groupStart + maxGroupSpan;
        i = j;
      } else {
        const expected = parseStepExpectedHours(s, workflow.avgExpectedStageHours || 12);
        const actual =
          s.status === 'completed'
            ? typeof s.dwellHours === 'number' && s.dwellHours > 0
              ? s.dwellHours
              : expected
            : isWorkingStatus(s.status)
            ? typeof s.dwellHours === 'number' && s.dwellHours > 0
              ? s.dwellHours
              : workflow.currentStageDwellHours > 0
              ? workflow.currentStageDwellHours
              : Number((expected * 0.5).toFixed(1))
            : 0;

        const isOverrun = actual > expected;
        if (isOverrun) overrunCount += 1;

        const progressPct =
          s.status === 'completed'
            ? 100
            : s.status === 'pending'
            ? 0
            : expected > 0
            ? Math.min(100, Math.round((actual / expected) * 100))
            : 50;

        if (s.status === 'completed' || isWorkingStatus(s.status)) {
          nowHours = Math.max(nowHours, cursorHours + actual);
        }

        rows.push({
          step: s,
          startHours: cursorHours,
          prevEndHours,
          expectedHours: expected,
          actualHours: actual,
          displaySpanHours: actual > 0 ? actual : expected,
          plannedEndHours: cursorHours + expected,
          actualEndHours: cursorHours + actual,
          progressPct,
          isOverrun,
          startLabel: formatClockFromOffset(anchorMs, cursorHours),
          barColor: getTraceBarColor(s, lineColor, undefined, isDark, paletteTokens),
          isParallel: false,
          branchSlot: 0,
        });

        totalPlannedHours += expected;
        totalActualHours += actual;

        const spanForNext =
          s.status === 'completed'
            ? Math.max(0.5, actual)
            : Math.max(expected, actual, 0.5);
        prevEndHours = cursorHours + (actual > 0 ? actual : spanForNext);
        cursorHours += spanForNext;
        i++;
      }
    }

    const rawMax = Math.max(
      12,
      ...rows.map((r) => Math.max(r.plannedEndHours, r.actualEndHours))
    );
    const axisMax = getNiceAxisMax(rawMax * 1.06);

    const tickCount = 4;
    const ticks = Array.from({ length: tickCount + 1 }, (_, idx) => {
      const val = (axisMax / tickCount) * idx;
      return {
        pct: (idx / tickCount) * 100,
        label:
          unit === 'd'
            ? `${Number((val / 24).toFixed(1))}d`
            : `${Math.round(val)}h`,
      };
    });

    const elapsedCandidates = rows.filter(
      (r) => r.step.status === 'completed' || isWorkingStatus(r.step.status)
    );
    const slowestRow =
      elapsedCandidates.length > 0
        ? elapsedCandidates.reduce((best, curr) =>
            curr.actualHours > best.actualHours ? curr : best
          )
        : rows.length > 0
        ? rows.reduce((best, curr) =>
            curr.expectedHours > best.expectedHours ? curr : best
          )
        : null;

    return {
      rows,
      axisMax,
      nowHours,
      ticks,
      slowestRow,
      parallelLaneCount,
      overrunCount,
      totalSpanHours: cursorHours,
      totalPlannedHours: Number(totalPlannedHours.toFixed(1)),
      totalActualHours: Number(totalActualHours.toFixed(1)),
    };
  }, [
    steps,
    workflow.avgExpectedStageHours,
    workflow.currentStageDwellHours,
    lineColor,
    branchColors,
    unit,
    isDark,
    paletteTokens,
  ]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedule.rows.filter((row) => {
      if (statusFilter === 'attention') {
        const isAttention =
          row.isOverrun ||
          row.step.status === 'blocked' ||
          row.step.status === 'stalled' ||
          row.step.status === 'awaiting_approval' ||
          row.step.status === 'active' ||
          row.step.status === 'rolled_back';
        if (!isAttention) return false;
      }
      if (!q) return true;
      const hay = `${row.step.index} ${row.step.title} ${row.step.assigneeName} ${row.step.assigneeRole}`.toLowerCase();
      return hay.includes(q);
    });
  }, [schedule.rows, searchQuery, statusFilter]);

  const nowPct = Math.min(100, Math.max(0, (schedule.nowHours / schedule.axisMax) * 100));
  const completedSteps = steps.filter((s) => s.status === 'completed').length;
  const progressPercent =
    steps.length > 0 ? Math.round((completedSteps / steps.length) * 100) : 0;

  const isFullMode = mode === 'full';
  const effectiveOpen = isFullMode || isOpen;

  return (
    <section
      aria-label="流程工期甘特图"
      className={
        isFullMode
          ? '@container/gantt flex flex-col flex-1 min-h-0 bg-t-surface overflow-hidden'
          : '@container/gantt border-t border-t-border bg-t-surface shrink-0'
      }
    >
      {/* Container-Aware KPI Header Strip (Full Mode) or Compact Toggle Header (Panel Mode) */}
      {isFullMode ? (
        <div className="shrink-0 bg-t-surface border-b border-t-border">
          <div className="grid grid-cols-2 @[430px]/gantt:grid-cols-3 @[720px]/gantt:grid-cols-5 bg-t-border gap-px">
            <div className="bg-t-surface px-3.5 py-2 min-w-0 transition-colors duration-200 hover:bg-t-subtle/60">
              <div className="text-[11px] text-t-muted truncate">累计 / 预计工期</div>
              <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums min-w-0">
                <span className="text-[16px] font-bold text-t-text leading-tight shrink-0">
                  {formatCompactDuration(schedule.totalActualHours, unit)}
                </span>
                <span className="text-[11px] text-t-muted truncate">
                  / {formatCompactDuration(schedule.totalPlannedHours, unit)}
                </span>
              </div>
            </div>

            <div className="bg-t-surface px-3.5 py-2 min-w-0 transition-colors duration-200 hover:bg-t-subtle/60">
              <div className="text-[11px] text-t-muted truncate">过站进度</div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums min-w-0">
                <span className="text-[16px] font-bold text-t-text leading-tight shrink-0">
                  {completedSteps}/{steps.length}
                </span>
                <span className="text-[11px] font-semibold text-t-accent shrink-0">
                  {progressPercent}%
                </span>
              </div>
            </div>

            {schedule.overrunCount > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((prev) => (prev === 'attention' ? 'all' : 'attention'))
                }
                aria-pressed={statusFilter === 'attention'}
                title={
                  statusFilter === 'attention'
                    ? '点击恢复查看全部节点'
                    : '点击仅看进行与异常节点'
                }
                className={`silky-hover-card px-3.5 py-2 min-w-0 text-left cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-t-accent ${
                  statusFilter === 'attention' ? 'bg-t-danger-soft/45' : 'bg-t-surface'
                }`}
              >
                <div className="silky-hover-card-inner min-w-0">
                  <div className="text-[11px] text-t-muted truncate">超期预警</div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums min-w-0">
                    <span className="text-[16px] font-bold leading-tight shrink-0 text-t-danger">
                      {schedule.overrunCount}
                    </span>
                    <span className="text-[11px] text-t-muted truncate">
                      {statusFilter === 'attention' ? '站超期 · 已筛选' : '站超期'}
                    </span>
                  </div>
                </div>
              </button>
            ) : (
              <div className="bg-t-surface px-3.5 py-2 min-w-0 transition-colors duration-200 hover:bg-t-subtle/60">
                <div className="text-[11px] text-t-muted truncate">超期预警</div>
                <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums min-w-0">
                  <span className="text-[16px] font-bold leading-tight shrink-0 text-t-ok">
                    {schedule.overrunCount}
                  </span>
                  <span className="text-[11px] text-t-muted truncate">全线受控</span>
                </div>
              </div>
            )}

            <div className="bg-t-surface px-3.5 py-2 min-w-0 transition-colors duration-200 hover:bg-t-subtle/60">
              <div className="text-[11px] text-t-muted truncate">并发路数</div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums min-w-0">
                <span className="text-[16px] font-bold text-t-text leading-tight shrink-0">
                  {schedule.parallelLaneCount > 0 ? schedule.parallelLaneCount : 1}
                </span>
                <span className="text-[11px] text-t-muted truncate">
                  {schedule.parallelLaneCount > 0 ? '路并发' : '串行'}
                </span>
              </div>
            </div>

            <div className="bg-t-surface min-w-0 col-span-2 @[430px]/gantt:col-span-2 @[720px]/gantt:col-span-1 flex">
              {schedule.slowestRow ? (
                <button
                  type="button"
                  onClick={() => onSelectStep(schedule.slowestRow!.step)}
                  title={`定位到第 ${schedule.slowestRow.step.index} 站：${schedule.slowestRow.step.title}`}
                  className="silky-hover-card flex-1 px-3.5 py-2 text-left group cursor-pointer min-w-0 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-t-accent"
                >
                  <div className="silky-hover-card-inner min-w-0">
                    <div className="text-[11px] text-t-muted truncate">最慢节点</div>
                    <div className="mt-0.5 flex items-baseline gap-1.5 w-full min-w-0">
                      <span className="text-[15px] font-bold font-mono tabular-nums text-t-warn group-hover:underline shrink-0">
                        {formatCompactDuration(schedule.slowestRow.displaySpanHours, unit)}
                      </span>
                      <span className="text-[11px] text-t-text-2 truncate group-hover:text-t-accent transition-colors min-w-0">
                        {String(schedule.slowestRow.step.index).padStart(2, '0')}{' '}
                        {schedule.slowestRow.step.title}
                      </span>
                    </div>
                  </div>
                </button>
              ) : (
                <div className="px-3.5 py-2 min-w-0">
                  <div className="text-[11px] text-t-muted truncate">最慢节点</div>
                  <div className="mt-0.5 text-[15px] font-mono text-t-muted">—</div>
                </div>
              )}
            </div>
          </div>

          {/* Filter, Search & Time Scale Controls */}
          <div className="px-4 py-2 bg-t-subtle/60 border-t border-t-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="relative w-full max-w-[210px]">
                <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="搜索甘特站点"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索站点或负责人..."
                  className="w-full pl-8 pr-7 py-1 text-[11px] bg-t-surface text-t-text border border-t-border rounded-lg placeholder:text-t-muted/80 focus:outline-none focus:border-t-accent transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => setSearchQuery('')}
                    className="icon-anim-btn icon-anim-close absolute right-2 top-1/2 -translate-y-1/2 text-t-muted hover:text-t-text cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="inline-flex items-center p-0.5 bg-t-elevated border border-t-border rounded-lg text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer transition-all duration-200 active:scale-[0.97] whitespace-nowrap ${
                    statusFilter === 'all'
                      ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                      : 'text-t-muted hover:text-t-text hover:bg-t-surface/50 font-normal'
                  }`}
                >
                  全部 {schedule.rows.length}
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('attention')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer transition-all duration-200 active:scale-[0.97] whitespace-nowrap ${
                    statusFilter === 'attention'
                      ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                      : 'text-t-muted hover:text-t-text hover:bg-t-surface/50 font-normal'
                  }`}
                >
                  进行·异常
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex items-center p-0.5 bg-t-elevated border border-t-border rounded-lg text-[11px]">
                <button
                  type="button"
                  onClick={() => setUnit('h')}
                  className={`px-2 py-0.5 rounded-md font-mono cursor-pointer transition-all duration-200 active:scale-[0.97] ${
                    unit === 'h'
                      ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                      : 'text-t-muted font-normal hover:text-t-text hover:bg-t-surface/50'
                  }`}
                >
                  小时
                </button>
                <button
                  type="button"
                  onClick={() => setUnit('d')}
                  className={`px-2 py-0.5 rounded-md font-mono cursor-pointer transition-all duration-200 active:scale-[0.97] ${
                    unit === 'd'
                      ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                      : 'text-t-muted font-normal hover:text-t-text hover:bg-t-surface/50'
                  }`}
                >
                  天
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="px-4 h-10 bg-t-subtle border-b border-t-border flex items-center justify-between gap-2 select-none shrink-0">
          <button
            type="button"
            onClick={onToggleOpen}
            className="silky-hover-card -ml-1.5 px-1.5 py-1 rounded-lg flex items-center gap-2 min-w-0 text-left cursor-pointer group"
          >
            <CalendarRange className="w-3.5 h-3.5 text-t-accent shrink-0 transition-transform duration-200 group-hover:scale-110" />
            <span className="silky-hover-card-inner flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-t-text group-hover:text-t-accent transition-colors whitespace-nowrap">
                工期甘特图
              </span>
              <span className="text-[11px] font-mono tabular-nums text-t-muted truncate">
                {completedSteps}/{steps.length} 站 · 累计{' '}
                {formatCompactDuration(schedule.totalActualHours, unit)} / 预计工期{' '}
                {formatCompactDuration(schedule.totalPlannedHours, unit)}
              </span>
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {effectiveOpen && (
              <div className="inline-flex items-center p-0.5 bg-t-elevated rounded text-[11px]">
                <button
                  type="button"
                  onClick={() => setUnit('h')}
                  className={`px-1.5 py-0.5 rounded font-mono cursor-pointer transition-all duration-200 active:scale-[0.97] ${
                    unit === 'h'
                      ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                      : 'text-t-muted font-normal hover:text-t-text hover:bg-t-surface/50'
                  }`}
                >
                  小时
                </button>
                <button
                  type="button"
                  onClick={() => setUnit('d')}
                  className={`px-1.5 py-0.5 rounded font-mono cursor-pointer transition-all duration-200 active:scale-[0.97] ${
                    unit === 'd'
                      ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                      : 'text-t-muted font-normal hover:text-t-text hover:bg-t-surface/50'
                  }`}
                >
                  天
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleOpen}
              aria-expanded={isOpen}
              className={`silky-hover-card icon-anim-btn ${
                isOpen ? 'icon-anim-chevron-down' : 'icon-anim-chevron-up'
              } inline-flex items-center gap-1 px-2 py-1 text-[11px] font-normal text-t-text-2 hover:text-t-text rounded-md cursor-pointer whitespace-nowrap`}
            >
              <span>{isOpen ? '收起' : '展开'}</span>
              {isOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Trace Waterfall Matrix — fits cleanly at full width without blank overflow */}
      {effectiveOpen && (
        <div
          className={
            isFullMode
              ? 'flex flex-col flex-1 min-h-0 animate-panel-enter'
              : 'border-t border-t-border animate-panel-enter'
          }
        >
          <OverlayScrollArea
            autoHeight={!isFullMode}
            className={isFullMode ? 'flex-1 min-h-0' : ''}
            viewportClassName={
              isFullMode
                ? 'overflow-x-hidden bg-t-surface'
                : 'max-h-[248px] overflow-x-hidden bg-t-surface'
            }
          >
            <div className="w-full">
              {/* Sticky Column & Time Axis Header */}
              <div className="sticky top-0 z-20 flex items-center h-8 bg-t-surface/95 backdrop-blur-xs border-b border-t-border text-[11px] text-t-muted">
                <div className="w-[172px] @[540px]/gantt:w-[208px] @[760px]/gantt:w-[244px] shrink-0 px-3 h-full border-r border-t-border flex items-center justify-between gap-2 font-medium">
                  <span className="truncate">步骤节点</span>
                  <span className="text-[10px] font-mono text-t-muted/80 shrink-0">
                    {filteredRows.length} 项
                  </span>
                </div>
                <div className="flex-1 min-w-0 h-full px-3">
                  <div className="relative w-full h-full">
                    {schedule.ticks.map((tick, idx) => {
                      const collidesWithNow =
                        schedule.nowHours > 0 && Math.abs(tick.pct - nowPct) < 11;
                      if (collidesWithNow && idx > 0 && idx < schedule.ticks.length - 1) {
                        return null;
                      }
                      return (
                        <span
                          key={idx}
                          style={{ left: `${tick.pct}%` }}
                          className={`absolute top-2 font-mono tabular-nums text-[11px] leading-none ${
                            idx === schedule.ticks.length - 1
                              ? '-translate-x-full'
                              : idx > 0
                              ? '-translate-x-1/2'
                              : ''
                          }`}
                        >
                          {tick.label}
                        </span>
                      );
                    })}
                    {schedule.nowHours > 0 && (
                      <span
                        style={{
                          left: `${Math.min(92, Math.max(8, nowPct))}%`,
                        }}
                        className="absolute top-1.5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-t-accent-soft text-t-accent text-[10px] font-semibold leading-none whitespace-nowrap"
                      >
                        当前
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Master Rollup Summary Row (Trace Parent Span) */}
              {schedule.rows.length > 0 && (
                <div className="flex items-center h-10 bg-t-subtle/40 hover:bg-t-subtle/80 transition-colors duration-200 border-b border-t-border text-xs">
                  <div className="w-[172px] @[540px]/gantt:w-[208px] @[760px]/gantt:w-[244px] shrink-0 px-2.5 h-full border-r border-t-border flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setTreeExpanded((v) => !v)}
                      aria-expanded={treeExpanded}
                      aria-label={treeExpanded ? '折叠子步骤' : '展开子步骤'}
                      className={`icon-anim-btn ${
                        treeExpanded ? 'icon-anim-chevron-up' : 'icon-anim-arrow-right'
                      } p-0.5 rounded text-t-muted hover:text-t-text hover:bg-t-elevated active:scale-90 transition-all duration-150 cursor-pointer shrink-0`}
                    >
                      {treeExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <span className="font-semibold text-t-text truncate">
                      {workflow.code} · {workflow.category}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 h-full px-3 flex items-center">
                    <div className="relative w-full h-4 flex items-center">
                      {schedule.ticks.slice(1, -1).map((tick, idx) => (
                        <span
                          key={idx}
                          aria-hidden="true"
                          style={{ left: `${tick.pct}%` }}
                          className="absolute -inset-y-3 w-px bg-t-border/65 pointer-events-none"
                        />
                      ))}

                      {(() => {
                        const rawSpanPct = Math.min(
                          100,
                          Math.max(10, (schedule.totalSpanHours / schedule.axisMax) * 100)
                        );
                        // Leave clean space for readout on right, or flip readout inside/left if span > 68%
                        const labelInsideRight = rawSpanPct > 68;
                        return (
                          <>
                            <div
                              style={{ width: `${rawSpanPct}%` }}
                              className="relative h-3.5 rounded-full bg-t-elevated/95 border border-t-border-strong/75 overflow-hidden transition-colors duration-200 hover:border-t-border-strong"
                            >
                              {schedule.rows.map((r) => {
                                const segLeft =
                                  (r.startHours / Math.max(0.5, schedule.totalSpanHours)) * 100;
                                const segSpan = Math.max(
                                  1.2,
                                  (r.displaySpanHours / Math.max(0.5, schedule.totalSpanHours)) *
                                    100
                                );
                                const isDoneOrActive =
                                  r.step.status === 'completed' || isWorkingStatus(r.step.status);
                                const isHoveredSeg = hoveredRow?.step.id === r.step.id;
                                const hasAnyHover = hoveredRow !== null;
                                const baseOpacity = isDoneOrActive ? 0.92 : 0.34;
                                return (
                                  <button
                                    key={r.step.id}
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={`定位到第 ${r.step.index} 站 ${r.step.title}`}
                                    onMouseEnter={() => setHoveredRow(r)}
                                    onMouseLeave={() =>
                                      setHoveredRow((curr) =>
                                        curr?.step.id === r.step.id ? null : curr
                                      )
                                    }
                                    onClick={() => onSelectStep(r.step)}
                                    style={{
                                      left: `${Math.min(98.5, segLeft)}%`,
                                      width: `${Math.min(100 - segLeft, segSpan)}%`,
                                      backgroundColor: r.barColor,
                                      opacity: isHoveredSeg
                                        ? 1
                                        : hasAnyHover
                                        ? isDoneOrActive
                                          ? 0.32
                                          : 0.16
                                        : baseOpacity,
                                      transform: isHoveredSeg ? 'scaleY(1.25)' : 'scaleY(1)',
                                      filter: isHoveredSeg ? 'brightness(1.08)' : undefined,
                                    }}
                                    className="gantt-rollup-seg absolute inset-y-0 rounded-full cursor-pointer focus:outline-none"
                                  />
                                );
                              })}
                            </div>
                            {!labelInsideRight && (
                              <span
                                style={{ left: `${rawSpanPct}%`, marginLeft: 8 }}
                                className="absolute text-[11px] font-mono tabular-nums text-t-text-2 whitespace-nowrap pointer-events-none"
                              >
                                {formatCompactDuration(schedule.totalActualHours, unit)} /{' '}
                                {formatCompactDuration(schedule.totalPlannedHours, unit)}
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}

              {/* Child Waterfall Rows */}
              {treeExpanded && (
                <div className="divide-y divide-t-border/60 relative">
                  {filteredRows.map((row) => {
                    const leftPct = (row.startHours / schedule.axisMax) * 100;
                    const prevEndPct = (row.prevEndHours / schedule.axisMax) * 100;
                    const plannedPct = Math.max(0.8, (row.expectedHours / schedule.axisMax) * 100);
                    const actualPct =
                      row.actualHours > 0
                        ? Math.max(0.8, (row.actualHours / schedule.axisMax) * 100)
                        : 0;
                    const overrunPct =
                      row.isOverrun
                        ? ((row.actualHours - row.expectedHours) / schedule.axisMax) * 100
                        : 0;

                    const isActiveRow = activeStepId === row.step.id;
                    const isBlocked = row.step.status === 'blocked';
                    const isWaiting =
                      row.step.status === 'awaiting_approval' || row.step.status === 'stalled';
                    const isSlowest = schedule.slowestRow?.step.id === row.step.id;
                    const isElapsed =
                      row.step.status === 'completed' || isWorkingStatus(row.step.status);

                    const barSpanRightPct = Math.max(
                      leftPct + plannedPct,
                      leftPct + actualPct
                    );
                    const placeLabelLeft = barSpanRightPct > 64 && leftPct > 24;

                    const durationText =
                      row.actualHours > 0
                        ? row.isOverrun
                          ? `${formatCompactDuration(row.actualHours, unit)}/${formatCompactDuration(
                              row.expectedHours,
                              unit
                            )}`
                          : formatCompactDuration(row.actualHours, unit)
                        : formatCompactDuration(row.expectedHours, unit);

                    const isRowHovered = hoveredRow?.step.id === row.step.id;

                    return (
                      <div
                        key={row.step.id}
                        onClick={() => onSelectStep(row.step)}
                        onMouseEnter={() => setHoveredRow(row)}
                        onMouseLeave={() =>
                          setHoveredRow((curr) => (curr?.step.id === row.step.id ? null : curr))
                        }
                        data-active={isActiveRow ? 'true' : undefined}
                        data-hovered={isRowHovered ? 'true' : undefined}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectStep(row.step);
                          }
                        }}
                        className={`gantt-trace-row group flex items-center ${
                          isFullMode ? 'h-9' : 'h-7'
                        } text-xs cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-t-accent ${
                          isActiveRow ? 'bg-t-accent-soft/85' : ''
                        }`}
                      >
                        {/* Left Tree Column (clean stem + semantic dot, zero cluttered icon boxes) */}
                        <div className="w-[172px] @[540px]/gantt:w-[208px] @[760px]/gantt:w-[244px] shrink-0 pl-3.5 pr-2.5 h-full border-r border-t-border flex items-center justify-between gap-1.5 min-w-0">
                          <div className="gantt-trace-row-inner flex items-center gap-2 pl-2.5 border-l border-t-border/80 min-w-0 h-full">
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 transition-transform duration-200 ${
                                isRowHovered ? 'scale-125' : 'group-hover:scale-125'
                              }`}
                              style={{
                                backgroundColor: row.barColor,
                                boxShadow:
                                  isRowHovered || isActiveRow
                                    ? `0 0 0 3px color-mix(in srgb, ${row.barColor} 22%, transparent)`
                                    : undefined,
                              }}
                            />
                            <span
                              className={`font-mono text-[11px] tabular-nums shrink-0 transition-colors duration-200 ${
                                isBlocked
                                  ? 'text-t-danger font-semibold'
                                  : isActiveRow
                                  ? 'text-t-accent font-semibold'
                                  : 'text-t-muted group-hover:text-t-text-2'
                              }`}
                            >
                              {String(row.step.index).padStart(2, '0')}
                            </span>
                            <span
                              className={`text-[12px] truncate transition-colors duration-200 ${
                                isBlocked
                                  ? 'text-t-danger font-semibold'
                                  : isActiveRow
                                  ? 'text-t-accent font-semibold'
                                  : 'text-t-text font-normal'
                              }`}
                              title={`${String(row.step.index).padStart(2, '0')} ${row.step.title}`}
                            >
                              {row.step.title}
                            </span>
                          </div>
                          {row.isParallel && (
                            <span className="px-1 py-0.5 rounded bg-t-elevated text-[9.5px] font-mono font-semibold text-t-muted shrink-0 transition-colors duration-200 group-hover:text-t-text">
                              {String.fromCharCode(65 + row.branchSlot)}
                            </span>
                          )}
                        </div>

                        {/* Right Trace Timeline Cell */}
                        <div className="flex-1 min-w-0 h-full px-3 flex items-center">
                          <div className="relative w-full h-4 flex items-center">
                            {/* Vertical Time Gridlines */}
                            {schedule.ticks.slice(1, -1).map((tick, idx) => (
                              <span
                                key={idx}
                                aria-hidden="true"
                                style={{ left: `${tick.pct}%` }}
                                className="absolute -inset-y-2.5 w-px bg-t-border/65 pointer-events-none"
                              />
                            ))}

                            {/* Vertical Current-Progress Hairline */}
                            {schedule.nowHours > 0 && (
                              <span
                                aria-hidden="true"
                                style={{ left: `${nowPct}%` }}
                                className="absolute -inset-y-2.5 w-px border-l border-dashed border-t-accent/55 pointer-events-none z-10"
                              />
                            )}

                            {/* Handoff Dotted Bridge (工序交接) */}
                            {row.startHours > 0 && (
                              <>
                                <span
                                  aria-hidden="true"
                                  style={{
                                    left: '0%',
                                    width: `${leftPct}%`,
                                  }}
                                  className="absolute border-t border-dotted border-t-border-strong/35 opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none"
                                />
                                {prevEndPct < leftPct && (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      left: `${prevEndPct}%`,
                                      width: `${Math.max(0.6, leftPct - prevEndPct)}%`,
                                    }}
                                    className="absolute border-t-[1.5px] border-dotted border-t-border-strong group-hover:border-t-accent/55 transition-colors duration-200 pointer-events-none"
                                  />
                                )}
                              </>
                            )}

                            {/* Planned Window Track (for pending or partially elapsed steps) */}
                            {(!isElapsed || row.actualHours < row.expectedHours) && (
                              <div
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${plannedPct}%`,
                                  minWidth: 7,
                                }}
                                className="gantt-trace-bar absolute h-3.5 rounded-[5px] bg-t-elevated/85 border border-t-border-strong/70 group-hover:border-t-border-strong overflow-hidden"
                              />
                            )}

                            {/* Actual Execution Waterfall Pill */}
                            {isElapsed && actualPct > 0 && (
                              <div
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${Math.min(plannedPct, actualPct)}%`,
                                  minWidth: 7,
                                  backgroundColor: isWaiting ? undefined : row.barColor,
                                  backgroundImage: isWaiting
                                    ? `repeating-linear-gradient(-45deg, color-mix(in srgb, ${paletteTokens.warn} 24%, var(--t-surface)), color-mix(in srgb, ${paletteTokens.warn} 24%, var(--t-surface)) 4px, color-mix(in srgb, ${paletteTokens.warn} 55%, var(--t-surface)) 4px, color-mix(in srgb, ${paletteTokens.warn} 55%, var(--t-surface)) 8px)`
                                    : undefined,
                                  borderColor: isWaiting ? paletteTokens.warn : undefined,
                                  boxShadow: isRowHovered
                                    ? `0 2px 8px -2px color-mix(in srgb, ${row.barColor} 45%, transparent), 0 0 0 2px color-mix(in srgb, ${row.barColor} 22%, transparent)`
                                    : isActiveRow
                                    ? `0 0 0 2px color-mix(in srgb, ${row.barColor} 25%, transparent)`
                                    : undefined,
                                }}
                                className={`gantt-trace-bar absolute h-3.5 rounded-[5px] ${
                                  isWaiting ? 'border' : ''
                                }`}
                              />
                            )}

                            {/* Overrun Extension Segment */}
                            {overrunPct > 0 && (
                              <div
                                style={{
                                  left: `${leftPct + plannedPct}%`,
                                  width: `${overrunPct}%`,
                                  minWidth: 5,
                                  backgroundColor: isBlocked
                                    ? paletteTokens.danger
                                    : paletteTokens.warn,
                                  boxShadow: isRowHovered
                                    ? `0 2px 8px -2px color-mix(in srgb, ${
                                        isBlocked ? paletteTokens.danger : paletteTokens.warn
                                      } 45%, transparent)`
                                    : undefined,
                                }}
                                className="gantt-trace-bar absolute h-3.5 rounded-r-[5px] opacity-90 group-hover:opacity-100"
                              />
                            )}

                            {/* Inline Duration + Slowest / Overrun Badge (always keeps clean gap from bar) */}
                            <div
                              style={
                                placeLabelLeft
                                  ? {
                                      right: `${Math.max(1, 100 - leftPct)}%`,
                                      marginRight: 8,
                                    }
                                  : {
                                      left: `${Math.min(92, barSpanRightPct)}%`,
                                      marginLeft: 10,
                                    }
                              }
                              className={`absolute inline-flex items-center gap-1.5 whitespace-nowrap pointer-events-none transition-transform duration-200 ${
                                placeLabelLeft
                                  ? 'group-hover:-translate-x-0.5'
                                  : 'group-hover:translate-x-0.5'
                              }`}
                            >
                              <span
                                className={`text-[11px] font-mono tabular-nums transition-colors duration-200 ${
                                  isBlocked || row.isOverrun
                                    ? 'text-t-danger font-semibold'
                                    : isElapsed
                                    ? 'text-t-text-2 group-hover:text-t-text font-medium'
                                    : 'text-t-muted group-hover:text-t-text-2'
                                }`}
                              >
                                {durationText}
                              </span>

                              {row.isOverrun ? (
                                <span className="px-1.5 py-0.5 rounded-full bg-t-danger-soft text-t-danger text-[10px] font-semibold leading-none">
                                  超期
                                </span>
                              ) : isSlowest && isElapsed ? (
                                <span className="px-1.5 py-0.5 rounded-full bg-t-warn-soft text-t-warn text-[10px] font-semibold leading-none">
                                  最慢
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {filteredRows.length === 0 && (
                    <div className="py-8 text-center text-xs text-t-muted">
                      {schedule.rows.length === 0
                        ? '当前视图暂无可排期站点'
                        : '未找到匹配的站点节点'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </OverlayScrollArea>

          {/* Trace-Style Legend & Hover Telemetry Footer */}
          <div className="px-4 py-2 border-t border-t-border bg-t-surface flex flex-wrap items-center justify-between gap-2.5 text-[11px] text-t-muted min-h-[36px] shrink-0">
            {hoveredRow ? (
              <div className="flex items-center gap-2 min-w-0 truncate">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: hoveredRow.barColor }}
                />
                <span className="font-semibold text-t-text truncate">
                  {String(hoveredRow.step.index).padStart(2, '0')} {hoveredRow.step.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate text-t-text-2 shrink-0">
                  {hoveredRow.step.assigneeName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-t-muted shrink-0">
                  始于 {hoveredRow.startLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums shrink-0">
                  预计 {formatCompactDuration(hoveredRow.expectedHours, unit)}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono tabular-nums font-semibold shrink-0 ${
                    hoveredRow.isOverrun ? 'text-t-danger' : 'text-t-ok'
                  }`}
                >
                  实际 {formatCompactDuration(hoveredRow.actualHours, unit)} ({hoveredRow.progressPct}%)
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-t-muted truncate">
                {isFullMode ? '悬停追踪节点工期，点击跳至轨道并展开详情' : '悬停预览详情，点击行定位站点'}
              </span>
            )}

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-2 rounded-full inline-block"
                  style={{ backgroundColor: paletteTokens.accent }}
                />
                <span>AI 自动</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-2 rounded-full inline-block"
                  style={{ backgroundColor: isDark ? '#38BDF8' : '#0284C7' }}
                />
                <span>AI+人</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-2 rounded-full border inline-block"
                  style={{
                    borderColor: paletteTokens.warn,
                    backgroundImage: `repeating-linear-gradient(-45deg, color-mix(in srgb, ${paletteTokens.warn} 24%, var(--t-surface)), color-mix(in srgb, ${paletteTokens.warn} 24%, var(--t-surface)) 2px, color-mix(in srgb, ${paletteTokens.warn} 60%, var(--t-surface)) 2px, color-mix(in srgb, ${paletteTokens.warn} 60%, var(--t-surface)) 4px)`,
                  }}
                />
                <span>等待中</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-[1.5px] border-dotted border-t-border-strong inline-block" />
                <span>交接</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-full bg-t-danger inline-block" />
                <span>阻塞</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-full bg-t-elevated border border-t-border-strong inline-block" />
                <span>预计工期</span>
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
