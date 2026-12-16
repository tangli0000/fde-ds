import { useMemo, useState } from "react";
import { ArrowRight, HelpCircle } from "lucide-react";
import type {
  FirmQuadrant,
  LegalClauseFix,
  LegalFirmPayload,
  LegalFirmRow,
  LegalLedgerRow,
  LegalRetroPayload,
  LegalRiskItem,
  LegalRiskType,
} from "../../types/workflow";
import {
  CockpitSearchInput,
  Dot,
  KpiCell,
  Meter,
  PrecisionDonutSvg,
  RISK_LABEL,
  SectionHead,
  ToneBadge,
  levelTone,
  ratio,
  toneColor,
  toneSoftStyle,
  wan,
} from "./cockpitPrimitives";
import type { CockpitTone } from "./cockpitPrimitives";

export function RisksTab({
  risks,
  selectedType,
  onTypeChange,
  onOpenCase,
}: {
  risks: LegalRiskItem[];
  selectedType: LegalRiskType | "all";
  onTypeChange: (next: LegalRiskType | "all") => void;
  onOpenCase: (workflowId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const qLower = query.trim().toLowerCase();
    return risks
      .filter((r) => (selectedType === "all" ? true : r.type === selectedType))
      .filter((r) => {
        if (!qLower) return true;
        return (
          r.subject.toLowerCase().includes(qLower) ||
          r.detail.toLowerCase().includes(qLower) ||
          r.owner.toLowerCase().includes(qLower) ||
          r.action.toLowerCase().includes(qLower)
        );
      });
  }, [risks, selectedType, query]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onTypeChange("all")}
          className={`h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            selectedType === "all"
              ? "bg-t-accent-soft text-t-accent border-t-accent-border font-semibold"
              : "bg-t-surface text-t-text-2 border-t-border hover:bg-t-elevated"
          }`}
        >
          全部 <span className="font-mono tabular-nums">{risks.length}</span>
        </button>
        {(Object.keys(RISK_LABEL) as LegalRiskType[]).map((key) => {
          const count = risks.filter((r) => r.type === key).length;
          const active = selectedType === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onTypeChange(key)}
              className={`h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer inline-flex items-center gap-1 transition-colors ${
                active
                  ? "bg-t-accent-soft text-t-accent border-t-accent-border font-semibold"
                  : "bg-t-surface text-t-text-2 border-t-border hover:bg-t-elevated"
              } ${count === 0 ? "opacity-50" : ""}`}
            >
              {RISK_LABEL[key]}
              <span className="font-mono tabular-nums font-semibold">{count}</span>
            </button>
          );
        })}

        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          <CockpitSearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索事项、说明或责任人..."
            ariaLabel="搜索风险预警"
          />
          <span className="inline-flex items-center gap-2.5 text-xs text-t-muted">
            <span className="inline-flex items-center gap-1">
              <Dot tone="danger" /> 高
            </span>
            <span className="inline-flex items-center gap-1">
              <Dot tone="warn" /> 中
            </span>
            <span className="inline-flex items-center gap-1">
              <Dot tone="muted" /> 低
            </span>
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-t-border bg-t-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[840px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 font-medium bg-t-subtle/80 border-b border-t-border">
                <th className="text-left font-medium px-3.5 py-2.5 w-[7%]">等级</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[9%]">类型</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[19%]">事项</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[28%]">说明</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[8%]">责任人</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[8%]">已持续</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[14%]">建议动作</th>
                <th className="text-right font-medium px-3.5 py-2.5 w-[7%]">案件</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {rows.map((risk) => (
                <tr key={risk.id} className="hover:bg-t-elevated/45 transition-colors">
                  <td className="px-3.5 py-2">
                    <ToneBadge text={risk.level} tone={levelTone(risk.level)} />
                  </td>
                  <td className="px-2.5 py-2 text-xs text-t-text-2">
                    {RISK_LABEL[risk.type]}
                  </td>
                  <td className="px-2.5 py-2 font-semibold truncate text-[13px] text-t-text">{risk.subject}</td>
                  <td className="px-2.5 py-2 text-xs leading-[18px] text-t-text-3">
                    {risk.detail}
                  </td>
                  <td className="px-2.5 py-2 text-xs text-t-text-2 truncate">{risk.owner}</td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                    {risk.days} 天
                  </td>
                  <td className="px-2.5 py-2 text-xs text-t-text-2">{risk.action}</td>
                  <td className="px-3.5 py-2 text-right">
                    {risk.workflowId ? (
                      <button
                        type="button"
                        onClick={() => onOpenCase(risk.workflowId as string)}
                        className="inline-flex items-center gap-0.5 text-xs font-medium text-t-accent hover:underline cursor-pointer"
                      >
                        进入
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="text-xs text-t-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-t-muted">该类型暂无匹配风险</div>
        ) : null}
      </div>
    </div>
  );
}

const QUADRANT_TONE: Record<FirmQuadrant, CockpitTone> = {
  core_main: "ok",
  high_load_low_eff: "danger",
  efficient_idle: "accent",
  low_eff_watch: "warn",
};

function firmToneOf(firm: LegalFirmRow): CockpitTone {
  return firm.scoring
    ? QUADRANT_TONE[firm.scoring.quadrant]
    : firm.rating === "C"
    ? "danger"
    : "ok";
}

function FirmQuadrantSvg({
  firms,
  hoveredFirm,
  onHoverFirm,
}: {
  firms: LegalFirmRow[];
  hoveredFirm: string | null;
  onHoverFirm: (name: string | null) => void;
}) {
  const scored = firms.filter((f) => Boolean(f.scoring));
  const maxAmount = Math.max(1, ...scored.map((f) => f.amount));
  const padL = 34;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const w = 440;
  const h = 276;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const toX = (load: number) => padL + (Math.max(0, Math.min(100, load)) / 100) * plotW;
  const toY = (eff: number) => padT + (1 - Math.max(0, Math.min(100, eff)) / 100) * plotH;
  const midX = toX(50);
  const midY = toY(50);

  return (
    <div className="w-full select-none">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto overflow-visible"
        aria-label="律所负荷与效果四象限图"
      >
        {/* Crisp surface frame */}
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="var(--t-subtle)"
          fillOpacity="0.35"
          stroke="var(--t-border)"
          strokeWidth="1"
          rx="6"
        />

        {/* Ultra-light focal quadrant washes (top-right core & bottom-right alert only) */}
        <rect
          x={midX}
          y={padT}
          width={padL + plotW - midX}
          height={midY - padT}
          fill="var(--t-ok)"
          fillOpacity="0.038"
        />
        <rect
          x={midX}
          y={midY}
          width={padL + plotW - midX}
          height={padT + plotH - midY}
          fill="var(--t-danger)"
          fillOpacity="0.038"
        />

        {/* Minor 25 / 75 hairline reference grid */}
        {[25, 75].map((tick) => (
          <g key={tick} opacity="0.45">
            <line
              x1={toX(tick)}
              y1={padT}
              x2={toX(tick)}
              y2={padT + plotH}
              stroke="var(--t-border)"
              strokeDasharray="2 3"
              strokeWidth="0.75"
            />
            <line
              x1={padL}
              y1={toY(tick)}
              x2={padL + plotW}
              y2={toY(tick)}
              stroke="var(--t-border)"
              strokeDasharray="2 3"
              strokeWidth="0.75"
            />
          </g>
        ))}

        {/* 50/50 Threshold crosshairs */}
        <line
          x1={midX}
          y1={padT}
          x2={midX}
          y2={padT + plotH}
          stroke="var(--t-border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <line
          x1={padL}
          y1={midY}
          x2={padL + plotW}
          y2={midY}
          stroke="var(--t-border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Restrained 10px quadrant labels */}
        <text
          x={padL + 10}
          y={padT + 16}
          fontSize="10"
          fontWeight="600"
          fill="var(--t-accent)"
          opacity="0.78"
        >
          高效空闲 · 可加派
        </text>
        <text
          x={padL + plotW - 10}
          y={padT + 16}
          textAnchor="end"
          fontSize="10"
          fontWeight="600"
          fill="var(--t-ok)"
          opacity="0.85"
        >
          核心主力 · 保持
        </text>
        <text
          x={padL + 10}
          y={padT + plotH - 9}
          fontSize="10"
          fontWeight="600"
          fill="var(--t-warn)"
          opacity="0.82"
        >
          低效待观察
        </text>
        <text
          x={padL + plotW - 10}
          y={padT + plotH - 9}
          textAnchor="end"
          fontSize="10"
          fontWeight="600"
          fill="var(--t-danger)"
          opacity="0.85"
        >
          高负荷低效 · 暂停新增
        </text>

        {/* Axis labels (10px crisp 1:1 scale) */}
        <text
          x={padL + plotW / 2}
          y={h - 6}
          textAnchor="middle"
          fontSize="10"
          fill="var(--t-muted)"
        >
          负荷分（积压60% + 份额40% · 分界 50）
        </text>
        <text x={padL - 7} y={padT + 5} textAnchor="end" fontSize="10" fill="var(--t-muted)">
          100
        </text>
        <text x={padL - 7} y={midY + 3} textAnchor="end" fontSize="10" fill="var(--t-muted)">
          50
        </text>
        <text x={padL - 7} y={padT + plotH} textAnchor="end" fontSize="10" fill="var(--t-muted)">
          0
        </text>

        {/* Firm scatter markers with concentric halo & crosshair-safe labels */}
        {scored.map((firm) => {
          const s = firm.scoring!;
          const cx = toX(s.loadScore);
          const cy = toY(s.effectScore);
          const active = hoveredFirm === firm.name;
          const dimmed = hoveredFirm !== null && !active;
          const color = toneColor(QUADRANT_TONE[s.quadrant]);
          const shortName = firm.name.replace("律师事务所", "");
          const sizeBoost = Math.sqrt(firm.amount / maxAmount) * 1.8;
          const coreR = (active ? 5.2 : 4) + sizeBoost * 0.5;
          const haloR = coreR + (active ? 6.5 : 4);
          // Keep labels inside their respective quadrant away from the 50% crosshair
          const preferLeft =
            s.loadScore >= 84 || (s.loadScore >= 36 && s.loadScore < 50);
          const labelAnchor = preferLeft ? "end" : "start";
          const labelDx = preferLeft ? -(coreR + 5) : coreR + 5;
          return (
            <g
              key={firm.name}
              className="cursor-pointer"
              style={{ opacity: dimmed ? 0.35 : 1, transition: "opacity 160ms ease" }}
              onMouseEnter={() => onHoverFirm(firm.name)}
              onMouseLeave={() => onHoverFirm(null)}
            >
              <circle
                cx={cx}
                cy={cy}
                r={haloR}
                fill={color}
                fillOpacity={active ? 0.18 : 0.09}
                style={{ transition: "r 160ms ease, fill-opacity 160ms ease" }}
              />
              <circle
                cx={cx}
                cy={cy}
                r={coreR}
                fill={color}
                stroke="var(--t-surface)"
                strokeWidth="1.6"
              />
              <text
                x={cx + labelDx}
                y={cy + 3.5}
                textAnchor={labelAnchor}
                fontSize="10.5"
                fontWeight={active ? "700" : "600"}
                fill={active ? "var(--t-text)" : "var(--t-text-2)"}
              >
                {shortName}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function FirmEffectDecompositionSvg({
  firms,
  hoveredFirm,
  onHoverFirm,
}: {
  firms: LegalFirmRow[];
  hoveredFirm: string | null;
  onHoverFirm: (name: string | null) => void;
}) {
  const sorted = [...firms]
    .filter((f) => Boolean(f.scoring))
    .sort((a, b) => (b.scoring?.effectScore ?? 0) - (a.scoring?.effectScore ?? 0));

  const w = 560;
  const padL = 76;
  const padR = 54;
  const padT = 18;
  const rowH = 26;
  const barH = 11;
  const h = padT + Math.max(1, sorted.length) * rowH + 8;
  const plotW = w - padL - padR;
  const toX = (val: number) => padL + (Math.max(0, Math.min(100, val)) / 100) * plotW;

  return (
    <div className="w-full select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-[10.5px] text-t-muted">
        <span className="font-mono tabular-nums">加权效果拆解（按得分排序 · 及格分界 50）</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-[2px] bg-t-accent" />
            产出贡献
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-[2px] bg-t-ok" />
            效率贡献
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block w-2 h-2 rounded-[2px]"
              style={{ backgroundColor: "var(--t-text-3)", opacity: 0.52 }}
            />
            风控贡献
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto overflow-visible"
        aria-label="律所四维加权效果分拆解图"
      >
        {/* Calibrated vertical scale ticks */}
        {[0, 25, 50, 75, 100].map((tick) => {
          const x = toX(tick);
          const isPass = tick === 50;
          return (
            <g key={tick}>
              <line
                x1={x}
                y1={padT - 2}
                x2={x}
                y2={h - 6}
                stroke={isPass ? "var(--t-border-strong)" : "var(--t-border)"}
                strokeWidth={isPass ? "1.1" : "0.75"}
                strokeDasharray={isPass ? "3 3" : "2 3"}
                opacity={isPass ? 0.95 : 0.6}
              />
              <text
                x={x}
                y={10}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight={isPass ? "600" : "400"}
                fill={isPass ? "var(--t-text-2)" : "var(--t-muted)"}
              >
                {isPass ? "50 分界" : tick}
              </text>
            </g>
          );
        })}

        {sorted.map((firm, idx) => {
          const s = firm.scoring!;
          const yCenter = padT + idx * rowH + rowH / 2;
          const barY = yCenter - barH / 2;
          const active = hoveredFirm === firm.name;
          const dimmed = hoveredFirm !== null && !active;
          const shortName = firm.name.replace("律师事务所", "");
          const pass = s.effectScore >= 50;

          const outputVal = s.outputScore * s.normalizedWeights.output;
          const effVal = (s.efficiencyScore ?? 0) * s.normalizedWeights.efficiency;
          const riskVal = s.riskScore * s.normalizedWeights.risk;

          const segments = [
            { key: "output", val: outputVal, fill: "var(--t-accent)", op: active ? 1 : 0.88 },
            { key: "eff", val: effVal, fill: "var(--t-ok)", op: active ? 1 : 0.86 },
            { key: "risk", val: riskVal, fill: "var(--t-text-3)", op: active ? 0.68 : 0.48 },
          ].filter((seg) => seg.val > 0.2);

          let cursorVal = 0;
          const gapPx = 1.5;

          return (
            <g
              key={firm.name}
              className="cursor-pointer"
              style={{ opacity: dimmed ? 0.34 : 1, transition: "opacity 160ms ease" }}
              onMouseEnter={() => onHoverFirm(firm.name)}
              onMouseLeave={() => onHoverFirm(null)}
            >
              {/* Subtle row highlight backdrop */}
              <rect
                x={0}
                y={yCenter - rowH / 2 + 1}
                width={w}
                height={rowH - 2}
                rx="4"
                fill="var(--t-elevated)"
                fillOpacity={active ? 0.72 : 0}
                style={{ transition: "fill-opacity 150ms ease" }}
              />

              {/* Left Firm Label */}
              <text
                x={6}
                y={yCenter + 3.5}
                fontSize="11"
                fontWeight={active ? "700" : "600"}
                fill={active ? "var(--t-text)" : "var(--t-text-2)"}
              >
                {shortName}
              </text>
              <text
                x={padL - 8}
                y={yCenter + 3.5}
                textAnchor="end"
                fontSize="9.5"
                fill="var(--t-muted)"
              >
                {s.firstChoiceOrder}志愿
              </text>

              {/* Base Track (0..100) */}
              <rect
                x={padL}
                y={barY}
                width={plotW}
                height={barH}
                rx="3"
                fill="var(--t-elevated)"
                fillOpacity="0.8"
              />

              {/* Weighted Contribution Segments */}
              {segments.map((seg, sIdx) => {
                const segStart = toX(cursorVal) + (sIdx > 0 ? gapPx : 0);
                cursorVal += seg.val;
                const segEnd = toX(cursorVal);
                const segW = Math.max(2, segEnd - segStart);
                return (
                  <rect
                    key={seg.key}
                    x={segStart}
                    y={barY}
                    width={segW}
                    height={barH}
                    rx="2"
                    fill={seg.fill}
                    fillOpacity={seg.op}
                  />
                );
              })}

              {/* Effect Score Endpoint Readout */}
              <text
                x={padL + plotW + 10}
                y={yCenter + 4}
                fontSize="12"
                fontWeight="700"
                fill={pass ? "var(--t-text)" : "var(--t-danger)"}
              >
                {s.effectScore}
              </text>
              <circle
                cx={padL + plotW + 44}
                cy={yCenter}
                r="2.8"
                fill={toneColor(QUADRANT_TONE[s.quadrant])}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function FirmsTab({
  firms,
  canDecide,
  onOpenCase,
}: {
  firms: LegalFirmPayload;
  canDecide: boolean;
  onOpenCase: (workflowId: string) => void;
}) {
  const { totals } = firms;
  const over = firms.fees.filter((row) => row.status === "超支").length;
  const [hoveredFirm, setHoveredFirm] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);

  const activeFirm = hoveredFirm
    ? firms.firms.find((f) => f.name === hoveredFirm) ?? null
    : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-t-border border border-t-border rounded-xl bg-t-surface overflow-hidden">
        <KpiCell
          label="在办委托"
          value={String(totals.openCount)}
          unit="件"
          hint={`${firms.firms.length} 家律所 · 标的 ${wan(totals.amount)} 万`}
        />
        <KpiCell
          label="已发生律师费"
          value={wan(totals.feeSpent)}
          unit="万"
          hint={`预算 ${wan(totals.feeBudget)} 万 · 占用 ${ratio(totals.feeSpent, totals.feeBudget)}%`}
          tone="accent"
        />
        <KpiCell
          label="综合费率"
          value={String(totals.feeRate)}
          unit="%"
          hint="律所费占标的比重"
        />
        <KpiCell
          label="代理 SLA 达成"
          value={String(totals.onTimeRate)}
          unit="%"
          hint="按在办件数加权"
          tone={totals.onTimeRate >= 80 ? "ok" : "warn"}
        />
        <KpiCell
          label="超预算案件"
          value={String(over)}
          unit="件"
          hint={`最大单家集中度 ${totals.topShare}%`}
          tone={over > 0 ? "danger" : undefined}
        />
      </div>

      {/* Command Row: 003 Quadrant (5 cols) + Flat Hairline 4-Dim Matrix (7 cols) */}
      <div className="grid grid-cols-12 gap-4 items-stretch">
        <section className="col-span-12 xl:col-span-5 rounded-xl border border-t-border bg-t-surface p-4 flex flex-col justify-between gap-3">
          <SectionHead
            title="003 律所负荷 × 效果四象限"
            hint="区域内百分位 · 不跨区比较"
            action={<ToneBadge text="003 派单算法" tone="accent" />}
          />

          <div className="my-auto">
            <FirmQuadrantSvg
              firms={firms.firms}
              hoveredFirm={hoveredFirm}
              onHoverFirm={setHoveredFirm}
            />
          </div>

          <div className="pt-2.5 border-t border-t-border flex items-center justify-between gap-2 text-[11px] min-h-[26px]">
            {activeFirm?.scoring ? (
              <>
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Dot tone={firmToneOf(activeFirm)} />
                  <span className="font-semibold text-t-text truncate">{activeFirm.name}</span>
                  <span className="font-mono tabular-nums text-t-muted shrink-0">
                    效果 {activeFirm.scoring.effectScore} · 负荷 {activeFirm.scoring.loadScore}
                  </span>
                </span>
                <span className="text-t-text-3 font-medium shrink-0">
                  {activeFirm.scoring.quadrantLabel} · {activeFirm.scoring.quadrantAction}
                </span>
              </>
            ) : (
              <>
                <span className="text-t-muted truncate">
                  效果 = 产出×0.5 + 效率×0.3 + 风险×0.2
                </span>
                <span className="text-t-muted shrink-0">悬停散点联动明细</span>
              </>
            )}
          </div>
        </section>

        <section className="col-span-12 xl:col-span-7 rounded-xl border border-t-border bg-t-surface p-4 flex flex-col justify-between gap-3">
          <div>
            <SectionHead
              title="四维评分拆解与第一志愿派单"
              hint="产出70%回款+30%结清 · 效率样本≥30才计入"
              action={
                firms.dispatchPolicyNotes?.length ? (
                  <button
                    type="button"
                    aria-expanded={showRules}
                    onClick={() => setShowRules((prev) => !prev)}
                    className={`h-6 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      showRules
                        ? "bg-t-accent-soft text-t-accent border-t-accent-border"
                        : "bg-t-subtle/60 text-t-text-2 border-t-border hover:bg-t-elevated"
                    }`}
                  >
                    <HelpCircle className="w-3 h-3 shrink-0" />
                    <span>派单规则</span>
                  </button>
                ) : undefined
              }
            />

            {showRules && firms.dispatchPolicyNotes?.length ? (
              <div className="mb-3 rounded-lg border border-t-border bg-t-subtle/50 px-3 py-2 space-y-1 text-[11px] leading-[17px] text-t-text-3 animate-panel-enter">
                {firms.dispatchPolicyNotes.map((line) => (
                  <div key={line}>· {line}</div>
                ))}
              </div>
            ) : null}

            {/* Primary Visual Anchor: Weighted Contribution Chart */}
            <FirmEffectDecompositionSvg
              firms={firms.firms}
              hoveredFirm={hoveredFirm}
              onHoverFirm={setHoveredFirm}
            />

            {/* Secondary Tier: Aligned 4-Dim Precision Score Table (zero micro-bars) */}
            <div className="mt-2.5 pt-2.5 border-t border-t-border overflow-x-auto">
              <table className="w-full min-w-[500px] text-xs">
                <thead>
                  <tr className="text-[10.5px] text-t-muted border-b border-t-border">
                    <th className="text-left font-medium pb-1.5 pr-2">律所 / 区域</th>
                    <th className="text-right font-medium pb-1.5 px-2">负荷</th>
                    <th className="text-right font-medium pb-1.5 px-2">产出</th>
                    <th className="text-right font-medium pb-1.5 px-2">效率</th>
                    <th className="text-right font-medium pb-1.5 px-2">风险</th>
                    <th className="text-right font-medium pb-1.5 px-2">效果分</th>
                    <th className="text-right font-medium pb-1.5 pl-2">派单结论</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-t-border/70">
                  {firms.firms.map((firm) => {
                    const s = firm.scoring;
                    if (!s) return null;
                    const qTone = QUADRANT_TONE[s.quadrant];
                    const isActive = hoveredFirm === firm.name;
                    const shortName = firm.name.replace("律师事务所", "");

                    return (
                      <tr
                        key={firm.name}
                        onMouseEnter={() => setHoveredFirm(firm.name)}
                        onMouseLeave={() => setHoveredFirm(null)}
                        className={`h-[31px] transition-colors cursor-default ${
                          isActive ? "bg-t-elevated/70" : "hover:bg-t-subtle/80"
                        }`}
                      >
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Dot tone={qTone} />
                            <span className="font-semibold text-t-text">{shortName}</span>
                            <span className="text-[10.5px] text-t-muted font-mono">
                              {s.region}·第{s.firstChoiceOrder}
                            </span>
                            {s.outputDegraded ? (
                              <span className="text-[10px] font-medium text-t-warn">口径降级</span>
                            ) : null}
                          </span>
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right font-mono tabular-nums ${
                            s.loadScore >= 50 ? "font-semibold text-t-text" : "text-t-text-2"
                          }`}
                        >
                          {s.loadScore}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className={s.outputScore < 40 ? "font-semibold text-t-danger" : "text-t-text"}>
                            {s.outputScore}
                          </span>
                          <span className="ml-1 text-[10px] text-t-muted">
                            {Math.round(s.normalizedWeights.output * 100)}%
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {s.efficiencyScore !== null ? (
                            <>
                              <span
                                className={
                                  s.efficiencyScore < 40 ? "font-semibold text-t-danger" : "text-t-text"
                                }
                              >
                                {s.efficiencyScore}
                              </span>
                              <span className="ml-1 text-[10px] text-t-muted">
                                {Math.round(s.normalizedWeights.efficiency * 100)}%
                              </span>
                            </>
                          ) : (
                            <span className="text-[10.5px] text-t-muted" title={`样本 ${s.efficiencySampleCount} < 30`}>
                              不计入
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className={s.riskScore < 40 ? "font-semibold text-t-danger" : "text-t-text"}>
                            {s.riskScore}
                          </span>
                          <span className="ml-1 text-[10px] text-t-muted">
                            {Math.round(s.normalizedWeights.risk * 100)}%
                          </span>
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right font-mono tabular-nums font-bold ${
                            s.effectScore < 50 ? "text-t-danger" : "text-t-text"
                          }`}
                        >
                          {s.effectScore}
                        </td>
                        <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                          <ToneBadge text={s.quadrantLabel} tone={qTone} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tertiary Footer: Linked Dispatch Rationale Strip */}
          <div className="pt-2.5 border-t border-t-border flex items-center justify-between gap-2 text-[11px] min-h-[26px]">
            {activeFirm?.scoring ? (
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Dot tone={firmToneOf(activeFirm)} />
                <span className="font-semibold text-t-text shrink-0">
                  {activeFirm.scoring.quadrantAction}
                </span>
                <span className="text-t-muted truncate">
                  · {activeFirm.scoring.dispatchNotes[0] ?? `${activeFirm.scoring.region}区域第${activeFirm.scoring.firstChoiceOrder}志愿`}
                </span>
              </span>
            ) : (
              <>
                <span className="text-t-muted truncate">
                  悬停图表或表格行查看派单说明 · 负荷仅作忙度参考，不计入效果
                </span>
                <span className="text-t-muted font-mono shrink-0">样本&lt;30自动权重归一</span>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Unified Firm Portfolio & Concentration Card (Replaces redundant bar card & StackBar) */}
      <section className="rounded-xl border border-t-border bg-t-surface p-4">
        <SectionHead
          title="律所组合"
          hint={`在办 ${totals.openCount} 件 · 总标的 ${wan(totals.amount)} 万 · ${firms.firms.length} 家`}
          action={
            <div className="flex items-center gap-2">
              {totals.topShare >= 50 ? (
                <>
                  <span className="hidden lg:inline text-[11px] text-t-muted">
                    建议新案分流至{firms.firms[1]?.name ?? "第二家律所"}
                  </span>
                  <ToneBadge text={`CR1 集中度 ${totals.topShare}% · 超 50% 红线`} tone="warn" />
                </>
              ) : (
                <span className="text-[11px] text-t-muted font-mono tabular-nums">
                  CR1 {totals.topShare}%
                </span>
              )}
            </div>
          }
        />

        <div className="flex flex-col xl:flex-row gap-5 items-start">
          {/* Compact Left Concentration Donut synced with Quadrant Semantics */}
          <div className="w-full xl:w-[256px] shrink-0 xl:border-r xl:border-t-border xl:pr-5 flex flex-row xl:flex-col items-center gap-4">
            <PrecisionDonutSvg
              segments={firms.firms.map((firm) => ({
                key: firm.name,
                label: firm.name,
                value: firm.amount,
                tone: firmToneOf(firm),
              }))}
              centerLabel="单家最高"
              centerValue={`${totals.topShare}%`}
              size={112}
              strokeWidth={9}
              activeKey={hoveredFirm}
              onHoverKey={setHoveredFirm}
            />
            <ul className="flex-1 w-full min-w-0 space-y-1">
              {firms.firms.map((firm) => {
                const qTone = firmToneOf(firm);
                const active = hoveredFirm === firm.name;
                return (
                  <li
                    key={firm.name}
                    onMouseEnter={() => setHoveredFirm(firm.name)}
                    onMouseLeave={() => setHoveredFirm(null)}
                    className={`flex items-center gap-2 px-1.5 py-0.5 -mx-1.5 rounded-md text-[11.5px] transition-colors cursor-default ${
                      active ? "bg-t-elevated/80" : "hover:bg-t-subtle"
                    }`}
                  >
                    <Dot tone={qTone} />
                    <span className="text-t-text-2 truncate">
                      {firm.name.replace("律师事务所", "")}
                    </span>
                    <span className="ml-auto font-mono tabular-nums font-semibold text-t-text">
                      {firm.sharePct}%
                    </span>
                    <span className="w-12 text-right font-mono tabular-nums text-[11px] text-t-muted">
                      {wan(firm.amount)}万
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right Portfolio Table with embedded Share % column */}
          <div className="flex-1 w-full min-w-0 overflow-x-auto">
            <table className="w-full min-w-[780px] text-xs table-fixed">
              <thead>
                <tr className="text-[11px] text-t-text-3 font-medium bg-t-subtle/80 border-y border-t-border">
                  <th className="text-left font-medium px-3 py-2.5 w-[21%]">律所 / 主办</th>
                  <th className="text-right font-medium px-2 py-2.5 w-[6%]">在办</th>
                  <th className="text-right font-medium px-2 py-2.5 w-[13%]">标的(万) / 占比</th>
                  <th className="text-right font-medium px-2 py-2.5 w-[9%]">已回款(万)</th>
                  <th className="text-right font-medium px-2 py-2.5 w-[7%]">费率</th>
                  <th className="text-left font-medium px-2 py-2.5 w-[11%]">SLA 达成</th>
                  <th className="text-right font-medium px-2 py-2.5 w-[8%]">平均停留</th>
                  <th className="text-left font-medium px-2 py-2.5 w-[11%]">预算占用</th>
                  <th className="text-right font-medium px-2 py-2.5 w-[6%]">效果分</th>
                  <th className="text-left font-medium px-3 py-2.5 w-[10%]">四象限状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-t-border">
                {firms.firms.map((firm) => {
                  const usedPct = Math.round((firm.feeSpent / (firm.feeBudget || 1)) * 1000) / 10;
                  const qTone = firmToneOf(firm);
                  const scoring = firm.scoring;
                  const active = hoveredFirm === firm.name;
                  return (
                    <tr
                      key={firm.name}
                      onMouseEnter={() => setHoveredFirm(firm.name)}
                      onMouseLeave={() => setHoveredFirm(null)}
                      className={`transition-colors ${
                        active ? "bg-t-elevated/55" : "hover:bg-t-elevated/40"
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="min-w-0 leading-[16px]">
                          <div className="flex items-center gap-1.5">
                            <Dot tone={qTone} />
                            <span className="font-semibold truncate text-[13px] text-t-text">
                              {firm.name}
                            </span>
                          </div>
                          <div className="text-[11px] leading-[16px] text-t-muted truncate pl-3 mt-0.5">
                            {firm.partner} · {firm.feeModel}
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                        {firm.openCount}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        <div className="font-medium text-xs text-t-text leading-[16px]">
                          {wan(firm.amount)}
                        </div>
                        <div className="inline-flex items-center justify-end gap-1.5 mt-0.5">
                          <span className="inline-block w-7 h-[3px] rounded-full bg-t-elevated overflow-hidden">
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${Math.min(100, firm.sharePct)}%`,
                                backgroundColor: toneColor(qTone),
                              }}
                            />
                          </span>
                          <span className="text-[10.5px] text-t-muted leading-none">
                            {firm.sharePct}%
                          </span>
                        </div>
                      </td>
                      <td
                        className={`px-2 py-2 text-right font-mono tabular-nums text-xs ${
                          firm.recovered > 0 ? "text-t-ok font-medium" : "text-t-muted"
                        }`}
                      >
                        {firm.recovered > 0 ? wan(firm.recovered) : "—"}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                        {firm.feeRate}%
                      </td>
                      <td className="px-2 py-2">
                        <Meter
                          value={firm.onTimeRate}
                          tone={firm.onTimeRate >= 80 ? "ok" : "warn"}
                          label={`${firm.onTimeRate}%`}
                        />
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                        {firm.avgDays} 天
                      </td>
                      <td className="px-2 py-2">
                        <Meter
                          value={Math.min(100, usedPct)}
                          label={`${usedPct}%`}
                          tone={usedPct > 100 ? "danger" : usedPct > 85 ? "warn" : "accent"}
                        />
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums font-semibold text-xs text-t-text">
                        {scoring ? scoring.effectScore : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <ToneBadge
                          text={scoring ? scoring.quadrantLabel : firm.rating === "C" ? "关注" : "稳定"}
                          tone={qTone}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-t-border bg-t-surface p-4">
        <SectionHead
          title="费用明细"
          hint={`按已发生费用排序 · ${firms.fees.length} 件`}
          action={
            !canDecide ? (
              <span className="text-[11px] font-medium text-t-accent">费用追加需总监审批</span>
            ) : undefined
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 font-medium bg-t-subtle/80 border-y border-t-border">
                <th className="text-left font-medium px-3 py-2.5 w-[25%]">案件 / 律所</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[13%]">计费方式</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">标的(万)</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">已发生(万)</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">预算(万)</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[12%]">预算占用</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[8%]">占标的</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[8%]">状态</th>
                <th className="text-right font-medium px-3 py-2.5 w-[7%]">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {firms.fees.map((row) => {
                const usedPct = Math.round((row.spent / (row.budget || 1)) * 1000) / 10;
                const rowTone: CockpitTone =
                  row.status === "超支" ? "danger" : row.status === "临界" ? "warn" : "ok";
                return (
                  <tr
                    key={row.code}
                    onClick={() => (row.workflowId ? onOpenCase(row.workflowId) : undefined)}
                    className={
                      row.workflowId
                        ? "hover:bg-t-elevated/45 cursor-pointer transition-colors"
                        : "transition-colors"
                    }
                  >
                    <td className="px-3 py-2">
                      <div className="min-w-0 leading-[16px]">
                        <div className="font-semibold truncate text-[13px] text-t-text">{row.debtor}</div>
                        <div className="text-[11px] leading-[16px] text-t-muted truncate mt-0.5">
                          <span className="font-mono">{row.code}</span> · {row.firm}
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-xs text-t-text-2 truncate">
                      {row.feeModel}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                      {wan(row.claim)}
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right font-mono tabular-nums text-xs font-semibold ${
                        row.status === "超支" ? "text-t-danger" : "text-t-text"
                      }`}
                    >
                      {wan(row.spent)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                      {wan(row.budget)}
                    </td>
                    <td className="px-2.5 py-2">
                      <Meter value={Math.min(100, usedPct)} label={`${usedPct}%`} tone={rowTone} />
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                      {ratio(row.spent, row.claim)}%
                    </td>
                    <td className="px-2.5 py-2">
                      <ToneBadge text={row.status} tone={rowTone} />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {row.workflowId ? (
                        <span className="inline-flex items-center gap-0.5 text-xs font-medium text-t-accent">
                          工作台
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      ) : (
                        <span className="text-xs text-t-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const NEXT_CLAUSE_STATUS: Record<LegalClauseFix["status"], LegalClauseFix["status"]> = {
  待修订: "修订中",
  修订中: "已修订",
  已修订: "待修订",
};

const NEXT_CLAUSE_ACTION: Record<LegalClauseFix["status"], string> = {
  待修订: "发起修订",
  修订中: "标记已修订",
  已修订: "重新开启",
};

export function RetroTab({
  retro,
  ledger,
  canEditClauses,
  busyClause,
  onUpdateClauseFix,
}: {
  retro: LegalRetroPayload;
  ledger: LegalLedgerRow[];
  canEditClauses: boolean;
  busyClause: string | null;
  onUpdateClauseFix: (clause: string, nextStatus: LegalClauseFix["status"]) => void;
}) {
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [hoveredOutcome, setHoveredOutcome] = useState<string | null>(null);
  const maxFail = Math.max(1, ...retro.failReasons.map((item) => item.count));
  const clauseHits = retro.clauseFixes.reduce((sum, item) => sum + item.hitCount, 0);
  const clauseImpact = retro.clauseFixes.reduce((sum, item) => sum + item.impactAmount, 0);
  const pendingFix = retro.clauseFixes.filter((item) => item.status !== "已修订").length;

  const outcomeTone = (label: string): CockpitTone =>
    label === "败诉" ? "danger" : label === "调解结案" ? "warn" : label === "部分胜诉" ? "accent" : "ok";

  const filteredLedger = useMemo(() => {
    const qLower = ledgerQuery.trim().toLowerCase();
    if (!qLower) return ledger;
    return ledger.filter(
      (row) =>
        row.target.toLowerCase().includes(qLower) ||
        row.action.toLowerCase().includes(qLower) ||
        row.by.toLowerCase().includes(qLower) ||
        row.note.toLowerCase().includes(qLower) ||
        row.caseCode.toLowerCase().includes(qLower)
    );
  }, [ledger, ledgerQuery]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-t-border border border-t-border rounded-xl bg-t-surface overflow-hidden">
        <KpiCell
          label="近两年结案"
          value={String(retro.closedCount)}
          unit="件"
          hint={`标的 ${wan(retro.claimTotal)} 万 · 回收 ${wan(retro.recoveredTotal)} 万`}
        />
        <KpiCell
          label="胜诉 + 部分胜诉"
          value={String(retro.winCount)}
          unit="件"
          hint={`胜诉率 ${retro.winRate}%`}
          tone="ok"
        />
        <KpiCell
          label="平均回收率"
          value={String(retro.avgRecoveryRate)}
          unit="%"
          hint={`未回收 ${wan(retro.claimTotal - retro.recoveredTotal)} 万`}
        />
        <KpiCell
          label="平均耗时"
          value={String(retro.avgDurationDays)}
          unit="天"
          hint="立案到结案"
        />
        <KpiCell
          label="条款缺陷"
          value={String(retro.clauseFixes.length)}
          unit="类"
          hint={`命中 ${clauseHits} 次 · ${pendingFix} 类待处理`}
          tone={pendingFix > 0 ? "warn" : "ok"}
        />
      </div>

      <div className="grid grid-cols-12 gap-4 items-stretch">
        <section className="col-span-12 xl:col-span-4 rounded-xl border border-t-border bg-t-surface p-4 flex flex-col flow-canvas-dots">
          <SectionHead title="结案结果分布" hint={`近两年 ${retro.closedCount} 件`} />
          <div className="flex items-center gap-4 py-1">
            <PrecisionDonutSvg
              segments={retro.outcomes.map((item) => ({
                key: item.label,
                label: item.label,
                value: item.count,
                tone: outcomeTone(item.label),
              }))}
              centerLabel="综合胜诉"
              centerValue={`${retro.winRate}%`}
              size={112}
              strokeWidth={9}
              activeKey={hoveredOutcome}
              onHoverKey={setHoveredOutcome}
            />
            <ul className="flex-1 min-w-0 space-y-1.5">
              {retro.outcomes.map((item) => {
                const active = hoveredOutcome === item.label;
                return (
                  <li
                    key={item.label}
                    onMouseEnter={() => setHoveredOutcome(item.label)}
                    onMouseLeave={() => setHoveredOutcome(null)}
                    className={`flex items-center gap-2 px-1.5 py-0.5 -mx-1.5 rounded-md text-[11.5px] transition-colors cursor-default ${
                      active ? "bg-t-elevated/75" : ""
                    }`}
                  >
                    <Dot tone={outcomeTone(item.label)} />
                    <span className="text-t-text-2 truncate">{item.label}</span>
                    <span className="ml-auto font-mono tabular-nums font-semibold text-t-text">
                      {item.count}
                    </span>
                    <span className="w-10 text-right font-mono tabular-nums text-[11px] text-t-muted">
                      {ratio(item.count, retro.closedCount)}%
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="mt-4 border-t border-t-border pt-3 flex-1 flex flex-col">
            <SectionHead title="失分原因" hint="按命中件数排序" />
            <div className="space-y-2 my-auto">
              {retro.failReasons.map((item, idx) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-t-text-2 truncate">{item.label}</span>
                    <span className="text-[11px] font-mono tabular-nums text-t-muted shrink-0 ml-2">
                      {item.count} 件
                    </span>
                  </div>
                  <div className="w-full h-[5px] rounded-full bg-t-elevated overflow-hidden">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${Math.max(8, Math.round((item.count / maxFail) * 100))}%`,
                        backgroundColor: toneColor(idx === 0 ? "danger" : "warn"),
                        opacity: idx === 0 ? 0.92 : 0.78,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 pt-2.5 text-[11px] text-t-muted border-t border-t-border">
            非胜诉 {retro.closedCount - retro.winCount} 件（调解{" "}
            {retro.outcomes.find((item) => item.label === "调解结案")?.count ?? 0} 件、败诉{" "}
            {retro.outcomes.find((item) => item.label === "败诉")?.count ?? 0} 件）。
          </div>
        </section>

        <section className="col-span-12 xl:col-span-8 rounded-xl border border-t-border bg-t-surface p-4 flex flex-col">
          <SectionHead
            title="条款反哺"
            hint={`缺陷命中 → 模板修订 · 影响 ${wan(clauseImpact)} 万`}
            action={
              <ToneBadge
                text={pendingFix > 0 ? `${pendingFix} 类待修订` : "全部已修订"}
                tone={pendingFix > 0 ? "warn" : "ok"}
              />
            }
          />
          <div className="overflow-x-auto flex-1">
            <table className="w-full min-w-[640px] text-xs table-fixed">
              <thead>
                <tr className="text-[11px] text-t-text-3 font-medium bg-t-subtle/80 border-y border-t-border">
                  <th className="text-left font-medium px-3 py-2.5 w-[27%]">条款</th>
                  <th className="text-right font-medium px-2.5 py-2.5 w-[7%]">命中</th>
                  <th className="text-right font-medium px-2.5 py-2.5 w-[10%]">影响(万)</th>
                  <th className="text-left font-medium px-2.5 py-2.5 w-[34%]">建议改法</th>
                  <th className="text-left font-medium px-2.5 py-2.5 w-[11%]">状态</th>
                  <th className="text-right font-medium px-3 py-2.5 w-[11%]">推进</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-t-border">
                {retro.clauseFixes.map((item) => {
                  const rowTone: CockpitTone =
                    item.status === "已修订"
                      ? "ok"
                      : item.status === "修订中"
                      ? "accent"
                      : "warn";
                  const nextStatus = NEXT_CLAUSE_STATUS[item.status];
                  const isBusy = busyClause === item.clause;
                  return (
                    <tr key={item.clause} className="hover:bg-t-elevated/45 transition-colors">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Dot tone={rowTone} />
                          <span className="truncate font-semibold text-[13px] text-t-text">{item.clause}</span>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                        {item.hitCount}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                        {wan(item.impactAmount)}
                      </td>
                      <td className="px-2.5 py-2 text-xs text-t-text-2">{item.suggestion}</td>
                      <td className="px-2.5 py-2">
                        <ToneBadge text={item.status} tone={rowTone} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={!canEditClauses || isBusy}
                          onClick={() => onUpdateClauseFix(item.clause, nextStatus)}
                          className="text-xs font-medium text-t-accent hover:underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                        >
                          {isBusy ? "更新中..." : NEXT_CLAUSE_ACTION[item.status]}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 pt-2.5 border-t border-t-border text-[11px] text-t-muted">
            口径：只统计已结案且标注了缺陷的案件；影响金额按同类条款在争议案件中损失的标的合计估算。
          </p>
        </section>
      </div>

      <section className="rounded-xl border border-t-border bg-t-surface p-4">
        <SectionHead title="结案明细" hint={`最近结案在前 · ${retro.cases.length} 件`} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 font-medium bg-t-subtle/80 border-b border-t-border">
                <th className="text-left font-medium px-3 py-2.5 w-[26%]">案号 / 债务人</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[10%]">标的(万)</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[10%]">回收(万)</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[12%]">回收率</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">耗时</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[11%]">结果</th>
                <th className="text-left font-medium px-3 py-2.5 w-[22%]">失分 / 条款问题</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {retro.cases.map((row) => {
                const rate = ratio(row.recovered, row.claim);
                return (
                  <tr key={row.code} className="hover:bg-t-elevated/45 transition-colors">
                    <td className="px-3 py-2 leading-[16px]">
                      <div className="font-semibold truncate text-[13px] text-t-text">{row.debtor}</div>
                      <div className="text-[11px] leading-[16px] text-t-muted truncate mt-0.5">
                        <span className="font-mono">{row.code}</span> · {row.closedAt} 结案
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                      {wan(row.claim)}
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right font-mono tabular-nums text-xs font-medium ${
                        rate >= 80 ? "text-t-ok" : rate > 0 ? "text-t-warn" : "text-t-danger"
                      }`}
                    >
                      {row.recovered > 0 ? wan(row.recovered) : "0"}
                    </td>
                    <td className="px-2.5 py-2">
                      <Meter
                        value={rate}
                        tone={rate >= 80 ? "ok" : rate > 0 ? "warn" : "danger"}
                        label={`${rate}%`}
                      />
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text-2">
                      {row.durationDays} 天
                    </td>
                    <td className="px-2.5 py-2">
                      <ToneBadge text={row.outcome} tone={outcomeTone(row.outcome)} />
                    </td>
                    <td className="px-3 py-2 text-xs text-t-text-2 truncate">
                      {row.failReason ??
                        (row.clauseIssues.length > 0 ? row.clauseIssues.join("、") : "—")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-t-border bg-t-surface p-4">
        <SectionHead
          title="决策台账"
          hint={`已留痕 ${ledger.length} 条 · 起诉 / 暂缓 / 核销 / 审批`}
          action={
            <CockpitSearchInput
              value={ledgerQuery}
              onChange={setLedgerQuery}
              placeholder="筛选对象、动作、决策人或案号..."
              ariaLabel="搜索决策台账"
            />
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 font-medium bg-t-subtle/80 border-b border-t-border">
                <th className="text-left font-medium px-3 py-2.5 w-[11%]">日期</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[11%]">类别</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[25%]">对象</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[11%]">动作</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[10%]">金额(万)</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[8%]">决策人</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[15%]">备注</th>
                <th className="text-left font-medium px-3 py-2.5 w-[9%]">案号</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {filteredLedger.map((row, index) => (
                <tr key={row.at + row.target + index} className="hover:bg-t-elevated/45 transition-colors">
                  <td className="px-3 py-2 font-mono tabular-nums text-xs text-t-text-2">{row.at}</td>
                  <td className="px-2.5 py-2 text-xs text-t-text-2">{row.kind}</td>
                  <td className="px-2.5 py-2 truncate font-semibold text-[13px] text-t-text">{row.target}</td>
                  <td className="px-2.5 py-2">
                    <ToneBadge
                      text={row.action}
                      tone={
                        row.action === "暂缓起诉"
                          ? "warn"
                          : row.action === "驳回"
                          ? "danger"
                          : "accent"
                      }
                    />
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums text-xs text-t-text">
                    {wan(row.amount)}
                  </td>
                  <td className="px-2.5 py-2 text-xs text-t-text-2">{row.by}</td>
                  <td className="px-2.5 py-2 text-xs text-t-muted truncate">
                    {row.note || "—"}
                  </td>
                  <td className="px-3 py-2 text-xs font-mono text-t-muted truncate">
                    {row.caseCode || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredLedger.length === 0 ? (
          <div className="py-8 text-center text-xs text-t-muted">暂无匹配的决策记录</div>
        ) : null}
      </section>
    </div>
  );
}
