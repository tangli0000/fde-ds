import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Cpu,
  ExternalLink,
  GitBranch,
  Hourglass,
  MessageSquare,
  Pause,
  RotateCcw,
  Sparkles,
  TrainFront,
  User,
  X,
} from 'lucide-react';
import { BorderBeam, type BorderBeamColorVariant } from 'border-beam';
import type {
  NodeType,
  StepStatus,
  WorkbenchRole,
  WorkflowEdge,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import { isApproverStation, isLitigationLine } from '../utils/roleScope';
import {
  WorkflowGanttPanel,
  computeWorkflowDurationSummary,
} from './WorkflowGanttPanel';
import { useActivePalette, useIsDark, type PaletteId, type PaletteOption } from '../hooks/useTheme';
import { AttachmentTypeIcon } from './AttachmentBits';
import { OverlayScrollArea } from './OverlayScrollArea';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

interface VerticalMetroTimelineProps {
  workflow: WorkflowItem;
  role?: WorkbenchRole;
  highlightedStepId?: string | null;
  onHighlightStep?: (stepId: string | null) => void;
  onGuideToChat?: (step: WorkflowStep, suggestedRole: WorkbenchRole) => void;
  onOpenExternalStep?: (step: WorkflowStep) => void;
  onPreReview?: (stepId: string, note: string) => Promise<void>;
}

type TimelineSegment =
  | { kind: 'single'; step: WorkflowStep }
  | { kind: 'parallel_group'; branchGroupId: string; branches: WorkflowStep[] };

interface NodeCoord {
  x: number;
  y: number;
  radius: number;
}

interface CardBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface ConnectorHoverInfo {
  id: string;
  routeTitle: string;
  expectedHours: number;
  expectedText: string;
  blockedDays: number;
  blockedHours: number;
  status: StepStatus;
  statusLabel: string;
  color: string;
  clientX: number;
  clientY: number;
}

interface AllocatedRollbackEdge {
  edge: WorkflowEdge;
  fromStep: WorkflowStep;
  toStep: WorkflowStep;
  minIndex: number;
  maxIndex: number;
  channel: number;
}

interface RoutedTrackSegment {
  id: string;
  kind: 'trunk' | 'fork' | 'merge' | 'rollback';
  fromStep: WorkflowStep;
  toStep: WorkflowStep;
  pathD: string;
  arrowPoints?: string;
  rail: RailVisualSpec;
  strokeWidth: number;
  routeTitle: string;
  timingStep: WorkflowStep;
  timingTarget: WorkflowStep;
  rollbackTargetId?: string;
}

function buildTimelineSegments(steps: WorkflowStep[]): TimelineSegment[] {
  const segments: TimelineSegment[] = [];
  let i = 0;
  while (i < steps.length) {
    const step = steps[i];
    if (step.routeKind === 'parallel_branch' && step.branchGroupId) {
      const groupId = step.branchGroupId;
      const branches: WorkflowStep[] = [step];
      let j = i + 1;
      while (
        j < steps.length &&
        steps[j].routeKind === 'parallel_branch' &&
        steps[j].branchGroupId === groupId
      ) {
        branches.push(steps[j]);
        j++;
      }
      segments.push({ kind: 'parallel_group', branchGroupId: groupId, branches });
      i = j;
    } else {
      segments.push({ kind: 'single', step });
      i++;
    }
  }
  return segments;
}

function groupParallelLanes(branches: WorkflowStep[]): Array<[number, WorkflowStep[]]> {
  const lanes = new Map<number, WorkflowStep[]>();
  for (const branch of branches) {
    const lane = branch.lane ?? 0;
    lanes.set(lane, [...(lanes.get(lane) ?? []), branch]);
  }
  return [...lanes.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * Interval-graph channel allocator so multiple parallel/nested rollback loops
 * route on distinct outer lanes without ever overlapping.
 */
function allocateRollbackChannels(
  edges: WorkflowEdge[],
  stepById: Map<string, WorkflowStep>
): { items: AllocatedRollbackEdge[]; maxChannels: number } {
  const parsed: Array<{
    edge: WorkflowEdge;
    fromStep: WorkflowStep;
    toStep: WorkflowStep;
    minIndex: number;
    maxIndex: number;
  }> = [];

  for (const edge of edges) {
    const fromStep = stepById.get(edge.fromStepId);
    const toStep = stepById.get(edge.toStepId);
    if (!fromStep || !toStep) continue;
    const minIndex = Math.min(fromStep.index, toStep.index);
    const maxIndex = Math.max(fromStep.index, toStep.index);
    parsed.push({ edge, fromStep, toStep, minIndex, maxIndex });
  }

  parsed.sort((a, b) => {
    const spanDiff = a.maxIndex - a.minIndex - (b.maxIndex - b.minIndex);
    if (spanDiff !== 0) return spanDiff;
    return a.minIndex - b.minIndex;
  });

  const channelSpans: Array<Array<{ min: number; max: number }>> = [];
  const items: AllocatedRollbackEdge[] = [];

  for (const entry of parsed) {
    let assigned = -1;
    for (let ch = 0; ch < channelSpans.length; ch++) {
      const conflicts = channelSpans[ch].some(
        (span) => !(entry.maxIndex <= span.min || entry.minIndex >= span.max)
      );
      if (!conflicts) {
        assigned = ch;
        break;
      }
    }
    if (assigned === -1) {
      assigned = channelSpans.length;
      channelSpans.push([]);
    }
    channelSpans[assigned].push({ min: entry.minIndex, max: entry.maxIndex });
    items.push({ ...entry, channel: assigned });
  }

  return { items, maxChannels: channelSpans.length };
}

function parseExpectedHours(step?: WorkflowStep, fallback = 12): number {
  if (!step) return fallback;
  if (typeof step.expectedHours === 'number' && step.expectedHours > 0) {
    return step.expectedHours;
  }
  const label = step.durationLabel || '';
  const dayMatch = label.match(/(\d+(?:\.\d+)?)\s*天/);
  if (dayMatch) {
    return Number(dayMatch[1]) * 24;
  }
  const hourMatch = label.match(/(?:均值|预计|约)?\s*(\d+(?:\.\d+)?)\s*(?:h|小时)/i);
  if (hourMatch) {
    return Number(hourMatch[1]);
  }
  if (label.includes('自动')) return 0.5;
  return fallback;
}

function formatHoursAndDays(hours: number): string {
  if (hours < 1) {
    return `${Math.round(hours * 60)} 分钟（${(hours / 24).toFixed(2)} 天）`;
  }
  const days = (hours / 24).toFixed(1);
  return `${Number(hours.toFixed(1))} 小时（${days} 天）`;
}

function buildConnectorTiming(
  primaryStep: WorkflowStep,
  targetStep: WorkflowStep | undefined,
  workflow: WorkflowItem,
  routeTitle: string,
  color: string,
  id: string,
  clientX: number,
  clientY: number
): ConnectorHoverInfo {
  const expectedHours = parseExpectedHours(
    primaryStep,
    workflow.avgExpectedStageHours || 12
  );
  const expectedText = formatHoursAndDays(expectedHours);

  const isDelayedStatus =
    primaryStep.status === 'blocked' ||
    primaryStep.status === 'stalled' ||
    primaryStep.status === 'paused' ||
    primaryStep.status === 'rolled_back';

  let blockedHours = 0;
  if (isDelayedStatus) {
    const rawDwell =
      typeof primaryStep.dwellHours === 'number' && primaryStep.dwellHours > 0
        ? primaryStep.dwellHours
        : workflow.currentStageDwellHours > 0
        ? workflow.currentStageDwellHours
        : expectedHours;
    blockedHours = rawDwell;
  } else if (
    (primaryStep.status === 'active' || primaryStep.status === 'awaiting_approval') &&
    typeof primaryStep.dwellHours === 'number' &&
    primaryStep.dwellHours > expectedHours
  ) {
    blockedHours = Number((primaryStep.dwellHours - expectedHours).toFixed(1));
  }

  const blockedDays = Number((blockedHours / 24).toFixed(2));
  const statusTarget =
    primaryStep.status === 'completed' && targetStep && isActionableStatus(targetStep.status)
      ? targetStep
      : primaryStep;

  return {
    id,
    routeTitle,
    expectedHours,
    expectedText,
    blockedDays,
    blockedHours,
    status: primaryStep.status,
    statusLabel: getStatusText(statusTarget),
    color,
    clientX,
    clientY,
  };
}

/**
 * True node-to-node smooth Bezier metro track generator with corridor awareness:
 * routes strictly through left rail gutter, horizontal inter-row gaps, and
 * vertical inter-column alleys so track curves never overlap station cards.
 */
function buildNodeToNodeBezierPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  mode: 'trunk' | 'fork' | 'merge',
  options: {
    laneRank?: number;
    gapTop?: number;
    gapBottom?: number;
    stemX?: number;
  } = {}
): string {
  const { laneRank = 0, gapTop, gapBottom, stemX } = options;
  const dx = x2 - x1;
  const dy = y2 - y1;

  if (Math.abs(dx) < 2) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  if (mode === 'fork' && typeof gapTop === 'number' && typeof gapBottom === 'number') {
    const gutterX = typeof stemX === 'number' ? stemX : x1;
    // Step 1: leave fork circle cleanly onto parallel left-gutter track (if offset)
    const yGutterTarget = Math.max(y1 + 14, gapTop + laneRank * 2);
    const ySweepStart = Math.min(yGutterTarget, gapBottom - 9);
    const ySweepEnd = Math.max(ySweepStart + 10, Math.min(gapBottom + laneRank * 1.5, y2 - 8));
    const spanY = Math.max(10, ySweepEnd - ySweepStart);

    const parts: string[] = [`M ${x1.toFixed(1)} ${y1.toFixed(1)}`];

    if (Math.abs(gutterX - x1) >= 1.5 && ySweepStart > y1 + 14) {
      const exitY = Math.min(y1 + 16, ySweepStart - 3);
      parts.push(
        `C ${x1.toFixed(1)} ${(y1 + (exitY - y1) * 0.55).toFixed(1)}, ${gutterX.toFixed(1)} ${(exitY - (exitY - y1) * 0.45).toFixed(1)}, ${gutterX.toFixed(1)} ${exitY.toFixed(1)}`
      );
      if (ySweepStart > exitY + 1) {
        parts.push(`L ${gutterX.toFixed(1)} ${ySweepStart.toFixed(1)}`);
      }
    } else if (ySweepStart > y1 + 1) {
      parts.push(`L ${gutterX.toFixed(1)} ${ySweepStart.toFixed(1)}`);
    }

    // Step 2: smooth cubic Bezier sweep strictly inside horizontal gap [ySweepStart, ySweepEnd]
    const cp1Y = ySweepStart + spanY * 0.56;
    const cp2Y = ySweepEnd - spanY * 0.56;
    parts.push(
      `C ${gutterX.toFixed(1)} ${cp1Y.toFixed(1)}, ${x2.toFixed(1)} ${cp2Y.toFixed(1)}, ${x2.toFixed(1)} ${ySweepEnd.toFixed(1)}`
    );

    // Step 3: drop straight down inter-card vertical gap into branch station node
    if (y2 > ySweepEnd + 1) {
      parts.push(`L ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    }
    return parts.join(' ');
  }

  if (mode === 'merge' && typeof gapTop === 'number' && typeof gapBottom === 'number') {
    const gutterX = typeof stemX === 'number' ? stemX : x2;
    // Step 1: drop straight down inter-card vertical alley past bottom of all parallel cards
    const ySweepStart = Math.max(y1 + 12, gapTop + laneRank * 1.5);
    const ySweepEnd = Math.max(ySweepStart + 10, Math.min(gapBottom - laneRank * 1.5, y2 - 12));
    const spanY = Math.max(10, ySweepEnd - ySweepStart);

    const parts: string[] = [`M ${x1.toFixed(1)} ${y1.toFixed(1)}`];
    if (ySweepStart > y1 + 1) {
      parts.push(`L ${x1.toFixed(1)} ${ySweepStart.toFixed(1)}`);
    }

    // Step 2: smooth cubic Bezier sweep strictly inside horizontal gap [ySweepStart, ySweepEnd]
    const cp1Y = ySweepStart + spanY * 0.56;
    const cp2Y = ySweepEnd - spanY * 0.56;
    parts.push(
      `C ${x1.toFixed(1)} ${cp1Y.toFixed(1)}, ${gutterX.toFixed(1)} ${cp2Y.toFixed(1)}, ${gutterX.toFixed(1)} ${ySweepEnd.toFixed(1)}`
    );

    // Step 3: enter merge station circle inside clear left gutter
    if (Math.abs(gutterX - x2) >= 1.5 && y2 > ySweepEnd + 5) {
      const spanJoin = y2 - ySweepEnd;
      parts.push(
        `C ${gutterX.toFixed(1)} ${(ySweepEnd + spanJoin * 0.5).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - spanJoin * 0.5).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`
      );
    } else if (y2 > ySweepEnd + 1) {
      parts.push(`L ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    }
    return parts.join(' ');
  }

  const cp1Y = y1 + dy * 0.52;
  const cp2Y = y2 - dy * 0.52;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${cp1Y.toFixed(1)}, ${x2.toFixed(1)} ${cp2Y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * Clean bus-style rounded elbow when parallel branches stack vertically in narrow split view.
 */
function buildStackedBranchForkPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  options: {
    busX?: number;
    forkCorridorY?: number;
  } = {}
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 2) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  const { busX, forkCorridorY } = options;
  if (typeof busX === 'number' && Math.abs(busX - x1) >= 4 && Math.abs(x2 - busX) >= 8) {
    const divergeStart = Math.max(y1 + 16, Math.min(forkCorridorY ?? y1 + 22, y2 - 28));
    const divergeEnd = Math.min(y2 - 14, divergeStart + 16);
    const r = Math.min(11, Math.max(5, Math.abs(x2 - busX) * 0.45), Math.max(5, (y2 - divergeEnd) * 0.45));
    const dirX = x2 >= busX ? 1 : -1;
    const midY = (divergeStart + divergeEnd) / 2;

    return [
      `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      `L ${x1.toFixed(1)} ${divergeStart.toFixed(1)}`,
      `C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${busX.toFixed(1)} ${midY.toFixed(1)}, ${busX.toFixed(1)} ${divergeEnd.toFixed(1)}`,
      `L ${busX.toFixed(1)} ${(y2 - r).toFixed(1)}`,
      `Q ${busX.toFixed(1)} ${y2.toFixed(1)}, ${(busX + dirX * r).toFixed(1)} ${y2.toFixed(1)}`,
      `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
    ].join(' ');
  }

  const r = Math.min(13, Math.max(4, Math.abs(dx) * 0.5), Math.max(4, Math.abs(dy) * 0.45));
  if (dy <= r + 4) {
    const midY = (y1 + y2) / 2;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const dirX = dx >= 0 ? 1 : -1;
  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${x1.toFixed(1)} ${(y2 - r).toFixed(1)}`,
    `Q ${x1.toFixed(1)} ${y2.toFixed(1)}, ${(x1 + dirX * r).toFixed(1)} ${y2.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(' ');
}

function buildStackedBranchMergePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  options: {
    busX?: number;
    mergeCorridorY?: number;
  } = {}
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 2) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  const { busX, mergeCorridorY } = options;
  if (typeof busX === 'number' && Math.abs(busX - x2) >= 4 && Math.abs(x1 - busX) >= 8) {
    const r = Math.min(11, Math.max(5, Math.abs(x1 - busX) * 0.45), Math.max(5, dy * 0.25));
    const dirX = busX >= x1 ? 1 : -1;
    const convergeStart = Math.max(y1 + r + 8, Math.min(mergeCorridorY ?? y2 - 24, y2 - 18));
    const convergeEnd = Math.min(y2 - 12, convergeStart + 15);
    const midY = (convergeStart + convergeEnd) / 2;

    return [
      `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      `L ${(busX - dirX * r).toFixed(1)} ${y1.toFixed(1)}`,
      `Q ${busX.toFixed(1)} ${y1.toFixed(1)}, ${busX.toFixed(1)} ${(y1 + r).toFixed(1)}`,
      `L ${busX.toFixed(1)} ${convergeStart.toFixed(1)}`,
      `C ${busX.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${convergeEnd.toFixed(1)}`,
      `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
    ].join(' ');
  }

  const r = Math.min(13, Math.max(4, Math.abs(dx) * 0.5), Math.max(4, Math.abs(dy) * 0.45));
  if (dy <= r + 4) {
    const midY = (y1 + y2) / 2;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const dirX = dx >= 0 ? 1 : -1;
  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${(x2 - dirX * r).toFixed(1)} ${y1.toFixed(1)}`,
    `Q ${x2.toFixed(1)} ${y1.toFixed(1)}, ${x2.toFixed(1)} ${(y1 + r).toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(' ');
}

/**
 * Node-to-node smooth Bezier rollback return corridor along dedicated non-overlapping left outer lane.
 */
function buildNodeToNodeRollbackPath(
  from: NodeCoord,
  to: NodeCoord,
  laneX: number
): { pathD: string; arrowPoints: string } {
  const goingUp = from.y >= to.y;
  const dir = goingUp ? -1 : 1;
  const vertSpan = Math.abs(from.y - to.y);
  const r = Math.min(18, Math.max(6, Math.abs(from.x - laneX) * 0.55), vertSpan * 0.35);
  const targetEdgeX = to.x - to.radius - 3;

  const pathD = [
    `M ${from.x.toFixed(1)} ${from.y.toFixed(1)}`,
    `L ${(laneX + r).toFixed(1)} ${from.y.toFixed(1)}`,
    `Q ${laneX.toFixed(1)} ${from.y.toFixed(1)}, ${laneX.toFixed(1)} ${(from.y + dir * r).toFixed(1)}`,
    `L ${laneX.toFixed(1)} ${(to.y - dir * r).toFixed(1)}`,
    `Q ${laneX.toFixed(1)} ${to.y.toFixed(1)}, ${(laneX + r).toFixed(1)} ${to.y.toFixed(1)}`,
    `L ${targetEdgeX.toFixed(1)} ${to.y.toFixed(1)}`,
  ].join(' ');

  const tipX = targetEdgeX;
  const tipY = to.y;
  const arrowPoints = `${(tipX - 5).toFixed(1)},${(tipY - 3.5).toFixed(1)} ${tipX.toFixed(1)},${tipY.toFixed(1)} ${(tipX - 5).toFixed(1)},${(tipY + 3.5).toFixed(1)}`;
  return { pathD, arrowPoints };
}

/**
 * Scheme 1 / Obsidian Transit line palette & identity
 */
function getMetroLineIdentity(
  workflow: WorkflowItem,
  isDark = false,
  paletteTokens?: PaletteOption['tokens']['light']
): {
  code: string;
  enCode: string;
  lineName: string;
  color: string;
  branchColor: string;
  extraBranchColors: string[];
  softBg: string;
} {
  const cat = workflow.category || '';
  const agentId = workflow.superAgent.agentId;
  const pt = paletteTokens;
  if (
    agentId === 'agent-clock' ||
    agentId === 'agent-counsel' ||
    agentId === 'agent-seal' ||
    agentId === 'agent-progress' ||
    agentId === 'agent-store' ||
    cat.includes('诉讼') ||
    cat.includes('律所') ||
    cat.includes('用印')
  ) {
    return {
      code: '1号线',
      enCode: 'Line 1',
      lineName: '诉讼追偿快线',
      color: pt ? pt.linePrimary : isDark ? '#F87171' : '#DC2626',
      branchColor: pt ? pt.lineBranch : isDark ? '#38BDF8' : '#0284C7',
      extraBranchColors: pt
        ? pt.extraBranches
        : isDark
        ? ['#60A5FA', '#38BDF8', '#A78BFA', '#F87171']
        : ['#2563EB', '#0284C7', '#0F2942', '#DC2626'],
      softBg: pt ? pt.softBg : isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
    };
  }
  if (agentId === 'agent-ledger' || cat.includes('营收') || cat.includes('台账')) {
    return {
      code: '2号线',
      enCode: 'Line 2',
      lineName: '营收台账环线',
      color: pt ? pt.accent : isDark ? '#60A5FA' : '#2563EB',
      branchColor: pt ? pt.cta : isDark ? '#38BDF8' : '#0F2942',
      extraBranchColors: pt
        ? pt.extraBranches
        : isDark
        ? ['#60A5FA', '#38BDF8', '#A78BFA', '#FBBF24']
        : ['#2563EB', '#0284C7', '#0F2942', '#D97706'],
      softBg: pt ? pt.softBg : isDark ? 'rgba(37, 99, 235, 0.16)' : '#EFF6FF',
    };
  }
  if (agentId === 'agent-expense' || cat.includes('缴费') || cat.includes('报销')) {
    return {
      code: '4号线',
      enCode: 'Line 4',
      lineName: '费用核销干线',
      color: pt ? pt.ok : isDark ? '#34D399' : '#059669',
      branchColor: pt ? pt.accent : isDark ? '#60A5FA' : '#2563EB',
      extraBranchColors: pt
        ? [pt.ok, pt.accent, pt.danger, pt.cta]
        : isDark
        ? ['#34D399', '#60A5FA', '#F87171', '#38BDF8']
        : ['#059669', '#2563EB', '#DC2626', '#0F2942'],
      softBg: pt ? pt.softBg : isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
    };
  }
  return {
    code: '6号线',
    enCode: 'Line 6',
    lineName: '采购履约专线',
    color: pt ? pt.warn : isDark ? '#FBBF24' : '#D97706',
    branchColor: pt ? pt.accent : isDark ? '#60A5FA' : '#2563EB',
    extraBranchColors: pt
      ? [pt.warn, pt.accent, pt.ok, pt.danger]
      : isDark
      ? ['#FBBF24', '#60A5FA', '#34D399', '#F87171']
      : ['#D97706', '#2563EB', '#059669', '#DC2626'],
    softBg: pt ? pt.softBg : isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
  };
}

function isBrightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.64;
}

function getNodeTypeMeta(nodeType: NodeType): {
  label: string;
  textClass: string;
} {
  if (nodeType === 'AI') {
    return {
      label: 'AI 自动',
      textClass: 'text-t-accent',
    };
  }
  if (nodeType === 'HUMAN') {
    return {
      label: '人工',
      textClass: 'text-t-muted',
    };
  }
  return {
    label: 'AI+人',
    textClass: 'text-t-accent',
  };
}

function getStatusText(step: WorkflowStep): string {
  switch (step.status) {
    case 'completed':
      return '已过站';
    case 'active':
      return step.isMyStep ? '停靠 · 待我' : '正点运行中';
    case 'blocked':
      return '红灯阻断';
    case 'stalled':
      return '区段缓行';
    case 'paused':
      return '暂缓临停';
    case 'rolled_back':
      return '折返重审';
    case 'awaiting_approval':
      return '站台待审';
    default:
      return '前方未达';
  }
}

function isActionableStatus(status: StepStatus): boolean {
  return (
    status === 'active' ||
    status === 'blocked' ||
    status === 'stalled' ||
    status === 'paused' ||
    status === 'rolled_back' ||
    status === 'awaiting_approval'
  );
}

function getEngineBannerMeta(workflow: WorkflowItem): {
  label: string;
  textClass: string;
} {
  const state = workflow.engineState || 'running';
  if (workflow.stage === 'completed' || state === 'completed') {
    return { label: '正点抵终', textClass: 'text-t-ok' };
  }
  if (workflow.stage === 'blocked' || state === 'blocked') {
    return { label: '区间红灯', textClass: 'text-t-danger' };
  }
  if (state === 'paused') {
    return { label: '暂缓临停', textClass: 'text-t-text-3' };
  }
  if (state === 'stalled') {
    return { label: '区段缓行', textClass: 'text-t-warn' };
  }
  return { label: '正点运行', textClass: 'text-t-accent' };
}

interface RailVisualSpec {
  color: string;
  casingColor: string;
  flowOverlayColor?: string;
  animated: boolean;
  dashed: boolean;
  dasharray?: string;
  flowClass?: string;
  showParticle: boolean;
  particleDur: string;
  direction: 'down' | 'up';
  isPaused: boolean;
}

function getRailStroke(
  status: StepStatus,
  lineColor: string,
  isDark = false,
  pt?: PaletteOption['tokens']['light']
): RailVisualSpec {
  const accentCol = pt?.accent ?? (isDark ? '#60A5FA' : '#2563EB');
  const dangerCol = pt?.danger ?? (isDark ? '#F87171' : '#DC2626');
  const warnCol = pt?.warn ?? (isDark ? '#FBBF24' : '#D97706');
  const mutedCol = pt?.muted ?? '#64748B';
  const borderCol = pt?.border ?? (isDark ? '#1E293B' : '#E4E8EE');
  const elevatedCol = pt?.elevated ?? (isDark ? '#192132' : '#E4E8EE');
  if (status === 'completed') {
    return {
      color: lineColor,
      casingColor: `${lineColor}24`,
      animated: false,
      dashed: false,
      showParticle: false,
      particleDur: '0s',
      direction: 'down',
      isPaused: false,
    };
  }
  if (status === 'blocked') {
    return {
      color: dangerCol,
      casingColor: isDark ? 'rgba(239, 68, 68, 0.22)' : '#FEE2E2',
      animated: true,
      dashed: true,
      dasharray: '4 4',
      flowClass: 'animate-rail-blocked',
      showParticle: true,
      particleDur: '1.15s',
      direction: 'down',
      isPaused: false,
    };
  }
  if (status === 'stalled') {
    return {
      color: warnCol,
      casingColor: isDark ? 'rgba(245, 158, 11, 0.22)' : '#FEF3C7',
      animated: true,
      dashed: true,
      dasharray: '7 4 2 4',
      flowClass: 'animate-rail-stalled',
      showParticle: true,
      particleDur: '2.4s',
      direction: 'down',
      isPaused: false,
    };
  }
  if (status === 'paused') {
    return {
      color: mutedCol,
      casingColor: elevatedCol,
      animated: false,
      dashed: true,
      dasharray: '4 4',
      flowClass: undefined,
      showParticle: false,
      particleDur: '0s',
      direction: 'down',
      isPaused: true,
    };
  }
  if (status === 'rolled_back') {
    return {
      color: accentCol,
      casingColor: `${accentCol}26`,
      animated: true,
      dashed: true,
      dasharray: '4 4',
      flowClass: 'animate-rollback-flow',
      showParticle: true,
      particleDur: '1.35s',
      direction: 'up',
      isPaused: false,
    };
  }
  if (status === 'active' || status === 'awaiting_approval') {
    const activeHue = status === 'awaiting_approval' ? warnCol : lineColor;
    return {
      color: activeHue,
      casingColor:
        status === 'awaiting_approval'
          ? isDark
            ? 'rgba(245, 158, 11, 0.24)'
            : '#FEF3C7'
          : `${lineColor}2E`,
      flowOverlayColor: isDark ? '#FFFFFFD9' : '#FFFFFFBF',
      animated: true,
      dashed: false,
      dasharray: '5 9',
      flowClass: 'animate-rail-flow',
      showParticle: true,
      particleDur: '1.2s',
      direction: 'down',
      isPaused: false,
    };
  }
  return {
    color: isDark ? 'rgba(148, 163, 184, 0.30)' : '#CBD5E1',
    casingColor: borderCol,
    animated: false,
    dashed: false,
    dasharray: undefined,
    flowClass: undefined,
    showParticle: false,
    particleDur: '0s',
    direction: 'down',
    isPaused: false,
  };
}

interface StationBeamConfig {
  colorVariant: BorderBeamColorVariant;
  strength: number;
  duration: number;
  active: boolean;
  staticColors: boolean;
  hueRange: number;
  secondaryColor: string;
  beamVars: Record<string, string>;
}

function getStationBeamConfig(
  status: StepStatus,
  options: {
    paletteId: PaletteId;
    statusColor: string;
    accentColor: string;
    branchColor: string;
    isDark: boolean;
    isHovered: boolean;
    isSelected: boolean;
  }
): StationBeamConfig {
  const {
    paletteId,
    statusColor,
    accentColor,
    branchColor,
    isDark,
    isHovered,
    isSelected,
  } = options;
  const emphasized = isHovered || isSelected;

  let colorVariant: BorderBeamColorVariant = 'ocean';
  let hueBase = '0deg';
  let baseStrength = 0.8;
  let baseDuration = 2.05;
  let active = true;
  let staticColors = false;
  let hueRange = 18;
  let secondaryColor = branchColor;

  switch (status) {
    case 'blocked':
      colorVariant = 'sunset';
      hueBase = '-24deg';
      baseStrength = 0.9;
      baseDuration = 1.55;
      hueRange = 10;
      secondaryColor = isDark ? '#FB7185' : '#E11D48';
      break;
    case 'stalled':
      colorVariant = 'sunset';
      hueBase = '14deg';
      baseStrength = 0.85;
      baseDuration = 2.55;
      hueRange = 14;
      secondaryColor = isDark ? '#FBBF24' : '#D97706';
      break;
    case 'awaiting_approval':
      colorVariant = 'gold';
      hueBase = '-6deg';
      baseStrength = 0.82;
      baseDuration = 2.2;
      hueRange = 14;
      secondaryColor = accentColor;
      break;
    case 'rolled_back':
      colorVariant = 'colorful';
      hueBase = '0deg';
      baseStrength = 0.82;
      baseDuration = 2.0;
      hueRange = 24;
      secondaryColor = isDark ? '#A78BFA' : '#7C3AED';
      break;
    case 'paused':
      colorVariant = 'mono';
      hueBase = '0deg';
      baseStrength = 0.45;
      baseDuration = 2.6;
      active = false;
      staticColors = true;
      hueRange = 0;
      secondaryColor = statusColor;
      break;
    default:
      hueRange = 18;
      baseStrength = 0.8;
      baseDuration = 2.05;
      secondaryColor = branchColor !== accentColor ? branchColor : isDark ? '#2DD4BF' : '#0D9488';
      if (paletteId === 'teal') {
        colorVariant = 'forest';
        hueBase = '24deg';
      } else if (paletteId === 'plum') {
        colorVariant = 'ocean';
        hueBase = '34deg';
      } else if (paletteId === 'stone') {
        colorVariant = 'sunset';
        hueBase = '-4deg';
      } else if (paletteId === 'swiss') {
        colorVariant = 'sunset';
        hueBase = '-16deg';
      } else {
        colorVariant = 'ocean';
        hueBase = '0deg';
      }
      break;
  }

  const strength = active
    ? Math.min(1, (emphasized ? baseStrength + 0.15 : baseStrength) + (isDark ? 0 : 0.06))
    : baseStrength;
  const duration = emphasized ? Number((baseDuration * 0.8).toFixed(2)) : baseDuration;

  const beamVars: Record<string, string> = {
    '--beam-hue-base': hueBase,
    '--beam-stroke-opacity': isDark
      ? emphasized
        ? '1.7'
        : '1.35'
      : emphasized
      ? '6.4'
      : '5.0',
    '--beam-inner-opacity': isDark
      ? emphasized
        ? '1.25'
        : '1.0'
      : emphasized
      ? '1.9'
      : '1.5',
    '--beam-bloom-opacity': isDark
      ? emphasized
        ? '1.4'
        : '1.15'
      : emphasized
      ? '2.0'
      : '1.6',
  };

  return {
    colorVariant,
    strength,
    duration,
    active,
    staticColors,
    hueRange,
    secondaryColor,
    beamVars,
  };
}

function SmoothExpandSection({
  initialHeight = 0,
  children,
}: {
  initialHeight?: number;
  children: ReactNode;
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const content = contentRef.current;
    if (!wrapper || !content) return;

    const targetH = content.scrollHeight;
    const startH = initialHeight > 0 && initialHeight < targetH ? initialHeight : 0;

    if (targetH <= 0) {
      wrapper.style.height = 'auto';
      wrapper.style.opacity = '1';
      wrapper.style.overflow = 'visible';
      return;
    }

    wrapper.style.height = `${startH}px`;
    wrapper.style.opacity = startH > 0 ? '0.45' : '0';
    wrapper.style.overflow = 'hidden';

    let raf1 = 0;
    let raf2 = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      wrapper.style.transition = '';
      wrapper.style.height = 'auto';
      wrapper.style.opacity = '1';
      wrapper.style.overflow = 'visible';
    };

    const onEnd = (e: TransitionEvent) => {
      if (e.target === wrapper && e.propertyName === 'height') {
        finish();
      }
    };
    wrapper.addEventListener('transitionend', onEnd);

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        wrapper.style.transition =
          'height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out';
        wrapper.style.height = `${targetH}px`;
        wrapper.style.opacity = '1';
      });
    });

    const fallbackTimer = window.setTimeout(finish, 260);

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(fallbackTimer);
      wrapper.removeEventListener('transitionend', onEnd);
    };
  }, [initialHeight]);

  return (
    <div ref={wrapperRef}>
      <div ref={contentRef}>{children}</div>
    </div>
  );
}

