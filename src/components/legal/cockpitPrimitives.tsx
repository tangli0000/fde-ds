import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type {
  LegalContract,
  LegalDecisionAction,
  LegalDecisionItem,
  LegalRiskItem,
  LitigationStage,
} from "../../types/workflow";

export type CockpitTone = "accent" | "cta" | "danger" | "warn" | "ok" | "muted";

export const TONE_VAR: Record<CockpitTone, string> = {
  accent: "var(--t-accent)",
  cta: "var(--t-cta)",
  danger: "var(--t-danger)",
  warn: "var(--t-warn)",
  ok: "var(--t-ok)",
  muted: "var(--t-muted)",
};

export const RISK_LABEL: Record<LegalRiskItem["type"], string> = {
  limitation: "时效临界",
  evidence: "证据缺口",
  dwell: "流程停滞",
  enforcement: "执行受阻",
  cost: "费用占比",
  counsel: "律所集中",
};

export const DECISION_LABEL: Record<LegalDecisionItem["kind"], string> = {
  suit: "起诉",
  settlement: "和解",
  fee: "费用",
  write_off: "核销",
};

export const ACTION_LABEL: Record<LegalDecisionAction, string> = {
  sue: "批准起诉",
  defer: "暂缓起诉",
  settle: "转调解",
  write_off: "核销",
};

export const STAGE_SEQUENCE: LitigationStage[] = [
  "intake",
  "filing",
  "trial",
  "appeal",
  "enforcement",
  "terminated",
  "closed",
];

export const STAGE_LABELS: Record<LitigationStage, string> = {
  intake: "诉前准入",
  filing: "立案",
  trial: "一审",
  appeal: "二审",
  enforcement: "执行",
  terminated: "终本",
  closed: "结案",
};

export function wan(amount: number): string {
  const value = amount / 10000;
  if (value >= 1000) return Math.round(value).toLocaleString("zh-CN");
  return value.toFixed(1).replace(/\.0$/, "");
}

export function ratio(a: number, b: number): number {
  return b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 1000) / 10)) : 0;
}

export function levelTone(level: "低" | "中" | "高" | "危急"): CockpitTone {
  if (level === "危急" || level === "高") return "danger";
  if (level === "中") return "warn";
  return "muted";
}

export function toneColor(tone: CockpitTone): string {
  return TONE_VAR[tone];
}

export function toneSoftStyle(tone: CockpitTone): CSSProperties {
  const v = TONE_VAR[tone];
  return {
    color: tone === "muted" ? "var(--t-text-2)" : v,
    backgroundColor: `color-mix(in srgb, ${v} 11%, transparent)`,
    borderColor: `color-mix(in srgb, ${v} 24%, transparent)`,
  };
}

export function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

export function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const safeSpan = Math.max(0.5, Math.min(359.5, endAngle - startAngle));
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, startAngle + safeSpan);
  const largeArc = safeSpan <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function SectionHead({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <h3 className="text-[13px] font-semibold tracking-tight text-t-text leading-none">{title}</h3>
      {hint ? (
        <span className="text-[11px] text-t-muted font-mono tabular-nums leading-none">
          {hint}
        </span>
      ) : null}
      <div className="ml-auto flex items-center gap-2">{action}</div>
    </div>
  );
}

export function Dot({ tone }: { tone: CockpitTone }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
      style={{ backgroundColor: toneColor(tone) }}
    />
  );
}

export function ToneBadge({ text, tone }: { text: string; tone: CockpitTone }) {
  return (
    <span
      className="inline-flex items-center px-1.5 py-[1px] rounded-[5px] text-[11px] font-medium leading-[15px] whitespace-nowrap border"
      style={toneSoftStyle(tone)}
    >
      {text}
    </span>
  );
}

