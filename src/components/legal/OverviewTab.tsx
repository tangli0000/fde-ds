import { useId, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type {
  LegalDecisionItem,
  LegalOverviewPayload,
  LegalRiskType,
  LegalStageBucket,
} from "../../types/workflow";
import {
  DECISION_LABEL,
  Dot,
  DualArcCommandGauge,
  RISK_LABEL,
  RiskRadarSvg,
  SectionHead,
  ToneBadge,
  levelTone,
  ratio,
  toneColor,
  wan,
} from "./cockpitPrimitives";
import type { CockpitTone } from "./cockpitPrimitives";

/**
 * Smooth Catmull-Rom cubic Bezier SVG path generator inside 0..1000 x 0..100 coordinate space.
 */
function smoothCurvePath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = Math.min(points.length - 1, i + 2);
    const p3Pt = points[p3];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(2, Math.min(98, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3Pt.x - p1.x) / 6;
    const cp2y = Math.max(2, Math.min(98, p2.y - (p3Pt.y - p1.y) / 6));
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(
      1
    )}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function OverviewTab({
  overview,
  unarchivedCount,
  canDecide,
  onOpenContract,
  onOpenDecisionItem,
  onPickStage,
  onPickRiskType,
}: {
  overview: LegalOverviewPayload;
  unarchivedCount: number;
  canDecide: boolean;
  onOpenContract: (contractId: string) => void;
  onOpenDecisionItem: (item: LegalDecisionItem) => void;
  onPickStage: (stage: LegalStageBucket["stage"]) => void;
  onPickRiskType: (type: LegalRiskType) => void;
}) {
  const { exposure, recovery, limitation, stages, decisions, risks, trend } = overview;
  const chartUid = useId().replace(/:/g, "");
  const [hoveredExposure, setHoveredExposure] = useState<string | null>(null);
  const [hoveredStage, setHoveredStage] = useState<LegalStageBucket["stage"] | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [hoveredRiskType, setHoveredRiskType] = useState<string | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  const openCount = stages.filter((s) => s.stage !== "closed").reduce((n, s) => n + s.count, 0);
  const closedUnarchivedCount = stages.find((s) => s.stage === "closed")?.count ?? 0;
  const maxStageAmount = Math.max(...stages.map((s) => s.amount), 1);
  const totalStageAmount = Math.max(
    1,
    stages.reduce((sum, s) => sum + s.amount, 0)
  );
  const maxTrend = Math.max(...trend.map((t) => Math.max(t.plan, t.recovered)), 1);
  const planAttainment = ratio(recovery.recovered, recovery.plan);

  const decisionBreakdown = useMemo(() => {
    const counts: Record<LegalDecisionItem["kind"], number> = {
      suit: 0,
      settlement: 0,
      fee: 0,
      write_off: 0,
    };
    for (const item of decisions) {
      counts[item.kind] += 1;
    }
    const parts = (Object.keys(counts) as LegalDecisionItem["kind"][])
      .filter((k) => counts[k] > 0)
      .map((k) => `${DECISION_LABEL[k]} ${counts[k]}`);
    return parts.length > 0 ? parts.join(" · ") : "当前无积压审批";
  }, [decisions]);

  const exposureBreakdown = useMemo(
    () => [
      {
        key: "inFlight",
        short: "在诉",
        label: "在诉（立案至执行）",
        value: exposure.inFlight,
        tone: "cta" as CockpitTone,
      },
      {
        key: "preLitigation",
        short: "逾期未诉",
        label: "逾期未诉（准入待决）",
        value: exposure.preLitigation,
        tone: "warn" as CockpitTone,
      },
      {
        key: "terminated",
        short: "终本",
        label: "终本（已终结执行）",
        value: exposure.terminated,
        tone: "muted" as CockpitTone,
      },
    ],
    [exposure.inFlight, exposure.preLitigation, exposure.terminated]
  );

  const riskBreakdown = useMemo(() => {
    const map = new Map<
      LegalRiskType,
      { total: number; high: number; med: number; low: number }
    >();
    (Object.keys(RISK_LABEL) as LegalRiskType[]).forEach((k) => {
      map.set(k, { total: 0, high: 0, med: 0, low: 0 });
    });
    risks.forEach((risk) => {
      const entry = map.get(risk.type) ?? { total: 0, high: 0, med: 0, low: 0 };
      entry.total += 1;
      if (risk.level === "高") entry.high += 1;
      else if (risk.level === "中") entry.med += 1;
      else entry.low += 1;
      map.set(risk.type, entry);
    });
    return Array.from(map.entries());
  }, [risks]);

  const sortedRiskRows = useMemo(
    () =>
      riskBreakdown
        .filter(([, stat]) => stat.total > 0)
        .sort((a, b) => b[1].high - a[1].high || b[1].total - a[1].total),
    [riskBreakdown]
  );

  const maxRiskCount = Math.max(1, ...riskBreakdown.map((r) => r[1].total));
  const hoveredStageItem = hoveredStage
    ? stages.find((s) => s.stage === hoveredStage) ?? null
    : null;
  const hoveredPointIndex = hoveredMonth
    ? trend.findIndex((point) => point.month === hoveredMonth)
    : -1;
  const hoveredPoint = hoveredPointIndex >= 0 ? trend[hoveredPointIndex] : null;

  const trendPoints = useMemo(() => {
    const len = Math.max(1, trend.length);
    return trend.map((point, idx) => {
      const x = ((idx + 0.5) / len) * 1000;
      const yRec = 100 - Math.max(4, (point.recovered / maxTrend) * 90);
      const yPlan = 100 - Math.max(4, (point.plan / maxTrend) * 90);
      return {
        ...point,
        x,
        yRec,
        yPlan,
        recTopPct: 100 - Math.max(4, (point.recovered / maxTrend) * 90),
      };
    });
  }, [trend, maxTrend]);

  const recCurveD = useMemo(
    () => smoothCurvePath(trendPoints.map((p) => ({ x: p.x, y: p.yRec }))),
    [trendPoints]
  );

  const recAreaD = useMemo(() => {
    if (trendPoints.length === 0) return "";
    const first = trendPoints[0];
    const last = trendPoints[trendPoints.length - 1];
    return `${recCurveD} L ${last.x.toFixed(1)} 100 L ${first.x.toFixed(1)} 100 Z`;
  }, [recCurveD, trendPoints]);

  return (
    <div className="space-y-4">
      {/* =====================================================================
          STAGE 1: FULL-WIDTH EXECUTIVE COMMAND DECK
          Left 5 Cols: Global Exposure & Recovery Dial | Right 7 Cols: Main Trend
         ===================================================================== */}
      <section
        aria-label="全局法务态势主控台"
        className="rounded-xl border border-t-border bg-t-surface overflow-hidden grid grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-t-border"
      >
        {/* Left 5 Cols: Hero Exposure Telemetry Stage */}
        <div className="col-span-12 xl:col-span-5 flex flex-col justify-between flow-canvas-dots">
          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold tracking-tight text-t-text">
                  全局资金与风险敞口
                </span>
                <span className="text-[11px] font-mono tabular-nums text-t-muted">
                  全口径监控
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-t-muted">
                平均结案 {overview.avgCloseDays} 天
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5 my-auto">
              <DualArcCommandGauge
                segments={exposureBreakdown.map((item) => ({
                  key: item.key,
                  label: item.short,
                  value: item.value,
                  tone: item.tone,
                }))}
                innerPct={recovery.rate}
                innerLabel="回款"
                centerValue={wan(exposure.total)}
                centerLabel="敞口合计(万)"
                activeKey={hoveredExposure}
                onHoverKey={setHoveredExposure}
              />

              <div className="flex-1 w-full min-w-0 space-y-3">
                <div>
                  <div className="text-[11px] font-medium text-t-text-3">风险敞口</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[30px] font-bold font-mono tabular-nums tracking-tight leading-none text-t-danger">
                      {wan(exposure.total)}
                    </span>
                    <span className="text-xs font-medium text-t-muted">万</span>
                  </div>
                </div>

                <ul className="space-y-1.5 pt-2 border-t border-t-border/80">
                  {exposureBreakdown.map((item) => {
                    const active = hoveredExposure === item.key;
                    return (
                      <li
                        key={item.key}
                        onMouseEnter={() => setHoveredExposure(item.key)}
                        onMouseLeave={() => setHoveredExposure(null)}
                        className={`flex items-center gap-2 px-1.5 py-0.5 -mx-1.5 rounded-md text-[11.5px] transition-colors cursor-default ${
                          active ? "bg-t-surface/90 shadow-xs" : ""
                        }`}
                      >
                        <Dot tone={item.tone} />
                        <span className="text-t-text-2 truncate">{item.short}</span>
                        <span className="ml-auto font-mono tabular-nums font-semibold text-t-text">
                          {wan(item.value)}万
                        </span>
                        <span className="w-10 text-right font-mono tabular-nums text-[11px] text-t-muted">
                          {ratio(item.value, exposure.total)}%
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>

          {/* Seamless 3-Metric Baseline Strip */}
          <div className="grid grid-cols-3 divide-x divide-t-border border-t border-t-border bg-t-surface/90">
            <div className="px-4 py-2.5 min-w-0">
              <div className="text-[11px] text-t-muted">在办案件</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-[18px] font-bold font-mono tabular-nums leading-none text-t-text">
                  {openCount}
                </span>
                <span className="text-[11px] text-t-muted">件</span>
              </div>
              <div className="mt-1 text-[10.5px] font-mono tabular-nums text-t-muted truncate">
                未归档 {unarchivedCount} 件
              </div>
            </div>

            <div className="px-4 py-2.5 min-w-0">
              <div className="text-[11px] text-t-muted">已回款</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-[18px] font-bold font-mono tabular-nums leading-none text-t-ok">
                  {wan(recovery.recovered)}
                </span>
                <span className="text-[11px] text-t-muted">万</span>
              </div>
              <div className="mt-1 text-[10.5px] font-mono tabular-nums text-t-muted truncate">
                判决 {wan(recovery.judged)} 万 · {recovery.rate}%
              </div>
            </div>

            <div className="px-4 py-2.5 min-w-0">
              <div className="text-[11px] text-t-muted truncate">90 天内时效届满</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span
                  className={`text-[18px] font-bold font-mono tabular-nums leading-none ${
                    limitation.count > 0 ? "text-t-danger" : "text-t-text"
                  }`}
                >
                  {limitation.count}
                </span>
                <span className="text-[11px] text-t-muted">件</span>
              </div>
              <div className="mt-1 text-[10.5px] font-mono tabular-nums text-t-muted truncate">
                {limitation.count > 0
                  ? `${wan(limitation.amount)}万 · 最早 ${limitation.minDays}天`
                  : "暂无临期"}
              </div>
            </div>
          </div>
        </div>

        {/* Right 7 Cols: Hero 12-Month Recovery Trajectory Canvas */}
        <div className="relative col-span-12 xl:col-span-7 p-4 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <h3 className="text-[13px] font-semibold tracking-tight text-t-text">
                回款趋势与计划达成
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-t-muted">
                本年计划 {wan(recovery.plan)} 万 · 达成 {planAttainment}%
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-t-muted">
                <span className="w-2.5 h-2 rounded-[2px] bg-t-elevated border border-t-border-strong/60" />
                月度计划
              </span>
              <span className="inline-flex items-center gap-1.5 text-t-text-2">
                <span className="w-3 h-[2px] rounded-full bg-t-accent" />
                实际回款
              </span>
              <ToneBadge text={`缺口 ${wan(recovery.gap)} 万`} tone="warn" />
            </div>
          </div>

          <div className="flex-1 min-h-[190px] flex items-stretch gap-2.5 pt-2">
            {/* Y-axis scale */}
            <div className="flex flex-col justify-between text-[10px] font-mono tabular-nums text-t-muted pb-6 w-8 text-right shrink-0">
              <span>{wan(maxTrend)}</span>
              <span>{wan(Math.round(maxTrend * 0.66))}</span>
              <span>{wan(Math.round(maxTrend * 0.33))}</span>
              <span>0</span>
            </div>

            <div className="flex-1 flex flex-col min-w-0">
              <div
                className="relative flex-1 border-b border-t-border"
                onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
              >
                <svg
                  viewBox="0 0 1000 100"
                  preserveAspectRatio="none"
                  className="w-full h-full block overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={`${chartUid}-hero-fill`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--t-accent)" stopOpacity="0.28" />
                      <stop offset="85%" stopColor="var(--t-accent)" stopOpacity="0.03" />
                      <stop offset="100%" stopColor="var(--t-accent)" stopOpacity="0" />
                    </linearGradient>
                    <filter id={`${chartUid}-glow`} x="-5%" y="-20%" width="110%" height="140%">
                      <feDropShadow
                        dx="0"
                        dy="2"
                        stdDeviation="2.2"
                        floodColor="var(--t-accent)"
                        floodOpacity="0.32"
                      />
                    </filter>
                  </defs>

                  {[8, 38, 68].map((yPos) => (
                    <line
                      key={yPos}
                      x1="0"
                      y1={yPos}
                      x2="1000"
                      y2={yPos}
                      stroke="var(--t-border)"
                      strokeWidth="1"
                      strokeDasharray="3 4"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}

                  {trendPoints.map((pt) => {
                    const slotW = 1000 / Math.max(1, trendPoints.length);
                    const barW = slotW * 0.44;
                    const barX = pt.x - barW / 2;
                    const active = hoveredMonth === pt.month;
                    return (
                      <rect
                        key={pt.month}
                        x={barX}
                        y={pt.yPlan}
                        width={barW}
                        height={Math.max(2, 100 - pt.yPlan)}
                        rx={3}
                        fill={active ? "var(--t-border-strong)" : "var(--t-elevated)"}
                        opacity={active ? 0.95 : 0.82}
                      />
                    );
                  })}

                  {recAreaD ? (
                    <path d={recAreaD} fill={`url(#${chartUid}-hero-fill)`} />
                  ) : null}

                  {hoveredPointIndex >= 0 && trendPoints[hoveredPointIndex] ? (
                    <line
                      x1={trendPoints[hoveredPointIndex].x}
                      y1="0"
                      x2={trendPoints[hoveredPointIndex].x}
                      y2="100"
                      stroke="var(--t-accent)"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                      vectorEffect="non-scaling-stroke"
                      opacity="0.7"
                    />
                  ) : null}

                  {recCurveD ? (
                    <path
                      d={recCurveD}
                      fill="none"
                      stroke="var(--t-accent)"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                      filter={`url(#${chartUid}-glow)`}
                    />
                  ) : null}
                </svg>

                <div className="absolute inset-0 flex">
                  {trendPoints.map((pt) => {
                    const active = hoveredMonth === pt.month;
                    const met = pt.recovered >= pt.plan;
                    return (
                      <div
                        key={pt.month}
                        onMouseEnter={() => setHoveredMonth(pt.month)}
                        onMouseLeave={() =>
                          setHoveredMonth((prev) => (prev === pt.month ? null : prev))
                        }
                        className="relative flex-1 h-full cursor-default"
                      >
                        <span
                          className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                            active
                              ? "w-3 h-3 ring-4 ring-t-accent/20 bg-t-surface border-2 border-t-accent"
                              : met
                              ? "w-2 h-2 bg-t-accent border border-t-surface"
                              : "w-1.5 h-1.5 bg-t-surface border-[1.5px] border-t-accent"
                          }`}
                          style={{ top: `${pt.recTopPct}%` }}
                        />
                        {active && (
                          <div
                            role="tooltip"
                            className="pointer-events-none fixed z-[9999] px-3 py-2 rounded-xl bg-t-surface/95 dark:bg-t-elevated/95 backdrop-blur-md border border-t-border-strong/85 shadow-lg text-[11px] space-y-1 min-w-[172px] animate-panel-enter"
                            style={{
                              left: Math.min(window.innerWidth - 200, mousePos.x + 14),
                              top: Math.max(16, mousePos.y - 75),
                            }}
                          >
                            <div className="font-semibold text-t-text flex items-center justify-between gap-3">
                              <span>{pt.month}</span>
                              <span className="font-mono tabular-nums text-t-accent">
                                达成 {ratio(pt.recovered, pt.plan)}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-t-text-2">
                              <span>计划回款</span>
                              <span className="font-mono tabular-nums">{wan(pt.plan)} 万</span>
                            </div>
                            <div className="flex items-center justify-between text-t-text-2">
                              <span>实际回款</span>
                              <span className="font-mono tabular-nums font-semibold text-t-ok">
                                {wan(pt.recovered)} 万
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-t-muted border-t border-t-border pt-1">
                              <span>月度缺口</span>
                              <span className="font-mono tabular-nums text-t-warn">
                                {wan(Math.max(0, pt.plan - pt.recovered))} 万
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex mt-2">
                {trend.map((point) => (
                  <span
                    key={point.month}
                    className={`flex-1 text-center text-[11px] font-mono tabular-nums transition-colors ${
                      hoveredMonth === point.month
                        ? "text-t-accent font-semibold"
                        : "text-t-muted"
                    }`}
                  >
                    {point.month.replace("月", "")}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          STAGE 2: 8 : 4 SPLIT COMMAND DECK
          Left 8 Cols: Pipeline Flow + Risk Radar | Right 4 Cols: Action Rail
         ===================================================================== */}
      <div className="grid grid-cols-12 gap-4 items-stretch">
        {/* Left 8 Cols: Deep Analytical Pipeline & Risk Matrix */}
        <div className="col-span-12 xl:col-span-8 flex flex-col gap-4">
          {/* 1. Litigation Lifecycle Pipeline Flow */}
          <section className="relative rounded-xl border border-t-border bg-t-surface p-4 sm:p-5">
            <SectionHead
              title="全链路诉讼推进管线"
              hint={`在办 ${openCount} 件${
                closedUnarchivedCount > 0 ? ` · 待归档结案 ${closedUnarchivedCount} 件` : ""
              }`}
              action={<span className="text-[11px] text-t-muted">点击阶段节点下钻案件</span>}
            />

            <div
              className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-1"
              onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
            >
              {stages.map((stage, idx) => {
                const amountShare = ratio(stage.amount, totalStageAmount);
                const heightPct = Math.max(12, Math.round((stage.amount / maxStageAmount) * 100));
                const active = stage.count > 0;
                const isHovered = hoveredStage === stage.stage;
                return (
                  <div key={stage.stage} className="relative flex items-stretch">
                    <button
                      type="button"
                      onClick={() => onPickStage(stage.stage)}
                      onMouseEnter={() => setHoveredStage(stage.stage)}
                      onMouseLeave={() =>
                        setHoveredStage((prev) => (prev === stage.stage ? null : prev))
                      }
                      className={`w-full rounded-xl border p-2.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        isHovered
                          ? "border-t-accent bg-t-accent-soft/35"
                          : stage.overdue > 0
                          ? "border-t-danger-border/80 bg-t-subtle/60 hover:bg-t-elevated/60"
                          : "border-t-border bg-t-subtle/40 hover:bg-t-elevated/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-t-text-2 truncate">
                          {stage.label}
                        </span>
                        {stage.overdue > 0 ? (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-t-danger shrink-0"
                            title={`超期 ${stage.overdue} 件`}
                          />
                        ) : null}
                      </div>

                      <div className="flex items-end justify-between gap-2 min-h-[48px]">
                        <div>
                          <div className="text-[18px] font-bold font-mono tabular-nums leading-none text-t-text">
                            {stage.count}
                            <span className="ml-0.5 text-[10px] font-normal text-t-muted">件</span>
                          </div>
                          <div className="mt-1 text-[10.5px] font-mono tabular-nums text-t-muted">
                            {wan(stage.amount)}万
                          </div>
                        </div>

                        {/* Proportional micro-pillar */}
                        <div className="w-2.5 h-11 rounded-full bg-t-elevated overflow-hidden flex items-end shrink-0">
                          <span
                            className="w-full rounded-full transition-all duration-200"
                            style={{
                              height: `${active ? heightPct : 8}%`,
                              background:
                                stage.overdue > 0
                                  ? "var(--t-danger)"
                                  : active
                                  ? "var(--t-accent)"
                                  : "var(--t-border-strong)",
                              opacity: active ? 0.9 : 0.45,
                            }}
                          />
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-t-border/70 flex items-center justify-between text-[10px] font-mono tabular-nums text-t-muted">
                        <span>占比 {amountShare}%</span>
                        {stage.overdue > 0 ? (
                          <span className="text-t-danger font-medium">超 {stage.overdue}</span>
                        ) : null}
                      </div>
                    </button>

                    {isHovered && (
                      <div
                        role="tooltip"
                        className="pointer-events-none fixed z-[9999] w-[184px] px-3 py-2 rounded-xl bg-t-surface/95 dark:bg-t-elevated/95 backdrop-blur-md border border-t-border-strong/85 shadow-lg text-[11px] space-y-1 animate-panel-enter"
                        style={{
                          left: Math.min(window.innerWidth - 200, mousePos.x + 14),
                          top: Math.max(16, mousePos.y - 75),
                        }}
                      >
                        <div className="font-semibold text-t-text flex items-center justify-between gap-3">
                          <span>{stage.label}</span>
                          <span className="font-mono tabular-nums text-t-accent">
                            {stage.count} 件
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-t-text-2">
                          <span>阶段标的额</span>
                          <span className="font-mono tabular-nums font-medium">
                            {wan(stage.amount)} 万
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-t-text-2">
                          <span>占总标的</span>
                          <span className="font-mono tabular-nums">
                            {amountShare}%
                          </span>
                        </div>
                        {stage.overdue > 0 ? (
                          <div className="flex items-center justify-between text-t-danger border-t border-t-border pt-1">
                            <span>超期停留</span>
                            <span className="font-mono tabular-nums font-semibold">
                              {stage.overdue} 件
                            </span>
                          </div>
                        ) : null}
                      </div>
                    )}

                    {idx < stages.length - 1 ? (
                      <ChevronRight
                        aria-hidden="true"
                        className="hidden lg:block w-3 h-3 text-t-border-strong absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none"
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. Risk Radar + Stacked Severity Matrix */}
          <section className="flex-1 rounded-xl border border-t-border bg-t-surface p-4 sm:p-5 flex flex-col justify-between">
            <SectionHead
              title="风险雷达与预警矩阵"
              hint={`${risks.length} 项待处置 · 点击类型直达清单`}
              action={
                <ToneBadge
                  text={`高风险 ${risks.filter((r) => r.level === "高").length}`}
                  tone="danger"
                />
              }
            />

            <div className="grid grid-cols-12 gap-4 items-center my-auto py-1">
              <div className="col-span-12 md:col-span-5 flex items-center justify-center">
                <RiskRadarSvg
                  axes={riskBreakdown.map(([type, stat]) => ({
                    key: type,
                    label: RISK_LABEL[type] ?? type,
                    value: stat.total,
                    highCount: stat.high,
                  }))}
                  maxValue={maxRiskCount}
                  activeKey={hoveredRiskType}
                  onHoverKey={setHoveredRiskType}
                  onSelectKey={(key) => onPickRiskType(key as LegalRiskType)}
                />
              </div>

              <div className="col-span-12 md:col-span-7 flex flex-col justify-between gap-3">
                <ul className="space-y-1.5">
                  {sortedRiskRows.map(([type, stat]) => {
                    const label = RISK_LABEL[type] ?? type;
                    const highPct = (stat.high / maxRiskCount) * 100;
                    const medPct = (stat.med / maxRiskCount) * 100;
                    const lowPct = (stat.low / maxRiskCount) * 100;
                    const isActive = hoveredRiskType === type;
                    return (
                      <li key={type}>
                        <button
                          type="button"
                          onClick={() => onPickRiskType(type)}
                          onMouseEnter={() => setHoveredRiskType(type)}
                          onMouseLeave={() => setHoveredRiskType(null)}
                          className={`w-full flex items-center gap-2.5 py-1.5 px-2 -mx-2 rounded-lg transition-colors cursor-pointer group ${
                            isActive ? "bg-t-elevated/80" : "hover:bg-t-elevated/55"
                          }`}
                          title={`点击查看「${label}」风险明细`}
                        >
                          <span
                            className={`w-[58px] shrink-0 text-left text-[11.5px] font-medium transition-colors ${
                              isActive
                                ? "text-t-accent"
                                : "text-t-text-2 group-hover:text-t-accent"
                            }`}
                          >
                            {label}
                          </span>
                          <span className="flex-1 h-[7px] rounded-full bg-t-elevated overflow-hidden flex gap-[1.5px]">
                            {stat.high > 0 ? (
                              <span
                                className="block h-full bg-t-danger rounded-l-full"
                                style={{ width: `${highPct}%` }}
                              />
                            ) : null}
                            {stat.med > 0 ? (
                              <span
                                className="block h-full bg-t-warn"
                                style={{ width: `${medPct}%` }}
                              />
                            ) : null}
                            {stat.low > 0 ? (
                              <span
                                className="block h-full bg-t-muted/70 rounded-r-full"
                                style={{ width: `${lowPct}%` }}
                              />
                            ) : null}
                          </span>
                          <span className="w-6 text-right text-[11.5px] font-mono tabular-nums font-semibold text-t-text">
                            {stat.total}
                          </span>
                          <span
                            className={`w-10 text-right text-[11px] font-mono tabular-nums ${
                              stat.high > 0 ? "text-t-danger font-medium" : "text-t-muted"
                            }`}
                          >
                            {stat.high > 0 ? `高 ${stat.high}` : "—"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <div className="pt-2.5 grid grid-cols-3 divide-x divide-t-border border-t border-t-border">
                  {(["高", "中", "低"] as const).map((level) => (
                    <div key={level} className="px-2 flex items-baseline justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-t-text-3">
                        <Dot tone={levelTone(level)} />
                        {level}风险
                      </span>
                      <span
                        className="text-[15px] font-bold font-mono tabular-nums"
                        style={{ color: toneColor(levelTone(level)) }}
                      >
                        {risks.filter((r) => r.level === level).length}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <p className="mt-3 pt-2.5 border-t border-t-border text-[11px] leading-[17px] text-t-text-3">
              {overview.digest}
            </p>
          </section>
        </div>

        {/* Right 4 Cols: Dedicated Director Action Command Rail */}
        <aside className="col-span-12 xl:col-span-4 rounded-xl border border-t-border bg-t-surface flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-t-border bg-t-subtle/60">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h3 className="text-[13px] font-semibold tracking-tight text-t-text">待我决策</h3>
                <span className="text-[18px] font-bold font-mono tabular-nums text-t-warn leading-none">
                  {overview.pendingDecisions}
                </span>
                <span className="text-[11px] text-t-muted">件</span>
              </div>
              {!canDecide ? (
                <span className="text-[11px] font-medium text-t-accent">仅总监可批</span>
              ) : (
                <span className="text-[11px] text-t-ok font-medium">审批权限已就绪</span>
              )}
            </div>
            <div className="mt-1.5 text-[11px] font-mono tabular-nums text-t-muted">
              {decisionBreakdown}
            </div>
          </div>

          {decisions.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-12 text-xs text-t-muted">
              当前无待批决策事项
            </div>
          ) : (
            <ul className="flex-1 divide-y divide-t-border">
              {decisions.slice(0, 7).map((item) => {
                const badgeTone: CockpitTone =
                  item.kind === "suit" ? "danger" : item.kind === "fee" ? "warn" : "accent";
                return (
                  <li
                    key={item.id}
                    className="px-4 py-3 hover:bg-t-elevated/40 transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Dot tone={badgeTone} />
                        <span
                          className="text-[11px] font-semibold shrink-0"
                          style={{ color: toneColor(badgeTone) }}
                        >
                          {DECISION_LABEL[item.kind]}
                        </span>
                        <span className="text-[12.5px] font-medium text-t-text truncate">
                          {item.subject}
                        </span>
                      </div>
                      <div className="text-[11px] text-t-text-3 mt-1 pl-3 leading-[16px]">
                        {item.reason} ·{" "}
                        <span className="font-mono tabular-nums text-t-muted">
                          已等 {item.waitingDays} 天
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[12.5px] font-mono tabular-nums font-semibold text-t-text">
                        {wan(item.amount)}万
                      </div>
                      <button
                        type="button"
                        data-testid={`legal-decision-action-${item.id}`}
                        onClick={() =>
                          item.contractId
                            ? onOpenContract(item.contractId)
                            : onOpenDecisionItem(item)
                        }
                        className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-t-accent hover:underline cursor-pointer"
                      >
                        {item.contractId ? "进入准入" : canDecide ? "审批" : "查看"}
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Pinned Limitation Sentinel Footer */}
          <div className="mt-auto px-4 py-3 border-t border-t-border bg-t-subtle/50 flex items-center justify-between gap-3 text-[11px]">
            <div className="min-w-0">
              <div className="font-medium text-t-text-2">诉讼时效哨兵</div>
              <div className="text-t-muted font-mono tabular-nums truncate mt-0.5">
                {limitation.count > 0
                  ? `${limitation.count} 份合同临期 · 涉案 ${wan(limitation.amount)} 万`
                  : "当前无 90 天内时效风险"}
              </div>
            </div>
            {limitation.count > 0 ? (
              <button
                type="button"
                onClick={() => onPickRiskType("limitation")}
                className="shrink-0 text-[11px] font-medium text-t-danger hover:underline cursor-pointer whitespace-nowrap"
              >
                最早 {limitation.minDays} 天 →
              </button>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