export function VerticalMetroTimeline({
  workflow,
  role = 'manager',
  highlightedStepId,
  onHighlightStep,
  onGuideToChat,
  onOpenExternalStep,
  onPreReview,
}: VerticalMetroTimelineProps) {
  const isDark = useIsDark();
  const activePalette = useActivePalette();
  const pt = isDark ? activePalette.tokens.dark : activePalette.tokens.light;
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [preReviewDraft, setPreReviewDraft] = useState('');
  const [preReviewError, setPreReviewError] = useState<string | null>(null);
  const [savingPreReview, setSavingPreReview] = useState(false);
  const [hoveredStepId, setHoveredStepId] = useState<string | null>(null);
  const [rollbackPreviewTargetId, setRollbackPreviewTargetId] = useState<string | null>(null);
  const [showLegend, setShowLegend] = useState(false);
  const legendPopover = usePopoverPresence(showLegend);
  const [legendPopoverLayout, setLegendPopoverLayout] = useState<{
    left: number;
    width: number;
    placeBelow: boolean;
  } | null>(null);
  const [activeRightView, setActiveRightView] = useState<'flow' | 'gantt'>('flow');
  const [isWideStage, setIsWideStage] = useState(false);
  const [hoveredConnector, setHoveredConnector] = useState<ConnectorHoverInfo | null>(null);
  const [transitionPulses, setTransitionPulses] = useState<
    Record<string, { origin: 'blocked' | 'awaiting_approval'; nonce: number }>
  >({});

  const prevStatusSnapshotRef = useRef<{
    workflowId: string;
    statusById: Record<string, StepStatus>;
  } | null>(null);
  const pulseTimersRef = useRef<Record<string, number>>({});
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const flowCanvasWrapRef = useRef<HTMLDivElement | null>(null);
  const flowScrollRef = useRef<HTMLDivElement | null>(null);
  const legendTriggerRef = useRef<HTMLButtonElement | null>(null);
  const stationRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const plateBoxRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const roundelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);
  const internalHighlightRef = useRef<string | null | undefined>(undefined);

  const updateLegendPosition = useCallback(() => {
    const trigger = legendTriggerRef.current;
    const flowWrap = flowCanvasWrapRef.current;
    if (!trigger || !flowWrap) {
      setLegendPopoverLayout(null);
      return;
    }
    const triggerRect = trigger.getBoundingClientRect();
    const flowRect = flowWrap.getBoundingClientRect();
    if (triggerRect.width === 0 || flowRect.width === 0) {
      setLegendPopoverLayout(null);
      return;
    }
    const margin = 12;
    const width = Math.min(260, Math.max(196, flowRect.width - margin * 2));
    const minLeft = flowRect.left + margin - triggerRect.left;
    const maxLeft = flowRect.right - margin - width - triggerRect.left;
    const preferredLeft = triggerRect.width - width;
    const left = Math.max(minLeft, Math.min(preferredLeft, maxLeft));
    const spaceAbove = triggerRect.top - flowRect.top;
    const spaceBelow = flowRect.bottom - triggerRect.bottom;
    const placeBelow = spaceAbove < 168 && spaceBelow >= 168;
    setLegendPopoverLayout({ left, width, placeBelow });
  }, []);

  useEffect(() => {
    if (!showLegend) return;
    updateLegendPosition();
    window.addEventListener('resize', updateLegendPosition);
    return () => {
      window.removeEventListener('resize', updateLegendPosition);
    };
  }, [showLegend, updateLegendPosition]);

  const [crossPulseId, setCrossPulseId] = useState<string | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [nodeCoords, setNodeCoords] = useState<Record<string, NodeCoord>>({});
  const [cardBoxes, setCardBoxes] = useState<Record<string, CardBox>>({});

  useEffect(() => {
    setHoveredConnector(null);
  }, [workflow.id, role]);

  useEffect(() => {
    if (activeRightView === 'gantt') {
      setShowLegend(false);
      setHoveredConnector(null);
    }
  }, [activeRightView]);

  useEffect(() => {
    setHistoryExpanded(false);
    if (flowScrollRef.current) {
      flowScrollRef.current.scrollTop = 0;
    }
  }, [workflow.id]);

  useEffect(() => {
    const el = stageRootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const syncStageWidth = () => {
      const next = el.getBoundingClientRect().width >= 760;
      setIsWideStage((prev) => (prev === next ? prev : next));
    };
    syncStageWidth();
    const ro = new ResizeObserver(syncStageWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const nextStatusById: Record<string, StepStatus> = {};
    for (const s of workflow.steps) {
      nextStatusById[s.id] = s.status;
    }

    const prev = prevStatusSnapshotRef.current;
    if (prev && prev.workflowId === workflow.id) {
      const newlyActive: Array<{ id: string; origin: 'blocked' | 'awaiting_approval' }> = [];
      for (const s of workflow.steps) {
        const oldStatus = prev.statusById[s.id];
        if (
          (oldStatus === 'blocked' || oldStatus === 'awaiting_approval') &&
          s.status === 'active'
        ) {
          newlyActive.push({ id: s.id, origin: oldStatus });
        }
      }

      if (newlyActive.length > 0) {
        const now = Date.now();
        setTransitionPulses((curr) => {
          const next = { ...curr };
          for (const item of newlyActive) {
            next[item.id] = { origin: item.origin, nonce: now };
          }
          return next;
        });

        for (const item of newlyActive) {
          if (pulseTimersRef.current[item.id]) {
            window.clearTimeout(pulseTimersRef.current[item.id]);
          }
          pulseTimersRef.current[item.id] = window.setTimeout(() => {
            setTransitionPulses((curr) => {
              if (!curr[item.id]) return curr;
              const copy = { ...curr };
              delete copy[item.id];
              return copy;
            });
            delete pulseTimersRef.current[item.id];
          }, 2400);
        }
      }
    } else if (prev && prev.workflowId !== workflow.id) {
      for (const timerId of Object.values(pulseTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      pulseTimersRef.current = {};
      setTransitionPulses({});
    }

    prevStatusSnapshotRef.current = {
      workflowId: workflow.id,
      statusById: nextStatusById,
    };
  }, [workflow.id, workflow.steps]);

  useEffect(() => {
    return () => {
      for (const timerId of Object.values(pulseTimersRef.current)) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const handleHoverConnector = (info: ConnectorHoverInfo) => {
    setHoveredConnector(info);
  };

  const handleMoveConnector = (id: string, clientX: number, clientY: number) => {
    setHoveredConnector((curr) =>
      curr && curr.id === id ? { ...curr, clientX, clientY } : curr
    );
  };

  const handleLeaveConnector = (id: string) => {
    setHoveredConnector((curr) => (curr && curr.id === id ? null : curr));
  };

  const lineIdentity = useMemo(
    () => getMetroLineIdentity(workflow, isDark, pt),
    [workflow, isDark, pt]
  );
  const litigationAllVisible = isLitigationLine(workflow);
  // 流程图是全流程共享上下文：任何角色都看到完整 10 站，角色差异只体现在
  // 节点归属标记（isMyStep 的「我」）与可执行动作上，而不是把线路裁成子图。
  const displaySteps = useMemo(() => workflow.steps, [workflow]);
  const segments = useMemo(() => buildTimelineSegments(displaySteps), [displaySteps]);
  const foldedPrefixSteps = useMemo(() => {
    const prefix: WorkflowStep[] = [];
    for (const seg of segments) {
      if (seg.kind === 'single' && seg.step.status === 'completed') {
        prefix.push(seg.step);
      } else {
        break;
      }
    }
    if (prefix.length === displaySteps.length && prefix.length > 0) {
      prefix.pop();
    }
    return prefix.length >= 2 ? prefix : [];
  }, [segments, displaySteps.length]);
  const foldedStepIdSet = useMemo(
    () => new Set(foldedPrefixSteps.map((s) => s.id)),
    [foldedPrefixSteps]
  );
  const isHistoryCollapsed = foldedPrefixSteps.length >= 2 && !historyExpanded;
  const historyAnchorStep =
    foldedPrefixSteps.length >= 2
      ? foldedPrefixSteps[foldedPrefixSteps.length - 1]
      : undefined;
  const stepById = useMemo(() => {
    const map = new Map<string, WorkflowStep>();
    for (const s of displaySteps) {
      map.set(s.id, s);
    }
    return map;
  }, [displaySteps]);

  useEffect(() => {
    if (internalHighlightRef.current !== undefined) {
      const expected = internalHighlightRef.current;
      internalHighlightRef.current = undefined;
      if (expected === (highlightedStepId ?? null)) return;
    }
    if (!highlightedStepId) return;
    setActiveRightView('flow');
    setExpandedStepId(highlightedStepId);
    setCrossPulseId(highlightedStepId);
    if (foldedStepIdSet.has(highlightedStepId)) {
      setHistoryExpanded(true);
    }
    const el = stationRefs.current[highlightedStepId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      window.requestAnimationFrame(() => {
        stationRefs.current[highlightedStepId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    }
    const timer = window.setTimeout(() => {
      setCrossPulseId((curr) => (curr === highlightedStepId ? null : curr));
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [highlightedStepId, foldedStepIdSet]);

  const stepTrackColorById = useMemo(() => {
    const map = new Map<string, string>();
    for (const seg of segments) {
      if (seg.kind === 'single') {
        map.set(seg.step.id, lineIdentity.color);
      } else {
        const laneGroups = groupParallelLanes(seg.branches);
        laneGroups.forEach(([, laneSteps], laneIdx) => {
          const laneColor =
            lineIdentity.extraBranchColors[
              laneIdx % lineIdentity.extraBranchColors.length
            ];
          for (const br of laneSteps) {
            map.set(br.id, laneColor);
          }
        });
      }
    }
    return map;
  }, [segments, lineIdentity]);

  const completedCount = displaySteps.filter((s) => s.status === 'completed').length;
  const progressPercent =
    displaySteps.length > 0
      ? Math.round((completedCount / displaySteps.length) * 100)
      : 0;
  const currentActiveSteps = displaySteps.filter((s) => isActionableStatus(s.status));
  const isZeroState =
    displaySteps.length > 0 &&
    completedCount === 0 &&
    currentActiveSteps.length === 0 &&
    workflow.stage !== 'completed';
  const primaryCurrentStep = isZeroState
    ? displaySteps[0]
    : currentActiveSteps[0] || displaySteps[displaySteps.length - 1];
  const nextStation = primaryCurrentStep
    ? displaySteps.find((s) => s.index > primaryCurrentStep.index)
    : undefined;
  const terminalStation = displaySteps[displaySteps.length - 1];
  const selectedStep = expandedStepId ? stepById.get(expandedStepId) : undefined;
  const durationSummary = useMemo(
    () => computeWorkflowDurationSummary(workflow, displaySteps),
    [workflow, displaySteps]
  );

  useEffect(() => {
    setPreReviewDraft('');
    setPreReviewError(null);
  }, [expandedStepId]);

  const engineBadge = getEngineBannerMeta(workflow);
  const rollbackEdges = useMemo(() => {
    const edges = workflow.edges?.filter((e) => e.kind === 'rollback') || [];
    return edges.filter(
      (e) => stepById.has(e.fromStepId) && stepById.has(e.toStepId)
    );
  }, [workflow.edges, stepById]);

  const allocatedRollbacks = useMemo(
    () => allocateRollbackChannels(rollbackEdges, stepById),
    [rollbackEdges, stepById]
  );

  const hasMultiLaneParallel = useMemo(
    () =>
      segments.some(
        (seg) => seg.kind === 'parallel_group' && groupParallelLanes(seg.branches).length > 1
      ),
    [segments]
  );

  const railGutterWidth = useMemo(() => {
    if (allocatedRollbacks.maxChannels <= 0) {
      return hasMultiLaneParallel ? 42 : 38;
    }
    return Math.min(86, (hasMultiLaneParallel ? 52 : 48) + allocatedRollbacks.maxChannels * 12);
  }, [allocatedRollbacks.maxChannels, hasMultiLaneParallel]);

  // Measure real DOM center coordinates of every visible station circle & card bounds inside canvasInnerRef
  const measureAllNodes = useCallback(() => {
    const container = canvasInnerRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const nextCoords: Record<string, NodeCoord> = {};
    const nextBoxes: Record<string, CardBox> = {};

    for (const step of displaySteps) {
      const nodeEl = roundelRefs.current[step.id];
      if (nodeEl) {
        const nRect = nodeEl.getBoundingClientRect();
        nextCoords[step.id] = {
          x: nRect.left - cRect.left + nRect.width / 2,
          y: nRect.top - cRect.top + nRect.height / 2,
          radius: Math.max(10, Math.min(nRect.width, nRect.height) / 2),
        };
      }
      const cardEl = plateBoxRefs.current[step.id] || stationRefs.current[step.id];
      if (cardEl) {
        const bRect = cardEl.getBoundingClientRect();
        nextBoxes[step.id] = {
          left: bRect.left - cRect.left,
          top: bRect.top - cRect.top,
          right: bRect.right - cRect.left,
          bottom: bRect.bottom - cRect.top,
        };
      }
    }

    setCanvasBox((prev) =>
      Math.abs(prev.width - cRect.width) < 0.5 && Math.abs(prev.height - cRect.height) < 0.5
        ? prev
        : { width: cRect.width, height: cRect.height }
    );

    setNodeCoords((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextCoords);
      if (prevKeys.length === nextKeys.length) {
        let same = true;
        for (const k of nextKeys) {
          const a = prev[k];
          const b = nextCoords[k];
          if (
            !a ||
            Math.abs(a.x - b.x) >= 0.5 ||
            Math.abs(a.y - b.y) >= 0.5
          ) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return nextCoords;
    });

    setCardBoxes((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextBoxes);
      if (prevKeys.length === nextKeys.length) {
        let same = true;
        for (const k of nextKeys) {
          const a = prev[k];
          const b = nextBoxes[k];
          if (
            !a ||
            Math.abs(a.left - b.left) >= 0.5 ||
            Math.abs(a.top - b.top) >= 0.5 ||
            Math.abs(a.right - b.right) >= 0.5 ||
            Math.abs(a.bottom - b.bottom) >= 0.5
          ) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return nextBoxes;
    });
  }, [displaySteps]);

  useLayoutEffect(() => {
    measureAllNodes();
    let rafId = 0;
    const animateSync = activeRightView === 'flow';
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const tick = () => {
      measureAllNodes();
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (animateSync && now - startTime < 280) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [measureAllNodes, expandedStepId, historyExpanded, showLegend, activeRightView, isWideStage, workflow.id, role]);

  useEffect(() => {
    if (activeRightView !== 'flow') return;
    const container = canvasInnerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    let roRaf = 0;
    const ro = new ResizeObserver(() => {
      if (roRaf) return;
      roRaf = window.requestAnimationFrame(() => {
        roRaf = 0;
        measureAllNodes();
      });
    });
    ro.observe(container);
    return () => {
      ro.disconnect();
      if (roRaf) window.cancelAnimationFrame(roRaf);
    };
  }, [measureAllNodes, activeRightView]);

  // Build unified 1:1 node-to-node SVG paths across the entire canvas
  const routedTracks = useMemo<RoutedTrackSegment[]>(() => {
    const tracks: RoutedTrackSegment[] = [];

    // Connect sequential steps inside each parallel lane
    for (const seg of segments) {
      if (seg.kind !== 'parallel_group') continue;
      const laneGroups = groupParallelLanes(seg.branches);
      laneGroups.forEach(([, laneSteps], laneIdx) => {
        const laneColor =
          lineIdentity.extraBranchColors[laneIdx % lineIdentity.extraBranchColors.length];
        for (let k = 0; k < laneSteps.length - 1; k++) {
          const cur = laneSteps[k];
          const nxt = laneSteps[k + 1];
          const a = nodeCoords[cur.id];
          const b = nodeCoords[nxt.id];
          if (!a || !b) continue;
          tracks.push({
            id: `lane-${cur.id}-${nxt.id}`,
            kind: 'trunk',
            fromStep: cur,
            toStep: nxt,
            pathD: buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'trunk'),
            rail: getRailStroke(cur.status || 'pending', laneColor, isDark, pt),
            strokeWidth: 2.75,
            routeTitle: `${cur.branchLabel || `支线 ${laneIdx + 1}`}：${String(cur.index).padStart(2, '0')} → ${String(nxt.index).padStart(2, '0')} ${nxt.title}`,
            timingStep: cur,
            timingTarget: nxt,
          });
        }
      });
    }

    for (let idx = 0; idx < segments.length - 1; idx++) {
      const seg = segments[idx];
      const nextSeg = segments[idx + 1];

      if (
        isHistoryCollapsed &&
        seg.kind === 'single' &&
        foldedStepIdSet.has(seg.step.id) &&
        seg.step.id !== historyAnchorStep?.id
      ) {
        continue;
      }

      if (seg.kind === 'single' && nextSeg.kind === 'single') {
        const a = nodeCoords[seg.step.id];
        const b = nodeCoords[nextSeg.step.id];
        if (!a || !b) continue;
        tracks.push({
          id: `trunk-${seg.step.id}-${nextSeg.step.id}`,
          kind: 'trunk',
          fromStep: seg.step,
          toStep: nextSeg.step,
          pathD: buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'trunk'),
          rail: getRailStroke(seg.step.status, lineIdentity.color, isDark, pt),
          strokeWidth: 3.1,
          routeTitle: `${String(seg.step.index).padStart(2, '0')} ${seg.step.title} → ${String(nextSeg.step.index).padStart(2, '0')} ${nextSeg.step.title}`,
          timingStep: seg.step,
          timingTarget: nextSeg.step,
        });
      } else if (seg.kind === 'single' && nextSeg.kind === 'parallel_group') {
        const a = nodeCoords[seg.step.id];
        if (!a) continue;
        const laneGroups = groupParallelLanes(nextSeg.branches);
        const laneFirsts = laneGroups.map(([, laneSteps]) => laneSteps[0]).filter(Boolean);
        const firstCoords = laneFirsts.map((br) => nodeCoords[br.id]).filter(Boolean);
        const isStacked =
          firstCoords.length > 1 &&
          firstCoords.every((c) => Math.abs(c.x - firstCoords[0].x) < 12);

        const forkCard = cardBoxes[seg.step.id];
        const topRowTop = laneFirsts.reduce((minT, br) => {
          const box = cardBoxes[br.id];
          return box ? Math.min(minT, box.top) : minT;
        }, Infinity);
        const gapTop = (forkCard ? forkCard.bottom : a.y + 18) + 6;
        const gapBottom = (Number.isFinite(topRowTop) ? topRowTop : a.y + 52) - 6;

        const ranked = laneFirsts
          .map((br) => {
            const b = nodeCoords[br.id];
            return { br, dx: b ? Math.abs(b.x - a.x) : 0 };
          })
          .sort((u, v) => v.dx - u.dx);

        laneFirsts.forEach((br, laneIdx) => {
          const b = nodeCoords[br.id];
          if (!b) return;
          const rank = Math.max(0, ranked.findIndex((r) => r.br.id === br.id));
          const offAxis = Math.abs(b.x - a.x) >= 2;
          const maxSafeStem = forkCard ? forkCard.left - 10 : a.x + 10;
          const stemX = offAxis && !isStacked
            ? Math.min(a.x + rank * 3, maxSafeStem)
            : a.x;

          const stackedBusOffset = laneIdx > 0 ? Math.min(26, 18 + (laneIdx - 1) * 7) : 0;
          const stackedBusX =
            isStacked && laneIdx > 0
              ? Math.min(a.x + stackedBusOffset, b.x - (b.radius + 10))
              : undefined;

          const brColor =
            lineIdentity.extraBranchColors[laneIdx % lineIdentity.extraBranchColors.length];
          const pathD = isStacked
            ? buildStackedBranchForkPath(a.x, a.y, b.x, b.y, {
                busX: stackedBusX,
                forkCorridorY: gapTop + 2,
              })
            : buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'fork', {
                laneRank: rank,
                gapTop,
                gapBottom,
                stemX,
              });

          tracks.push({
            id: `fork-${seg.step.id}-${br.id}`,
            kind: 'fork',
            fromStep: seg.step,
            toStep: br,
            pathD,
            rail: getRailStroke(br.status || 'pending', brColor, isDark, pt),
            strokeWidth: laneFirsts.length >= 3 ? 2.6 : 2.85,
            routeTitle: `${br.branchLabel || `支线 ${laneIdx + 1}`}：${String(seg.step.index).padStart(2, '0')} → ${String(br.index).padStart(2, '0')} ${br.title}`,
            timingStep: br,
            timingTarget: br,
          });
        });
      } else if (seg.kind === 'parallel_group' && nextSeg.kind === 'single') {
        const b = nodeCoords[nextSeg.step.id];
        if (!b) continue;
        const laneGroups = groupParallelLanes(seg.branches);
        const laneLasts = laneGroups
          .map(([, laneSteps]) => laneSteps[laneSteps.length - 1])
          .filter(Boolean);
        const lastCoords = laneLasts.map((br) => nodeCoords[br.id]).filter(Boolean);
        const isStacked =
          lastCoords.length > 1 &&
          lastCoords.every((c) => Math.abs(c.x - lastCoords[0].x) < 12);

        const mergeCard = cardBoxes[nextSeg.step.id];
        const parallelBottom = seg.branches.reduce((maxB, br) => {
          const box = cardBoxes[br.id];
          return box ? Math.max(maxB, box.bottom) : maxB;
        }, 0);
        const gapTop = (parallelBottom > 0 ? parallelBottom : b.y - 44) + 6;
        const gapBottom = (mergeCard ? mergeCard.top : b.y - 16) - 6;

        const ranked = laneLasts
          .map((br) => {
            const a = nodeCoords[br.id];
            return { br, dx: a ? Math.abs(b.x - a.x) : 0 };
          })
          .sort((u, v) => v.dx - u.dx);

        laneLasts.forEach((br, laneIdx) => {
          const a = nodeCoords[br.id];
          if (!a) return;
          const rank = Math.max(0, ranked.findIndex((r) => r.br.id === br.id));
          const offAxis = Math.abs(b.x - a.x) >= 2;
          const maxSafeStem = mergeCard ? mergeCard.left - 10 : b.x + 10;
          const stemX = offAxis && !isStacked
            ? Math.min(b.x + rank * 3, maxSafeStem)
            : b.x;

          const reverseIdx = laneLasts.length - 1 - laneIdx;
          const stackedBusOffset = reverseIdx > 0 ? Math.min(26, 18 + (reverseIdx - 1) * 7) : 0;
          const stackedBusX =
            isStacked && reverseIdx > 0
              ? Math.min(b.x + stackedBusOffset, a.x - (a.radius + 10))
              : undefined;

          const brColor =
            lineIdentity.extraBranchColors[laneIdx % lineIdentity.extraBranchColors.length];
          const pathD = isStacked
            ? buildStackedBranchMergePath(a.x, a.y, b.x, b.y, {
                busX: stackedBusX,
                mergeCorridorY: gapTop + 2,
              })
            : buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'merge', {
                laneRank: rank,
                gapTop,
                gapBottom,
                stemX,
              });

          tracks.push({
            id: `merge-${br.id}-${nextSeg.step.id}`,
            kind: 'merge',
            fromStep: br,
            toStep: nextSeg.step,
            pathD,
            rail: getRailStroke(br.status || 'pending', brColor, isDark, pt),
            strokeWidth: laneLasts.length >= 3 ? 2.6 : 2.85,
            routeTitle: `${br.branchLabel || `支线 ${laneIdx + 1}`} 并轨 → ${String(nextSeg.step.index).padStart(2, '0')} ${nextSeg.step.title}`,
            timingStep: br,
            timingTarget: nextSeg.step,
          });
        });
      } else if (seg.kind === 'parallel_group' && nextSeg.kind === 'parallel_group') {
        const curLanes = groupParallelLanes(seg.branches);
        const nxtLanes = groupParallelLanes(nextSeg.branches);
        curLanes.forEach(([, curSteps], laneIdx) => {
          const cur = curSteps[curSteps.length - 1];
          const nxtSteps = nxtLanes[Math.min(laneIdx, nxtLanes.length - 1)]?.[1];
          const nextBr = nxtSteps?.[0];
          if (!cur || !nextBr) return;
          const a = nodeCoords[cur.id];
          const b = nodeCoords[nextBr.id];
          if (!a || !b) return;
          const brColor =
            lineIdentity.extraBranchColors[laneIdx % lineIdentity.extraBranchColors.length];
          tracks.push({
            id: `trunk-${cur.id}-${nextBr.id}`,
            kind: 'trunk',
            fromStep: cur,
            toStep: nextBr,
            pathD: buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'trunk'),
            rail: getRailStroke(cur.status || 'pending', brColor, isDark, pt),
            strokeWidth: 2.75,
            routeTitle: `${String(cur.index).padStart(2, '0')} ${cur.title} → ${String(nextBr.index).padStart(2, '0')} ${nextBr.title}`,
            timingStep: cur,
            timingTarget: nextBr,
          });
        });
      }
    }

    // Add node-to-node multi-channel rollback loops on left outer corridor
    for (const loop of allocatedRollbacks.items) {
      if (
        isHistoryCollapsed &&
        foldedStepIdSet.has(loop.fromStep.id) &&
        foldedStepIdSet.has(loop.toStep.id)
      ) {
        continue;
      }
      const fromCoord = nodeCoords[loop.fromStep.id];
      const toCoord =
        nodeCoords[loop.toStep.id] ??
        (isHistoryCollapsed && foldedStepIdSet.has(loop.toStep.id) && historyAnchorStep
          ? nodeCoords[historyAnchorStep.id]
          : undefined);
      if (!fromCoord || !toCoord) continue;
      const baseLeft = Math.min(fromCoord.x, toCoord.x);
      const minBeaconClearance = Math.max(fromCoord.radius, toCoord.radius) + 12;
      const laneX = Math.max(8, baseLeft - minBeaconClearance - loop.channel * 10);
      const { pathD, arrowPoints } = buildNodeToNodeRollbackPath(
        fromCoord,
        toCoord,
        laneX
      );
      tracks.push({
        id: `rb-${loop.edge.fromStepId}-${loop.edge.toStepId}`,
        kind: 'rollback',
        fromStep: loop.fromStep,
        toStep: loop.toStep,
        pathD,
        arrowPoints,
        rail: {
          color: pt.accent,
          casingColor: `${pt.accent}24`,
          animated: true,
          dashed: true,
          dasharray: '3 3.5',
          flowClass: 'animate-rollback-flow',
          showParticle: false,
          particleDur: '1.4s',
          direction: 'up',
          isPaused: false,
        },
        strokeWidth: 1.75,
        routeTitle: `折返联络线：${String(loop.fromStep.index).padStart(2, '0')} ${loop.fromStep.title} ↩ ${String(loop.toStep.index).padStart(2, '0')} ${loop.toStep.title}${loop.edge.label ? ` · ${loop.edge.label}` : ''}`,
        timingStep: loop.fromStep,
        timingTarget: loop.toStep,
        rollbackTargetId: loop.toStep.id,
      });
    }

    return tracks;
  }, [segments, nodeCoords, cardBoxes, lineIdentity, allocatedRollbacks.items, isDark, pt, isHistoryCollapsed, foldedStepIdSet, historyAnchorStep]);

  const getSuggestedRoleForStep = (step: WorkflowStep): WorkbenchRole => {
    if (role === 'executor') return 'executor';
    if (role === 'approver') return 'approver';
    if (role === 'manager') return 'manager';
    if (step.status === 'awaiting_approval') return 'approver';
    return 'manager';
  };

  const getGuideLabelForStep = (step: WorkflowStep): string => {
    if (step.status === 'awaiting_approval') return '去审批';
    if (step.isMyStep && isActionableStatus(step.status)) return '去提交';
    if (isActionableStatus(step.status)) return '去调度';
    return '问 AI';
  };

  const renderStationRoundel = (
    step: WorkflowStep,
    _isTerminal: boolean,
    _isStart: boolean,
    trackColor = lineIdentity.color,
    boxWidth = 38
  ) => {
    const isCompleted = step.status === 'completed';
    const isBlocked = step.status === 'blocked';
    const isStalled = step.status === 'stalled';
    const isPaused = step.status === 'paused';
    const isRolledBack = step.status === 'rolled_back';
    const isActive = step.status === 'active';
    const isAwaiting = step.status === 'awaiting_approval';
    const isFrontier = isActive || isBlocked || isAwaiting || isStalled || isRolledBack;
    const nodePulse = transitionPulses[step.id];
    const paddingLeft = Math.max(0, boxWidth - 38);
    const stepNo = String(step.index).padStart(2, '0');

    const focalColor = isBlocked
      ? pt.danger
      : isStalled || isAwaiting
      ? pt.warn
      : isPaused
      ? pt.muted
      : isRolledBack || isActive
      ? pt.accent
      : isCompleted
      ? pt.ok
      : 'var(--t-border-strong)';

    const isSelected = expandedStepId === step.id || highlightedStepId === step.id;
    const isRoundelHovered = hoveredStepId === step.id;

    const dialTextColor = isFrontier
      ? isBrightHex(focalColor)
        ? '#09090B'
        : '#FFFFFF'
      : isCompleted
      ? isDark
        ? pt.ok
        : `color-mix(in srgb, ${pt.ok} 88%, #09090B)`
      : undefined;

    const dialBackground = isFrontier
      ? `linear-gradient(145deg, color-mix(in srgb, ${focalColor} 92%, white), ${focalColor})`
      : isCompleted
      ? `radial-gradient(circle at 30% 25%, color-mix(in srgb, ${pt.ok} ${isDark ? '26%' : '18%'}, var(--t-surface)), color-mix(in srgb, ${pt.ok} ${isDark ? '14%' : '9%'}, var(--t-surface)))`
      : undefined;

    const selectedHalo = isSelected || isRoundelHovered
      ? `0 0 0 3.5px color-mix(in srgb, ${focalColor} ${isDark ? '26%' : '16%'}, transparent), 0 0 14px -1px color-mix(in srgb, ${focalColor} ${isDark ? '52%' : '36%'}, transparent)`
      : undefined;

    const beaconShadow = isSelected || isRoundelHovered
      ? selectedHalo
      : isFrontier
      ? `0 0 0 3px color-mix(in srgb, ${focalColor} ${isDark ? '18%' : '11%'}, transparent), 0 6px 16px -3px color-mix(in srgb, ${focalColor} ${isDark ? '55%' : '42%'}, transparent)`
      : isCompleted
      ? `inset 0 0 0 1.5px var(--t-surface), 0 1px 4px -1px color-mix(in srgb, ${pt.ok} 24%, transparent)`
      : undefined;

    return (
      <div
        className={`relative z-20 flex items-center justify-center overflow-visible shrink-0 ${
          isFrontier ? 'pt-0.5' : 'pt-1.5'
        }`}
        style={{ width: boxWidth, paddingLeft }}
      >
        {nodePulse && (
          <span
            key={nodePulse.nonce}
            className="pointer-events-none absolute inset-0 flex items-center justify-center z-0"
            style={{ paddingLeft }}
            aria-hidden="true"
          >
            <span className="w-10 h-10 rounded-full border-2 border-t-accent bg-t-accent/15 animate-node-outward-pulse-1" />
            <span className="absolute w-10 h-10 rounded-full border-2 border-t-cta animate-node-outward-pulse-2" />
          </span>
        )}

        <div
          ref={(el) => {
            roundelRefs.current[step.id] = el;
          }}
          title={`${getStatusText(step)} · 点击查看节点详情`}
          onMouseEnter={() => setHoveredStepId(step.id)}
          onMouseLeave={() => setHoveredStepId((curr) => (curr === step.id ? null : curr))}
          onClick={() => {
            const next = expandedStepId === step.id ? null : step.id;
            internalHighlightRef.current = next;
            setExpandedStepId(next);
            onHighlightStep?.(next);
          }}
          className="relative z-10 flex items-center justify-center cursor-pointer"
        >
          <div
            className={`relative flex items-center justify-center rounded-full transition-all duration-200 font-mono tabular-nums leading-none ring-[3.5px] ring-t-shell ${
              isFrontier
                ? 'w-10 h-10 text-[12px] font-extrabold border-0'
                : isCompleted
                ? 'w-7 h-7 text-[10.5px] font-bold border-[1.75px]'
                : isPaused
                ? 'w-7 h-7 text-[10px] font-semibold bg-t-elevated/85 text-t-muted border-[1.5px] border-dashed border-t-border-strong'
                : 'w-7 h-7 text-[10px] font-semibold bg-t-shell/90 text-t-text-3 border-[1.5px] border-dashed'
            } ${isSelected || isRoundelHovered ? 'scale-[1.08]' : ''} ${
              !isSelected && isActive
                ? 'animate-active-halo'
                : !isSelected && isBlocked
                ? 'animate-led-blink-red'
                : !isSelected && isStalled
                ? 'animate-stall-halo'
                : ''
            }`}
            style={{
              backgroundImage: dialBackground,
              borderColor: !isFrontier && !isPaused ? focalColor : undefined,
              color: dialTextColor,
              boxShadow: beaconShadow,
            }}
          >
            <span>{stepNo}</span>
          </div>
        </div>
      </div>
    );
  };

  const renderNodeDetailPanel = (
    step: WorkflowStep,
    variant: 'inline' | 'inspector'
  ) => {
    const stepCanPreReview = Boolean(
      onPreReview &&
        role === 'approver' &&
        step.status !== 'completed' &&
        step.status !== 'awaiting_approval' &&
        isApproverStation(step)
    );
    const isInspector = variant === 'inspector';
    const isCompleted = step.status === 'completed';
    const isBlocked = step.status === 'blocked';
    const isStalled = step.status === 'stalled';
    const isPaused = step.status === 'paused';
    const isAwaiting = step.status === 'awaiting_approval';
    const isRolledBack = step.status === 'rolled_back';
    const isActive = step.status === 'active';

    const trackColor = stepTrackColorById.get(step.id) ?? lineIdentity.color;
    const statusAccent = isBlocked
      ? pt.danger
      : isStalled || isAwaiting
      ? pt.warn
      : isPaused
      ? pt.muted
      : isActive || isRolledBack
      ? pt.accent
      : isCompleted
      ? trackColor
      : pt.muted;
    const statusPillColor = isCompleted ? pt.ok : statusAccent;
    const dialTextColor =
      step.status !== 'pending' && !isPaused
        ? isDark
          ? statusAccent
          : `color-mix(in srgb, ${statusAccent} 88%, #09090B)`
        : undefined;
    const meta = getNodeTypeMeta(step.nodeType);
    const NodeIcon =
      step.nodeType === 'AI' ? Cpu : step.nodeType === 'AI_HUMAN' ? Sparkles : User;

    const showAiRoleTask = Boolean(
      (role === 'manager' ||
        litigationAllVisible ||
        (role === 'executor' && !step.humanTask)) &&
        step.aiRoleTask
    );
    const showHumanTask = Boolean(step.humanTask);
    const showAiOutput = Boolean(
      (role === 'manager' || role === 'approver' || litigationAllVisible) &&
        step.aiOutput
    );
    const showTimingBlock = Boolean(
      step.completedAt ||
        step.durationLabel ||
        (step.dwellHours && step.expectedHours)
    );
    const hasActions = Boolean(
      (step.externalAction && onOpenExternalStep) || onGuideToChat
    );

    const dwellPct =
      step.dwellHours && step.expectedHours
        ? Math.min(100, Math.round((step.dwellHours / step.expectedHours) * 100))
        : 0;
    const isOverrun = Boolean(
      step.dwellHours && step.expectedHours && step.dwellHours > step.expectedHours
    );
    const overrunHours =
      step.dwellHours && step.expectedHours && step.dwellHours > step.expectedHours
        ? Number((step.dwellHours - step.expectedHours).toFixed(1))
        : 0;

    const currentIdx = displaySteps.findIndex((s) => s.id === step.id);
    const prevStep = currentIdx > 0 ? displaySteps[currentIdx - 1] : null;
    const nextStep =
      currentIdx >= 0 && currentIdx < displaySteps.length - 1
        ? displaySteps[currentIdx + 1]
        : null;

    const jumpToStep = (target: WorkflowStep) => {
      setExpandedStepId(target.id);
      onHighlightStep?.(target.id);
      stationRefs.current[target.id]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    };

    const showFooter = !isInspector || hasActions;

    return (
      <section
        aria-label="节点详情"
        onClick={(e) => e.stopPropagation()}
        className={
          isInspector
            ? 'flex flex-col flex-1 min-h-0 bg-t-surface'
            : 'bg-t-surface border-t border-t-border/45'
        }
      >
        {isInspector && (
          <>
            {/* Top Status Hairline matching left station accent */}
            <div
              aria-hidden="true"
              className="h-[2.5px] w-full shrink-0"
              style={{
                backgroundImage: `linear-gradient(90deg, ${statusAccent} 0%, color-mix(in srgb, ${statusAccent} 20%, transparent) 100%)`,
              }}
            />

            {/* Inspector Utility Navigation Bar */}
            <div className="px-4 py-2 border-b border-t-border/70 bg-t-surface flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-t-muted">
                <span className="font-semibold text-t-text-2">节点档案</span>
                <span aria-hidden="true">·</span>
                <span>
                  第 {String(step.index).padStart(2, '0')} / {String(displaySteps.length).padStart(2, '0')} 站
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!prevStep}
                  onClick={() => prevStep && jumpToStep(prevStep)}
                  title={prevStep ? `上一站：${prevStep.title}` : '已是首站'}
                  aria-label="上一站"
                  className="icon-anim-btn icon-anim-arrow-left p-1 rounded-md text-t-text-2 hover:bg-t-elevated hover:text-t-text disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!nextStep}
                  onClick={() => nextStep && jumpToStep(nextStep)}
                  title={nextStep ? `下一站：${nextStep.title}` : '已是末站'}
                  aria-label="下一站"
                  className="icon-anim-btn icon-anim-arrow-right p-1 rounded-md text-t-text-2 hover:bg-t-elevated hover:text-t-text disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-3.5 bg-t-border mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  aria-label="关闭节点详情"
                  title="关闭节点详情"
                  onClick={() => {
                    setExpandedStepId(null);
                    onHighlightStep?.(null);
                  }}
                  className="icon-anim-btn icon-anim-close p-1 rounded-md text-t-muted hover:bg-t-elevated hover:text-t-text transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Inspector Hero Station Identity */}
            <div
              className="px-4 py-3.5 border-b border-t-border shrink-0"
              style={{
                backgroundImage: `radial-gradient(ellipse 90% 100% at 0% 0%, color-mix(in srgb, ${statusAccent} ${isDark ? '14%' : '8%'}, transparent), transparent 72%)`,
              }}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                    step.status === 'pending'
                      ? 'bg-t-surface text-t-text-3 border-[1.5px] border-t-border-strong'
                      : isPaused
                      ? 'bg-t-elevated text-t-muted border-[1.5px] border-dashed border-t-border-strong'
                      : 'border-[1.75px]'
                  }`}
                  style={
                    step.status !== 'pending' && !isPaused
                      ? {
                          backgroundImage: `radial-gradient(circle at 30% 25%, color-mix(in srgb, ${statusAccent} ${isDark ? '24%' : '15%'}, var(--t-surface)), color-mix(in srgb, ${statusAccent} ${isDark ? '12%' : '7%'}, var(--t-surface)))`,
                          borderColor: statusAccent,
                          color: dialTextColor,
                        }
                      : undefined
                  }
                >
                  {String(step.index).padStart(2, '0')}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-[14.5px] font-bold text-t-text leading-snug tracking-tight">
                      {step.title}
                    </h3>
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold shrink-0 whitespace-nowrap"
                      style={{
                        color: statusPillColor,
                        backgroundColor: `color-mix(in srgb, ${statusPillColor} ${isDark ? '20%' : '11%'}, var(--t-surface))`,
                      }}
                    >
                      {isCompleted ? (
                        <Check className="w-3 h-3 shrink-0" />
                      ) : (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: statusPillColor }}
                        />
                      )}
                      {getStatusText(step)}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-t-text-2">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <User className="w-3 h-3 text-t-muted shrink-0" />
                      <span>
                        {step.assigneeName}
                        {step.isMyStep ? '（我）' : ''}
                      </span>
                    </span>
                    <span className={`inline-flex items-center gap-1 font-medium ${meta.textClass}`}>
                      <NodeIcon className="w-3 h-3 shrink-0" />
                      <span>{meta.label}</span>
                    </span>
                    {step.branchLabel && (
                      <span className="inline-flex items-center gap-1 text-t-muted">
                        <GitBranch className="w-3 h-3 shrink-0" />
                        <span>{step.branchLabel}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* Prioritized Editorial Dossier Body — outcomes first, side-by-side duties, zero nested bordered cards */}
        {(() => {
          const dossierBody = (
            <>
          {/* 1. Primary Outcomes & Signals FIRST for instant scanning */}
          {step.outputSummary && (
            <div
              className="rounded-md border-l-2 px-2.5 py-2"
              style={{
                borderLeftColor: pt.ok,
                backgroundColor: `color-mix(in srgb, ${pt.ok} ${isDark ? '12%' : '6%'}, var(--t-surface))`,
              }}
            >
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold text-t-ok">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>完成回执</span>
                </span>
                {step.completedAt && (
                  <span className="font-mono text-[10px] tabular-nums text-t-muted">
                    {step.completedAt}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[12px] font-medium leading-[1.5] text-t-text">
                {step.outputSummary}
              </p>
            </div>
          )}

          {showAiOutput && (
            <div
              className="rounded-md border-l-2 px-2.5 py-2"
              style={{
                borderLeftColor: pt.accent,
                backgroundColor: `color-mix(in srgb, ${pt.accent} ${isDark ? '12%' : '5.5%'}, var(--t-surface))`,
              }}
            >
              <div className="flex items-center gap-1 text-[10.5px] font-semibold text-t-accent">
                <Cpu className="w-3 h-3 shrink-0" />
                <span>阶段产出</span>
              </div>
              <p className="mt-1 text-[12px] leading-[1.5] text-t-text">
                {step.aiOutput}
              </p>
            </div>
          )}

          {step.pauseReason && (
            <div
              className="rounded-md border-l-2 px-2.5 py-2"
              style={{
                borderLeftColor: pt.warn,
                backgroundColor: `color-mix(in srgb, ${pt.warn} ${isDark ? '13%' : '7%'}, var(--t-surface))`,
              }}
            >
              <div className="flex items-center gap-1 text-[10.5px] font-semibold text-t-warn">
                <Pause className="w-3 h-3 shrink-0" />
                <span>暂停原因</span>
              </div>
              <p className="mt-1 text-[12px] leading-[1.5] text-t-text">
                {step.pauseReason}
              </p>
            </div>
          )}

          {/* 2. AI & Human Execution Duties — compact paired strip */}
          {(showAiRoleTask || showHumanTask) && (
            <div
              className={`rounded-md bg-t-elevated/45 px-2.5 py-2 ${
                !isInspector && showAiRoleTask && showHumanTask
                  ? 'grid grid-cols-1 @[360px]/flow:grid-cols-2 gap-x-3 gap-y-2'
                  : 'space-y-2'
              }`}
            >
              {showAiRoleTask && (
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-[10.5px] font-semibold text-t-accent">
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>AI 协同职责</span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-[1.48] text-t-text-2">
                    {step.aiRoleTask}
                  </p>
                </div>
              )}

              {showHumanTask && (
                <div
                  className={`min-w-0 ${
                    !isInspector && showAiRoleTask
                      ? '@[360px]/flow:border-l @[360px]/flow:border-t-border/50 @[360px]/flow:pl-3'
                      : ''
                  }`}
                >
                  <div className="flex items-center gap-1 text-[10.5px] font-semibold text-t-text-2">
                    <User className="w-3 h-3 text-t-text-3 shrink-0" />
                    <span>
                      {role === 'executor' && !litigationAllVisible ? '交付要求' : '人工节点任务'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-[1.48] text-t-text-2">
                    {step.humanTask}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 3. Timing & Dwell SLA Telemetry — clean single-row bar */}
          {showTimingBlock && (
            <div className="pt-0.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-t-text-2 shrink-0">
                  <Clock className="w-3 h-3 text-t-muted shrink-0" />
                  <span>节拍与耗时</span>
                </span>
                <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums min-w-0 truncate">
                  {step.dwellHours && step.expectedHours ? (
                    <>
                      <span className="text-t-text font-semibold">
                        {step.dwellHours}h / {step.expectedHours}h
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${
                          isOverrun
                            ? isBlocked
                              ? 'bg-t-danger-soft text-t-danger'
                              : 'bg-t-warn-soft text-t-warn'
                            : 'bg-t-ok-soft text-t-ok'
                        }`}
                      >
                        {isOverrun ? `+${overrunHours}h 超时` : `${dwellPct}% 正常`}
                      </span>
                      {step.completedAt && !step.outputSummary && (
                        <span className="text-t-muted">{step.completedAt}</span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="text-t-text font-medium">
                        {step.completedAt || step.durationLabel || (isCompleted ? '已归档' : getStatusText(step))}
                      </span>
                      {step.completedAt && step.durationLabel && (
                        <>
                          <span aria-hidden="true" className="text-t-muted">
                            ·
                          </span>
                          <span className="text-t-muted">{step.durationLabel}</span>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>

              {Boolean(step.dwellHours && step.expectedHours) && (
                <div className="h-1 w-full rounded-full bg-t-elevated overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${dwellPct}%`,
                      backgroundColor: isOverrun
                        ? isBlocked
                          ? pt.danger
                          : pt.warn
                        : pt.ok,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* 4. Attachments List */}
          {step.attachments && step.attachments.length > 0 && (
            <div className="pt-1 border-t border-t-border/40 space-y-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-semibold text-t-text-2">关联文件</span>
                <span className="font-mono text-[10px] text-t-muted tabular-nums">
                  {step.attachments.length} 份
                </span>
              </div>
              <div className="space-y-0.5">
                {step.attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 -mx-1.5 hover:bg-t-subtle/65 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 text-[11.5px] font-medium text-t-text">
                      <AttachmentTypeIcon name={att.name} className="w-4 h-4" />
                      <span className="truncate">{att.name}</span>
                    </span>
                    {att.sizeLabel && (
                      <span className="font-mono text-[10.5px] tabular-nums text-t-muted shrink-0">
                        {att.sizeLabel}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. Recorded Pre-review Note */}
          {step.preReview && (
            <div
              className="rounded-md border-l-2 px-2.5 py-2"
              style={{
                borderLeftColor: pt.accent,
                backgroundColor: `color-mix(in srgb, ${pt.accent} ${isDark ? '10%' : '5%'}, var(--t-surface))`,
              }}
            >
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-semibold text-t-accent">审批预审意见</span>
                <span className="font-mono tabular-nums text-t-muted">
                  {step.preReview.byName} · {step.preReview.at}
                </span>
              </div>
              <p className="mt-1 text-[12px] leading-[1.5] text-t-text">
                {step.preReview.note}
              </p>
            </div>
          )}

          {/* Pre-review Composer */}
          {stepCanPreReview && (
            <div className="pt-1.5 border-t border-t-border/40 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-semibold text-t-accent">审批人预审批注</span>
                <span className="text-t-muted">留痕不改变当前站序</span>
              </div>
              <div className="flex items-end gap-1.5">
                <textarea
                  aria-label="预审意见"
                  value={preReviewDraft}
                  onChange={(event) => setPreReviewDraft(event.target.value)}
                  rows={2}
                  placeholder="提前录入重点审核意见..."
                  className="flex-1 resize-none rounded-md border border-t-border-strong/70 bg-t-subtle/40 px-2.5 py-1.5 text-xs text-t-text outline-none focus:border-t-accent focus:bg-t-surface transition-colors"
                />
                <button
                  type="button"
                  disabled={savingPreReview || !preReviewDraft.trim()}
                  onClick={async () => {
                    setSavingPreReview(true);
                    setPreReviewError(null);
                    try {
                      await onPreReview?.(step.id, preReviewDraft.trim());
                      setPreReviewDraft('');
                    } catch (err) {
                      setPreReviewError(
                        err instanceof Error ? err.message : '预审意见提交失败'
                      );
                    } finally {
                      setSavingPreReview(false);
                    }
                  }}
                  className="shrink-0 px-3 py-1.5 text-[11px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover disabled:bg-t-border-strong rounded-md cursor-pointer transition-colors"
                >
                  预审
                </button>
              </div>
              {preReviewError && (
                <p role="alert" className="text-[11px] text-t-danger">
                  {preReviewError}
                </p>
              )}
            </div>
          )}

          {/* Empty Fallback when future station has minimal copy */}
          {!showAiRoleTask &&
            !showHumanTask &&
            !showAiOutput &&
            !step.outputSummary &&
            !step.pauseReason &&
            !showTimingBlock &&
            !(step.attachments && step.attachments.length > 0) &&
            !step.preReview && (
              <div className="py-3 text-center text-[11.5px] text-t-muted">
                站点推进至此环节后将实时同步执行详情与产出文件
              </div>
            )}
            </>
          );
          return isInspector ? (
            <OverlayScrollArea className="flex-1" viewportClassName="px-4 py-3 text-xs space-y-2.5">
              {dossierBody}
            </OverlayScrollArea>
          ) : (
            <div className="px-3.5 py-2.5 text-xs space-y-2.5">
              {dossierBody}
            </div>
          );
        })()}

        {/* Clean Grounded Action Footer */}
        {showFooter && (
          <div
            className={
              isInspector
                ? 'shrink-0 px-4 py-2.5 border-t border-t-border/60 bg-t-subtle/40 flex flex-wrap items-center justify-between gap-2'
                : 'px-3.5 py-2 border-t border-t-border/45 flex items-center justify-between gap-2'
            }
          >
            {step.externalAction && onOpenExternalStep ? (
              <button
                type="button"
                onClick={() => onOpenExternalStep(step)}
                className="icon-anim-btn icon-anim-external inline-flex items-center justify-center gap-1.5 px-2 py-1 -ml-1.5 text-[11.5px] font-medium text-t-text-2 hover:text-t-accent hover:bg-t-subtle/75 rounded-md cursor-pointer transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>{step.externalAction.label}</span>
              </button>
            ) : !isInspector ? (
              <button
                type="button"
                aria-label="关闭节点详情"
                title="关闭节点详情"
                onClick={() => {
                  setExpandedStepId(null);
                  onHighlightStep?.(null);
                }}
                className="icon-anim-btn icon-anim-chevron-up inline-flex items-center gap-1 text-[11px] font-medium text-t-muted hover:text-t-text transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>收起详情</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 min-w-0 text-[11px] text-t-muted">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: statusAccent }}
                />
                <span className="truncate">同步本节点上下文至对话</span>
              </span>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {!isInspector && step.externalAction && onOpenExternalStep && (
                <button
                  type="button"
                  aria-label="关闭节点详情"
                  title="关闭节点详情"
                  onClick={() => {
                    setExpandedStepId(null);
                    onHighlightStep?.(null);
                  }}
                  className="icon-anim-btn icon-anim-chevron-up inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium text-t-muted hover:text-t-text hover:bg-t-subtle/75 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>收起</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              )}

              {onGuideToChat && (
                <button
                  type="button"
                  onClick={() => onGuideToChat(step, getSuggestedRoleForStep(step))}
                  className="group/guide inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-md cursor-pointer transition-all hover:brightness-95 shrink-0 whitespace-nowrap"
                  style={{
                    color: dialTextColor ?? (isPaused ? 'var(--t-text-2)' : pt.accent),
                    backgroundColor: `color-mix(in srgb, ${statusAccent} ${
                      isDark ? '18%' : '10%'
                    }, transparent)`,
                  }}
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                  <span>{getGuideLabelForStep(step)}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-80 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/guide:translate-x-[1.5px] group-hover/guide:-translate-y-[1.5px]" />
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderStationPlate = (
    step: WorkflowStep,
    options: {
      compactParallel?: boolean;
      trackColor?: string;
    } = {}
  ) => {
    const {
      compactParallel = false,
      trackColor = lineIdentity.color,
    } = options;
    const isCompleted = step.status === 'completed';
    const isBlocked = step.status === 'blocked';
    const isStalled = step.status === 'stalled';
    const isPaused = step.status === 'paused';
    const isRolledBack = step.status === 'rolled_back';
    const isActive = step.status === 'active';
    const isAwaiting = step.status === 'awaiting_approval';
    const isCurrentTrain = isActionableStatus(step.status);
    const isRollbackTargetPreview = rollbackPreviewTargetId === step.id;
    const isCrossHighlighted = highlightedStepId === step.id;
    const isCrossPulsing = crossPulseId === step.id;
    const pulseInfo = transitionPulses[step.id];
    const isExpanded = expandedStepId === step.id;
    const isInlineExpanded = !isWideStage && isExpanded;
    const meta = getNodeTypeMeta(step.nodeType);

    const showMeSuffix =
      step.isMyStep &&
      !step.assigneeName.includes('（我）') &&
      !step.assigneeName.includes('(我)');

    const isRoleStation =
      role === 'approver' && !step.isMyStep && step.status === 'awaiting_approval';

    const liveContext = isCurrentTrain
      ? step.aiOutput || step.humanTask || step.aiRoleTask || step.pauseReason
      : undefined;

    const timeText =
      step.dwellHours && step.expectedHours && isCurrentTrain
        ? `滞站 ${step.dwellHours}h / 标时 ${step.expectedHours}h`
        : step.completedAt || step.durationLabel;

    const heroAccentColor = isBlocked
      ? pt.danger
      : isAwaiting || isStalled
      ? pt.warn
      : isPaused
      ? pt.muted
      : pt.accent;
    const detailAccentColor = isBlocked
      ? pt.danger
      : isAwaiting || isStalled
      ? pt.warn
      : isCompleted
      ? trackColor
      : pt.accent;
    const solidHeroBadgeDarkText = isBrightHex(heroAccentColor);

    const isSelected = isCrossHighlighted || isExpanded;
    const isCardHovered = hoveredStepId === step.id;
    const useBeam = isCurrentTrain && !isRollbackTargetPreview;
    const beamConfig = useBeam
      ? getStationBeamConfig(step.status, {
          paletteId: activePalette.id,
          statusColor: heroAccentColor,
          accentColor: pt.accent,
          branchColor: lineIdentity.branchColor,
          isDark,
          isHovered: isCardHovered,
          isSelected,
        })
      : null;

    const selectedAmbientShadow = `inset 0 1px 0 0 rgba(255, 255, 255, ${
      isDark ? '0.09' : '0.92'
    }), 0 0 0 3px color-mix(in srgb, ${detailAccentColor} ${
      isDark ? '20%' : '11%'
    }, transparent), 0 10px 26px -8px color-mix(in srgb, ${detailAccentColor} ${
      isDark ? '44%' : '26%'
    }, transparent)`;

    const beamWrapperShadow =
      useBeam && !isPaused && beamConfig
        ? isSelected || isCardHovered
          ? `0 10px 28px -10px color-mix(in srgb, ${heroAccentColor} ${isDark ? '46%' : '32%'}, transparent), 0 4px 14px -6px color-mix(in srgb, ${beamConfig.secondaryColor} ${isDark ? '28%' : '20%'}, transparent)`
          : `0 6px 18px -10px color-mix(in srgb, ${heroAccentColor} ${isDark ? '30%' : '20%'}, transparent), 0 2px 10px -6px color-mix(in srgb, ${beamConfig.secondaryColor} ${isDark ? '20%' : '14%'}, transparent)`
        : undefined;

    const radialWash =
      useBeam && !isPaused && beamConfig
        ? `radial-gradient(ellipse 80% 88% at 8% 0%, color-mix(in srgb, ${heroAccentColor} ${isDark ? '12%' : '5%'}, transparent), transparent 60%), radial-gradient(ellipse 65% 70% at 96% 100%, color-mix(in srgb, ${beamConfig.secondaryColor} ${isDark ? '8%' : '3.5%'}, transparent), transparent 58%)`
        : undefined;

    const heroCardStyle =
      useBeam && !isPaused
        ? {
            backgroundImage: radialWash,
          }
        : undefined;

    const selectedCardStyle =
      isSelected && !useBeam
        ? {
            backgroundImage: `radial-gradient(ellipse 72% 120% at 0% 0%, color-mix(in srgb, ${detailAccentColor} ${isDark ? '14%' : '6.5%'}, transparent), transparent 68%)`,
            borderColor: `color-mix(in srgb, ${detailAccentColor} ${isDark ? '74%' : '62%'}, var(--t-border))`,
            boxShadow: selectedAmbientShadow,
          }
        : undefined;

    const mergedCardStyle = heroCardStyle;

    const hasDwellMetric = Boolean(
      isCurrentTrain && !isPaused && step.dwellHours && step.expectedHours
    );
    const dwellValue = step.dwellHours ?? 0;
    const expectedValue = step.expectedHours ?? 0;
    const slaOverrunHours =
      hasDwellMetric && dwellValue > expectedValue
        ? Number((dwellValue - expectedValue).toFixed(1))
        : 0;
    const slaRatioPct =
      hasDwellMetric && expectedValue > 0
        ? Math.round((dwellValue / expectedValue) * 100)
        : 0;
    const slaBenchmarkPosPct =
      hasDwellMetric && dwellValue > expectedValue
        ? Math.max(22, Math.min(84, Math.round((expectedValue / dwellValue) * 100)))
        : 100;
    const slaNormalFillPct = hasDwellMetric
      ? dwellValue > expectedValue
        ? slaBenchmarkPosPct
        : Math.min(100, Math.max(8, slaRatioPct))
      : 0;

    const outerPlateSurfaceClass = isRollbackTargetPreview
      ? 'bg-t-accent-soft border border-dashed border-t-accent'
      : isSelected
      ? 'bg-t-surface border'
      : isCompleted
      ? 'bg-t-surface/85 border border-t-border/80 shadow-2xs hover:bg-t-surface hover:border-t-border-strong'
      : 'bg-t-shell/65 dark:bg-t-surface/45 border border-dashed border-t-border-strong/65 hover:border-t-border-strong hover:bg-t-surface/90';

    const NodeIcon =
      step.nodeType === 'AI' ? Cpu : step.nodeType === 'AI_HUMAN' ? Sparkles : User;

    const toggleExpand = () => {
      const next = expandedStepId === step.id ? null : step.id;
      internalHighlightRef.current = next;
      setExpandedStepId(next);
      onHighlightStep?.(next);
    };

    const cardNode = (
      <div
        ref={(el) => {
          stationRefs.current[step.id] = el;
        }}
        data-step-id={step.id}
        data-step-status={step.status}
        onMouseEnter={() => setHoveredStepId(step.id)}
        onMouseLeave={() => setHoveredStepId((curr) => (curr === step.id ? null : curr))}
        onClick={toggleExpand}
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleExpand();
          }
        }}
        style={mergedCardStyle}
        className={`relative w-full rounded-none bg-transparent cursor-pointer focus-visible:outline-none px-3.5 py-2.5 ${
          pulseInfo ? 'animate-card-transition-glow' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {compactParallel && step.branchLabel && (
                <span
                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold leading-none shrink-0"
                  style={{ color: trackColor }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: trackColor }}
                  />
                  <span>{step.branchLabel.split(' · ')[0]}</span>
                </span>
              )}
              <span
                className={`leading-snug ${
                  isCurrentTrain && !isPaused
                    ? 'text-[14px] font-bold text-t-text tracking-tight'
                    : isCompleted
                    ? 'text-[13px] font-semibold text-t-text'
                    : 'text-[13px] font-medium text-t-text-2'
                }`}
              >
                {step.title}
              </span>

              {step.isAddedSign && (
                <span className="text-[10px] font-medium text-t-warn shrink-0">
                  · {step.isAddedSign === 'pre' ? '前加签' : '后加签'}
                </span>
              )}

              {pulseInfo && (
                <span className="text-[10px] font-semibold text-t-accent animate-panel-enter whitespace-nowrap">
                  · {pulseInfo.origin === 'blocked' ? '已解阻' : '已流转'}
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-t-muted">
              {isRoleStation && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-t-accent-soft text-t-accent leading-none">
                  待我{role === 'approver' ? '审' : '办'}
                </span>
              )}
              <span className={`truncate ${isCurrentTrain ? 'text-t-text font-medium' : 'text-t-text-2'}`}>
                {step.assigneeName}
                {showMeSuffix ? '（我）' : ''}
              </span>
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap ${
                  !isCompleted && !isCurrentTrain
                    ? 'text-t-text-3 font-normal'
                    : `font-medium ${meta.textClass}`
                }`}
              >
                {step.nodeType === 'AI' && isCurrentTrain && !isPaused ? (
                  <span className="inline-flex items-end gap-[1.5px] h-2.5" aria-hidden="true">
                    <span className="w-[2px] h-2 rounded-full bg-t-accent animate-ai-eq-1" />
                    <span className="w-[2px] h-2.5 rounded-full bg-t-accent animate-ai-eq-2" />
                    <span className="w-[2px] h-1.5 rounded-full bg-t-accent animate-ai-eq-3" />
                  </span>
                ) : (
                  <NodeIcon className="w-3 h-3 shrink-0" />
                )}
                <span>{meta.label}</span>
              </span>
              {timeText && !hasDwellMetric && (
                <span className="font-mono text-[10.5px] tabular-nums text-t-muted whitespace-nowrap">
                  {timeText}
                </span>
              )}
            </div>
          </div>

          {isCurrentTrain && !isPaused ? (
            <span
              className={`inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap h-6 px-2.5 rounded-md text-[10.5px] font-bold leading-none transition-transform duration-150 ${
                isCardHovered ? 'scale-[1.03]' : ''
              } ${solidHeroBadgeDarkText ? 'text-zinc-950' : 'text-white'}`}
              style={{
                backgroundColor: heroAccentColor,
                boxShadow: `0 3px 12px -2px color-mix(in srgb, ${heroAccentColor} 52%, transparent)`,
              }}
            >
              {isBlocked && <AlertTriangle className="w-3 h-3" />}
              {isStalled && <Hourglass className="w-3 h-3" />}
              {isRolledBack && <RotateCcw className="w-3 h-3" />}
              {isAwaiting && <BellRing className="w-3 h-3" />}
              {isActive && <Clock className="w-3 h-3" />}
              <span>{getStatusText(step)}</span>
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 shrink-0 whitespace-nowrap py-0.5 text-[10.5px] font-medium leading-none ${
                isCompleted ? 'text-t-ok' : 'text-t-muted'
              }`}
            >
              {isCompleted && <Check className="w-3 h-3" />}
              {isPaused && <Pause className="w-3 h-3" />}
              <span>{getStatusText(step)}</span>
              <ChevronDown
                className={`w-3 h-3 text-t-muted transition-all duration-150 ${
                  isExpanded
                    ? 'rotate-180 opacity-80'
                    : 'opacity-0 group-hover/plate:opacity-70'
                }`}
              />
            </span>
          )}
        </div>

        {hasDwellMetric && (
          <div className="mt-2.5 pt-2 border-t border-t-border/45 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isBlocked
                      ? 'bg-t-danger animate-led-blink-red'
                      : slaOverrunHours > 0
                      ? 'bg-t-warn animate-led-pulse-amber'
                      : 'bg-t-accent animate-led-breathe-blue'
                  }`}
                />
                <span
                  className="font-bold"
                  style={{ color: isDark ? heroAccentColor : `color-mix(in srgb, ${heroAccentColor} 88%, #09090B)` }}
                >
                  滞站 {dwellValue}h
                </span>
                <span className="text-t-muted">/ 标时 {expectedValue}h</span>
              </span>
              <span
                className={`font-semibold shrink-0 ${
                  slaOverrunHours > 0
                    ? isBlocked
                      ? 'text-t-danger'
                      : 'text-t-warn'
                    : 'text-t-ok'
                }`}
              >
                {slaOverrunHours > 0 ? `+${slaOverrunHours}h 超时 · ${slaRatioPct}%` : `${slaRatioPct}% 节奏正常`}
              </span>
            </div>

            <div className="relative h-2 w-full rounded-full bg-t-elevated overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 rounded-l-full"
                style={{
                  width: `${slaNormalFillPct}%`,
                  backgroundColor: slaOverrunHours > 0
                    ? `color-mix(in srgb, ${heroAccentColor} 64%, var(--t-surface))`
                    : heroAccentColor,
                }}
              />
              {slaOverrunHours > 0 && (
                <div
                  className="absolute inset-y-0 right-0 rounded-r-full animate-sla-surge"
                  style={{
                    left: `${slaNormalFillPct}%`,
                    backgroundImage: `linear-gradient(90deg, ${heroAccentColor}, ${pt.danger}, ${heroAccentColor})`,
                  }}
                />
              )}
              {slaOverrunHours > 0 && (
                <span
                  aria-hidden="true"
                  title={`标时基线 ${expectedValue}h`}
                  className="absolute inset-y-0 w-[2.5px] bg-t-surface z-10 shadow-[0_0_4px_rgba(0,0,0,0.28)]"
                  style={{ left: `${slaBenchmarkPosPct}%` }}
                />
              )}
            </div>
          </div>
        )}

        {liveContext && !isInlineExpanded && (
          <div className="mt-2.5 pt-2.5 pb-0.5 border-t border-t-border/45 space-y-1.5">
            {step.nodeType !== 'HUMAN' && (
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-t-accent">
                  <span className="inline-flex items-end gap-[1.5px] h-2.5" aria-hidden="true">
                    <span className="w-[2px] h-2 rounded-full bg-t-accent animate-ai-eq-1" />
                    <span className="w-[2px] h-2.5 rounded-full bg-t-accent animate-ai-eq-2" />
                    <span className="w-[2px] h-1.5 rounded-full bg-t-accent animate-ai-eq-3" />
                  </span>
                  <span>{step.nodeType === 'AI' ? 'AI 引擎自动流转' : 'AI 引擎已就绪 · 待决策'}</span>
                </span>
                <div className="relative h-[2px] w-16 rounded-full bg-t-accent/15 overflow-hidden shrink-0" aria-hidden="true">
                  <span className="absolute inset-y-0 w-7 rounded-full bg-t-accent/80 animate-ai-stream" />
                </div>
              </div>
            )}
            <p className="text-[11.5px] leading-relaxed text-t-text-2 line-clamp-2">
              {liveContext}
            </p>
          </div>
        )}
      </div>
    );

    const hasInlineQuickFooter = Boolean(
      useBeam && !isPaused && !isInlineExpanded && (onGuideToChat || (step.externalAction && onOpenExternalStep))
    );

    const quickFooterNode = hasInlineQuickFooter ? (
      <div
        onMouseEnter={() => setHoveredStepId(step.id)}
        onMouseLeave={() => setHoveredStepId((curr) => (curr === step.id ? null : curr))}
        className="px-3.5 py-2.5 border-t border-t-border/45 flex items-center justify-between gap-2 text-[10.5px]"
      >
        <button
          type="button"
          onClick={toggleExpand}
          className="icon-anim-btn icon-anim-chevron-down inline-flex items-center gap-1 text-t-muted hover:text-t-text font-medium transition-colors cursor-pointer"
        >
          <span>{isExpanded ? '收起详情' : '节点详情'}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {step.externalAction && onOpenExternalStep && (
            <button
              type="button"
              onClick={() => onOpenExternalStep(step)}
              className="icon-anim-btn icon-anim-external inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium text-t-text-2 hover:text-t-text hover:bg-t-elevated/60 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span>{step.externalAction.label}</span>
            </button>
          )}
          {onGuideToChat && (
            <button
              type="button"
              onClick={() => onGuideToChat(step, getSuggestedRoleForStep(step))}
              className="group/guide inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold transition-all cursor-pointer hover:brightness-95"
              style={{
                color: isDark
                  ? heroAccentColor
                  : `color-mix(in srgb, ${heroAccentColor} 88%, #09090B)`,
                backgroundColor: `color-mix(in srgb, ${heroAccentColor} ${
                  isDark ? '16%' : '9%'
                }, transparent)`,
              }}
            >
              <MessageSquare className="w-3 h-3 shrink-0" />
              <span>{getGuideLabelForStep(step)}</span>
              <ArrowUpRight className="w-3 h-3 shrink-0 opacity-80 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/guide:translate-x-[1.5px] group-hover/guide:-translate-y-[1.5px]" />
            </button>
          )}
        </div>
      </div>
    ) : null;

    const innerFrameBorderColor = !isPaused
      ? `color-mix(in srgb, ${isSelected ? detailAccentColor : heroAccentColor} ${
          isSelected || isCardHovered ? (isDark ? '42%' : '30%') : isDark ? '24%' : '18%'
        }, var(--t-border))`
      : isInlineExpanded
      ? `color-mix(in srgb, ${detailAccentColor} ${isDark ? '74%' : '62%'}, var(--t-border))`
      : undefined;

    const pausedBeamStyle =
      isPaused && isInlineExpanded
        ? {
            borderColor: `color-mix(in srgb, ${detailAccentColor} ${isDark ? '74%' : '62%'}, var(--t-border))`,
            boxShadow: selectedAmbientShadow,
          }
        : undefined;

    const beamExpandStartHeight =
      useBeam && !isPaused && (liveContext || onGuideToChat || (step.externalAction && onOpenExternalStep))
        ? 56
        : 0;

    if (useBeam && beamConfig) {
      return (
        <div
          ref={(el) => {
            plateBoxRefs.current[step.id] = el;
          }}
          className="relative z-20 flex-1 min-w-0"
        >
          <BorderBeam
            size="md"
            colorVariant={beamConfig.colorVariant}
            strength={beamConfig.strength}
            duration={beamConfig.duration}
            active={beamConfig.active}
            staticColors={beamConfig.staticColors}
            hueRange={beamConfig.hueRange}
            brightness={isDark ? undefined : 1.04}
            saturation={isDark ? undefined : 1.85}
            borderRadius={12}
            theme={isDark ? 'dark' : 'light'}
            data-beam-status={step.status}
            data-beam-active={beamConfig.active ? 'true' : 'false'}
            style={{
              ...(beamConfig.beamVars as CSSProperties),
              boxShadow: beamWrapperShadow,
            }}
            className={`w-full rounded-xl transition-transform duration-150 ${
              !isInlineExpanded && !isPaused && isCardHovered ? '-translate-y-[1px]' : ''
            } ${
              isCrossPulsing && !isInlineExpanded ? 'ring-2 ring-t-accent/55' : ''
            }`}
          >
            <div
              style={
                !isPaused
                  ? {
                      border: `1px solid ${innerFrameBorderColor}`,
                    }
                  : pausedBeamStyle
              }
              className={`w-full rounded-xl overflow-hidden transition-[border-color,box-shadow,background-color] duration-150 ${
                isPaused
                  ? isInlineExpanded
                    ? 'border bg-t-surface'
                    : 'bg-t-elevated/90 border border-dashed border-t-border-strong'
                  : 'bg-t-surface'
              }`}
            >
              {cardNode}
              {quickFooterNode}
              {isInlineExpanded && (
                <SmoothExpandSection initialHeight={beamExpandStartHeight}>
                  {renderNodeDetailPanel(step, 'inline')}
                </SmoothExpandSection>
              )}
            </div>
          </BorderBeam>
        </div>
      );
    }

    return (
      <div
        ref={(el) => {
          plateBoxRefs.current[step.id] = el;
        }}
        style={selectedCardStyle}
        className={`group/plate relative z-20 flex-1 min-w-0 rounded-xl overflow-hidden transition-[border-color,box-shadow,background-color] duration-150 ${outerPlateSurfaceClass} ${
          isCrossPulsing && !isInlineExpanded ? 'ring-2 ring-t-accent/55' : ''
        }`}
      >
        {cardNode}
        {isInlineExpanded && (
          <SmoothExpandSection>{renderNodeDetailPanel(step, 'inline')}</SmoothExpandSection>
        )}
      </div>
    );
  };

  const tooltipPos = useMemo(() => {
    if (!hoveredConnector) return null;
    const rootRect = stageRootRef.current?.getBoundingClientRect();
    const containerW =
      rootRect && rootRect.width > 0
        ? rootRect.width
        : typeof window !== 'undefined'
        ? window.innerWidth
        : 1280;
    const containerH =
      rootRect && rootRect.height > 0
        ? rootRect.height
        : typeof window !== 'undefined'
        ? window.innerHeight
        : 800;
    const width = Math.min(264, Math.max(200, containerW - 20));
    const height = 118;
    const relX = rootRect ? hoveredConnector.clientX - rootRect.left : hoveredConnector.clientX;
    const relY = rootRect ? hoveredConnector.clientY - rootRect.top : hoveredConnector.clientY;

    const placeLeft = relX + 14 + width > containerW - 10;
    const rawLeft = placeLeft ? relX - width - 14 : relX + 14;
    const left = Math.max(10, Math.min(rawLeft, containerW - width - 10));

    const placeBelow = relY < 132;
    const rawTop = placeBelow ? relY + 18 : relY - 36;
    const top = Math.max(10, Math.min(rawTop, containerH - height - 10));

    return { left, top, width };
  }, [hoveredConnector]);

  const glowFilterId = `flow-glow-${workflow.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isBlockedWorkflow = workflow.stage === 'blocked' || workflow.engineState === 'blocked';
  const frontierAccent = isBlockedWorkflow
    ? pt.danger
    : workflow.stage === 'completed'
    ? pt.ok
    : lineIdentity.color;
  const lineBadgeDarkText = isBrightHex(lineIdentity.color);
  const frontierBadgeDarkText = isBrightHex(frontierAccent);

  return (
    <div ref={stageRootRef} className="flex flex-col h-full bg-t-shell relative">
      {/* Crisp Architectural Header + High-Contrast HUD Milestone Strip */}
      <div
        className="border-b border-t-border bg-t-surface relative shrink-0"
        style={{
          backgroundImage: `radial-gradient(ellipse 68% 95% at 12% 0%, color-mix(in srgb, ${frontierAccent} ${isDark ? '18%' : '10%'}, transparent), transparent 70%)`,
        }}
      >
        <div className="px-4 pt-2.5 pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-2.5 py-0.5 text-[11px] font-bold rounded-md shrink-0 whitespace-nowrap shadow-xs ${
                lineBadgeDarkText ? 'text-zinc-950' : 'text-white'
              }`}
              style={{
                backgroundColor: lineIdentity.color,
                boxShadow: `0 3px 10px -2px color-mix(in srgb, ${lineIdentity.color} 45%, transparent)`,
              }}
            >
              {lineIdentity.code}
            </span>
            <h2 className="text-[14px] font-bold tracking-tight text-t-text truncate">
              {lineIdentity.lineName}
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-semibold shrink-0 whitespace-nowrap ${
                isBlockedWorkflow
                  ? frontierBadgeDarkText
                    ? 'text-zinc-950'
                    : 'text-white'
                  : workflow.stage === 'completed'
                  ? 'bg-t-ok-soft text-t-ok'
                  : 'bg-t-accent-soft text-t-accent'
              }`}
              style={
                isBlockedWorkflow
                  ? {
                      backgroundColor: pt.danger,
                      boxShadow: `0 2px 10px -2px color-mix(in srgb, ${pt.danger} 45%, transparent)`,
                    }
                  : undefined
              }
            >
              {workflow.engineState === 'running' || workflow.engineState === 'stalled' ? (
                <span className="inline-flex items-end gap-[1.5px] h-2.5" aria-hidden="true">
                  <span className="w-[2px] h-1.5 rounded-full animate-ai-eq-1" style={{ backgroundColor: frontierAccent }} />
                  <span className="w-[2px] h-2.5 rounded-full animate-ai-eq-2" style={{ backgroundColor: frontierAccent }} />
                  <span className="w-[2px] h-2 rounded-full animate-ai-eq-3" style={{ backgroundColor: frontierAccent }} />
                </span>
              ) : (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isBlockedWorkflow
                      ? frontierBadgeDarkText
                        ? '#09090B'
                        : '#FFFFFF'
                      : frontierAccent,
                  }}
                />
              )}
              {engineBadge.label}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div
              role="tablist"
              aria-label="右栏视图切换"
              className="inline-flex items-center p-0.5 rounded-lg bg-t-elevated border border-t-border"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeRightView === 'flow'}
                onClick={() => setActiveRightView('flow')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-md transition-all whitespace-nowrap cursor-pointer ${
                  activeRightView === 'flow'
                    ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                    : 'text-t-text-2 hover:text-t-text font-normal'
                }`}
              >
                <TrainFront
                  className="w-3 h-3"
                  style={activeRightView === 'flow' ? { color: frontierAccent } : undefined}
                />
                <span>轨道图</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeRightView === 'gantt'}
                onClick={() => setActiveRightView('gantt')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-md transition-all whitespace-nowrap cursor-pointer ${
                  activeRightView === 'gantt'
                    ? 'bg-t-surface text-t-text font-semibold shadow-2xs'
                    : 'text-t-text-2 hover:text-t-text font-normal'
                }`}
              >
                <CalendarRange
                  className="w-3 h-3"
                  style={activeRightView === 'gantt' ? { color: frontierAccent } : undefined}
                />
                <span>工期甘特图</span>
                {durationSummary.overrunCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[15px] h-[15px] px-1 rounded-full bg-t-danger-soft text-t-danger font-mono text-[9.5px] font-bold leading-none">
                    {durationSummary.overrunCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Compact Schedule Summary & Slim Kinetic Milestone Rail */}
        <div className="mx-4 mb-2 px-3 py-1.5 rounded-xl bg-t-shell/75 border border-t-border space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-t-text">
              {displaySteps.length === 0 ? (
                <span className="text-t-muted truncate">
                  暂无{role === 'approver' ? '审批' : '执行'}站点
                </span>
              ) : isZeroState ? (
                <span className="flex items-center gap-1.5 min-w-0 truncate text-t-text-2">
                  <TrainFront
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: frontierAccent }}
                  />
                  <span className="font-semibold text-t-text shrink-0">00 待启动</span>
                  {displaySteps[0] && (
                    <>
                      <ArrowRight className="w-3 h-3 text-t-muted shrink-0" />
                      <span className="truncate">
                        {String(displaySteps[0].index).padStart(2, '0')} {displaySteps[0].title}
                      </span>
                    </>
                  )}
                </span>
              ) : workflow.stage === 'completed' || completedCount === displaySteps.length ? (
                <span className="flex items-center gap-1.5 min-w-0 font-semibold text-t-ok truncate">
                  <TrainFront
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: frontierAccent }}
                  />
                  <span className="truncate">
                    {role === 'manager' || litigationAllVisible
                      ? `${terminalStation?.title} · 全线归档`
                      : `${displaySteps.length} 站已全部过站`}
                  </span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5 min-w-0 truncate text-t-text-2">
                  <Clock className="w-3.5 h-3.5 text-t-muted shrink-0" />
                  <span className="font-mono tabular-nums truncate">
                    累计 {durationSummary.totalActualHours}h / 预计 {durationSummary.totalPlannedHours}h
                  </span>
                  <span
                    className={`font-semibold shrink-0 ${
                      durationSummary.overrunCount > 0 ? 'text-t-danger' : 'text-t-ok'
                    }`}
                  >
                    · {durationSummary.overrunCount > 0 ? `${durationSummary.overrunCount} 站超期` : '节奏受控'}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-2 shrink-0 font-mono tabular-nums">
              <span className="text-[11px] font-medium text-t-muted">
                {completedCount}/{displaySteps.length} 站
              </span>
              <span
                className="text-[15px] font-extrabold leading-none tracking-tight"
                style={{ color: frontierAccent }}
              >
                {progressPercent}%
              </span>
            </div>
          </div>

          {displaySteps.length > 0 && (
            <div className="flex items-center gap-1" aria-label="站序微缩线路条">
              {displaySteps.map((s) => {
                const isCurr = isActionableStatus(s.status);
                const isDone = s.status === 'completed';
                const segColor =
                  s.status === 'blocked'
                    ? pt.danger
                    : s.status === 'stalled' || s.status === 'awaiting_approval'
                    ? pt.warn
                    : s.status === 'paused'
                    ? pt.muted
                    : s.status === 'rolled_back'
                    ? pt.accent
                    : isCurr || isDone
                    ? lineIdentity.color
                    : undefined;
                const stripRailId = `strip-${s.id}`;
                return (
                  <button
                    key={s.id}
                    type="button"
                    title={`${String(s.index).padStart(2, '0')} ${s.title}（${getStatusText(s)}）`}
                    onClick={() => {
                      setActiveRightView('flow');
                      if (foldedStepIdSet.has(s.id)) {
                        setHistoryExpanded(true);
                      }
                      setExpandedStepId(s.id);
                      onHighlightStep?.(s.id);
                      window.requestAnimationFrame(() => {
                        stationRefs.current[s.id]?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'nearest',
                        });
                      });
                    }}
                    onMouseEnter={(e) =>
                      handleHoverConnector(
                        buildConnectorTiming(
                          s,
                          undefined,
                          workflow,
                          `${String(s.index).padStart(2, '0')} ${s.title}`,
                          segColor || pt.muted,
                          stripRailId,
                          e.clientX,
                          e.clientY
                        )
                      )
                    }
                    onMouseMove={(e) => handleMoveConnector(stripRailId, e.clientX, e.clientY)}
                    onMouseLeave={() => handleLeaveConnector(stripRailId)}
                    className="group relative flex-1 py-1 flex items-center cursor-pointer"
                  >
                    <span
                      className={`block w-full rounded-full transition-all duration-150 ${
                        isCurr
                          ? `h-[6px] ${
                              s.status === 'stalled' || s.status === 'awaiting_approval'
                                ? 'animate-stall-halo'
                                : s.status === 'active'
                                ? 'animate-active-halo'
                                : ''
                            }`
                          : isDone
                          ? 'h-[3px] group-hover:h-[4px]'
                          : 'h-[3px] bg-t-elevated group-hover:bg-t-border-strong'
                      }`}
                      style={
                        segColor
                          ? {
                              backgroundColor: isCurr
                                ? segColor
                                : `color-mix(in srgb, ${segColor} ${isDark ? '54%' : '42%'}, var(--t-surface))`,
                            }
                          : undefined
                      }
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main View Area: Full-Height Orbit Flow (+ Wide Inspector) OR Full-Height Gantt Schedule */}
      {activeRightView === 'gantt' ? (
        <WorkflowGanttPanel
          mode="full"
          workflow={workflow}
          steps={displaySteps}
          lineColor={lineIdentity.color}
          branchColors={lineIdentity.extraBranchColors}
          isOpen={true}
          onToggleOpen={() => setActiveRightView('flow')}
          activeStepId={expandedStepId ?? highlightedStepId ?? primaryCurrentStep?.id}
          onSelectStep={(step) => {
            setExpandedStepId(step.id);
            onHighlightStep?.(step.id);
            setActiveRightView('flow');
            window.setTimeout(() => {
              stationRefs.current[step.id]?.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
              });
            }, 40);
          }}
        />
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div ref={flowCanvasWrapRef} className="relative flex-1 min-w-0 flex min-h-0">
            <OverlayScrollArea
              className="flex-1 min-w-0"
              viewportRef={flowScrollRef}
              onViewportScroll={() => setHoveredConnector(null)}
              viewportClassName="@container/flow px-4 pt-4 pb-14 bg-t-shell flow-canvas-dots relative"
              viewportStyle={{
                backgroundImage: `radial-gradient(ellipse 85% 44% at 14% 0%, color-mix(in srgb, ${frontierAccent} ${isDark ? '14%' : '9%'}, transparent), transparent 68%), radial-gradient(circle, color-mix(in srgb, var(--t-text) ${isDark ? '12%' : '10%'}, transparent) 1px, transparent 1px)`,
                backgroundSize: '100% 100%, 20px 20px',
              }}
            >
              <div ref={canvasInnerRef} className="relative space-y-2.5">
          {canvasBox.width > 0 && canvasBox.height > 0 && (
            <svg
              width={canvasBox.width}
              height={canvasBox.height}
              viewBox={`0 0 ${canvasBox.width} ${canvasBox.height}`}
              className="absolute inset-0 z-10 pointer-events-none overflow-visible"
            >
              <defs>
                <filter id={glowFilterId} x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.6" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {routedTracks.map((seg) => {
                const isHovered =
                  hoveredConnector?.id === seg.id ||
                  hoveredStepId === seg.fromStep.id ||
                  hoveredStepId === seg.toStep.id ||
                  (seg.rollbackTargetId &&
                    rollbackPreviewTargetId === seg.rollbackTargetId);

                const isFrontierSegment =
                  isActionableStatus(seg.fromStep.status) ||
                  isActionableStatus(seg.toStep.status);

                const isEnergized =
                  seg.fromStep.status === 'completed' || isFrontierSegment;
                const isAiCompletedFlow =
                  seg.kind !== 'rollback' &&
                  seg.fromStep.status === 'completed' &&
                  seg.fromStep.nodeType === 'AI';
                const coreStrokeWidth = isHovered
                  ? seg.strokeWidth + 1.15
                  : isEnergized
                  ? seg.kind === 'trunk'
                    ? seg.strokeWidth + 0.3
                    : seg.strokeWidth + 0.15
                  : 2;

                return (
                  <g key={seg.id}>
                    {/* Dual-layer Metro Rail Casing (knockout bed + subtle outer rail halo) */}
                    {seg.kind !== 'rollback' && isEnergized && (
                      <>
                        <path
                          d={seg.pathD}
                          fill="none"
                          stroke="var(--t-shell)"
                          strokeWidth={coreStrokeWidth + 4.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d={seg.pathD}
                          fill="none"
                          stroke={seg.rail.color}
                          strokeWidth={coreStrokeWidth + 3.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={isFrontierSegment || isHovered ? (isDark ? 0.24 : 0.16) : isDark ? 0.15 : 0.11}
                        />
                      </>
                    )}
                    {/* Soft glow halo ONLY on live frontier or hovered segments so completed rails stay sleek */}
                    {(isFrontierSegment || isHovered) && seg.kind !== 'rollback' && (
                      <path
                        d={seg.pathD}
                        fill="none"
                        stroke={seg.rail.color}
                        strokeWidth={isHovered ? coreStrokeWidth + 6.5 : coreStrokeWidth + 4.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={isHovered ? 0.3 : isDark ? 0.26 : 0.18}
                        filter={`url(#${glowFilterId})`}
                      />
                    )}
                    <path
                      d={seg.pathD}
                      fill="none"
                      stroke={seg.rail.color}
                      strokeWidth={coreStrokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        seg.rail.dashed
                          ? seg.rail.dasharray
                          : !isEnergized
                          ? '4 4'
                          : undefined
                      }
                      opacity={
                        seg.kind === 'rollback'
                          ? isHovered
                            ? 1
                            : 0.56
                          : isFrontierSegment || isHovered
                          ? 1
                          : seg.fromStep.status === 'completed'
                          ? isDark
                            ? 0.88
                            : 0.84
                          : isDark
                          ? 0.56
                          : 0.65
                      }
                      className={seg.rail.dashed ? seg.rail.flowClass : undefined}
                    />
                    {((!seg.rail.dashed && seg.rail.flowOverlayColor) || isAiCompletedFlow) && (
                      <path
                        d={seg.pathD}
                        fill="none"
                        stroke={seg.rail.flowOverlayColor || pt.surface}
                        strokeOpacity={isAiCompletedFlow ? (isDark ? 0.52 : 0.72) : 1}
                        strokeWidth={isAiCompletedFlow ? '1.35' : '1.5'}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={seg.rail.dasharray || '12 8'}
                        className={seg.rail.flowClass || 'animate-rail-flow-gentle'}
                      />
                    )}
                    {seg.rail.showParticle && seg.kind !== 'rollback' && (
                      <circle
                        r="3.2"
                        fill={pt.surface}
                        stroke={seg.rail.color}
                        strokeWidth="2.2"
                      >
                        <animateMotion
                          dur={seg.rail.particleDur}
                          repeatCount="indefinite"
                          path={seg.pathD}
                        />
                      </circle>
                    )}
                    {seg.arrowPoints && (
                      <polyline
                        points={seg.arrowPoints}
                        fill="none"
                        stroke={seg.rail.color}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    <path
                      d={seg.pathD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="16"
                      className="pointer-events-auto cursor-pointer"
                      onMouseEnter={(e) => {
                        if (seg.rollbackTargetId) {
                          setRollbackPreviewTargetId(seg.rollbackTargetId);
                        }
                        handleHoverConnector(
                          buildConnectorTiming(
                            seg.timingStep,
                            seg.timingTarget,
                            workflow,
                            seg.routeTitle,
                            seg.rail.color,
                            seg.id,
                            e.clientX,
                            e.clientY
                          )
                        );
                      }}
                      onMouseMove={(e) =>
                        handleMoveConnector(seg.id, e.clientX, e.clientY)
                      }
                      onMouseLeave={() => {
                        if (seg.rollbackTargetId) {
                          setRollbackPreviewTargetId(null);
                        }
                        handleLeaveConnector(seg.id);
                      }}
                    />
                  </g>
                );
              })}

              {/* Switch Junction Dots at parallel fork & merge stem entries */}
              {(() => {
                const emitted = new Set<string>();
                return routedTracks.map((seg) => {
                  if (seg.kind === 'fork') {
                    const key = `j-fork-${seg.fromStep.id}`;
                    if (emitted.has(key)) return null;
                    const coord = nodeCoords[seg.fromStep.id];
                    if (!coord) return null;
                    emitted.add(key);
                    return (
                      <circle
                        key={key}
                        cx={coord.x}
                        cy={coord.y + coord.radius + 3.5}
                        r="3.2"
                        fill={pt.surface}
                        stroke={lineIdentity.color}
                        strokeWidth="2"
                      />
                    );
                  }
                  if (seg.kind === 'merge') {
                    const key = `j-merge-${seg.toStep.id}`;
                    if (emitted.has(key)) return null;
                    const coord = nodeCoords[seg.toStep.id];
                    if (!coord) return null;
                    emitted.add(key);
                    const targetColor = isActionableStatus(seg.toStep.status)
                      ? frontierAccent
                      : lineIdentity.color;
                    return (
                      <circle
                        key={key}
                        cx={coord.x}
                        cy={coord.y - coord.radius - 3.5}
                        r="3.2"
                        fill={pt.surface}
                        stroke={targetColor}
                        strokeWidth="2"
                      />
                    );
                  }
                  return null;
                });
              })()}
            </svg>
          )}

          {segments.length === 0 && (
            <div className="relative z-20 p-6 rounded-xl border border-dashed border-t-border-strong bg-t-surface text-center text-xs text-t-muted">
              暂无分配站点
            </div>
          )}

          {isHistoryCollapsed && historyAnchorStep && (
            <div className="relative flex items-start gap-2.5 pb-1">
              <div
                className="relative z-20 flex flex-col items-center overflow-visible shrink-0 pt-2.5"
                style={{ width: railGutterWidth, paddingLeft: Math.max(0, railGutterWidth - 38) }}
              >
                <div className="relative flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[6px] w-[22px] h-[22px] rounded-[7px] border bg-t-elevated"
                    style={{
                      borderColor: `color-mix(in srgb, ${pt.ok} 26%, var(--t-border))`,
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[3px] w-6 h-6 rounded-[8px] border bg-t-surface"
                    style={{
                      borderColor: `color-mix(in srgb, ${pt.ok} 40%, var(--t-border-strong))`,
                    }}
                  />
                  <button
                    type="button"
                    ref={(el) => {
                      roundelRefs.current[historyAnchorStep.id] = el as unknown as HTMLDivElement | null;
                    }}
                    onClick={() => setHistoryExpanded(true)}
                    title={`已过站 ${String(foldedPrefixSteps[0].index).padStart(2, '0')}–${String(historyAnchorStep.index).padStart(2, '0')} · 点击展开历史节点`}
                    className="relative z-10 inline-flex items-center justify-center w-6 h-6 rounded-[8px] font-mono text-[10px] font-bold tabular-nums leading-none ring-[3px] ring-t-shell border border-dashed cursor-pointer transition-transform duration-150 hover:scale-108"
                    style={{
                      borderColor: `color-mix(in srgb, ${pt.ok} 68%, var(--t-border-strong))`,
                      backgroundColor: `color-mix(in srgb, ${pt.ok} ${isDark ? '18%' : '10%'}, var(--t-surface))`,
                      color: isDark
                        ? pt.ok
                        : `color-mix(in srgb, ${pt.ok} 85%, #09090B)`,
                    }}
                  >
                    +{foldedPrefixSteps.length}
                  </button>
                </div>
                <span
                  aria-hidden="true"
                  className="mt-1.5 inline-flex items-center justify-center rounded-full bg-t-shell px-1 py-0.5 text-t-ok/80 pointer-events-none"
                >
                  <svg width="10" height="8" viewBox="0 0 10 8">
                    <path
                      d="M 1.5 1.5 L 5 4 L 8.5 1.5 M 1.5 4.5 L 5 7 L 8.5 4.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </div>

              <div
                ref={(el) => {
                  plateBoxRefs.current[historyAnchorStep.id] = el;
                }}
                className="group relative z-20 flex-1 min-w-0 pb-2.5"
              >
                {/* Real stepped 3-tier physical deck edges */}
                {!(rollbackPreviewTargetId && foldedStepIdSet.has(rollbackPreviewTargetId)) && (
                  <>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-3 top-2 bottom-0 rounded-xl border border-t-border-strong/60 bg-t-elevated/90 dark:bg-t-surface/55 transition-transform duration-150 ease-out group-hover:translate-y-[2.5px]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-1.5 top-1 bottom-1.5 rounded-xl border border-t-border-strong/75 bg-t-surface/95 dark:bg-t-surface/80 transition-transform duration-150 ease-out group-hover:translate-y-[1px]"
                    />
                  </>
                )}

                <div
                  onClick={() => setHistoryExpanded(true)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={false}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setHistoryExpanded(true);
                    }
                  }}
                  style={{
                    backgroundImage:
                      rollbackPreviewTargetId && foldedStepIdSet.has(rollbackPreviewTargetId)
                        ? undefined
                        : `radial-gradient(ellipse 68% 100% at 0% 0%, color-mix(in srgb, ${pt.ok} ${isDark ? '12%' : '6%'}, transparent), transparent 65%)`,
                  }}
                  className={`relative z-10 rounded-xl px-3.5 py-2 cursor-pointer transition-all duration-150 group-hover:-translate-y-[1px] ${
                    rollbackPreviewTargetId && foldedStepIdSet.has(rollbackPreviewTargetId)
                      ? 'bg-t-accent-soft border border-dashed border-t-accent'
                      : 'bg-t-surface border border-t-border-strong/85 shadow-2xs hover:border-t-ok/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2 text-[12px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-t-text shrink-0">
                        <Check className="w-3.5 h-3.5 text-t-ok shrink-0" />
                        <span>
                          已过站 {String(foldedPrefixSteps[0].index).padStart(2, '0')}–{String(historyAnchorStep.index).padStart(2, '0')}
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-t-muted">
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-t-muted shrink-0">
                        {foldedPrefixSteps.length} 站
                      </span>
                      {foldedPrefixSteps.some((s) => s.nodeType === 'AI') && (
                        <>
                          <span aria-hidden="true" className="text-t-muted hidden @[440px]/flow:inline">
                            ·
                          </span>
                          <span className="hidden @[440px]/flow:inline-flex items-center gap-1 text-[11px] font-medium text-t-accent shrink-0">
                            <Cpu className="w-3 h-3 shrink-0" />
                            <span>含 AI 自动</span>
                          </span>
                        </>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-t-border-strong/75 bg-t-elevated/70 text-t-text text-[10.5px] font-semibold group-hover:border-t-accent/55 group-hover:text-t-accent group-hover:bg-t-accent-soft/75 transition-colors shrink-0 whitespace-nowrap">
                      <span>展开历史</span>
                      <ChevronDown className="w-3 h-3 transition-transform duration-150 group-hover:translate-y-[1px]" />
                    </span>
                  </div>

                  <div className="mt-1.5 pt-1.5 border-t border-t-border/45 flex items-center gap-1.5 min-w-0 text-[11px] text-t-text-2">
                    {foldedPrefixSteps.map((fs, i) => (
                      <div
                        key={fs.id}
                        title={`${String(fs.index).padStart(2, '0')} ${fs.title}`}
                        className="flex items-center gap-1.5 min-w-0 flex-1"
                      >
                        {i > 0 && (
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-[1.5px] rounded-full bg-t-ok/40 shrink-0"
                          />
                        )}
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: fs.nodeType === 'AI' ? pt.accent : pt.ok,
                          }}
                        />
                        <span className="font-mono text-[10px] tabular-nums text-t-muted shrink-0">
                          {String(fs.index).padStart(2, '0')}
                        </span>
                        <span className="truncate">{fs.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {!isHistoryCollapsed && foldedPrefixSteps.length >= 2 && (
            <>
              <div
                style={{ marginLeft: railGutterWidth + 10 }}
                className="relative z-20 flex items-center gap-2 text-[10.5px] text-t-muted"
              >
                <span className="inline-flex items-center gap-1 shrink-0">
                  <Check className="w-3 h-3 text-t-ok" />
                  <span>
                    已过站 {String(foldedPrefixSteps[0].index).padStart(2, '0')}–
                    {String(foldedPrefixSteps[foldedPrefixSteps.length - 1].index).padStart(2, '0')}
                  </span>
                </span>
                <span className="h-px flex-1 bg-t-border/65" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setHistoryExpanded(false)}
                  className="icon-anim-btn icon-anim-chevron-up inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-t-border/85 bg-t-surface/90 hover:border-t-accent/50 hover:text-t-accent hover:bg-t-accent-soft/50 text-[10.5px] font-medium text-t-text-2 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <span>收起历史</span>
                  <ChevronUp className="w-3 h-3" />
                </button>
              </div>

              <SmoothExpandSection initialHeight={68}>
                <div className="space-y-2.5 py-0.5">
                  {foldedPrefixSteps.map((step) => {
                    const isFirstStation = step.index === 1;
                    const isRealTerminal = step.index === workflow.steps.length;
                    return (
                      <div key={step.id} className="relative flex items-start gap-2.5">
                        {renderStationRoundel(
                          step,
                          isRealTerminal,
                          isFirstStation,
                          lineIdentity.color,
                          railGutterWidth
                        )}
                        {renderStationPlate(step)}
                      </div>
                    );
                  })}
                </div>
              </SmoothExpandSection>
            </>
          )}

          {segments.map((seg) => {
            if (foldedPrefixSteps.length >= 2 && seg.kind === 'single' && foldedStepIdSet.has(seg.step.id)) {
              return null;
            }
            if (seg.kind === 'parallel_group') {
              const laneGroups = groupParallelLanes(seg.branches);
              const laneCount = laneGroups.length;
              const gridClass =
                laneCount === 1
                  ? 'grid-cols-1'
                  : laneCount === 2
                  ? 'grid-cols-1 @[740px]/flow:grid-cols-2'
                  : laneCount === 3
                  ? 'grid-cols-1 @[920px]/flow:grid-cols-3'
                  : 'grid-cols-1 @[740px]/flow:grid-cols-2 @[1020px]/flow:grid-cols-4';
              const hasActiveBranch = seg.branches.some((br) => isActionableStatus(br.status));

              return (
                <div
                  key={seg.branchGroupId}
                  style={
                    laneCount > 1
                      ? ({ '--rail-gutter': `${railGutterWidth + 6}px` } as CSSProperties)
                      : undefined
                  }
                  className={`relative space-y-2.5 pt-2.5 pb-2 ${
                    laneCount > 1 ? 'pl-[var(--rail-gutter)] @[740px]/flow:pl-0' : ''
                  }`}
                >
                  {laneCount > 1 && (
                    <div className="relative z-20 pl-12 flex items-center gap-2 text-[10.5px] font-semibold text-t-text-2">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-t-surface/90 border border-t-border/80 shadow-2xs shrink-0">
                        <GitBranch className="w-3 h-3 text-t-accent shrink-0" />
                        <span>并行分流 · {laneCount} 路并发</span>
                      </span>
                      <span className="h-px flex-1 bg-t-border/65" aria-hidden="true" />
                    </div>
                  )}
                  <div className={`grid ${gridClass} gap-3 items-start`}>
                    {laneGroups.map(([lane, laneSteps], laneIdx) => {
                      const laneColor =
                        lineIdentity.extraBranchColors[
                          laneIdx % lineIdentity.extraBranchColors.length
                        ];
                      const laneLabel = laneSteps[0]?.branchLabel;
                      return (
                        <div key={`lane-${lane}`} className="flex flex-col gap-2 min-w-0">
                          {laneSteps.length > 1 && laneLabel && (
                            <div
                              className="relative z-20 inline-flex items-center gap-1.5 self-start pl-12 text-[10.5px] font-semibold"
                              style={{ color: laneColor }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: laneColor }}
                              />
                              <span>{laneLabel}</span>
                            </div>
                          )}
                          {laneSteps.map((br, stepIdx) => (
                            <div key={br.id} className="flex items-start gap-2.5 min-w-0">
                              {renderStationRoundel(
                                br,
                                false,
                                false,
                                laneColor,
                                stepIdx === 0 && laneCount === 1 ? railGutterWidth : 38
                              )}
                              {renderStationPlate(br, {
                                compactParallel: laneSteps.length === 1,
                                trackColor: laneColor,
                              })}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                  {hasActiveBranch && (
                    <span className="sr-only">并行支线推进中</span>
                  )}
                </div>
              );
            }

            const step = seg.step;
            const isFirstStation = step.index === 1;
            const isRealTerminal = step.index === workflow.steps.length;
            const isHeroRow = isActionableStatus(step.status) && step.status !== 'paused';
            const rowSpotlightColor =
              step.status === 'blocked'
                ? pt.danger
                : step.status === 'stalled' || step.status === 'awaiting_approval'
                ? pt.warn
                : pt.accent;

            return (
              <div
                key={step.id}
                className={`relative flex items-start gap-2.5 ${
                  isHeroRow ? 'my-1.5 py-1.5 -mx-2 px-2 rounded-2xl' : ''
                }`}
                style={
                  isHeroRow
                    ? {
                        backgroundImage: `radial-gradient(ellipse 92% 110% at 24% 50%, color-mix(in srgb, ${rowSpotlightColor} ${
                          isDark ? '13%' : '7.5%'
                        }, transparent), transparent 76%)`,
                      }
                    : undefined
                }
              >
                {renderStationRoundel(
                  step,
                  isRealTerminal,
                  isFirstStation,
                  lineIdentity.color,
                  railGutterWidth
                )}
                {renderStationPlate(step)}
              </div>
            );
          })}

        </div>
      </OverlayScrollArea>

            {/* Fused Orbital Canvas Corner Legend Overlay (0px layout footprint, stationary trigger + canvas-clamped popover) */}
            <div
              onMouseEnter={() => {
                updateLegendPosition();
                setShowLegend(true);
              }}
              onMouseLeave={() => setShowLegend(false)}
              className="absolute bottom-3 right-7 z-30 pointer-events-auto"
            >
              {legendPopover.shouldRender && (
                <div
                  style={
                    legendPopoverLayout
                      ? {
                          left: legendPopoverLayout.left,
                          width: legendPopoverLayout.width,
                        }
                      : undefined
                  }
                  className={
                    legendPopoverLayout?.placeBelow
                      ? 'absolute top-full pt-2 z-50'
                      : `absolute bottom-full pb-2 z-50 ${
                          legendPopoverLayout ? '' : 'right-0 w-[260px]'
                        }`
                  }
                >
                  <div
                    data-popover-state={legendPopover.stateAttr}
                    className={`p-3 rounded-xl bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] space-y-2 text-[11px] text-t-text-2 ${
                      legendPopoverLayout?.placeBelow ? 'origin-top-right' : 'origin-bottom-right'
                    } ${legendPopover.animClass}`}
                  >
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="w-5 h-5 rounded-full text-[9px] font-mono font-bold flex items-center justify-center shrink-0"
                          style={{
                            color: isBrightHex(pt.accent) ? '#09090B' : '#FFFFFF',
                            backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${pt.accent} 92%, white), ${pt.accent})`,
                          }}
                        >
                          05
                        </span>
                        <span>运行中焦点</span>
                      </span>
                      <span className="inline-flex items-center gap-2 text-t-danger">
                        <span
                          className="w-5 h-5 rounded-full text-[9px] font-mono font-bold flex items-center justify-center shrink-0"
                          style={{
                            color: isBrightHex(pt.danger) ? '#09090B' : '#FFFFFF',
                            backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${pt.danger} 92%, white), ${pt.danger})`,
                          }}
                        >
                          04
                        </span>
                        <span>红灯阻断</span>
                      </span>
                      <span className="inline-flex items-center gap-2 text-t-warn">
                        <span
                          className="w-5 h-5 rounded-full text-[9px] font-mono font-bold flex items-center justify-center shrink-0"
                          style={{
                            color: isBrightHex(pt.warn) ? '#09090B' : '#FFFFFF',
                            backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${pt.warn} 92%, white), ${pt.warn})`,
                          }}
                        >
                          06
                        </span>
                        <span>待审 / 缓行</span>
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full border-[1.5px] border-t-border-strong bg-t-surface text-t-muted text-[9px] font-mono flex items-center justify-center shrink-0">
                          08
                        </span>
                        <span>前方未达</span>
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="w-5 h-[3px] inline-block rounded-full"
                          style={{ backgroundColor: lineIdentity.color }}
                        />
                        <span>已通实体轨</span>
                      </span>
                      <span className="inline-flex items-center gap-2 text-t-accent">
                        <svg width="20" height="6" viewBox="0 0 20 6" aria-hidden="true">
                          <path
                            d="M 1 5 C 6 1, 14 1, 19 5"
                            fill="none"
                            stroke={pt.accent}
                            strokeWidth="1.75"
                            strokeDasharray="3 3.5"
                          />
                        </svg>
                        <span>折返环线</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <button
                ref={legendTriggerRef}
                type="button"
                aria-label="轨道图图例"
                aria-expanded={showLegend}
                onClick={() => {
                  updateLegendPosition();
                  setShowLegend((v) => !v);
                }}
                className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border backdrop-blur-md text-[10.5px] transition-colors cursor-pointer ${
                  showLegend
                    ? 'bg-t-surface border-t-accent/60 text-t-text shadow-md'
                    : 'bg-t-surface/85 border-t-border/80 text-t-text-2 hover:bg-t-surface hover:border-t-border-strong shadow-xs'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: pt.accent }} />
                  <span>运行</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: pt.danger }} />
                  <span>阻断</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: pt.warn }} />
                  <span>待审</span>
                </span>
                <span className="inline-flex items-center gap-1 text-t-muted">
                  <span className="w-3 border-t-[1.5px] border-dashed" style={{ borderColor: pt.accent }} />
                  <span>折返</span>
                </span>
              </button>
            </div>
          </div>

          {isWideStage && selectedStep && (
            <aside className="w-[356px] xl:w-[388px] shrink-0 border-l border-t-border bg-t-surface flex flex-col min-h-0 shadow-[-10px_0_28px_-18px_rgba(15,23,42,0.14)] dark:shadow-[-10px_0_28px_-18px_rgba(0,0,0,0.45)] animate-panel-enter">
              {renderNodeDetailPanel(selectedStep, 'inspector')}
            </aside>
          )}
        </div>
      )}

      {/* Floating Connector Timing & Blocked-Days Tooltip (stage-clamped) */}
      {hoveredConnector && tooltipPos && (
        <div
          role="tooltip"
          style={{ left: tooltipPos.left, top: tooltipPos.top, width: tooltipPos.width }}
          className="absolute z-50 pointer-events-none rounded-xl border border-t-border-strong bg-t-surface/98 shadow-xl px-3.5 py-2.5 text-left animate-panel-enter"
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-t-border">
            <span className="inline-flex items-center gap-1.5 min-w-0 text-[11px] font-semibold text-t-text">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: hoveredConnector.color }}
              />
              <span className="truncate">{hoveredConnector.routeTitle}</span>
            </span>
            <span className="text-[11px] font-medium text-t-muted shrink-0 whitespace-nowrap">
              {hoveredConnector.statusLabel}
            </span>
          </div>

          <div className="mt-1.5 space-y-1 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-t-muted">预计耗时</span>
              <span className="font-mono tabular-nums font-semibold text-t-text">
                {hoveredConnector.expectedText}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-t-muted">已阻塞</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  hoveredConnector.blockedDays > 0
                    ? hoveredConnector.status === 'blocked'
                      ? 'text-t-danger'
                      : 'text-t-warn'
                    : 'text-t-ok'
                }`}
              >
                {hoveredConnector.blockedDays > 0
                  ? `${hoveredConnector.blockedDays} 天（${hoveredConnector.blockedHours}h）`
                  : '畅通'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