export function EvidenceDots({ items }: { items: LegalContract["evidenceItems"] }) {
  return (
    <span className="inline-flex items-center gap-[2.5px]">
      {items.map((item) => (
        <span
          key={item.name}
          title={item.name + (item.present ? " · 已齐" : " · 缺失")}
          className={`inline-block w-[5px] h-[11px] rounded-[1.5px] transition-colors ${
            item.present ? "bg-t-accent" : "bg-t-border-strong/65"
          }`}
        />
      ))}
    </span>
  );
}

export function Meter({
  value,
  tone,
  width = 48,
  label,
}: {
  value: number;
  tone: CockpitTone;
  width?: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block h-[4.5px] rounded-full bg-t-elevated overflow-hidden"
        style={{ width }}
      >
        <span
          className="block h-full rounded-full transition-all duration-300"
          style={{ width: (clamped / 100) * width, backgroundColor: toneColor(tone) }}
        />
      </span>
      <span className="text-[11px] font-mono tabular-nums text-t-text-2">{label ?? value}</span>
    </span>
  );
}

export interface DonutSegment {
  key?: string;
  label: string;
  value: number;
  tone: CockpitTone;
}

export function PrecisionDonutSvg({
  segments,
  centerLabel,
  centerValue,
  size = 124,
  strokeWidth = 10,
  activeKey,
  onHoverKey,
}: {
  segments: DonutSegment[];
  centerLabel: string;
  centerValue: string;
  size?: number;
  strokeWidth?: number;
  activeKey?: string | null;
  onHoverKey?: (key: string | null) => void;
}) {
  const positive = segments.filter((seg) => seg.value > 0);
  const total = positive.reduce((sum, item) => sum + item.value, 0) || 1;
  const radius = 44;
  const cx = 60;
  const cy = 60;
  const gapDeg = positive.length > 1 ? 5 : 0;
  const usableDeg = 360 - gapDeg * positive.length;

  let cursor = 0;
  const arcs = positive.map((seg, idx) => {
    const key = seg.key ?? seg.label;
    const rawSpan = (seg.value / total) * usableDeg;
    const span = Math.max(4, rawSpan);
    const startAngle = cursor;
    const endAngle = idx === positive.length - 1 ? 360 - gapDeg : startAngle + span;
    cursor = endAngle + gapDeg;
    return {
      ...seg,
      key,
      pct: Math.round((seg.value / total) * 1000) / 10,
      d: describeArc(cx, cy, radius, startAngle, endAngle),
    };
  });

  const activeArc = activeKey ? arcs.find((a) => a.key === activeKey) ?? null : null;

  return (
    <div
      className="relative shrink-0 flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible" aria-hidden="true">
        {/* Subtle calibration ticks on inner track */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
          const p1 = polarToCartesian(cx, cy, radius - strokeWidth / 2 - 4.5, deg);
          const p2 = polarToCartesian(cx, cy, radius - strokeWidth / 2 - 2.5, deg);
          return (
            <line
              key={deg}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="var(--t-border-strong)"
              strokeWidth="1"
              strokeLinecap="round"
            />
          );
        })}

        {/* Base track */}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="var(--t-elevated)"
          strokeWidth={strokeWidth}
        />

        {/* Segmented precision arcs */}
        {arcs.map((arc) => {
          const isActive = activeKey === arc.key;
          const isDimmed = activeKey !== null && activeKey !== undefined && !isActive;
          return (
            <path
              key={arc.key}
              d={arc.d}
              fill="none"
              stroke={toneColor(arc.tone)}
              strokeWidth={isActive ? strokeWidth + 2.5 : strokeWidth}
              strokeLinecap="round"
              style={{
                opacity: isDimmed ? 0.34 : 1,
                transition: "opacity 160ms ease, stroke-width 160ms ease",
                cursor: onHoverKey ? "pointer" : "default",
              }}
              onMouseEnter={() => onHoverKey?.(arc.key)}
              onMouseLeave={() => onHoverKey?.(null)}
            />
          );
        })}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-3 text-center">
        <span className="text-[17px] font-bold font-mono tabular-nums leading-none tracking-tight text-t-text">
          {activeArc ? `${activeArc.pct}%` : centerValue}
        </span>
        <span className="text-[10.5px] font-medium text-t-muted mt-1 leading-tight truncate max-w-[74px]">
          {activeArc ? activeArc.label : centerLabel}
        </span>
      </div>
    </div>
  );
}

