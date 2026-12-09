import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  CalendarRange,
  Clock,
  ExternalLink,
  FileText,
  Hourglass,
  MessageSquare,
  Pause,
  RotateCcw,
  TrainFront,
  X,
} from 'lucide-react';
import type {
  NodeType,
  StepStatus,
  WorkbenchRole,
  WorkflowEdge,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import { isApproverStation, isLitigationLine } from '../utils/roleScope';
import { WorkflowGanttPanel } from './WorkflowGanttPanel';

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
    const yGutterTarget = Math.max(y1 + 16, gapTop + laneRank * 4);
    const ySweepStart = Math.min(yGutterTarget, gapBottom - 14);
    const ySweepEnd = Math.max(ySweepStart + 16, Math.min(gapBottom + laneRank * 2, y2 - 10));
    const spanY = Math.max(12, ySweepEnd - ySweepStart);

    const parts: string[] = [`M ${x1.toFixed(1)} ${y1.toFixed(1)}`];

    if (Math.abs(gutterX - x1) >= 1.5 && ySweepStart > y1 + 16) {
      const exitY = Math.min(y1 + 18, ySweepStart - 4);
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
    const ySweepStart = Math.max(y1 + 14, gapTop + laneRank * 2);
    const ySweepEnd = Math.max(ySweepStart + 16, Math.min(gapBottom - laneRank * 2, y2 - 14));
    const spanY = Math.max(12, ySweepEnd - ySweepStart);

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
    if (Math.abs(gutterX - x2) >= 1.5 && y2 > ySweepEnd + 6) {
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
 * Authentic Beijing Rail Transit line palette & identity
 */
function getMetroLineIdentity(workflow: WorkflowItem): {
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
  if (agentId === 'agent-famai' || cat.includes('诉讼')) {
    return {
      code: '1号线',
      enCode: 'Line 1',
      lineName: '诉讼追偿快线',
      color: '#C23A30',
      branchColor: '#008C95',
      extraBranchColors: ['#C23A30', '#008C95', '#AA0061', '#005596'],
      softBg: '#FDF3F2',
    };
  }
  if (agentId === 'agent-hetong' || cat.includes('合同')) {
    return {
      code: '2号线',
      enCode: 'Line 2',
      lineName: '合同合规环线',
      color: '#005596',
      branchColor: '#AA0061',
      extraBranchColors: ['#005596', '#AA0061', '#008C95', '#C88A00'],
      softBg: '#F1F7FC',
    };
  }
  if (agentId === 'agent-caishui' || cat.includes('财') || cat.includes('报销')) {
    return {
      code: '4号线',
      enCode: 'Line 4',
      lineName: '财务结算干线',
      color: '#008C95',
      branchColor: '#0092BC',
      extraBranchColors: ['#008C95', '#0092BC', '#C23A30', '#AA0061'],
      softBg: '#F0FAFA',
    };
  }
  return {
    code: '6号线',
    enCode: 'Line 6',
    lineName: '采购履约专线',
    color: '#C88A00',
    branchColor: '#005596',
    extraBranchColors: ['#C88A00', '#005596', '#008C95', '#C23A30'],
    softBg: '#FFF9EC',
  };
}

function getNodeTypeMeta(nodeType: NodeType): {
  label: string;
  textClass: string;
} {
  if (nodeType === 'AI') {
    return {
      label: 'AI 自动',
      textClass: 'text-[#7B2CBF]',
    };
  }
  if (nodeType === 'HUMAN') {
    return {
      label: '人工',
      textClass: 'text-[#6E6E6E]',
    };
  }
  return {
    label: 'AI+人',
    textClass: 'text-[#005596]',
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
  if (state === 'completed') {
    return { label: '正点抵终', textClass: 'text-[#0E7A40]' };
  }
  if (state === 'blocked') {
    return { label: '区间红灯', textClass: 'text-[#C23A30]' };
  }
  if (state === 'paused') {
    return { label: '暂缓临停', textClass: 'text-[#475569]' };
  }
  if (state === 'stalled') {
    return { label: '区段缓行', textClass: 'text-[#B56900]' };
  }
  return { label: '正点运行', textClass: 'text-[#005596]' };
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

function getRailStroke(status: StepStatus, lineColor: string): RailVisualSpec {
  if (status === 'completed') {
    return {
      color: lineColor,
      casingColor: `${lineColor}26`,
      flowOverlayColor: '#FFFFFFB8',
      animated: true,
      dashed: false,
      dasharray: '10 14',
      flowClass: 'animate-rail-flow-gentle',
      showParticle: true,
      particleDur: '2.8s',
      direction: 'down',
      isPaused: false,
    };
  }
  if (status === 'blocked') {
    return {
      color: '#E53935',
      casingColor: '#FFCDD2',
      animated: true,
      dashed: true,
      dasharray: '4 4',
      flowClass: 'animate-rail-blocked',
      showParticle: true,
      particleDur: '1.1s',
      direction: 'down',
      isPaused: false,
    };
  }
  if (status === 'stalled') {
    return {
      color: '#D98200',
      casingColor: '#FFE8B8',
      animated: true,
      dashed: true,
      dasharray: '8 4 2 4',
      flowClass: 'animate-rail-stalled',
      showParticle: true,
      particleDur: '2.5s',
      direction: 'down',
      isPaused: false,
    };
  }
  if (status === 'paused') {
    return {
      color: '#64748B',
      casingColor: '#E2E8F0',
      animated: false,
      dashed: true,
      dasharray: '5 4',
      flowClass: undefined,
      showParticle: false,
      particleDur: '0s',
      direction: 'down',
      isPaused: true,
    };
  }
  if (status === 'rolled_back') {
    return {
      color: '#7B2CBF',
      casingColor: '#EBD9FF',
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
    const activeHue = status === 'awaiting_approval' ? '#D98200' : lineColor;
    return {
      color: activeHue,
      casingColor: status === 'awaiting_approval' ? '#FFE8C2' : `${lineColor}2A`,
      flowOverlayColor: '#FFFFFFCC',
      animated: true,
      dashed: false,
      dasharray: '6 8',
      flowClass: 'animate-rail-flow',
      showParticle: true,
      particleDur: '1.25s',
      direction: 'down',
      isPaused: false,
    };
  }
  return {
    color: '#CBD5E1',
    casingColor: '#F1F5F9',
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

/**
 * Authentic Beijing Transit Map Interchange Transfer Icon (换乘站 ⇄ 标识)
 */
function TransferHubGlyph({
  size = 24,
  borderColor = '#1E1E1E',
}: {
  size?: number;
  borderColor?: string;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.2" fill="#FFFFFF" stroke={borderColor} strokeWidth="2.2" />
      <path
        d="M 7.5 9.5 L 16 9.5 L 13.8 7.3"
        fill="none"
        stroke="#1E1E1E"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 16.5 14.5 L 8 14.5 L 10.2 16.7"
        fill="none"
        stroke="#1E1E1E"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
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
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [preReviewDraft, setPreReviewDraft] = useState('');
  const [preReviewError, setPreReviewError] = useState<string | null>(null);
  const [savingPreReview, setSavingPreReview] = useState(false);
  const [hoveredStepId, setHoveredStepId] = useState<string | null>(null);
  const [rollbackPreviewTargetId, setRollbackPreviewTargetId] = useState<string | null>(null);
  const [showLegend, setShowLegend] = useState(false);
  const [showGantt, setShowGantt] = useState(true);
  const [hoveredConnector, setHoveredConnector] = useState<ConnectorHoverInfo | null>(null);
  const [transitionPulses, setTransitionPulses] = useState<
    Record<string, { origin: 'blocked' | 'awaiting_approval'; nonce: number }>
  >({});

  const prevStatusSnapshotRef = useRef<{
    workflowId: string;
    statusById: Record<string, StepStatus>;
  } | null>(null);
  const pulseTimersRef = useRef<Record<string, number>>({});
  const stationRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const roundelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);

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
    if (!highlightedStepId) return;
    setExpandedStepId(highlightedStepId);
    setCrossPulseId(highlightedStepId);
    const el = stationRefs.current[highlightedStepId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    const timer = window.setTimeout(() => {
      setCrossPulseId((curr) => (curr === highlightedStepId ? null : curr));
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [highlightedStepId]);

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

  const lineIdentity = useMemo(() => getMetroLineIdentity(workflow), [workflow]);
  const litigationAllVisible = isLitigationLine(workflow);
  // 流程图是全流程共享上下文：任何角色都看到完整 10 站，角色差异只体现在
  // 节点归属标记（isMyStep 的「我」）与可执行动作上，而不是把线路裁成子图。
  const displaySteps = useMemo(() => workflow.steps, [workflow]);
  const segments = useMemo(() => buildTimelineSegments(displaySteps), [displaySteps]);
  const stepById = useMemo(() => {
    const map = new Map<string, WorkflowStep>();
    for (const s of displaySteps) {
      map.set(s.id, s);
    }
    return map;
  }, [displaySteps]);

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
  // The approver may pre-read an approval station that has not reached her yet.
  const canPreReview = Boolean(
    onPreReview &&
      role === 'approver' &&
      selectedStep &&
      selectedStep.status !== 'completed' &&
      selectedStep.status !== 'awaiting_approval' &&
      isApproverStation(selectedStep)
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

  const railGutterWidth = useMemo(() => {
    if (allocatedRollbacks.maxChannels <= 0) return 38;
    return Math.min(72, 38 + allocatedRollbacks.maxChannels * 10);
  }, [allocatedRollbacks.maxChannels]);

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
      const cardEl = stationRefs.current[step.id];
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
    const raf = window.requestAnimationFrame(() => measureAllNodes());
    const timer = window.setTimeout(() => measureAllNodes(), 240);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [measureAllNodes, expandedStepId, showLegend, showGantt, workflow.id, role]);

  useEffect(() => {
    const container = canvasInnerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measureAllNodes();
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [measureAllNodes]);

  // Build unified 1:1 node-to-node SVG paths across the entire canvas
  const routedTracks = useMemo<RoutedTrackSegment[]>(() => {
    const tracks: RoutedTrackSegment[] = [];

    for (let idx = 0; idx < segments.length - 1; idx++) {
      const seg = segments[idx];
      const nextSeg = segments[idx + 1];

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
          rail: getRailStroke(seg.step.status, lineIdentity.color),
          strokeWidth: 5,
          routeTitle: `${String(seg.step.index).padStart(2, '0')} ${seg.step.title} → ${String(nextSeg.step.index).padStart(2, '0')} ${nextSeg.step.title}`,
          timingStep: seg.step,
          timingTarget: nextSeg.step,
        });
      } else if (seg.kind === 'single' && nextSeg.kind === 'parallel_group') {
        const a = nodeCoords[seg.step.id];
        if (!a) continue;
        const forkCard = cardBoxes[seg.step.id];
        const topRowTop = nextSeg.branches.reduce((minT, br) => {
          const box = cardBoxes[br.id];
          return box ? Math.min(minT, box.top) : minT;
        }, Infinity);
        const gapTop = (forkCard ? forkCard.bottom : a.y + 18) + 6;
        const gapBottom = (Number.isFinite(topRowTop) ? topRowTop : a.y + 56) - 6;

        const branchCount = nextSeg.branches.length;
        const ranked = nextSeg.branches
          .map((br, bIdx) => {
            const b = nodeCoords[br.id];
            return {
              br,
              bIdx,
              b,
              dx: b ? Math.abs(b.x - a.x) : 0,
            };
          })
          .sort((u, v) => v.dx - u.dx);

        nextSeg.branches.forEach((br, bIdx) => {
          const b = nodeCoords[br.id];
          if (!b) return;
          const rank = Math.max(
            0,
            ranked.findIndex((r) => r.br.id === br.id)
          );
          const offAxis = Math.abs(b.x - a.x) >= 2;
          const maxSafeStem = forkCard ? forkCard.left - 8 : a.x + 14;
          const stemX = offAxis
            ? Math.min(a.x + 7 + Math.min(rank, 2) * 4, maxSafeStem)
            : a.x;

          const brColor =
            lineIdentity.extraBranchColors[
              bIdx % lineIdentity.extraBranchColors.length
            ];
          tracks.push({
            id: `fork-${seg.step.id}-${br.id}`,
            kind: 'fork',
            fromStep: seg.step,
            toStep: br,
            pathD: buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'fork', {
              laneRank: rank,
              gapTop,
              gapBottom,
              stemX,
            }),
            rail: getRailStroke(br.status || 'pending', brColor),
            strokeWidth: branchCount >= 3 ? 3.8 : 4.6,
            routeTitle: `${br.branchLabel || `支线 ${bIdx + 1}`}：${String(seg.step.index).padStart(2, '0')} → ${String(br.index).padStart(2, '0')} ${br.title}`,
            timingStep: br,
            timingTarget: br,
          });
        });
      } else if (seg.kind === 'parallel_group' && nextSeg.kind === 'single') {
        const b = nodeCoords[nextSeg.step.id];
        if (!b) continue;
        const mergeCard = cardBoxes[nextSeg.step.id];
        const parallelBottom = seg.branches.reduce((maxB, br) => {
          const box = cardBoxes[br.id];
          return box ? Math.max(maxB, box.bottom) : maxB;
        }, 0);
        const gapTop = (parallelBottom > 0 ? parallelBottom : b.y - 48) + 6;
        const gapBottom = (mergeCard ? mergeCard.top : b.y - 16) - 6;

        const branchCount = seg.branches.length;
        const ranked = seg.branches
          .map((br) => {
            const a = nodeCoords[br.id];
            return {
              br,
              dx: a ? Math.abs(b.x - a.x) : 0,
            };
          })
          .sort((u, v) => v.dx - u.dx);

        seg.branches.forEach((br, bIdx) => {
          const a = nodeCoords[br.id];
          if (!a) return;
          const rank = Math.max(
            0,
            ranked.findIndex((r) => r.br.id === br.id)
          );
          const offAxis = Math.abs(b.x - a.x) >= 2;
          const maxSafeStem = mergeCard ? mergeCard.left - 8 : b.x + 14;
          const stemX = offAxis
            ? Math.min(b.x + 7 + Math.min(rank, 2) * 4, maxSafeStem)
            : b.x;

          const brColor =
            lineIdentity.extraBranchColors[
              bIdx % lineIdentity.extraBranchColors.length
            ];
          tracks.push({
            id: `merge-${br.id}-${nextSeg.step.id}`,
            kind: 'merge',
            fromStep: br,
            toStep: nextSeg.step,
            pathD: buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'merge', {
              laneRank: rank,
              gapTop,
              gapBottom,
              stemX,
            }),
            rail: getRailStroke(br.status || 'pending', brColor),
            strokeWidth: branchCount >= 3 ? 3.8 : 4.6,
            routeTitle: `${br.branchLabel || `支线 ${bIdx + 1}`} 并轨 → ${String(nextSeg.step.index).padStart(2, '0')} ${nextSeg.step.title}`,
            timingStep: br,
            timingTarget: nextSeg.step,
          });
        });
      } else if (seg.kind === 'parallel_group' && nextSeg.kind === 'parallel_group') {
        seg.branches.forEach((br, bIdx) => {
          const nextBr =
            nextSeg.branches[Math.min(bIdx, nextSeg.branches.length - 1)];
          const a = nodeCoords[br.id];
          const b = nextBr ? nodeCoords[nextBr.id] : undefined;
          if (!a || !b || !nextBr) return;
          const brColor =
            lineIdentity.extraBranchColors[
              bIdx % lineIdentity.extraBranchColors.length
            ];
          tracks.push({
            id: `trunk-${br.id}-${nextBr.id}`,
            kind: 'trunk',
            fromStep: br,
            toStep: nextBr,
            pathD: buildNodeToNodeBezierPath(a.x, a.y, b.x, b.y, 'trunk'),
            rail: getRailStroke(br.status || 'pending', brColor),
            strokeWidth: 4.4,
            routeTitle: `${String(br.index).padStart(2, '0')} ${br.title} → ${String(nextBr.index).padStart(2, '0')} ${nextBr.title}`,
            timingStep: br,
            timingTarget: nextBr,
          });
        });
      }
    }

    // Add node-to-node multi-channel rollback loops on left outer corridor
    for (const loop of allocatedRollbacks.items) {
      const fromCoord = nodeCoords[loop.fromStep.id];
      const toCoord = nodeCoords[loop.toStep.id];
      if (!fromCoord || !toCoord) continue;
      const baseLeft = Math.min(fromCoord.x, toCoord.x);
      const laneX = Math.max(6, baseLeft - 24 - loop.channel * 10);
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
          color: '#7B2CBF',
          casingColor: '#EBD9FF',
          animated: true,
          dashed: true,
          dasharray: '4 3',
          flowClass: 'animate-rollback-flow',
          showParticle: false,
          particleDur: '1.4s',
          direction: 'up',
          isPaused: false,
        },
        strokeWidth: 2.2,
        routeTitle: `折返联络线：${String(loop.fromStep.index).padStart(2, '0')} ${loop.fromStep.title} ↩ ${String(loop.toStep.index).padStart(2, '0')} ${loop.toStep.title}`,
        timingStep: loop.fromStep,
        timingTarget: loop.toStep,
        rollbackTargetId: loop.toStep.id,
      });
    }

    return tracks;
  }, [segments, nodeCoords, cardBoxes, lineIdentity, allocatedRollbacks.items]);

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
    isTerminal: boolean,
    isStart: boolean,
    trackColor = lineIdentity.color,
    boxWidth = 36
  ) => {
    const isCompleted = step.status === 'completed';
    const isBlocked = step.status === 'blocked';
    const isStalled = step.status === 'stalled';
    const isPaused = step.status === 'paused';
    const isRolledBack = step.status === 'rolled_back';
    const isActive = step.status === 'active';
    const isAwaiting = step.status === 'awaiting_approval';
    const isInterchange =
      step.routeKind === 'parallel_fork' || step.routeKind === 'merge_join';
    const nodePulse = transitionPulses[step.id];
    const paddingLeft = Math.max(0, boxWidth - 36);

    const ringColor = isBlocked
      ? '#E53935'
      : isStalled || isAwaiting
      ? '#D98200'
      : isPaused
      ? '#64748B'
      : isRolledBack
      ? '#7B2CBF'
      : isActive
      ? '#0D99FF'
      : isCompleted
      ? trackColor
      : '#94A3B8';

    const circleBg = isBlocked
      ? '#FFF5F5'
      : isActive
      ? '#F0F8FF'
      : isAwaiting || isStalled
      ? '#FFFBEB'
      : isRolledBack
      ? '#FAF5FF'
      : '#FFFFFF';

    const ledDotClass = isActive
      ? 'w-2.5 h-2.5 bg-[#0D99FF] animate-led-breathe-blue'
      : isBlocked
      ? 'w-2.5 h-2.5 bg-[#E53935] animate-led-blink-red'
      : isAwaiting || isStalled
      ? 'w-2 h-2 bg-[#F59E0B] animate-led-pulse-amber'
      : isRolledBack
      ? 'w-2 h-2 bg-[#7B2CBF]'
      : isPaused
      ? 'w-2 h-2 bg-[#64748B]'
      : isCompleted
      ? 'w-2 h-2'
      : 'w-1.5 h-1.5 bg-[#CBD5E1]';

    const ledTitle = isActive
      ? '运行中指示灯（呼吸态蓝色）'
      : isBlocked
      ? '阻塞告警指示灯（闪烁红色）'
      : isAwaiting
      ? '待审批指示灯'
      : isStalled
      ? '缓行滞站指示灯'
      : isCompleted
      ? '已过站指示灯'
      : '未达站待机指示灯';

    return (
      <div
        className="relative z-20 flex items-center justify-center h-8 overflow-visible shrink-0"
        style={{ width: boxWidth, paddingLeft }}
      >
        {nodePulse && (
          <span
            key={nodePulse.nonce}
            className="pointer-events-none absolute inset-0 flex items-center justify-center z-0"
            style={{ paddingLeft }}
            aria-hidden="true"
          >
            <span className="w-7 h-7 rounded-full border-2 border-[#0D99FF] bg-[#0D99FF]/20 animate-node-outward-pulse-1" />
            <span className="absolute w-7 h-7 rounded-full border-2 border-[#38BDF8] animate-node-outward-pulse-2" />
          </span>
        )}

        <div
          ref={(el) => {
            roundelRefs.current[step.id] = el;
          }}
          title={ledTitle}
          className="relative z-10 flex items-center justify-center"
        >
          {/* Real subway circular station roundel */}
          <div
            className={`relative flex items-center justify-center rounded-full transition-all duration-200 ring-2 ring-white shadow-2xs ${
              isStart || isTerminal || isInterchange ? 'w-[30px] h-[30px]' : 'w-[26px] h-[26px]'
            } ${isPaused ? 'border-dashed' : 'border-solid'} ${
              isActive
                ? 'animate-active-halo'
                : isStalled
                ? 'animate-stall-halo'
                : ''
            }`}
            style={{
              backgroundColor: circleBg,
              borderWidth: isInterchange ? 3 : 3,
              borderColor: ringColor,
            }}
          >
            {/* Outer concentric ring collar for interchange / start / terminal subway stations */}
            {(isInterchange || isStart || isTerminal) && (
              <span
                className="pointer-events-none absolute -inset-[4.5px] rounded-full border-[1.5px]"
                style={{
                  borderColor: isInterchange
                    ? isCompleted || isActive
                      ? ringColor
                      : '#64748B'
                    : `${ringColor}66`,
                }}
                aria-hidden="true"
              />
            )}

            {/* Internal micro status indicator light (LED) inside every station */}
            {isInterchange ? (
              <TransferHubGlyph
                size={24}
                borderColor={isCompleted || isActive ? ringColor : '#64748B'}
              />
            ) : (
              <span
                className={`relative z-10 rounded-full transition-all duration-200 flex items-center justify-center ${ledDotClass}`}
                style={isCompleted ? { backgroundColor: trackColor } : undefined}
              >
                {(isActive || isBlocked) && (
                  <span className="w-[3px] h-[3px] rounded-full bg-white/85 -translate-x-[1px] -translate-y-[1px]" />
                )}
              </span>
            )}
          </div>
        </div>
      </div>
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

    const meta = getNodeTypeMeta(step.nodeType);
    const rollbackTarget = step.rollbackToStepId
      ? stepById.get(step.rollbackToStepId)
      : undefined;

    const showMeSuffix =
      step.isMyStep &&
      !step.assigneeName.includes('（我）') &&
      !step.assigneeName.includes('(我)');

    // 非本人的、但当前角色可以处理的站点（等待审批）给出轻量提示。
    const isRoleStation =
      role === 'approver' && !step.isMyStep && step.status === 'awaiting_approval';

    return (
      <div
        ref={(el) => {
          stationRefs.current[step.id] = el;
        }}
        data-step-id={step.id}
        data-step-status={step.status}
        onMouseEnter={() => setHoveredStepId(step.id)}
        onMouseLeave={() => setHoveredStepId((curr) => (curr === step.id ? null : curr))}
        onClick={() => {
          const next = expandedStepId === step.id ? null : step.id;
          setExpandedStepId(next);
          onHighlightStep?.(next);
        }}
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            const next = expandedStepId === step.id ? null : step.id;
            setExpandedStepId(next);
            onHighlightStep?.(next);
          }
        }}
        className={`relative z-20 flex-1 min-w-0 min-h-[58px] max-h-[72px] overflow-hidden rounded-md px-2 py-1.5 transition-colors duration-150 cursor-pointer active:scale-[0.995] ${
          pulseInfo ? 'animate-card-transition-glow' : ''
        } ${
          isCrossPulsing ? 'ring-2 ring-[#0D99FF]/45' : ''
        } ${
          isRollbackTargetPreview
            ? 'bg-[#F5EDFF] border border-dashed border-[#7B2CBF] ring-2 ring-[#7B2CBF]/25'
            : isCurrentTrain
            ? isBlocked
              ? 'bg-[#FFF5F3] border border-[#FFB8A8]'
              : isStalled
              ? 'bg-[#FFF9EE] border border-[#FFC966]'
              : isPaused
              ? 'bg-[#F8FAFC] border border-dashed border-[#94A3B8]'
              : isRolledBack
              ? 'bg-[#FBF7FF] border border-[#C9A8FF]'
              : isAwaiting
              ? 'bg-[#FFF9EE] border border-[#FFD996]'
              : 'bg-white border border-[#9CD3FF] shadow-2xs'
            : isCrossHighlighted
            ? 'bg-white border border-[#9CD3FF]'
            : isExpanded
            ? 'bg-white border border-[#D4DCE6]'
            : compactParallel
            ? 'bg-white/95 border border-[#E2E8F0] hover:border-[#CBD5E1]'
            : 'bg-transparent border border-transparent hover:bg-white/95 hover:border-[#E2E8F0]'
        }`}
      >
        {/* Transit Station Nameplate Row */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {compactParallel && step.branchLabel && (
                <span
                  className="text-[10px] font-bold shrink-0"
                  style={{ color: trackColor }}
                >
                  {step.branchLabel.split(' · ')[0]}
                </span>
              )}
              <span
                className="text-[11px] font-mono font-bold tabular-nums shrink-0"
                style={{
                  color: isCurrentTrain
                    ? isBlocked
                      ? '#E53935'
                      : isAwaiting || isStalled
                      ? '#D98200'
                      : isPaused
                      ? '#64748B'
                      : isRolledBack
                      ? '#7B2CBF'
                      : trackColor
                    : isCompleted
                    ? trackColor
                    : '#94A3B8',
                }}
              >
                {String(step.index).padStart(2, '0')}
              </span>

              <span
                className={`text-[13px] leading-snug truncate ${
                  isCurrentTrain
                    ? 'font-bold text-[#111827]'
                    : isCompleted
                    ? 'font-semibold text-[#1F2937]'
                    : 'font-medium text-[#6B7280]'
                }`}
              >
                {step.title}
              </span>

              {step.isAddedSign && (
                <span className="text-[10.5px] font-semibold text-[#C2410C]">
                  · {step.isAddedSign === 'pre' ? '前加签' : '后加签'}
                </span>
              )}

              {pulseInfo && (
                <span className="text-[10px] font-semibold text-[#005596] animate-panel-enter whitespace-nowrap">
                  · {pulseInfo.origin === 'blocked' ? '已解阻' : '已流转'}
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6E6E]">
              {isRoleStation && (
                <span className="text-[9.5px] font-bold px-1 rounded bg-[#E8F2FA] text-[#005596]">
                  待我{role === 'approver' ? '审' : '办'}
                </span>
              )}
              <span className="truncate">
                {step.assigneeName}
                {showMeSuffix ? '（我）' : ''}
              </span>
              <span aria-hidden="true" className="text-[#CCCCCC]">·</span>
              <span className={`text-[10.5px] font-medium whitespace-nowrap ${meta.textClass}`}>
                {meta.label}
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-0.5 shrink-0">
            <span
              className={`text-[10.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                isCompleted
                  ? 'text-[#0E7A40]'
                  : isBlocked
                  ? 'text-[#E53935]'
                  : isStalled
                  ? 'text-[#B56900]'
                  : isPaused
                  ? 'text-[#475569]'
                  : isRolledBack
                  ? 'text-[#7B2CBF]'
                  : isAwaiting
                  ? 'text-[#B56900]'
                  : isActive
                  ? 'text-[#005596]'
                  : 'text-[#9CA3AF]'
              }`}
            >
              {isBlocked && <AlertTriangle className="w-3 h-3" />}
              {isStalled && <Hourglass className="w-3 h-3" />}
              {isPaused && <Pause className="w-3 h-3" />}
              {isRolledBack && <RotateCcw className="w-3 h-3" />}
              {isAwaiting && <BellRing className="w-3 h-3" />}
              {isActive && <Clock className="w-3 h-3" />}
              <span>{getStatusText(step)}</span>
            </span>

          </div>
        </div>

      </div>
    );
  };

  const tooltipPos = useMemo(() => {
    if (!hoveredConnector) return null;
    const width = 264;
    const height = 112;
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const left =
      hoveredConnector.clientX + 16 + width > winW - 12
        ? Math.max(12, hoveredConnector.clientX - width - 14)
        : hoveredConnector.clientX + 14;
    const top = Math.max(12, Math.min(hoveredConnector.clientY - 36, winH - height - 12));
    return { left, top };
  }, [hoveredConnector]);

  return (
    <div className="flex flex-col h-full bg-white relative">
      {/* Authentic Beijing Rail Transit Map Title Header */}
      <div className="border-b border-[#E6E6E6] bg-white relative">
        <div className="px-4 py-2 bg-[#004B87] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="px-1.5 py-0.5 text-[10px] font-bold text-white rounded-xs shrink-0 whitespace-nowrap border border-white/25"
              style={{ backgroundColor: lineIdentity.color }}
            >
              {lineIdentity.code}
            </span>
            <h2 className="text-[13px] font-bold tracking-tight truncate">
              {lineIdentity.lineName}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowGantt((v) => !v)}
              aria-expanded={showGantt}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                showGantt
                  ? 'bg-white text-[#004B87] border-white'
                  : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
              }`}
            >
              <CalendarRange className="w-3 h-3" />
              <span>甘特图</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLegend((v) => !v)}
              className={`px-2 py-0.5 text-[10.5px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                showLegend
                  ? 'bg-white text-[#004B87] border-white'
                  : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
              }`}
            >
              图例
            </button>
          </div>
        </div>

        {/* Floating Legend Popover (never pushes map layout downward) */}
        {showLegend && (
          <div className="absolute right-3 top-10 z-40 w-[300px] p-3 rounded-lg bg-white border border-[#D4DCE6] shadow-lg space-y-2 text-[10.5px] text-[#4A4A4A] animate-panel-enter">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full border-[2.5px] border-[#0D99FF] bg-[#F0F8FF] flex items-center justify-center shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0D99FF] animate-led-breathe-blue" />
                </span>
                <span>运行中</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#E53935]">
                <span className="w-4 h-4 rounded-full border-[2.5px] border-[#E53935] bg-[#FFF5F5] flex items-center justify-center shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#E53935] animate-led-blink-red" />
                </span>
                <span>红灯阻断</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#B56900]">
                <span className="w-4 h-4 rounded-full border-[2.5px] border-[#D98200] bg-[#FFFBEB] flex items-center justify-center shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] animate-led-pulse-amber" />
                </span>
                <span>待审 / 缓行</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <TransferHubGlyph size={15} borderColor={lineIdentity.color} />
                <span>分叉 / 并轨站</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-5 h-1.5 inline-block rounded-full"
                  style={{ backgroundColor: lineIdentity.color }}
                />
                <span>{lineIdentity.code}主线</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#7B2CBF]">
                <svg width="20" height="6" viewBox="0 0 20 6" aria-hidden="true">
                  <path
                    d="M 1 5 C 6 1, 14 1, 19 5"
                    fill="none"
                    stroke="#7B2CBF"
                    strokeWidth="2"
                    strokeDasharray="3.5 2.5"
                  />
                </svg>
                <span>折返线</span>
              </span>
            </div>
          </div>
        )}

        <div className="px-4 py-2.5 space-y-2 bg-[#FAFAFA]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[#1E1E1E]">
              <TrainFront
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: lineIdentity.color }}
              />
              {displaySteps.length === 0 ? (
                <span className="text-[#6E6E6E] truncate">
                  暂无{role === 'approver' ? '审批' : '执行'}站点
                </span>
              ) : isZeroState ? (
                <span className="flex items-center gap-1 min-w-0 truncate text-[#5C5C5C]">
                  <span className="font-semibold text-[#1E1E1E] shrink-0">00 待启动</span>
                  {displaySteps[0] && (
                    <>
                      <ArrowRight className="w-3 h-3 text-[#9A9A9A] shrink-0" />
                      <span className="truncate">
                        {String(displaySteps[0].index).padStart(2, '0')} {displaySteps[0].title}
                      </span>
                    </>
                  )}
                </span>
              ) : workflow.stage === 'completed' || completedCount === displaySteps.length ? (
                <span className="font-medium text-[#0E7A40] truncate">
                  {role === 'manager' || litigationAllVisible
                    ? `${terminalStation?.title} · 全线归档`
                    : `${displaySteps.length} 站已全部过站`}
                </span>
              ) : primaryCurrentStep ? (
                <span className="flex items-center gap-1 min-w-0 truncate">
                  <span className="font-semibold truncate">
                    {String(primaryCurrentStep.index).padStart(2, '0')} {primaryCurrentStep.title}
                  </span>
                  {nextStation && (
                    <>
                      <ArrowRight className="w-3 h-3 text-[#9A9A9A] shrink-0" />
                      <span className="text-[#6E6E6E] truncate">
                        {nextStation.title}
                      </span>
                    </>
                  )}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold">
              <span className={`whitespace-nowrap ${engineBadge.textClass}`}>
                {engineBadge.label}
              </span>
              <span aria-hidden="true" className="text-[#CCCCCC]">·</span>
              <span
                className="font-mono tabular-nums whitespace-nowrap"
                style={{ color: lineIdentity.color }}
              >
                {completedCount}/{displaySteps.length} · {progressPercent}%
              </span>
            </div>
          </div>

          {displaySteps.length > 0 && (
            <div className="px-2 py-1.5 rounded bg-white border border-[#E6E6E6] flex items-center gap-0.5 overflow-x-auto" aria-label="站序微缩线路条">
              {displaySteps.map((s, idx) => {
                const nextInStrip = displaySteps[idx + 1];
                const isCurr = isActionableStatus(s.status);
                const isDone = s.status === 'completed';
                const dotColor =
                  s.status === 'blocked'
                    ? '#E53935'
                    : s.status === 'stalled' || s.status === 'awaiting_approval'
                    ? '#D98200'
                    : s.status === 'paused'
                    ? '#64748B'
                    : s.status === 'rolled_back'
                    ? '#7B2CBF'
                    : isCurr || isDone
                    ? lineIdentity.color
                    : '#CBD5E1';

                const stripRailId = `strip-${s.id}`;

                return (
                  <div key={s.id} className="flex items-center flex-1 min-w-[20px] last:flex-none">
                    <button
                      type="button"
                      title={`${String(s.index).padStart(2, '0')} ${s.title}`}
                      onClick={() => {
                        setExpandedStepId(s.id);
                        onHighlightStep?.(s.id);
                        stationRefs.current[s.id]?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'nearest',
                        });
                      }}
                      className="group relative flex items-center justify-center w-5 h-5 shrink-0 cursor-pointer"
                    >
                      {isCurr && (
                        <span
                          className="absolute inset-0 rounded-full opacity-25 animate-ping"
                          style={{ backgroundColor: dotColor }}
                        />
                      )}
                      <span
                        className={`relative z-10 flex items-center justify-center rounded-full text-[9px] font-mono font-bold transition-transform group-hover:scale-110 ${
                          isCurr
                            ? 'w-4.5 h-4.5 text-white shadow-2xs'
                            : isDone
                            ? 'w-3.5 h-3.5 bg-white border-[2.5px]'
                            : 'w-3.5 h-3.5 bg-white border-[1.5px] text-[#94A3B8]'
                        }`}
                        style={
                          isCurr
                            ? { backgroundColor: dotColor }
                            : isDone
                            ? { borderColor: dotColor, color: dotColor }
                            : { borderColor: dotColor }
                        }
                      >
                        {s.index}
                      </span>
                    </button>
                    {idx < displaySteps.length - 1 && (
                      <div
                        className="h-[5px] flex-1 min-w-[6px] cursor-pointer flex items-center"
                        onMouseEnter={(e) =>
                          handleHoverConnector(
                            buildConnectorTiming(
                              s,
                              nextInStrip,
                              workflow,
                              `${String(s.index).padStart(2, '0')} ${s.title} → ${String(nextInStrip.index).padStart(2, '0')} ${nextInStrip.title}`,
                              dotColor,
                              stripRailId,
                              e.clientX,
                              e.clientY
                            )
                          )
                        }
                        onMouseMove={(e) => handleMoveConnector(stripRailId, e.clientX, e.clientY)}
                        onMouseLeave={() => handleLeaveConnector(stripRailId)}
                      >
                        <div
                          className="h-[3px] w-full transition-all"
                          style={{
                            backgroundColor: isDone
                              ? lineIdentity.color
                              : isCurr
                              ? `${lineIdentity.color}55`
                              : '#E2E8F0',
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Authentic Schematic Transit Map Canvas with Unified 1:1 Node-to-Node SVG Rail Layer */}
      <div
        onScroll={() => setHoveredConnector(null)}
        className="flex-1 overflow-y-auto px-4 py-4"
        style={{
          backgroundColor: '#FFFFFF',
          backgroundImage:
            'linear-gradient(to right, rgba(0, 75, 135, 0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 75, 135, 0.035) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      >
        <div ref={canvasInnerRef} className="relative space-y-3">
          {/* Unified 1:1 Pixel-Aligned Node-to-Node Track SVG Layer (sits behind station roundels, unbroken from node to node) */}
          {canvasBox.width > 0 && canvasBox.height > 0 && (
            <svg
              width={canvasBox.width}
              height={canvasBox.height}
              viewBox={`0 0 ${canvasBox.width} ${canvasBox.height}`}
              className="absolute inset-0 z-10 pointer-events-none overflow-visible"
            >
              {routedTracks.map((seg) => {
                const isHovered =
                  hoveredConnector?.id === seg.id ||
                  hoveredStepId === seg.fromStep.id ||
                  hoveredStepId === seg.toStep.id ||
                  (seg.rollbackTargetId &&
                    rollbackPreviewTargetId === seg.rollbackTargetId);

                return (
                  <g key={seg.id}>
                    {/* Protective white isolation casing ensures crisp separation on multi-track turns */}
                    <path
                      d={seg.pathD}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={seg.strokeWidth + 4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Track bed halo */}
                    <path
                      d={seg.pathD}
                      fill="none"
                      stroke={seg.rail.casingColor}
                      strokeWidth={
                        isHovered ? seg.strokeWidth + 6 : seg.strokeWidth + 3
                      }
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Core solid/dashed Beijing transit rail */}
                    <path
                      d={seg.pathD}
                      fill="none"
                      stroke={seg.rail.color}
                      strokeWidth={isHovered ? seg.strokeWidth + 1.2 : seg.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={seg.rail.dashed ? seg.rail.dasharray : undefined}
                      opacity={seg.kind === 'rollback' && !isHovered ? 0.84 : 1}
                      className={seg.rail.dashed ? seg.rail.flowClass : undefined}
                    />
                    {/* Flowing inner current for active/completed solid tracks */}
                    {!seg.rail.dashed && seg.rail.flowOverlayColor && (
                      <path
                        d={seg.pathD}
                        fill="none"
                        stroke={seg.rail.flowOverlayColor}
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={seg.rail.dasharray}
                        className={seg.rail.flowClass}
                      />
                    )}
                    {/* Moving train signal dot along exact node-to-node path */}
                    {seg.rail.showParticle && seg.kind !== 'rollback' && (
                      <circle
                        r="2.6"
                        fill="#FFFFFF"
                        stroke={seg.rail.color}
                        strokeWidth="1.8"
                      >
                        <animateMotion
                          dur={seg.rail.particleDur}
                          repeatCount="indefinite"
                          path={seg.pathD}
                        />
                      </circle>
                    )}
                    {/* Crisp directional arrowhead for rollback entry */}
                    {seg.arrowPoints && (
                      <polyline
                        points={seg.arrowPoints}
                        fill="none"
                        stroke={seg.rail.color}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {/* Wide transparent hover hit target */}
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
            </svg>
          )}

          {segments.length === 0 && (
            <div className="relative z-20 p-6 rounded-lg border border-dashed border-[#DCDCDC] bg-white text-center text-xs text-[#6E6E6E]">
              暂无分配站点
            </div>
          )}

          {segments.map((seg) => {
            if (seg.kind === 'parallel_group') {
              // A branch may carry several stations (a lane), so group by lane and stack each
              // lane vertically; one station per the old two-branch shape still renders the same.
              const lanes = new Map<number, WorkflowStep[]>();
              for (const branch of seg.branches) {
                const lane = branch.lane ?? 0;
                lanes.set(lane, [...(lanes.get(lane) ?? []), branch]);
              }
              const laneGroups = [...lanes.entries()].sort((a, b) => a[0] - b[0]);
              const laneCount = laneGroups.length;
              const gridClass =
                laneCount === 1
                  ? 'grid-cols-1'
                  : laneCount === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : laneCount === 3
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';

              return (
                <div key={seg.branchGroupId} className="relative py-3">
                  {/* Parallel lanes: each lane stacks its stations; roundels sit on the rail corridor */}
                  <div className={`grid ${gridClass} gap-2 items-start`}>
                    {laneGroups.map(([lane, laneSteps], laneIdx) => {
                      const laneColor =
                        lineIdentity.extraBranchColors[
                          laneIdx % lineIdentity.extraBranchColors.length
                        ];
                      return (
                        <div key={`lane-${lane}`} className="flex flex-col gap-1.5 min-w-0">
                          {laneSteps.map((br, stepIdx) => (
                            <div key={br.id} className="flex items-start gap-1.5 min-w-0">
                              {renderStationRoundel(
                                br,
                                false,
                                false,
                                laneColor,
                                stepIdx === 0 ? railGutterWidth : 34
                              )}
                              {renderStationPlate(br, {
                                compactParallel: true,
                                trackColor: laneColor,
                              })}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const step = seg.step;
            const isFirstStation = step.index === 1;
            const isRealTerminal = step.index === workflow.steps.length;

            return (
              <div key={step.id} className="relative flex items-start gap-2">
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

          {rollbackEdges.length > 0 && (
            <div className="relative z-20 mt-4 pt-3 border-t border-dashed border-[#D8B4FE] flex flex-wrap gap-1.5">
              {allocatedRollbacks.items.map(({ edge, fromStep, toStep, channel }) => {
                const isPreviewing = rollbackPreviewTargetId === toStep.id;
                const idxKey = `rb-idx-${edge.fromStepId}-${edge.toStepId}`;
                return (
                  <button
                    key={`${edge.fromStepId}-${edge.toStepId}`}
                    type="button"
                    onMouseEnter={(e) => {
                      setRollbackPreviewTargetId(toStep.id);
                      handleHoverConnector(
                        buildConnectorTiming(
                          fromStep,
                          toStep,
                          workflow,
                          `折返联络线（外环 ${channel + 1} 道）：${String(fromStep.index).padStart(2, '0')} → ${String(toStep.index).padStart(2, '0')}`,
                          '#7B2CBF',
                          idxKey,
                          e.clientX,
                          e.clientY
                        )
                      );
                    }}
                    onMouseMove={(e) => handleMoveConnector(idxKey, e.clientX, e.clientY)}
                    onMouseLeave={() => {
                      setRollbackPreviewTargetId(null);
                      handleLeaveConnector(idxKey);
                    }}
                    onClick={() => {
                      setExpandedStepId(toStep.id);
                      onHighlightStep?.(toStep.id);
                      stationRefs.current[toStep.id]?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'nearest',
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] transition-colors duration-150 cursor-pointer ${
                      isPreviewing
                        ? 'bg-[#F5EDFF] border-[#7B2CBF] text-[#5B1FA6]'
                        : 'bg-white border-[#EFE0FF] hover:border-[#C59BFF] text-[#4A4A4A]'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3 text-[#7B2CBF] shrink-0" />
                    <span className="font-mono font-medium">
                      {String(fromStep.index).padStart(2, '0')} → {String(toStep.index).padStart(2, '0')}
                    </span>
                    <span className="text-[10.5px] text-[#7B2CBF] truncate max-w-[140px]">
                      {edge.label || toStep.title}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <WorkflowGanttPanel
        workflow={workflow}
        steps={displaySteps}
        lineColor={lineIdentity.color}
        branchColors={lineIdentity.extraBranchColors}
        isOpen={showGantt}
        onToggleOpen={() => setShowGantt((value) => !value)}
        activeStepId={expandedStepId ?? highlightedStepId ?? primaryCurrentStep?.id}
        onSelectStep={(step) => {
          setExpandedStepId(step.id);
          onHighlightStep?.(step.id);
          stationRefs.current[step.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
      />
      {selectedStep && (
        <section
          aria-label="节点详情"
          className="shrink-0 border-t border-[#D7E3EE] bg-white shadow-[0_-4px_14px_rgba(15,68,110,0.08)]"
        >
          <div className="flex items-start justify-between gap-3 px-4 py-2.5 bg-[#F7FBFF]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-mono font-bold text-[#005596]">
                  {String(selectedStep.index).padStart(2, '0')}
                </span>
                <h3 className="text-[13px] font-semibold text-[#182230] truncate">
                  {selectedStep.title}
                </h3>
                <span className="text-[10.5px] font-medium text-[#66788A] shrink-0">
                  {getStatusText(selectedStep)}
                </span>
              </div>
              <p className="mt-0.5 text-[10.5px] text-[#66788A] truncate">
                {selectedStep.assigneeName}
                {selectedStep.isMyStep ? '（我）' : ''} ·{' '}
                {getNodeTypeMeta(selectedStep.nodeType).label}
                {selectedStep.branchLabel ? ` · ${selectedStep.branchLabel}` : ''}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭节点详情"
              title="关闭节点详情"
              onClick={() => {
                setExpandedStepId(null);
                onHighlightStep?.(null);
              }}
              className="shrink-0 p-1 rounded text-[#64748B] hover:bg-[#E8F2FA] hover:text-[#164E70] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-[190px] overflow-y-auto px-4 py-2.5 space-y-1.5 text-[11px] leading-relaxed">
            {(role === 'manager' ||
              litigationAllVisible ||
              (role === 'executor' && !selectedStep.humanTask)) &&
              selectedStep.aiRoleTask && (
                <p className="text-[#4A4A4A]">
                  <span className="font-semibold text-[#7B2CBF]">AI：</span>
                  {selectedStep.aiRoleTask}
                </p>
              )}
            {selectedStep.humanTask && (
              <p className="text-[#4A4A4A]">
                <span className="font-semibold text-[#1E1E1E]">
                  {role === 'executor' && !litigationAllVisible ? '交付：' : '人工：'}
                </span>
                {selectedStep.humanTask}
              </p>
            )}
            {(role === 'manager' || role === 'approver' || litigationAllVisible) &&
              selectedStep.aiOutput && (
                <p className="text-[#5B21B6]">
                  <span className="font-semibold">产出：</span>
                  {selectedStep.aiOutput}
                </p>
              )}
            {selectedStep.outputSummary && (
              <p className="text-[#0E7A40]">
                <span className="font-semibold">回执：</span>
                {selectedStep.outputSummary}
              </p>
            )}
            {(selectedStep.completedAt ||
              selectedStep.durationLabel ||
              (selectedStep.dwellHours && selectedStep.expectedHours)) && (
              <p className="text-[#64748B]">
                <span className="font-semibold">时间：</span>
                {selectedStep.completedAt || selectedStep.durationLabel || '未完成'}
                {selectedStep.dwellHours && selectedStep.expectedHours
                  ? ` · 滞站 ${selectedStep.dwellHours}h / 标时 ${selectedStep.expectedHours}h`
                  : ''}
              </p>
            )}
            {selectedStep.pauseReason && (
              <p className="text-[#475569]">
                <span className="font-semibold">暂停原因：</span>
                {selectedStep.pauseReason}
              </p>
            )}
            {selectedStep.attachments && selectedStep.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selectedStep.attachments.map((att, idx) => (
                  <span
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#005596]"
                  >
                    <FileText className="w-3 h-3 shrink-0" />
                    {att.name}
                    {att.sizeLabel ? ` · ${att.sizeLabel}` : ''}
                  </span>
                ))}
              </div>
            )}

            {selectedStep.preReview && (
              <p className="text-[#7C3AED]">
                <span className="font-semibold">预审：</span>
                {selectedStep.preReview.note} · {selectedStep.preReview.byName}{' '}
                {selectedStep.preReview.at}
              </p>
            )}

            {canPreReview && (
              <div className="space-y-1">
                <div className="flex items-end gap-1.5">
                  <textarea
                    aria-label="预审意见"
                    value={preReviewDraft}
                    onChange={(event) => setPreReviewDraft(event.target.value)}
                    rows={2}
                    className="flex-1 resize-none rounded border border-[#D7E3EE] px-2 py-1 text-[11px] text-[#182230] outline-none focus:border-[#007BE5]"
                  />
                  <button
                    type="button"
                    disabled={savingPreReview || !preReviewDraft.trim()}
                    onClick={async () => {
                      setSavingPreReview(true);
                      setPreReviewError(null);
                      try {
                        await onPreReview?.(selectedStep.id, preReviewDraft.trim());
                        setPreReviewDraft('');
                      } catch (err) {
                        setPreReviewError(err instanceof Error ? err.message : '预审意见提交失败');
                      } finally {
                        setSavingPreReview(false);
                      }
                    }}
                    className="shrink-0 px-2.5 py-1 text-[11px] font-medium text-white bg-[#007BE5] hover:bg-[#0069C4] disabled:bg-[#C9D6E3] rounded cursor-pointer"
                  >
                    预审
                  </button>
                </div>
                {preReviewError && (
                  <p role="alert" className="text-[#C2410C]">
                    {preReviewError}
                  </p>
                )}
              </div>
            )}

            <div className="pt-1 flex flex-wrap items-center gap-2">
              {selectedStep.externalAction && onOpenExternalStep && (
                <button
                  type="button"
                  onClick={() => onOpenExternalStep(selectedStep)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#007BE5] bg-[#EBF5FF] hover:bg-[#D8EEFF] border border-[#B8E0FF] rounded cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  {selectedStep.externalAction.label}
                </button>
              )}
              {onGuideToChat && (
                <button
                  type="button"
                  onClick={() => onGuideToChat(selectedStep, getSuggestedRoleForStep(selectedStep))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#4A4A4A] bg-white hover:bg-[#F5F5F5] border border-[#DCDCDC] rounded cursor-pointer"
                >
                  <MessageSquare className="w-3 h-3" />
                  {getGuideLabelForStep(selectedStep)}
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Floating Connector Timing & Blocked-Days Tooltip */}
      {hoveredConnector && tooltipPos && (
        <div
          role="tooltip"
          style={{ left: tooltipPos.left, top: tooltipPos.top }}
          className="fixed z-50 w-[264px] pointer-events-none rounded-lg border border-[#D4DCE6] bg-white/98 shadow-lg px-3 py-2.5 text-left animate-panel-enter"
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#F0F0F0]">
            <span className="inline-flex items-center gap-1.5 min-w-0 text-[11px] font-semibold text-[#1E1E1E]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: hoveredConnector.color }}
              />
              <span className="truncate">{hoveredConnector.routeTitle}</span>
            </span>
            <span className="text-[10px] font-medium text-[#6E6E6E] shrink-0 whitespace-nowrap">
              {hoveredConnector.statusLabel}
            </span>
          </div>

          <div className="mt-1.5 space-y-1 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6E6E]">预计耗时</span>
              <span className="font-mono tabular-nums font-semibold text-[#1E1E1E]">
                {hoveredConnector.expectedText}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#6E6E6E]">已阻塞</span>
              <span
                className={`font-mono tabular-nums font-bold ${
                  hoveredConnector.blockedDays > 0
                    ? hoveredConnector.status === 'blocked'
                      ? 'text-[#E53935]'
                      : 'text-[#B56900]'
                    : 'text-[#0E7A40]'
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
