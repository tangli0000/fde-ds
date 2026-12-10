import { useEffect, useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronUp } from 'lucide-react';
import type { StepStatus, WorkflowItem, WorkflowStep } from '../types/workflow';
import { useActivePalette, useIsDark } from '../hooks/useTheme';

interface WorkflowGanttPanelProps {
  workflow: WorkflowItem;
  steps: WorkflowStep[];
  lineColor: string;
  branchColors: string[];
  isOpen: boolean;
  onToggleOpen: () => void;
  activeStepId?: string | null;
  onSelectStep: (step: WorkflowStep) => void;
}

interface GanttRowItem {
  step: WorkflowStep;
  startHours: number;
  expectedHours: number;
  actualHours: number;
  plannedEndHours: number;
  actualEndHours: number;
  progressPct: number;
  isOverrun: boolean;
  startLabel: string;
  barColor: string;
  isParallel: boolean;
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

function getStatusBarColor(
  status: StepStatus,
  lineColor: string,
  branchColor?: string,
  isDark = false,
  accentColor?: string
): string {
  const accent = accentColor ?? (isDark ? '#60A5FA' : '#2563EB');
  if (status === 'completed') return branchColor || lineColor;
  if (status === 'blocked') return isDark ? '#F87171' : '#DC2626';
  if (status === 'stalled' || status === 'awaiting_approval') {
    return isDark ? '#FBBF24' : '#D97706';
  }
  if (status === 'paused') return '#64748B';
  if (status === 'rolled_back') return accent;
  if (status === 'active') return accent;
  return isDark ? '#33415C' : '#CBD5E1';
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
}: WorkflowGanttPanelProps) {
  const isDark = useIsDark();
  const activePalette = useActivePalette();
  const paletteTokens = isDark ? activePalette.tokens.dark : activePalette.tokens.light;
  const [unit, setUnit] = useState<'h' | 'd'>('h');
  const [hoveredRow, setHoveredRow] = useState<GanttRowItem | null>(null);

  useEffect(() => {
    setHoveredRow(null);
  }, [workflow.id]);

  const schedule = useMemo(() => {
    const anchorMs = parseAnchorTimestampMs(steps);
    const rows: GanttRowItem[] = [];
    let cursorHours = 0;
    let nowHours = 0;
    let totalPlannedHours = 0;
    let totalActualHours = 0;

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

          if (br.status === 'completed' || isWorkingStatus(br.status)) {
            nowHours = Math.max(nowHours, groupStart + actual);
          }

          const bColor = branchColors[bIdx % branchColors.length];
          rows.push({
            step: br,
            startHours: groupStart,
            expectedHours: expected,
            actualHours: actual,
            plannedEndHours: groupStart + expected,
            actualEndHours: groupStart + actual,
            progressPct,
            isOverrun: actual > expected,
            startLabel: formatClockFromOffset(anchorMs, groupStart),
            barColor: getStatusBarColor(br.status, lineColor, bColor, isDark, paletteTokens.accent),
            isParallel: true,
          });
        });

        totalPlannedHours += maxPlannedSpan;
        totalActualHours += groupSteps.reduce((maxA, br) => {
          const a =
            br.status === 'completed' || isWorkingStatus(br.status)
              ? typeof br.dwellHours === 'number' && br.dwellHours > 0
                ? br.dwellHours
                : parseStepExpectedHours(br, 12)
              : 0;
          return Math.max(maxA, a);
        }, 0);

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
          expectedHours: expected,
          actualHours: actual,
          plannedEndHours: cursorHours + expected,
          actualEndHours: cursorHours + actual,
          progressPct,
          isOverrun: actual > expected,
          startLabel: formatClockFromOffset(anchorMs, cursorHours),
          barColor: getStatusBarColor(s.status, lineColor, undefined, isDark, paletteTokens.accent),
          isParallel: false,
        });

        totalPlannedHours += expected;
        totalActualHours += actual;

        const spanForNext =
          s.status === 'completed'
            ? Math.max(0.5, actual)
            : Math.max(expected, actual, 0.5);
        cursorHours += spanForNext;
        i++;
      }
    }

    const maxTimelineHours = Math.max(
      12,
      ...rows.map((r) => Math.max(r.plannedEndHours, r.actualEndHours))
    );
    const axisMax = Math.ceil(maxTimelineHours * 1.06);

    const tickCount = 5;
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

    return {
      rows,
      axisMax,
      nowHours,
      ticks,
      totalPlannedHours: Number(totalPlannedHours.toFixed(1)),
      totalActualHours: Number(totalActualHours.toFixed(1)),
    };
  }, [steps, workflow.avgExpectedStageHours, workflow.currentStageDwellHours, lineColor, branchColors, unit, isDark, paletteTokens.accent]);

  const nowPct = Math.min(100, Math.max(0, (schedule.nowHours / schedule.axisMax) * 100));
  const completedSteps = steps.filter((s) => s.status === 'completed').length;

  return (
    <section
      aria-label="流程工期甘特图"
      className="border-t border-t-border bg-t-surface shrink-0"
    >
      {/* Collapsible Header Bar */}
      <div className="px-4 h-9 bg-t-subtle flex items-center justify-between gap-2 select-none">
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
        >
          <CalendarRange className="w-3.5 h-3.5 text-t-accent shrink-0" />
          <span className="text-xs font-semibold text-t-text group-hover:text-t-accent transition-colors whitespace-nowrap">
            工期甘特图
          </span>
          <span className="text-[11px] font-mono tabular-nums text-t-muted truncate">
            {completedSteps}/{steps.length} 站 · 累计 {formatCompactDuration(schedule.totalActualHours, unit)} / 预计 {formatCompactDuration(schedule.totalPlannedHours, unit)}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {isOpen && (
            <div className="inline-flex items-center p-0.5 bg-t-elevated rounded text-[11px]">
              <button
                type="button"
                onClick={() => setUnit('h')}
                className={`px-1.5 py-0.5 rounded font-mono cursor-pointer transition-colors ${
                  unit === 'h'
                    ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                    : 'text-t-muted font-normal hover:text-t-text'
                }`}
              >
                小时
              </button>
              <button
                type="button"
                onClick={() => setUnit('d')}
                className={`px-1.5 py-0.5 rounded font-mono cursor-pointer transition-colors ${
                  unit === 'd'
                    ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                    : 'text-t-muted font-normal hover:text-t-text'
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
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-normal text-t-text-2 hover:text-t-text hover:bg-t-elevated rounded transition-colors cursor-pointer whitespace-nowrap"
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

      {/* Expandable Gantt Timeline Matrix */}
      {isOpen && (
        <div className="border-t border-t-border animate-panel-enter">
          <div className="max-h-[232px] overflow-y-auto overflow-x-auto bg-t-surface">
            <div className="min-w-[460px]">
              {/* Sticky Time Axis Header */}
              <div className="sticky top-0 z-20 flex items-center bg-t-subtle border-b border-t-border text-[11px] text-t-muted">
                <div className="w-[152px] shrink-0 px-3 py-1.5 font-medium border-r border-t-border flex items-center justify-between">
                  <span>站点</span>
                  <span>开始</span>
                </div>
                <div className="flex-1 relative h-6 px-2">
                  {schedule.ticks.map((tick, idx) => (
                    <span
                      key={idx}
                      style={{ left: `${tick.pct}%` }}
                      className={`absolute top-1.5 font-mono tabular-nums ${
                        idx === schedule.ticks.length - 1
                          ? '-translate-x-full'
                          : idx > 0
                          ? '-translate-x-1/2'
                          : ''
                      }`}
                    >
                      {tick.label}
                    </span>
                  ))}
                  {schedule.nowHours > 0 && (
                    <span
                      style={{ left: `${nowPct}%` }}
                      className="absolute top-1 -translate-x-1/2 px-1 bg-t-accent-soft text-t-accent font-semibold rounded-xs"
                    >
                      当前
                    </span>
                  )}
                </div>
              </div>

              {/* Gantt Rows */}
              <div className="divide-y divide-t-border/70 relative">
                {schedule.rows.map((row) => {
                  const leftPct = (row.startHours / schedule.axisMax) * 100;
                  const plannedPct = Math.max(0.8, (row.expectedHours / schedule.axisMax) * 100);
                  const actualWithinPct =
                    row.actualHours > 0
                      ? Math.min(plannedPct, (row.actualHours / schedule.axisMax) * 100)
                      : 0;
                  const overrunPct =
                    row.isOverrun
                      ? ((row.actualHours - row.expectedHours) / schedule.axisMax) * 100
                      : 0;
                  const isActiveRow = activeStepId === row.step.id;

                  return (
                    <div
                      key={row.step.id}
                      onClick={() => onSelectStep(row.step)}
                      onMouseEnter={() => setHoveredRow(row)}
                      onMouseLeave={() =>
                        setHoveredRow((curr) => (curr?.step.id === row.step.id ? null : curr))
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectStep(row.step);
                        }
                      }}
                      className={`flex items-center h-7 text-[11px] transition-colors cursor-pointer ${
                        isActiveRow
                          ? 'bg-t-accent-soft'
                          : 'hover:bg-t-subtle'
                      }`}
                    >
                      {/* Station Title & Start Timestamp */}
                      <div className="w-[152px] shrink-0 px-3 h-full border-r border-t-border flex items-center justify-between gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.barColor }}
                          />
                          <span className="font-mono text-[11px] text-t-muted shrink-0">
                            {String(row.step.index).padStart(2, '0')}
                          </span>
                          <span
                            className={`truncate ${
                              isActiveRow
                                ? 'font-semibold text-t-accent'
                                : 'text-t-text'
                            }`}
                          >
                            {row.step.title}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] text-t-muted shrink-0 tabular-nums">
                          {row.startLabel.split(' ')[0]}
                        </span>
                      </div>

                      {/* Timeline Track */}
                      <div className="flex-1 relative h-full px-2 flex items-center">
                        {/* Subtle Vertical Grid Lines */}
                        {schedule.ticks.slice(1, -1).map((tick, idx) => (
                          <span
                            key={idx}
                            aria-hidden="true"
                            style={{ left: `${tick.pct}%` }}
                            className="absolute inset-y-0 w-px bg-t-border pointer-events-none"
                          />
                        ))}

                        {/* Vertical Current-Progress Hairline */}
                        {schedule.nowHours > 0 && (
                          <span
                            aria-hidden="true"
                            style={{ left: `${nowPct}%` }}
                            className="absolute inset-y-0 w-px border-l border-dashed border-t-accent/60 pointer-events-none z-10"
                          />
                        )}

                        <div className="relative w-full h-3.5 flex items-center">
                          {/* Planned Window Bar */}
                          <div
                            style={{
                              left: `${leftPct}%`,
                              width: `${plannedPct}%`,
                              minWidth: 6,
                            }}
                            className="absolute h-3 rounded-xs bg-t-elevated border border-t-border-strong overflow-hidden"
                          >
                            {/* Actual Progress Fill within Planned Window */}
                            {actualWithinPct > 0 && (
                              <div
                                style={{
                                  width: `${Math.min(100, (actualWithinPct / plannedPct) * 100)}%`,
                                  backgroundColor: row.barColor,
                                }}
                                className="h-full transition-all duration-300"
                              />
                            )}
                          </div>

                          {/* Overrun Extension Bar (when actual > planned) */}
                          {overrunPct > 0 && (
                            <div
                              style={{
                                left: `${leftPct + plannedPct}%`,
                                width: `${overrunPct}%`,
                                minWidth: 4,
                                backgroundColor:
                                  row.step.status === 'blocked'
                                    ? paletteTokens.danger
                                    : paletteTokens.warn,
                              }}
                              className="absolute h-3 rounded-r-xs opacity-90"
                            />
                          )}

                          {/* Inline Progress Readout beside bar (flip to left side near right edge) */}
                          {(() => {
                            const barRightPct = leftPct + Math.max(plannedPct, actualWithinPct + overrunPct);
                            const placeLeft = barRightPct > 78 && leftPct > 18;
                            const labelText =
                              row.actualHours > 0
                                ? `${formatCompactDuration(row.actualHours, unit)}/${formatCompactDuration(row.expectedHours, unit)}`
                                : formatCompactDuration(row.expectedHours, unit);
                            return (
                              <span
                                style={
                                  placeLeft
                                    ? { right: `${Math.max(2, 100 - leftPct + 1.2)}%` }
                                    : { left: `${Math.min(88, barRightPct + 1.2)}%` }
                                }
                                className="absolute text-[11px] font-mono tabular-nums text-t-muted whitespace-nowrap pointer-events-none"
                              >
                                {labelText}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {schedule.rows.length === 0 && (
                  <div className="py-5 text-center text-[11px] text-t-muted">
                    当前视图暂无可排期站点
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Slim Contextual Footer: Legend or Hovered Row Detail */}
          <div className="px-4 py-1.5 border-t border-t-border bg-t-subtle flex items-center justify-between gap-3 text-[11px] text-t-muted min-h-[28px]">
            {hoveredRow ? (
              <div className="flex items-center gap-2 min-w-0 truncate">
                <span className="font-semibold text-t-text truncate">
                  {String(hoveredRow.step.index).padStart(2, '0')} {hoveredRow.step.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums shrink-0">
                  开始 {hoveredRow.startLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums shrink-0">
                  预计 {formatCompactDuration(hoveredRow.expectedHours, unit)}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono tabular-nums font-semibold shrink-0 ${
                    hoveredRow.isOverrun
                      ? 'text-t-danger'
                      : 'text-t-ok'
                  }`}
                >
                  实际 {formatCompactDuration(hoveredRow.actualHours, unit)} ({hoveredRow.progressPct}%)
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2 rounded-xs bg-t-elevated border border-t-border-strong inline-block" />
                  <span>预计工期</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-3 h-2 rounded-xs inline-block"
                    style={{ backgroundColor: lineColor }}
                  />
                  <span>实际进度</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2 rounded-xs bg-t-warn inline-block" />
                  <span>超期延长</span>
                </span>
              </div>
            )}
            <span className="font-mono tabular-nums text-t-muted shrink-0 hidden sm:inline">
              点击行定位站点
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