export function DualArcCommandGauge({
  segments,
  innerPct,
  innerLabel,
  centerValue,
  centerLabel,
  activeKey,
  onHoverKey,
}: {
  segments: DonutSegment[];
  innerPct: number;
  innerLabel: string;
  centerValue: string;
  centerLabel: string;
  activeKey?: string | null;
  onHoverKey?: (key: string | null) => void;
}) {
  const startDeg = -125;
  const totalSweep = 250;
  const cx = 74;
  const cy = 68;
  const outerR = 54;
  const innerR = 42;

  const positive = segments.filter((s) => s.value > 0);
  const total = positive.reduce((sum, s) => sum + s.value, 0) || 1;
  const gapDeg = positive.length > 1 ? 4.5 : 0;
  const usable = totalSweep - gapDeg * Math.max(0, positive.length - 1);

  let cursor = startDeg;
  const arcs = positive.map((seg, idx) => {
    const key = seg.key ?? seg.label;
    const span = Math.max(4, (seg.value / total) * usable);
    const sAngle = cursor;
    const eAngle =
      idx === positive.length - 1 ? startDeg + totalSweep : Math.min(startDeg + totalSweep, sAngle + span);
    cursor = eAngle + gapDeg;
    return {
      ...seg,
      key,
      pct: Math.round((seg.value / total) * 1000) / 10,
      d: describeArc(cx, cy, outerR, sAngle, eAngle),
    };
  });

  const clampedInner = Math.max(2, Math.min(100, innerPct));
  const innerEnd = startDeg + (clampedInner / 100) * totalSweep;
  const activeArc = activeKey ? arcs.find((a) => a.key === activeKey) ?? null : null;

  return (
    <div className="relative w-[156px] h-[126px] shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 148 122" className="w-full h-full overflow-visible" aria-hidden="true">
        {/* Precision perimeter ticks */}
        {[-125, -75, -25, 25, 75, 125].map((deg) => {
          const p1 = polarToCartesian(cx, cy, outerR + 7.5, deg);
          const p2 = polarToCartesian(cx, cy, outerR + 10.5, deg);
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

        {/* Outer background track */}
        <path
          d={describeArc(cx, cy, outerR, startDeg, startDeg + totalSweep)}
          fill="none"
          stroke="var(--t-elevated)"
          strokeWidth="7.5"
          strokeLinecap="round"
        />

        {/* Outer exposure composition arcs */}
        {arcs.map((arc) => {
          const isActive = activeKey === arc.key;
          const isDimmed = activeKey !== null && activeKey !== undefined && !isActive;
          return (
            <path
              key={arc.key}
              d={arc.d}
              fill="none"
              stroke={toneColor(arc.tone)}
              strokeWidth={isActive ? 9.5 : 7.5}
              strokeLinecap="round"
              style={{
                opacity: isDimmed ? 0.3 : 1,
                transition: "opacity 160ms ease, stroke-width 160ms ease",
                cursor: onHoverKey ? "pointer" : "default",
              }}
              onMouseEnter={() => onHoverKey?.(arc.key)}
              onMouseLeave={() => onHoverKey?.(null)}
            />
          );
        })}

        {/* Inner recovery attainment track & arc */}
        <path
          d={describeArc(cx, cy, innerR, startDeg, startDeg + totalSweep)}
          fill="none"
          stroke="var(--t-elevated)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d={describeArc(cx, cy, innerR, startDeg, innerEnd)}
          fill="none"
          stroke="var(--t-ok)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pt-2 pointer-events-none text-center">
        <span className="text-[20px] font-bold font-mono tabular-nums leading-none tracking-tight text-t-text">
          {activeArc ? `${activeArc.pct}%` : centerValue}
        </span>
        <span className="mt-1 text-[10px] font-medium text-t-muted leading-tight max-w-[82px] truncate">
          {activeArc ? activeArc.label : centerLabel}
        </span>
        <span className="mt-1 text-[10px] font-mono tabular-nums font-semibold text-t-ok">
          {innerLabel} {innerPct}%
        </span>
      </div>
    </div>
  );
}

export interface RadarAxisDatum {
  key: string;
  label: string;
  value: number;
  highCount: number;
}

export function RiskRadarSvg({
  axes,
  maxValue,
  activeKey,
  onHoverKey,
  onSelectKey,
}: {
  axes: RadarAxisDatum[];
  maxValue: number;
  activeKey?: string | null;
  onHoverKey?: (key: string | null) => void;
  onSelectKey?: (key: string) => void;
}) {
  const uid = useId().replace(/:/g, "");
  const count = Math.max(3, axes.length);
  const cx = 100;
  const cy = 92;
  const radius = 58;
  const safeMax = Math.max(1, maxValue);

  const pointAt = (idx: number, ratioVal: number) => {
    const deg = (idx / count) * 360;
    return polarToCartesian(cx, cy, radius * ratioVal, deg);
  };

  const rings = [0.33, 0.66, 1];
  const dataPoints = axes.map((axis, idx) => {
    const r = Math.max(0.16, Math.min(1, axis.value / safeMax));
    const pt = pointAt(idx, r);
    const labelPt = pointAt(idx, 1.27);
    return { ...axis, pt, labelPt, deg: (idx / count) * 360 };
  });

  const polygonPoints = dataPoints.map((d) => `${d.pt.x.toFixed(1)},${d.pt.y.toFixed(1)}`).join(" ");

  return (
    <div className="relative w-full max-w-[230px] mx-auto aspect-[200/184] select-none">
      <svg viewBox="0 0 200 184" className="w-full h-full overflow-visible">
        <defs>
          <radialGradient id={`${uid}-radar-fill`} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="var(--t-danger)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--t-accent)" stopOpacity="0.12" />
          </radialGradient>
        </defs>

        {/* Concentric polygon grid */}
        {rings.map((ring) => {
          const pts = axes
            .map((_, idx) => {
              const p = pointAt(idx, ring);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(" ");
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke="var(--t-border)"
              strokeWidth="1"
              strokeDasharray={ring < 1 ? "2 3" : undefined}
            />
          );
        })}

        {/* Radial spokes */}
        {axes.map((axis, idx) => {
          const end = pointAt(idx, 1);
          return (
            <line
              key={axis.key}
              x1={cx}
              y1={cy}
              x2={end.x}
              y2={end.y}
              stroke="var(--t-border)"
              strokeWidth="1"
            />
          );
        })}

        {/* Risk area polygon */}
        {dataPoints.length >= 3 ? (
          <polygon
            points={polygonPoints}
            fill={`url(#${uid}-radar-fill)`}
            stroke="var(--t-danger)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Interactive vertices & axis labels */}
        {dataPoints.map((d) => {
          const isActive = activeKey === d.key;
          const anchor =
            d.labelPt.x < cx - 8 ? "end" : d.labelPt.x > cx + 8 ? "start" : "middle";
          return (
            <g
              key={d.key}
              className="cursor-pointer"
              onMouseEnter={() => onHoverKey?.(d.key)}
              onMouseLeave={() => onHoverKey?.(null)}
              onClick={() => onSelectKey?.(d.key)}
            >
              <circle
                cx={d.pt.x}
                cy={d.pt.y}
                r={isActive ? 5 : 3.2}
                fill={d.highCount > 0 ? "var(--t-danger)" : "var(--t-warn)"}
                stroke="var(--t-surface)"
                strokeWidth="1.5"
              />
              <text
                x={d.labelPt.x}
                y={d.labelPt.y + 3}
                textAnchor={anchor}
                fontSize="10"
                fontWeight={isActive ? "600" : "500"}
                fill={isActive ? "var(--t-accent)" : "var(--t-text-2)"}
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Donut({
  segments,
  centerLabel,
  centerValue,
}: {
  segments: { label: string; value: number; tone: CockpitTone }[];
  centerLabel: string;
  centerValue: string;
}) {
  return (
    <PrecisionDonutSvg
      segments={segments}
      centerLabel={centerLabel}
      centerValue={centerValue}
      size={108}
      strokeWidth={9}
    />
  );
}

export function StackBar({
  segments,
  height = 6,
}: {
  segments: { label: string; value: number; tone: CockpitTone }[];
  height?: number;
}) {
  const positive = segments.filter((s) => s.value > 0);
  const total = positive.reduce((sum, item) => sum + item.value, 0) || 1;
  return (
    <div
      className="flex w-full rounded-full overflow-hidden bg-t-elevated gap-[1.5px]"
      style={{ height }}
    >
      {positive.map((item) => (
        <span
          key={item.label}
          title={item.label}
          style={{
            width: `${(item.value / total) * 100}%`,
            backgroundColor: toneColor(item.tone),
          }}
        />
      ))}
    </div>
  );
}

export function KpiCell({
  label,
  value,
  unit,
  hint,
  tone,
  children,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  tone?: CockpitTone;
  children?: ReactNode;
}) {
  return (
    <div className="px-4 py-3 min-w-0 flex flex-col justify-between">
      <div className="text-[11px] font-medium text-t-text-3 leading-none">{label}</div>
      <div className="mt-2 flex items-baseline gap-1">
        <span
          className={`text-[21px] font-bold font-mono tabular-nums tracking-tight leading-none ${
            tone ? "" : "text-t-text"
          }`}
          style={tone ? { color: toneColor(tone) } : undefined}
        >
          {value}
        </span>
        {unit ? <span className="text-[11px] font-medium text-t-muted">{unit}</span> : null}
      </div>
      {hint ? (
        <div className="mt-2 text-[11px] text-t-muted font-mono tabular-nums truncate">{hint}</div>
      ) : null}
      {children}
    </div>
  );
}

export function CockpitSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  return (
    <div className="relative flex items-center">
      <Search className="w-3.5 h-3.5 text-t-muted pointer-events-none absolute left-2.5" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="h-7 w-[196px] sm:w-[220px] pl-7 pr-6 rounded-lg border border-t-border-strong/75 bg-t-surface text-xs text-t-text placeholder:text-t-muted/80 outline-none focus:border-t-accent transition-colors"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="清空搜索"
          className="absolute right-1.5 w-4 h-4 rounded inline-flex items-center justify-center text-t-muted hover:text-t-text cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      ) : null}
    </div>
  );
}

export interface CockpitSelectOption<T extends string> {
  value: T;
  label: string;
}

export function CockpitSortSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: CockpitSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const activeOption = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className="h-7 px-2.5 rounded-lg border border-t-border-strong/75 bg-t-surface hover:bg-t-elevated/60 text-xs text-t-text inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
      >
        <span className="text-t-muted">排序</span>
        <span className="font-medium">{activeOption?.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-t-muted transition-transform duration-150 ${
            open ? "rotate-180 text-t-accent" : ""
          }`}
        />
      </button>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="animate-panel-enter absolute right-0 top-full mt-1 z-40 min-w-[132px] rounded-xl border border-t-border-strong bg-t-surface shadow-lg p-1"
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
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  selected
                    ? "bg-t-accent-soft text-t-accent font-semibold"
                    : "text-t-text-2 hover:bg-t-elevated hover:text-t-text"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
