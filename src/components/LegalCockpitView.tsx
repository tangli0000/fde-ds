import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, ArrowRight, Check, ChevronRight, Download, Gavel, Scale, X } from "lucide-react";
import { apiFetchJson } from "../utils/apiClient";
import { useActivePalette, useIsDark } from "../hooks/useTheme";
import type { PaletteOption } from "../hooks/useTheme";
import type {
  LegalCaseRow,
  LegalCollectionRow,
  LegalContract,
  LegalDecisionAction,
  LegalDecisionItem,
  LegalFirmPayload,
  LegalLedgerRow,
  LegalOverviewPayload,
  LegalRetroPayload,
  LegalQueue,
  LegalRiskItem,
  LegalRiskType,
  LegalStageBucket,
  LitigationStage,
  WorkbenchRole,
} from "../types/workflow";

interface LegalPayload {
  overview: LegalOverviewPayload;
  cases: LegalCaseRow[];
  contracts: LegalContract[];
  collections: LegalCollectionRow[];
  firms: LegalFirmPayload;
  retro: LegalRetroPayload;
  ledger: LegalLedgerRow[];
}

export interface LegalCockpitViewProps {
  role: WorkbenchRole;
  onOpenCase: (workflowId: string) => void;
  onSwitchRole: (role: WorkbenchRole) => void;
}

type CockpitTab = "overview" | "contracts" | "cases" | "collections" | "risks" | "firms" | "retro";

interface CockpitPalette {
  blue: string;
  cyan: string;
  amber: string;
  red: string;
  violet: string;
  green: string;
  gray: string;
  track: string;
  ink: string;
  subtle: string;
  muted: string;
  surface: string;
  border: string;
  softBlueBg: string;
  softHover: string;
}

function getCockpitPalette(isDark: boolean, paletteOpt: PaletteOption): CockpitPalette {
  const pt = isDark ? paletteOpt.tokens.dark : paletteOpt.tokens.light;
  return {
    blue: pt.cta,
    cyan: pt.accent,
    amber: pt.warn,
    red: pt.danger,
    violet: pt.accent,
    green: pt.ok,
    gray: pt.muted,
    track: pt.border,
    ink: isDark ? "#F2F1EE" : "#18181B",
    subtle: isDark ? "#D4D4D8" : "#3F3F46",
    muted: pt.muted,
    surface: pt.surface,
    border: pt.border,
    softBlueBg: pt.softBg,
    softHover: pt.elevated,
  };
}

const RISK_LABEL: Record<LegalRiskItem["type"], string> = {
  limitation: "时效临界",
  evidence: "证据缺口",
  dwell: "流程停滞",
  enforcement: "执行受阻",
  cost: "费用占比",
  counsel: "律所集中",
};

const DECISION_LABEL: Record<LegalDecisionItem["kind"], string> = {
  suit: "起诉",
  settlement: "和解",
  fee: "费用",
  write_off: "核销",
};

const ACTION_LABEL: Record<LegalDecisionAction, string> = {
  sue: "批准起诉",
  defer: "暂缓起诉",
  settle: "转调解",
  write_off: "核销",
};

const STAGE_SEQUENCE: LitigationStage[] = [
  "intake",
  "filing",
  "trial",
  "appeal",
  "enforcement",
  "terminated",
  "closed",
];

const STAGE_LABELS: Record<LitigationStage, string> = {
  intake: "诉前准入",
  filing: "立案",
  trial: "一审",
  appeal: "二审",
  enforcement: "执行",
  terminated: "终本",
  closed: "结案",
};

function wan(amount: number): string {
  const value = amount / 10000;
  if (value >= 1000) return Math.round(value).toLocaleString("zh-CN");
  return value.toFixed(1).replace(/\.0$/, "");
}

function ratio(a: number, b: number): number {
  return b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 1000) / 10)) : 0;
}

function levelColor(level: "低" | "中" | "高" | "危急", c: CockpitPalette): string {
  if (level === "危急") return c.red;
  if (level === "高") return c.red;
  if (level === "中") return c.amber;
  return c.gray;
}

function SectionHead({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <h3 className="text-xs font-semibold tracking-tight text-t-text">{title}</h3>
      {hint ? <span className="text-[11px] text-t-muted tabular-nums">{hint}</span> : null}
      <div className="ml-auto">{action}</div>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />;
}

function EvidenceDots({ items, c }: { items: LegalContract["evidenceItems"]; c: CockpitPalette }) {
  return (
    <span className="inline-flex items-center gap-[2px]">
      {items.map((item) => (
        <span
          key={item.name}
          title={item.name + (item.present ? " · 已齐" : " · 缺失")}
          className="inline-block w-[5px] h-[10px] rounded-[1px]"
          style={{ background: item.present ? c.cyan : c.track }}
        />
      ))}
    </span>
  );
}

function Meter({ value, color, width = 44, label }: { value: number; color: string; width?: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-[3px] rounded-full bg-t-border" style={{ width }}>
        <span className="block h-[3px] rounded-full" style={{ width: (value / 100) * width, background: color }} />
      </span>
      <span className="text-[11px] tabular-nums text-t-text-2">{label ?? value}</span>
    </span>
  );
}

function Donut({
  segments,
  centerLabel,
  centerValue,
}: {
  segments: { label: string; value: number; color: string }[];
  centerLabel: string;
  centerValue: string;
}) {
  const total = segments.reduce((sum, item) => sum + item.value, 0) || 1;
  let acc = 0;
  const stops = segments
    .map((item) => {
      const from = (acc / total) * 360;
      acc += item.value;
      const to = (acc / total) * 360;
      return item.color + " " + from.toFixed(2) + "deg " + to.toFixed(2) + "deg";
    })
    .join(", ");
  return (
    <div
      className="relative w-[104px] h-[104px] rounded-full shrink-0"
      style={{ background: "conic-gradient(" + stops + ")" }}
    >
      <div className="absolute inset-[13px] rounded-full bg-t-surface flex flex-col items-center justify-center">
        <span className="text-[16px] font-semibold tabular-nums leading-none text-t-text">{centerValue}</span>
        <span className="text-[11px] text-t-muted mt-0.5">{centerLabel}</span>
      </div>
    </div>
  );
}

function StackBar({ segments }: { segments: { label: string; value: number; color: string }[] }) {
  const total = segments.reduce((sum, item) => sum + item.value, 0) || 1;
  return (
    <div className="flex w-full h-[6px] rounded-full overflow-hidden bg-t-border">
      {segments.map((item) => (
        <span
          key={item.label}
          title={item.label}
          style={{ width: (item.value / total) * 100 + "%", background: item.color }}
        />
      ))}
    </div>
  );
}

function Pill({ text, color }: { text: string; color: string }) {
  return (
    <span
      className="inline-flex items-center px-1.5 py-[1px] rounded text-[11px] font-medium leading-[15px] whitespace-nowrap"
      style={{ color, background: color + "1A" }}
    >
      {text}
    </span>
  );
}

function KpiCell({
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
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="px-3 py-2 min-w-0">
      <div className="text-[11px] text-t-muted leading-none">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span
          className={`text-[19px] font-semibold tabular-nums leading-none ${
            tone ? "" : "text-t-text"
          }`}
          style={tone ? { color: tone } : undefined}
        >
          {value}
        </span>
        {unit ? <span className="text-[11px] text-t-muted">{unit}</span> : null}
      </div>
      {hint ? <div className="mt-1 text-[11px] text-t-muted tabular-nums truncate">{hint}</div> : null}
      {children}
    </div>
  );
}

function KpiStrip({ overview, c }: { overview: LegalOverviewPayload; c: CockpitPalette }) {
  const { exposure, recovery, limitation } = overview;
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-x divide-t-border border border-t-border rounded-lg bg-t-surface overflow-hidden">
      <KpiCell
        label="风险敞口"
        value={wan(exposure.total)}
        unit="万"
        hint={"在诉 " + wan(exposure.inFlight) + " · 未诉 " + wan(exposure.preLitigation) + " · 终本 " + wan(exposure.terminated)}
        tone={c.red}
      >
        <div className="mt-1.5">
          <StackBar
            segments={[
              { label: "在诉", value: exposure.inFlight, color: c.blue },
              { label: "逾期未诉", value: exposure.preLitigation, color: c.amber },
              { label: "终本", value: exposure.terminated, color: c.gray },
            ]}
          />
        </div>
      </KpiCell>
      <KpiCell
        label="在办案件"
        value={String(overview.stages.filter((s) => s.stage !== "closed").reduce((n, s) => n + s.count, 0))}
        unit="件"
        hint={"平均结案 " + overview.avgCloseDays + " 天"}
      />
      <KpiCell
        label="已回款"
        value={wan(recovery.recovered)}
        unit="万"
        hint={"已判决 " + wan(recovery.judged) + " 万 · 回款率 " + recovery.rate + "%"}
        tone={c.green}
      />
      <KpiCell
        label="本年回款计划"
        value={wan(recovery.plan)}
        unit="万"
        hint={"缺口 " + wan(recovery.gap) + " 万"}
      />
      <KpiCell
        label="待我决策"
        value={String(overview.pendingDecisions)}
        unit="件"
        hint="起诉 3 · 和解 2 · 费用 1 · 核销 1"
        tone={c.amber}
      />
      <KpiCell
        label="90 天内时效届满"
        value={String(limitation.count)}
        unit="件"
        hint={wan(limitation.amount) + " 万 · 最早 " + limitation.minDays + " 天"}
        tone={limitation.count > 0 ? c.red : undefined}
      />
    </div>
  );
}

function OverviewTab({
  overview,
  c,
  canDecide,
  onOpenContract,
  onDecideCase,
  onPickStage,
}: {
  overview: LegalOverviewPayload;
  c: CockpitPalette;
  canDecide: boolean;
  onOpenContract: (contractId: string) => void;
  onDecideCase: (item: LegalDecisionItem, approve: boolean) => void;
  onPickStage: (stage: LegalStageBucket["stage"]) => void;
}) {
  const { exposure, recovery, stages, decisions, risks, trend } = overview;
  const maxAmount = Math.max(...stages.map((s) => s.amount), 1);
  const maxTrend = Math.max(...trend.map((t) => Math.max(t.plan, t.recovered)), 1);
  const riskCounts = useMemo(() => {
    const map = new Map<string, number>();
    risks.forEach((risk) => map.set(risk.type, (map.get(risk.type) ?? 0) + 1));
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [risks]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-12 gap-3">
        <section className="col-span-12 xl:col-span-4 rounded-lg border border-t-border bg-t-surface p-3">
          <SectionHead title="风险敞口构成" hint="全口径 · 万元" />
          <div className="flex items-center gap-4">
            <Donut
              segments={[
                { label: "在诉", value: exposure.inFlight, color: c.blue },
                { label: "逾期未诉", value: exposure.preLitigation, color: c.amber },
                { label: "终本", value: exposure.terminated, color: c.gray },
              ]}
              centerLabel="敞口合计"
              centerValue={wan(exposure.total)}
            />
            <ul className="flex-1 min-w-0 space-y-1.5">
              {[
                { label: "在诉（已立案至执行）", value: exposure.inFlight, color: c.blue },
                { label: "逾期未诉（准入待决）", value: exposure.preLitigation, color: c.amber },
                { label: "终本（已终结执行）", value: exposure.terminated, color: c.gray },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-2 text-[11px]">
                  <Dot color={item.color} />
                  <span className="text-t-text-2 truncate">{item.label}</span>
                  <span className="ml-auto tabular-nums font-medium text-t-text">{wan(item.value)}</span>
                  <span className="w-10 text-right tabular-nums text-[11px] text-t-muted">
                    {ratio(item.value, exposure.total)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-2.5 text-[11px] leading-[16px] text-t-text-3 border-t border-t-border pt-2">
            {overview.digest}
          </p>
        </section>

        <section className="col-span-12 xl:col-span-5 rounded-lg border border-t-border bg-t-surface p-3 flex flex-col">
          <SectionHead
            title="案件生命周期"
            hint={"在办 " + stages.reduce((n, s) => n + s.count, 0) + " 件 · 平均结案 " + overview.avgCloseDays + " 天"}
            action={<span className="text-[11px] text-t-muted">点击阶段筛选案件</span>}
          />
          <div className="flex-1 min-h-[86px] flex items-end gap-2">
            {stages.map((stage) => {
              const ratioVal = maxAmount > 0 ? stage.amount / maxAmount : 0;
              const height = "calc((100% - 16px) * " + Math.max(0.04, ratioVal).toFixed(3) + ")";
              const active = stage.count > 0;
              return (
                <button
                  key={stage.stage}
                  type="button"
                  onClick={() => onPickStage(stage.stage)}
                  className="flex-1 h-full flex flex-col items-center justify-end gap-1 cursor-pointer group"
                  title={stage.label + " · " + stage.count + " 件 · " + wan(stage.amount) + " 万"}
                >
                  <span className="text-[11px] tabular-nums text-t-text-2">{stage.count}</span>
                  <span
                    className="w-full rounded-[2px] transition-opacity group-hover:opacity-80 relative"
                    style={{
                      height,
                      background: active ? c.cyan : c.track,
                      opacity: active ? 0.92 : 1,
                    }}
                  >
                    {stage.overdue > 0 ? (
                      <span
                        className="absolute -top-[5px] left-1/2 -translate-x-1/2 w-[5px] h-[5px] rounded-full"
                        style={{ background: c.red }}
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex gap-2 mt-1.5">
            {stages.map((stage) => (
              <div key={stage.stage} className="flex-1 min-w-0 text-center">
                <div className="text-[11px] text-t-text-2 truncate">{stage.label}</div>
                <div className="text-[11px] text-t-muted tabular-nums">{wan(stage.amount)} 万</div>
              </div>
            ))}
          </div>
          <div className="mt-auto pt-2 flex items-center gap-3 text-[11px] text-t-muted border-t border-t-border">
            <span className="inline-flex items-center gap-1">
              <span className="w-[5px] h-[5px] rounded-full" style={{ background: c.red }} /> 超期阶段
            </span>
            <span>红色标记为超期阶段</span>
          </div>
        </section>

        <section className="col-span-12 xl:col-span-3 rounded-lg border border-t-border bg-t-surface p-3 flex flex-col">
          <SectionHead
            title="待我决策"
            hint={decisions.length + " 件积压"}
            action={<Pill text="仅总监可批" color={c.violet} />}
          />
          <ul className="flex-1 divide-y divide-t-border -my-1">
            {decisions.slice(0, 6).map((item) => (
              <li key={item.id} className="py-1.5 flex items-start gap-2">
                <span
                  className="mt-[3px] w-[3px] h-[3px] rounded-full shrink-0"
                  style={{
                    background:
                      item.kind === "suit" ? c.red : item.kind === "write_off" ? c.gray : c.amber,
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Pill text={DECISION_LABEL[item.kind]} color={item.kind === "suit" ? c.red : c.cyan} />
                    <span className="text-[11px] text-t-text truncate">{item.subject}</span>
                  </div>
                  <div className="text-[11px] text-t-muted truncate mt-0.5">
                    {item.reason} · 已等 {item.waitingDays} 天
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] tabular-nums font-medium text-t-text">{wan(item.amount)}万</div>
                  {item.contractId ? (
                    <button
                      type="button"
                      onClick={() => onOpenContract(item.contractId as string)}
                      className="mt-0.5 text-[11px] text-t-accent hover:underline cursor-pointer"
                    >
                      进入准入
                    </button>
                  ) : (
                    <div className="mt-0.5 flex items-center gap-1 justify-end">
                      <button
                        type="button"
                        disabled={!canDecide}
                        onClick={() => onDecideCase(item, true)}
                        className="px-1.5 py-[1px] rounded text-[11px] border border-t-border-strong text-t-accent disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        批准
                      </button>
                      <button
                        type="button"
                        disabled={!canDecide}
                        onClick={() => onDecideCase(item, false)}
                        className="px-1.5 py-[1px] rounded text-[11px] border border-t-border text-t-muted disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        驳回
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid grid-cols-12 gap-3">
        <section className="col-span-12 xl:col-span-7 rounded-lg border border-t-border bg-t-surface p-3 flex flex-col">
          <SectionHead
            title="回款趋势"
            hint={"近 12 个月 · 计划 " + wan(recovery.plan) + " 万 / 实收 " + wan(recovery.recovered) + " 万"}
            action={<Pill text={"缺口 " + wan(recovery.gap) + " 万"} color={c.amber} />}
          />
          <div className="flex-1 min-h-[74px] flex items-end gap-[6px]">
            {trend.map((point) => (
              <div key={point.month} className="flex-1 h-full flex items-end gap-[2px] group">
                <span
                  className="flex-1 rounded-t-[1px] bg-t-border group-hover:bg-t-border-strong"
                  style={{ height: Math.max(2, Math.round((point.plan / maxTrend) * 100)) + "%" }}
                  title={point.month + " 计划 " + wan(point.plan) + " 万"}
                />
                <span
                  className="flex-1 rounded-t-[1px]"
                  style={{
                    height: Math.max(2, Math.round((point.recovered / maxTrend) * 100)) + "%",
                    background: point.recovered >= point.plan ? c.cyan : c.cyan + "99",
                  }}
                  title={point.month + " 实收 " + wan(point.recovered) + " 万"}
                />
              </div>
            ))}
          </div>
          <div className="flex gap-[6px] mt-1">
            {trend.map((point) => (
              <span key={point.month} className="flex-1 text-center text-[11px] text-t-muted tabular-nums">
                {point.month.replace("月", "")}
              </span>
            ))}
          </div>
          <div className="mt-auto pt-2 flex items-center gap-3 text-[11px] text-t-muted border-t border-t-border">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[1px] bg-t-border" /> 月度计划
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[1px]" style={{ background: c.cyan }} /> 实际回款
            </span>
            <span className="ml-auto">缺口月份已用浅色标注</span>
          </div>
        </section>

        <section className="col-span-12 xl:col-span-5 rounded-lg border border-t-border bg-t-surface p-3">
          <SectionHead
            title="风险分布"
            hint={risks.length + " 项待处置"}
            action={<Pill text={"高 " + risks.filter((r) => r.level === "高").length} color={c.red} />}
          />
          <ul className="space-y-[7px]">
            {riskCounts.map(([type, count]) => {
              const label = RISK_LABEL[type as LegalRiskType] ?? type;
              const heavy = risks.filter((r) => r.type === type && r.level === "高").length;
              return (
                <li key={type} className="flex items-center gap-2">
                  <span className="w-[52px] shrink-0 text-[11px] text-t-text-2">{label}</span>
                  <span className="flex-1 h-[6px] rounded-full bg-t-elevated overflow-hidden">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: Math.round((count / Math.max(...riskCounts.map((r) => r[1]))) * 100) + "%",
                        background: heavy > 0 ? c.red : c.amber,
                        opacity: heavy > 0 ? 0.9 : 0.7,
                      }}
                    />
                  </span>
                  <span className="w-6 text-right text-[11px] tabular-nums font-medium text-t-text">{count}</span>
                  <span className="w-9 text-right text-[11px] tabular-nums text-t-muted">
                    {heavy > 0 ? "高 " + heavy : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-t-border pt-2">
            {(["高", "中", "低"] as const).map((level) => (
              <div key={level} className="text-center">
                <div className="text-[11px] text-t-muted">{level}风险</div>
                <div className="text-[13px] font-semibold tabular-nums" style={{ color: levelColor(level, c) }}>
                  {risks.filter((r) => r.level === level).length}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function getQueueMeta(c: CockpitPalette): { key: LegalQueue; label: string; color: string }[] {
  return [
    { key: "mandatory", label: "强制起诉", color: c.red },
    { key: "recommend", label: "建议起诉", color: c.cyan },
    { key: "pending", label: "暂缓观察", color: c.amber },
    { key: "decided", label: "已决策", color: c.gray },
  ];
}

function queueOf(contract: LegalContract): LegalQueue {
  if (contract.advice === "deferred") return "pending";
  if (contract.decision) return "decided";
  if (contract.advice === "mandatory") return "mandatory";
  return "recommend";
}

function ContractsTab({
  contracts,
  c,
  canDecide,
  onOpen,
}: {
  contracts: LegalContract[];
  c: CockpitPalette;
  canDecide: boolean;
  onOpen: (contract: LegalContract) => void;
}) {
  const [queue, setQueue] = useState<LegalQueue | "all">("all");
  const queueMeta = useMemo(() => getQueueMeta(c), [c]);
  const counts = useMemo(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    queueMeta.forEach((meta) => {
      map[meta.key] = { count: 0, amount: 0 };
    });
    contracts.forEach((contract) => {
      const key = queueOf(contract);
      map[key].count += 1;
      map[key].amount += contract.principal;
    });
    return map;
  }, [contracts, queueMeta]);

  const rows = useMemo(() => {
    const order: Record<LegalQueue, number> = { mandatory: 0, recommend: 1, pending: 2, decided: 3 };
    return contracts
      .filter((contract) => queue === "all" || queueOf(contract) === queue)
      .sort((a, b) => {
        const diff = order[queueOf(a)] - order[queueOf(b)];
        return diff !== 0 ? diff : b.score - a.score;
      });
  }, [contracts, queue]);

  const totalPrincipal = rows.reduce((n, item) => n + item.principal, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setQueue("all")}
          className="h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors"
          style={{
            borderColor: queue === "all" ? c.cyan : c.border,
            color: queue === "all" ? c.cyan : c.subtle,
            background: queue === "all" ? c.softBlueBg : c.surface,
          }}
        >
          {"全部 " + contracts.length}
        </button>
        {queueMeta.map((meta) => {
          const active = queue === meta.key;
          const stat = counts[meta.key];
          return (
            <button
              key={meta.key}
              type="button"
              onClick={() => setQueue(meta.key)}
              className="h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors inline-flex items-center gap-1.5"
              style={{
                borderColor: active ? meta.color : c.border,
                color: active ? meta.color : c.subtle,
                background: active ? meta.color + "18" : c.surface,
              }}
            >
              <span className="w-[5px] h-[5px] rounded-full" style={{ background: meta.color }} />
              {meta.label}
              <span className="tabular-nums font-semibold">{stat.count}</span>
              <span className="tabular-nums text-t-muted">{wan(stat.amount)}万</span>
            </button>
          );
        })}
        <span className="ml-auto text-[11px] text-t-muted tabular-nums">
          {"当前 " + rows.length + " 份 · 标的 " + wan(totalPrincipal) + " 万"}
        </span>
        {!canDecide ? <Pill text="仅总监可决策" color={c.violet} /> : null}
      </div>

      <div className="rounded-lg border border-t-border bg-t-surface overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-shell border-b border-t-border">
              <th className="text-left font-medium px-2.5 py-[6px] w-[26%]">客户 / 合同</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">本金</th>
              <th className="text-right font-medium px-2 py-[6px] w-[8%]">逾期</th>
              <th className="text-right font-medium px-2 py-[6px] w-[8%]">时效</th>
              <th className="text-left font-medium px-2 py-[6px] w-[8%]">证据</th>
              <th className="text-left font-medium px-2 py-[6px] w-[10%]">命中规则</th>
              <th className="text-right font-medium px-2 py-[6px] w-[6%]">评分</th>
              <th className="text-left font-medium px-2 py-[6px] w-[9%]">建议</th>
              <th className="text-left font-medium px-2 py-[6px] w-[8%]">状态</th>
              <th className="text-right font-medium px-2.5 py-[6px] w-[8%]">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {rows.map((contract) => {
              const q = queueOf(contract);
              const meta = queueMeta.find((m) => m.key === q);
              const tone = meta?.color ?? c.gray;
              const urgent = contract.limitationDaysLeft <= 90;
              return (
                <tr
                  key={contract.id}
                  data-contract-id={contract.id}
                  onClick={() => onOpen(contract)}
                  className="hover:bg-t-subtle cursor-pointer transition-colors"
                >
                  <td className="px-2.5 py-[5px]">
                    <div className="flex items-center gap-1.5">
                      <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: tone }} />
                      <div className="min-w-0 leading-[15px]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium truncate text-t-text">{contract.customer}</span>
                          <span className="text-[11px] leading-[14px] text-t-muted px-[3px] rounded border border-t-border">
                            {contract.customerRating}
                          </span>
                        </div>
                        <div className="text-[11px] leading-[14px] text-t-muted truncate mt-[1px]">
                          {contract.code + " · " + contract.contractName}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums font-medium text-t-text">{wan(contract.principal)}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{contract.overdueDays} 天</td>
                  <td
                    className="px-2 py-[5px] text-right tabular-nums font-medium"
                    style={{ color: urgent ? c.red : contract.limitationDaysLeft <= 180 ? c.amber : c.subtle }}
                  >
                    {contract.limitationDaysLeft} 天
                  </td>
                  <td className="px-2 py-[5px]">
                    <EvidenceDots items={contract.evidenceItems} c={c} />
                  </td>
                  <td className="px-2 py-[5px]">
                    {contract.triggers.length > 0 ? (
                      <span className="inline-flex flex-wrap gap-[3px]">
                        {contract.triggers.map((code) => (
                          <span
                            key={code}
                            className="px-1 rounded text-[11px] leading-[15px] tabular-nums"
                            style={{ background: c.red + "1A", color: c.red }}
                          >
                            {code}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-[11px] text-t-muted">—</span>
                    )}
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums">
                    <span className="font-semibold" style={{ color: contract.score >= 70 ? c.cyan : c.subtle }}>
                      {contract.score}
                    </span>
                  </td>
                  <td className="px-2 py-[5px]">
                    <Pill
                      text={contract.advice === "mandatory" ? "强制" : contract.advice === "deferred" ? "暂缓" : contract.advice === "sued" ? "已诉" : "建议"}
                      color={contract.advice === "mandatory" ? c.red : contract.advice === "deferred" ? c.amber : contract.advice === "sued" ? c.green : c.cyan}
                    />
                  </td>
                  <td className="px-2 py-[5px]">
                    {contract.decision ? (
                      <div className="min-w-0 leading-[15px]">
                        <div className="text-[11px] text-t-text-2 truncate">
                          {ACTION_LABEL[contract.decision.action]}
                        </div>
                        <div className="text-[11px] leading-[14px] text-t-muted truncate">{contract.decision.at}</div>
                      </div>
                    ) : (
                      <span className="text-[11px]" style={{ color: tone }}>
                        {q === "mandatory" ? "待批准起诉" : q === "pending" ? "复核中" : "待评估"}
                      </span>
                    )}
                  </td>
                  <td className="px-2.5 py-[5px] text-right">
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-t-accent">
                      {contract.decision ? "查看" : canDecide ? "决策" : "查看"}
                      <ChevronRight className="w-3 h-3" />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-t-muted">该队列暂无合同</div>
        ) : null}
      </div>
    </div>
  );
}

function DecisionDrawer({
  contract,
  c,
  canDecide,
  busy,
  onClose,
  onDecide,
}: {
  contract: LegalContract;
  c: CockpitPalette;
  canDecide: boolean;
  busy: boolean;
  onClose: () => void;
  onDecide: (action: LegalDecisionAction, note: string) => Promise<string | null>;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mandatory = contract.advice === "mandatory" && !contract.decision;
  const closed = Boolean(contract.decision) && contract.decision?.action !== "defer";

  const submit = async (action: LegalDecisionAction) => {
    setError(null);
    if (action !== "sue" && note.trim().length < 4) {
      setError(action === "settle" ? "不诉需写明特批理由与替代方案" : "暂缓需写明原因与复核安排");
      return;
    }
    const message = await onDecide(action, note.trim());
    if (message) setError(message);
  };

  const field = (label: string, value: ReactNode, tone?: string) => (
    <div className="min-w-0">
      <dt className="text-[11px] text-t-muted leading-none">{label}</dt>
      <dd
        className={`mt-1 text-xs tabular-nums leading-none truncate ${
          tone ? "" : "text-t-text"
        }`}
        style={tone ? { color: tone } : undefined}
      >
        {value}
      </dd>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/25 dark:bg-black/50" onClick={onClose} />
      <aside
        role="dialog"
        aria-label="合同准入决策"
        className="relative w-[440px] max-w-full h-full bg-t-surface border-l border-t-border shadow-xl flex flex-col animate-panel-enter"
      >
        <header className="px-3.5 py-2.5 border-b border-t-border flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5" style={{ color: c.cyan }} />
              <span className="text-[13px] font-semibold truncate text-t-text">{contract.customer}</span>
              <Pill
                text={mandatory ? "强制起诉" : closed ? "已决策" : "建议起诉"}
                color={mandatory ? c.red : closed ? c.gray : c.cyan}
              />
            </div>
            <div className="mt-0.5 text-[11px] text-t-muted truncate">
              {contract.code + " · " + contract.contractName + " · " + contract.jurisdiction}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭决策抽屉"
            className="p-1 rounded hover:bg-t-elevated cursor-pointer"
          >
            <X className="w-3.5 h-3.5 text-t-muted" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5">
          <section>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-2.5">
              {field("本金", wan(contract.principal) + " 万")}
              {field("逾期", contract.overdueDays + " 天", contract.overdueDays >= 730 ? c.red : undefined)}
              {field("时效剩余", contract.limitationDaysLeft + " 天", contract.limitationDaysLeft <= 90 ? c.red : contract.limitationDaysLeft <= 180 ? c.amber : undefined)}
              {field("担保", contract.guarantee ?? "无")}
              {field("客户评级", contract.customerRating + " 级")}
              {field("证据完整度", contract.evidenceScore + " / 100")}
              {field("预计回收率", contract.recoveryRate + "%")}
              {field("诉讼成本", wan(contract.costEstimate) + " 万")}
              {field("净回收估算", wan(Math.round((contract.principal * contract.recoveryRate) / 100 - contract.costEstimate)) + " 万", c.green)}
            </dl>
          </section>

          <section className="rounded-md border border-t-border p-2">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-medium text-t-text-2">证据清单</span>
              <EvidenceDots items={contract.evidenceItems} c={c} />
            </div>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
              {contract.evidenceItems.map((item) => (
                <li key={item.name} className="flex items-center gap-1 text-[11px]">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: item.present ? c.green : c.track }}
                  />
                  <span className={item.present ? "text-t-text-2" : "text-t-muted"}>{item.name}</span>
                </li>
              ))}
            </ul>
            {contract.evidenceGaps.length > 0 ? (
              <p className="mt-1.5 text-[11px] leading-[16px]" style={{ color: c.red }}>
                {"缺：" + contract.evidenceGaps.join("、") + "，将直接影响举证与保全"}
              </p>
            ) : null}
          </section>

          <section>
            <div className="text-[11px] font-medium text-t-text-2 mb-1.5">催收轨迹</div>
            <ol className="space-y-1.5">
              {contract.collectionTrail.map((step) => (
                <li key={step.at + step.channel} className="flex items-start gap-2">
                  <span
                    className="mt-[5px] w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: step.broken ? c.red : c.cyan }}
                  />
                  <span className="w-[66px] shrink-0 text-[11px] text-t-muted tabular-nums">{step.at}</span>
                  <span className="w-[54px] shrink-0 text-[11px] text-t-text-2">{step.channel}</span>
                  <span className="flex-1 text-[11px] leading-[16px]" style={{ color: step.broken ? c.red : c.gray }}>
                    {step.result}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-md px-2.5 py-2" style={{ background: mandatory ? c.red + "14" : c.softBlueBg }}>
            <div className="text-[11px] font-medium" style={{ color: mandatory ? c.red : c.cyan }}>
              {mandatory
                ? "命中强制起诉规则 " + contract.triggers.join(" / ")
                : "评分 " + contract.score + " 分（建议线 70）"}
            </div>
            <p className="mt-1 text-[11px] leading-[16px] text-t-text-2">{contract.reason}</p>
          </section>

          {contract.decision ? (
            <section className="rounded-md border border-t-border px-2.5 py-2 bg-t-shell">
              <div className="text-[11px] text-t-muted">决策记录</div>
              <div className="mt-1 text-xs text-t-text">
                {ACTION_LABEL[contract.decision.action] + " · " + contract.decision.by + " · " + contract.decision.at}
              </div>
              {contract.decision.note ? (
                <p className="mt-1 text-[11px] leading-[16px] text-t-text-3">{contract.decision.note}</p>
              ) : null}
              {contract.caseWorkflowId ? (
                <div className="mt-1 text-[11px] text-t-accent">{"已生成案件 " + contract.caseWorkflowId}</div>
              ) : null}
            </section>
          ) : null}
        </div>

        <footer className="border-t border-t-border px-3.5 py-2.5 space-y-2">
          {error ? <div className="text-[11px]" style={{ color: c.red }}>{error}</div> : null}
          {!closed ? (
            <>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder={mandatory ? "特批不诉需说明理由与替代方案" : "决策意见：暂缓须写原因与复核日期"}
                className="w-full px-2.5 py-1.5 text-xs leading-[18px] rounded-md border border-t-border-strong bg-t-subtle text-t-text placeholder:text-t-muted/80 outline-none focus:border-t-accent resize-none"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canDecide || busy}
                  onClick={() => submit("sue")}
                  className="flex-1 h-7 rounded-md text-[11px] font-medium text-white bg-t-cta hover:bg-t-cta-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center gap-1"
                >
                  <Gavel className="w-3 h-3" />
                  批准起诉
                </button>
                {!mandatory ? (
                  <button
                    type="button"
                    disabled={!canDecide || busy}
                    onClick={() => submit("defer")}
                    className="h-7 px-2.5 rounded-md text-[11px] border border-t-border text-t-text-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-t-elevated"
                  >
                    暂缓
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={!canDecide || busy}
                  onClick={() => submit("settle")}
                  className="h-7 px-2.5 rounded-md text-[11px] border border-t-border text-t-text-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-t-elevated"
                  >
                  {mandatory ? "特批不诉" : "转调解"}
                </button>
              </div>
              {!canDecide ? (
                <div className="text-[11px] text-t-muted">当前身份不可决策，切换到法务总监后可提交</div>
              ) : null}
            </>
          ) : (
            <div className="text-[11px] text-t-muted">该合同已完成决策，动作已入库留痕</div>
          )}
        </footer>
      </aside>
    </div>
  );
}

function CasesTab({
  cases,
  c,
  stage,
  onStageChange,
  onOpenCase,
}: {
  cases: LegalCaseRow[];
  c: CockpitPalette;
  stage: LitigationStage | "all";
  onStageChange: (stage: LitigationStage | "all") => void;
  onOpenCase: (workflowId: string) => void;
}) {
  const [hideArchived, setHideArchived] = useState(true);

  const rows = useMemo(() => {
    return cases
      .filter((item) => (stage === "all" ? true : item.stage === stage))
      .filter((item) => (hideArchived ? !item.archived : true));
  }, [cases, stage, hideArchived]);

  const totalClaim = rows.reduce((n, item) => n + item.claimAmount, 0);
  const totalRecovered = rows.reduce((n, item) => n + item.recoveredAmount, 0);
  const archivedCount = cases.filter((item) => item.archived).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onStageChange("all")}
          className="h-6 px-2 rounded text-[11px] border cursor-pointer"
          style={{
            borderColor: stage === "all" ? c.cyan : c.border,
            color: stage === "all" ? c.cyan : c.subtle,
            background: stage === "all" ? c.softBlueBg : c.surface,
          }}
        >
          {"全部 " + cases.length}
        </button>
        {STAGE_SEQUENCE.map((item) => {
          const count = cases.filter((row) => row.stage === item).length;
          const active = stage === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => onStageChange(item)}
              className="h-6 px-2 rounded text-[11px] border cursor-pointer inline-flex items-center gap-1"
              style={{
                borderColor: active ? c.cyan : c.border,
                color: active ? c.cyan : c.subtle,
                background: active ? c.softBlueBg : c.surface,
                opacity: count === 0 ? 0.5 : 1,
              }}
            >
              {STAGE_LABELS[item]}
              <span className="tabular-nums font-semibold">{count}</span>
            </button>
          );
        })}
        <label className="ml-auto inline-flex items-center gap-1 text-[11px] text-t-text-3 cursor-pointer">
          <input
            type="checkbox"
            checked={hideArchived}
            onChange={(event) => setHideArchived(event.target.checked)}
            className="w-3 h-3 accent-t-accent cursor-pointer"
          />
          {"隐藏已归档（" + archivedCount + "）"}
        </label>
        <span className="text-[11px] text-t-muted tabular-nums">
          {"标的 " + wan(totalClaim) + " 万 · 已回 " + wan(totalRecovered) + " 万"}
        </span>
      </div>

      <div className="rounded-lg border border-t-border bg-t-surface overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-shell border-b border-t-border">
              <th className="text-left font-medium px-2.5 py-[6px] w-[24%]">案号 / 债务人</th>
              <th className="text-left font-medium px-2 py-[6px] w-[8%]">阶段</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">标的</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">已回款</th>
              <th className="text-left font-medium px-2 py-[6px] w-[10%]">回款进度</th>
              <th className="text-right font-medium px-2 py-[6px] w-[8%]">停留</th>
              <th className="text-left font-medium px-2 py-[6px] w-[13%]">下一步</th>
              <th className="text-left font-medium px-2 py-[6px] w-[9%]">律所 / 主办</th>
              <th className="text-right font-medium px-2.5 py-[6px] w-[10%]">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {rows.map((item) => {
              const rate = item.claimAmount > 0 ? Math.round((item.recoveredAmount / item.claimAmount) * 100) : 0;
              const slow = item.dwellDays > item.expectedDays;
              return (
                <tr
                  key={item.id}
                  onClick={() => (item.workflowId ? onOpenCase(item.workflowId) : undefined)}
                  className={item.workflowId ? "hover:bg-t-subtle cursor-pointer transition-colors" : "opacity-70"}
                >
                  <td className="px-2.5 py-[5px]">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-[2px] h-[22px] rounded-full shrink-0"
                        style={{ background: levelColor(item.riskLevel, c) }}
                      />
                      <div className="min-w-0 leading-[15px]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium truncate text-t-text">{item.debtor}</span>
                          {item.archived ? (
                            <span className="text-[11px] leading-[14px] text-t-muted border border-t-border rounded px-[3px]">归档</span>
                          ) : null}
                          {item.relatedCount > 1 ? (
                            <span className="text-[11px] leading-[14px] text-[#7C3AED] dark:text-[#A78BFA] border border-[#DDD6FE] dark:border-[#A78BFA]/30 bg-[#F5F3FF] dark:bg-[#7C3AED]/15 rounded px-[3px]">
                              {"关联 " + item.relatedCount}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] leading-[14px] text-t-muted truncate mt-[1px]">
                          {item.code + " · " + item.court}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[5px]">
                    <span className="text-[11px] text-t-text-2">{STAGE_LABELS[item.stage]}</span>
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums font-medium text-t-text">{wan(item.claimAmount)}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums" style={{ color: item.recoveredAmount > 0 ? c.green : c.muted }}>
                    {item.recoveredAmount > 0 ? wan(item.recoveredAmount) : "—"}
                  </td>
                  <td className="px-2 py-[5px]">
                    <div className="flex items-center gap-1.5">
                      <Meter value={rate} color={rate >= 80 ? c.green : rate >= 40 ? c.cyan : c.amber} />
                      <span className="text-[11px] tabular-nums text-t-text-3 w-8 text-right">{rate}%</span>
                    </div>
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums" style={{ color: slow ? c.red : c.subtle }}>
                    {item.dwellDays + " / " + item.expectedDays}
                  </td>
                  <td className="px-2 py-[5px] min-w-0 leading-[15px]">
                    <div className="text-[11px] text-t-text truncate">{item.currentStep}</div>
                    <div className="text-[11px] leading-[14px] text-t-muted truncate">
                      {item.nextMilestone ? item.nextMilestone.label + " · " + item.nextMilestone.date : item.enforcement ?? ""}
                    </div>
                  </td>
                  <td className="px-2 py-[5px] min-w-0 leading-[15px]">
                    <div className="text-[11px] text-t-text-2 truncate">{item.lawFirm}</div>
                    <div className="text-[11px] leading-[14px] text-t-muted truncate">{item.owner}</div>
                  </td>
                  <td className="px-2.5 py-[5px] text-right">
                    {item.workflowId ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-t-accent">
                        工作台
                        <ArrowRight className="w-3 h-3" />
                      </span>
                    ) : (
                      <span className="text-[11px] text-t-muted">仅画像</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-t-muted">该阶段暂无案件</div>
        ) : null}
      </div>
    </div>
  );
}

function CollectionsTab({
  collections,
  c,
  onOpenCase,
}: {
  collections: LegalCollectionRow[];
  c: CockpitPalette;
  onOpenCase: (workflowId: string) => void;
}) {
  const judged = collections.reduce((n, row) => n + row.judgmentAmount, 0);
  const recovered = collections.reduce((n, row) => n + row.recoveredAmount, 0);
  const plan = collections.reduce((n, row) => n + row.nextPlanAmount, 0);
  const rate = judged > 0 ? Math.round((recovered / judged) * 100) : 0;
  const stall = collections.filter(
    (row) => row.nextPlanAt === null && row.recoveredAmount < row.judgmentAmount
  ).length;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-t-border bg-t-surface px-3 py-2">
          <div className="text-[11px] text-t-muted">已判决金额</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none text-t-text">{wan(judged)}</div>
          <div className="mt-1 text-[11px] text-t-muted">{collections.length + " 件已进入执行口径"}</div>
        </div>
        <div className="rounded-lg border border-t-border bg-t-surface px-3 py-2">
          <div className="text-[11px] text-t-muted">已回款</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none" style={{ color: c.green }}>
            {wan(recovered)}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <Meter value={rate} color={c.green} />
            <span className="text-[11px] tabular-nums text-t-muted">{rate + "%"}</span>
          </div>
        </div>
        <div className="rounded-lg border border-t-border bg-t-surface px-3 py-2">
          <div className="text-[11px] text-t-muted">下批计划回款</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none text-t-text">{wan(plan)}</div>
          <div className="mt-1 text-[11px] text-t-muted">{"未回 " + wan(judged - recovered) + " 万"}</div>
        </div>
        <div className="rounded-lg border border-t-border bg-t-surface px-3 py-2">
          <div className="text-[11px] text-t-muted">执行停滞</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none" style={{ color: stall > 0 ? c.red : c.ink }}>
            {stall}
          </div>
          <div className="mt-1 text-[11px] text-t-muted">无在途回款计划的案件</div>
        </div>
      </div>

      <div className="rounded-lg border border-t-border bg-t-surface overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-input border-b border-t-border">
              <th className="text-left font-medium px-2.5 py-[6px] w-[24%]">债务人 / 案号</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">判决金额</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">已回款</th>
              <th className="text-left font-medium px-2 py-[6px] w-[12%]">进度</th>
              <th className="text-left font-medium px-2 py-[6px] w-[10%]">上次回款</th>
              <th className="text-left font-medium px-2 py-[6px] w-[11%]">下次计划</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">计划金额</th>
              <th className="text-left font-medium px-2 py-[6px] w-[14%]">执行措施</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {collections.map((row) => {
              const progress = row.judgmentAmount > 0 ? Math.round((row.recoveredAmount / row.judgmentAmount) * 100) : 0;
              const paid = row.recoveredAmount >= row.judgmentAmount;
              return (
                <tr
                  key={row.code}
                  onClick={() => (row.workflowId ? onOpenCase(row.workflowId) : undefined)}
                  className={row.workflowId ? "hover:bg-t-subtle cursor-pointer transition-colors" : ""}
                >
                  <td className="px-2.5 py-[5px] min-w-0 leading-[15px]">
                    <div className="font-medium truncate text-t-text">{row.debtor}</div>
                    <div className="text-[11px] leading-[14px] text-t-muted truncate">{row.code + " · " + STAGE_LABELS[row.stage]}</div>
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums font-medium text-t-text">{wan(row.judgmentAmount)}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums" style={{ color: c.green }}>
                    {wan(row.recoveredAmount)}
                  </td>
                  <td className="px-2 py-[5px]">
                    <div className="flex items-center gap-1.5">
                      <Meter value={progress} color={progress >= 80 ? c.green : progress >= 40 ? c.cyan : c.amber} />
                      <span className="text-[11px] tabular-nums text-t-muted w-8 text-right">{progress}%</span>
                    </div>
                  </td>
                  <td className="px-2 py-[5px] text-[11px] text-t-text-2 tabular-nums">
                    {row.lastPaymentAt ?? "—"}
                  </td>
                  <td
                    className="px-2 py-[5px] text-[11px] tabular-nums"
                    style={{ color: row.nextPlanAt ? c.subtle : paid ? c.muted : c.red }}
                  >
                    {row.nextPlanAt ?? (paid ? "—" : "无计划")}
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text">{row.nextPlanAmount > 0 ? wan(row.nextPlanAmount) : "—"}</td>
                  <td className="px-2 py-[5px] text-[11px] text-t-text-2 truncate">{row.measure}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {collections.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-t-muted">暂无判决回款数据</div>
        ) : null}
      </div>
    </div>
  );
}

function RisksTab({
  risks,
  c,
  onOpenCase,
}: {
  risks: LegalRiskItem[];
  c: CockpitPalette;
  onOpenCase: (workflowId: string) => void;
}) {
  const [type, setType] = useState<LegalRiskType | "all">("all");
  const rows = useMemo(() => (type === "all" ? risks : risks.filter((r) => r.type === type)), [risks, type]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setType("all")}
          className="h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors"
          style={{
            borderColor: type === "all" ? c.cyan : c.border,
            color: type === "all" ? c.cyan : c.subtle,
            background: type === "all" ? c.softBlueBg : c.surface,
          }}
        >
          {"全部 " + risks.length}
        </button>
        {(Object.keys(RISK_LABEL) as LegalRiskType[]).map((key) => {
          const count = risks.filter((r) => r.type === key).length;
          const active = type === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setType(key)}
              className="h-6 px-2 rounded text-[11px] border cursor-pointer inline-flex items-center gap-1 transition-colors"
              style={{
                borderColor: active ? c.cyan : c.border,
                color: active ? c.cyan : c.subtle,
                background: active ? c.softBlueBg : c.surface,
                opacity: count === 0 ? 0.5 : 1,
              }}
            >
              {RISK_LABEL[key]}
              <span className="tabular-nums font-semibold">{count}</span>
            </button>
          );
        })}
        <span className="ml-auto inline-flex items-center gap-2 text-[11px] text-t-muted">
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.red }} /> 高
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.amber }} /> 中
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.muted }} /> 低
          </span>
        </span>
      </div>

      <div className="rounded-lg border border-t-border bg-t-surface overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-input border-b border-t-border">
              <th className="text-left font-medium px-2.5 py-[6px] w-[7%]">等级</th>
              <th className="text-left font-medium px-2 py-[6px] w-[9%]">类型</th>
              <th className="text-left font-medium px-2 py-[6px] w-[22%]">事项</th>
              <th className="text-left font-medium px-2 py-[6px] w-[27%]">说明</th>
              <th className="text-left font-medium px-2 py-[6px] w-[8%]">责任人</th>
              <th className="text-right font-medium px-2 py-[6px] w-[7%]">已持续</th>
              <th className="text-left font-medium px-2 py-[6px] w-[13%]">建议动作</th>
              <th className="text-right font-medium px-2.5 py-[6px] w-[7%]">案件</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {rows.map((risk) => (
              <tr key={risk.id} className="hover:bg-t-subtle transition-colors">
                <td className="px-2.5 py-[5px]">
                  <span
                    className="inline-flex items-center px-1.5 rounded text-[11px] leading-[15px] font-medium"
                    style={{ background: levelColor(risk.level, c) + "1A", color: levelColor(risk.level, c) }}
                  >
                    {risk.level}
                  </span>
                </td>
                <td className="px-2 py-[5px] text-[11px] text-t-text-2">{RISK_LABEL[risk.type]}</td>
                <td className="px-2 py-[5px] font-medium truncate text-t-text">{risk.subject}</td>
                <td className="px-2 py-[5px] text-[11px] leading-[15px] text-t-text-3">{risk.detail}</td>
                <td className="px-2 py-[5px] text-[11px] text-t-text-2 truncate">{risk.owner}</td>
                <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{risk.days} 天</td>
                <td className="px-2 py-[5px] text-[11px] text-t-text-2">{risk.action}</td>
                <td className="px-2.5 py-[5px] text-right">
                  {risk.workflowId ? (
                    <button
                      type="button"
                      onClick={() => onOpenCase(risk.workflowId as string)}
                      className="text-[11px] text-t-accent hover:underline cursor-pointer"
                    >
                      进入
                    </button>
                  ) : (
                    <span className="text-[11px] text-t-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-t-muted">该类型暂无风险</div>
        ) : null}
      </div>
    </div>
  );
}

function FirmsTab({ firms, canDecide, c }: { firms: LegalFirmPayload; canDecide: boolean; c: CockpitPalette }) {
  const { totals } = firms;
  const over = firms.fees.filter((row) => row.status === "超支").length;
  const colors = [c.cyan, c.blue, c.violet, c.amber, c.green, c.gray];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-x divide-t-border border border-t-border rounded-lg bg-t-surface overflow-hidden">
        <KpiCell
          label="在办委托"
          value={String(totals.openCount)}
          unit="件"
          hint={firms.firms.length + " 家律所 · 标的 " + wan(totals.amount) + " 万"}
        />
        <KpiCell
          label="已发生律师费"
          value={wan(totals.feeSpent)}
          unit="万"
          hint={"预算 " + wan(totals.feeBudget) + " 万 · 占用 " + ratio(totals.feeSpent, totals.feeBudget) + "%"}
          tone={c.violet}
        />
        <KpiCell label="综合费率" value={String(totals.feeRate)} unit="%" hint="律所费占标的比重" />
        <KpiCell
          label="代理 SLA 达成"
          value={String(totals.onTimeRate)}
          unit="%"
          hint="按在办件数加权"
          tone={totals.onTimeRate >= 80 ? c.green : c.amber}
        />
        <KpiCell
          label="超预算案件"
          value={String(over)}
          unit="件"
          hint={"最大单家集中度 " + totals.topShare + "%"}
          tone={over > 0 ? c.red : undefined}
        />
      </div>

      <section className="rounded-lg border border-t-border bg-t-surface p-3">
        <SectionHead
          title="律所组合"
          hint={"在办标的占比 · " + firms.firms.length + " 家"}
          action={<span className="text-[11px] text-t-muted">{"最大 " + (firms.firms[0]?.name ?? "—") + " " + totals.topShare + "%"}</span>}
        />
        <div className="mb-2">
          <StackBar
            segments={firms.firms.map((firm, index) => ({
              label: firm.name,
              value: firm.amount,
              color: colors[index % colors.length],
            }))}
          />
        </div>
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-input border-y border-t-border">
              <th className="text-left font-medium px-2 py-[6px] w-[24%]">律所 / 主办</th>
              <th className="text-right font-medium px-2 py-[6px] w-[7%]">在办</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">标的</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">已回款</th>
              <th className="text-right font-medium px-2 py-[6px] w-[8%]">费率</th>
              <th className="text-left font-medium px-2 py-[6px] w-[12%]">SLA 达成</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">平均停留</th>
              <th className="text-left font-medium px-2 py-[6px] w-[11%]">预算占用</th>
              <th className="text-left font-medium px-2 py-[6px] w-[9%]">状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {firms.firms.map((firm, index) => {
              const usedPct = Math.round((firm.feeSpent / (firm.feeBudget || 1)) * 1000) / 10;
              return (
                <tr key={firm.name} className="hover:bg-t-subtle transition-colors">
                  <td className="px-2 py-[5px]">
                    <div className="flex items-center gap-1.5">
                      <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: colors[index % colors.length] }} />
                      <div className="min-w-0 leading-[15px]">
                        <div className="font-medium truncate text-t-text">{firm.name}</div>
                        <div className="text-[11px] leading-[14px] text-t-muted truncate">{firm.partner + " · " + firm.feeModel}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{firm.openCount}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums font-medium text-t-text">{wan(firm.amount)}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums" style={{ color: firm.recovered > 0 ? c.green : c.muted }}>
                    {firm.recovered > 0 ? wan(firm.recovered) : "—"}
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{firm.feeRate}%</td>
                  <td className="px-2 py-[5px]">
                    <Meter value={firm.onTimeRate} color={firm.onTimeRate >= 80 ? c.green : c.amber} />
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{firm.avgDays} 天</td>
                  <td className="px-2 py-[5px]">
                    <Meter
                      value={Math.min(100, usedPct)}
                      label={usedPct + "%"}
                      color={usedPct > 100 ? c.red : usedPct > 85 ? c.amber : c.cyan}
                    />
                  </td>
                  <td className="px-2 py-[5px]">
                    <Pill
                      text={firm.rating === "C" ? "关注" : firm.onTimeRate < 80 ? "待观察" : "稳定"}
                      color={firm.rating === "C" ? c.red : firm.onTimeRate < 80 ? c.amber : c.green}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {totals.topShare >= 50 ? (
          <div
            className="mt-2 rounded-md border border-t-warn-border bg-[#FFFBEB] dark:bg-[#FBBF24]/10 px-2.5 py-1.5 text-[11px]"
            style={{ color: c.amber }}
          >
            {"单家占比 " + totals.topShare + "%，超过 50% 集中度红线；新案优先给 " + (firms.firms[1]?.name ?? "第二家律所") + "，并做一次费率比价。"}
          </div>
        ) : null}
      </section>

      <section className="rounded-lg border border-t-border bg-t-surface p-3">
        <SectionHead
          title="费用明细"
          hint={"按已发生费用排序 · " + firms.fees.length + " 件"}
          action={!canDecide ? <Pill text="费用追加需总监审批" color={c.violet} /> : null}
        />
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-input border-b border-t-border">
              <th className="text-left font-medium px-2.5 py-[6px] w-[26%]">案件 / 律所</th>
              <th className="text-left font-medium px-2 py-[6px] w-[13%]">计费方式</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">标的</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">已发生</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">预算</th>
              <th className="text-left font-medium px-2 py-[6px] w-[12%]">预算占用</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">占标的</th>
              <th className="text-left font-medium px-2 py-[6px] w-[10%]">状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {firms.fees.map((row) => {
              const usedPct = Math.round((row.spent / (row.budget || 1)) * 1000) / 10;
              const color = row.status === "超支" ? c.red : row.status === "临界" ? c.amber : c.green;
              return (
                <tr key={row.code} className="hover:bg-t-subtle transition-colors">
                  <td className="px-2.5 py-[5px]">
                    <div className="flex items-center gap-1.5">
                      <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: color }} />
                      <div className="min-w-0 leading-[15px]">
                        <div className="font-medium truncate text-t-text">{row.debtor}</div>
                        <div className="text-[11px] leading-[14px] text-t-muted truncate">{row.code + " · " + row.firm}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[5px] text-[11px] text-t-text-2 truncate">{row.feeModel}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{wan(row.claim)}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums font-medium" style={{ color: row.status === "超支" ? c.red : c.ink }}>
                    {wan(row.spent)}
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{wan(row.budget)}</td>
                  <td className="px-2 py-[5px]">
                    <Meter value={Math.min(100, usedPct)} label={usedPct + "%"} color={color} />
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{ratio(row.spent, row.claim)}%</td>
                  <td className="px-2 py-[5px]">
                    <Pill text={row.status} color={color} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function RetroTab({ retro, ledger, c }: { retro: LegalRetroPayload; ledger: LegalLedgerRow[]; c: CockpitPalette }) {
  const maxOutcome = Math.max(1, ...retro.outcomes.map((item) => item.count));
  const maxFail = Math.max(1, ...retro.failReasons.map((item) => item.count));
  const clauseHits = retro.clauseFixes.reduce((sum, item) => sum + item.hitCount, 0);
  const clauseImpact = retro.clauseFixes.reduce((sum, item) => sum + item.impactAmount, 0);
  const pendingFix = retro.clauseFixes.filter((item) => item.status !== "已修订").length;
  const outcomeColor = (label: string) => (label === "败诉" ? c.red : label === "调解结案" ? c.amber : c.green);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-x divide-t-border border border-t-border rounded-lg bg-t-surface overflow-hidden">
        <KpiCell
          label="近两年结案"
          value={String(retro.closedCount)}
          unit="件"
          hint={"标的 " + wan(retro.claimTotal) + " 万 · 回收 " + wan(retro.recoveredTotal) + " 万"}
        />
        <KpiCell
          label="胜诉 + 部分胜诉"
          value={String(retro.winCount)}
          unit="件"
          hint={"胜诉率 " + retro.winRate + "%"}
          tone={c.green}
        />
        <KpiCell
          label="平均回收率"
          value={String(retro.avgRecoveryRate)}
          unit="%"
          hint={"未回收 " + wan(retro.claimTotal - retro.recoveredTotal) + " 万"}
        />
        <KpiCell label="平均耗时" value={String(retro.avgDurationDays)} unit="天" hint="立案到结案" />
        <KpiCell
          label="条款缺陷"
          value={String(retro.clauseFixes.length)}
          unit="类"
          hint={"命中 " + clauseHits + " 次 · " + pendingFix + " 类待处理"}
          tone={c.amber}
        />
      </div>

      <div className="grid grid-cols-12 gap-3">
        <section className="col-span-12 xl:col-span-4 rounded-lg border border-t-border bg-t-surface p-3 flex flex-col">
          <SectionHead title="结案结果" hint={"近两年 " + retro.closedCount + " 件"} />
          <div className="space-y-1.5">
            {retro.outcomes.map((item) => (
              <div key={item.label} className="flex items-center gap-2">
                <span className="w-[62px] shrink-0 text-[11px] text-t-text-2">{item.label}</span>
                <span className="flex-1 h-[10px] rounded-[2px] bg-t-elevated">
                  <span
                    className="block h-[10px] rounded-[2px]"
                    style={{ width: Math.max(2, Math.round((item.count / maxOutcome) * 100)) + "%", background: outcomeColor(item.label) }}
                  />
                </span>
                <span className="w-5 text-right text-[11px] tabular-nums text-t-text-2">{item.count}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 border-t border-t-border pt-2">
            <SectionHead title="失分原因" hint="按命中件数" />
            <div className="space-y-[3px]">
              {retro.failReasons.map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <span className="flex-1 truncate text-[11px] text-t-text-2">{item.label}</span>
                  <span className="w-9 text-right text-[11px] tabular-nums text-t-muted">{item.count} 件</span>
                  <span className="w-[52px] h-[4px] rounded-full bg-t-elevated">
                    <span
                      className="block h-[4px] rounded-full"
                      style={{ width: Math.max(4, Math.round((item.count / maxFail) * 100)) + "%", background: c.amber }}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-auto pt-2 text-[11px] text-t-muted">
            {"失败件 " + (retro.closedCount - retro.winCount) + " 件，其中调解 " + (retro.outcomes.find((item) => item.label === "调解结案")?.count ?? 0) + " 件、败诉 " + (retro.outcomes.find((item) => item.label === "败诉")?.count ?? 0) + " 件。"}
          </div>
        </section>

        <section className="col-span-12 xl:col-span-8 rounded-lg border border-t-border bg-t-surface p-3">
          <SectionHead
            title="条款反哺"
            hint={"缺陷命中 → 模板修订 · 影响 " + wan(clauseImpact) + " 万"}
            action={<Pill text={pendingFix + " 类待修订"} color={pendingFix > 0 ? c.amber : c.green} />}
          />
          <table className="w-full text-[11px] table-fixed">
            <thead>
              <tr className="text-[11px] text-t-muted bg-t-input border-y border-t-border">
                <th className="text-left font-medium px-2 py-[6px] w-[30%]">条款</th>
                <th className="text-right font-medium px-2 py-[6px] w-[8%]">命中</th>
                <th className="text-right font-medium px-2 py-[6px] w-[10%]">影响</th>
                <th className="text-left font-medium px-2 py-[6px] w-[40%]">建议改法</th>
                <th className="text-left font-medium px-2 py-[6px] w-[12%]">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {retro.clauseFixes.map((item) => {
                const color = item.status === "已修订" ? c.green : item.status === "修订中" ? c.cyan : c.amber;
                return (
                  <tr key={item.clause} className="hover:bg-t-subtle transition-colors">
                    <td className="px-2 py-[5px]">
                      <div className="flex items-center gap-1.5">
                        <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: color }} />
                        <span className="truncate font-medium text-t-text">{item.clause}</span>
                      </div>
                    </td>
                    <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{item.hitCount}</td>
                    <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{wan(item.impactAmount)} 万</td>
                    <td className="px-2 py-[5px] text-[11px] text-t-text-2">{item.suggestion}</td>
                    <td className="px-2 py-[5px]">
                      <Pill text={item.status} color={color} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-t-muted">
            {"口径：只统计已结案且标注了缺陷的案件；影响金额按同类条款在争议案件中损失的标的合计估算。"}
          </p>
        </section>
      </div>

      <section className="rounded-lg border border-t-border bg-t-surface p-3">
        <SectionHead title="结案明细" hint={"最近结案在前 · " + retro.cases.length + " 件"} />
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-input border-b border-t-border">
              <th className="text-left font-medium px-2.5 py-[6px] w-[26%]">案号 / 债务人</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">标的</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">回收</th>
              <th className="text-left font-medium px-2 py-[6px] w-[12%]">回收率</th>
              <th className="text-right font-medium px-2 py-[6px] w-[9%]">耗时</th>
              <th className="text-left font-medium px-2 py-[6px] w-[11%]">结果</th>
              <th className="text-left font-medium px-2 py-[6px] w-[22%]">失分 / 条款问题</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {retro.cases.map((row) => {
              const rate = ratio(row.recovered, row.claim);
              return (
                <tr key={row.code} className="hover:bg-t-subtle transition-colors">
                  <td className="px-2.5 py-[5px] leading-[15px]">
                    <div className="font-medium truncate text-t-text">{row.debtor}</div>
                    <div className="text-[11px] leading-[14px] text-t-muted truncate">{row.code + " · " + row.closedAt + " 结案"}</div>
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{wan(row.claim)}</td>
                  <td className="px-2 py-[5px] text-right tabular-nums" style={{ color: rate >= 80 ? c.green : rate > 0 ? c.amber : c.red }}>
                    {row.recovered > 0 ? wan(row.recovered) : "0"}
                  </td>
                  <td className="px-2 py-[5px]">
                    <Meter value={rate} color={rate >= 80 ? c.green : rate > 0 ? c.amber : c.red} />
                  </td>
                  <td className="px-2 py-[5px] text-right tabular-nums text-t-text-2">{row.durationDays} 天</td>
                  <td className="px-2 py-[5px]">
                    <Pill text={row.outcome} color={outcomeColor(row.outcome)} />
                  </td>
                  <td className="px-2 py-[5px] text-[11px] text-t-text-2 truncate">
                    {row.failReason ?? (row.clauseIssues.length > 0 ? row.clauseIssues.join("、") : "—")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border border-t-border bg-t-surface p-3">
        <SectionHead
          title="决策台账"
          hint={"已留痕 " + ledger.length + " 条 · 起诉 / 暂缓 / 核销 / 审批"}
          action={<span className="text-[11px] text-t-muted">「导出台账」可下载 CSV 交审计</span>}
        />
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[11px] text-t-muted bg-t-input border-b border-t-border">
              <th className="text-left font-medium px-2 py-[6px] w-[11%]">日期</th>
              <th className="text-left font-medium px-2 py-[6px] w-[11%]">类别</th>
              <th className="text-left font-medium px-2 py-[6px] w-[26%]">对象</th>
              <th className="text-left font-medium px-2 py-[6px] w-[11%]">动作</th>
              <th className="text-right font-medium px-2 py-[6px] w-[10%]">金额</th>
              <th className="text-left font-medium px-2 py-[6px] w-[8%]">决策人</th>
              <th className="text-left font-medium px-2 py-[6px] w-[15%]">备注</th>
              <th className="text-left font-medium px-2 py-[6px] w-[8%]">案号</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-t-border">
            {ledger.map((row, index) => (
              <tr key={row.at + row.target + index} className="hover:bg-t-subtle transition-colors">
                <td className="px-2 py-[5px] tabular-nums text-t-text-2">{row.at}</td>
                <td className="px-2 py-[5px] text-t-text-2">{row.kind}</td>
                <td className="px-2 py-[5px] truncate font-medium text-t-text">{row.target}</td>
                <td className="px-2 py-[5px]">
                  <Pill text={row.action} color={row.action === "暂缓起诉" ? c.amber : row.action === "驳回" ? c.red : c.cyan} />
                </td>
                <td className="px-2 py-[5px] text-right tabular-nums text-t-text">{wan(row.amount)}</td>
                <td className="px-2 py-[5px] text-t-text-2">{row.by}</td>
                <td className="px-2 py-[5px] text-[11px] text-t-muted truncate">{row.note || "—"}</td>
                <td className="px-2 py-[5px] text-[11px] text-t-muted truncate">{row.caseCode || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {ledger.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-t-muted">暂无决策记录</div>
        ) : null}
      </section>
    </div>
  );
}

const TABS: { key: CockpitTab; label: string }[] = [
  { key: "overview", label: "总览" },
  { key: "contracts", label: "合同准入" },
  { key: "cases", label: "案件" },
  { key: "collections", label: "回款" },
  { key: "risks", label: "风险" },
  { key: "firms", label: "律所与费用" },
  { key: "retro", label: "复盘" },
];

function initialTab(): CockpitTab {
  const value = new URLSearchParams(window.location.search).get("tab");
  return value === "contracts" || value === "cases" || value === "collections" || value === "risks" || value === "firms" || value === "retro"
    ? value
    : "overview";
}

export default function LegalCockpitView({ role, onOpenCase, onSwitchRole }: LegalCockpitViewProps) {
  const isDark = useIsDark();
  const activePalette = useActivePalette();
  const c = useMemo(() => getCockpitPalette(isDark, activePalette), [isDark, activePalette]);
  const canDecide = role === "approver";
  const [payload, setPayload] = useState<LegalPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<CockpitTab>(initialTab);
  const [caseStage, setCaseStage] = useState<LitigationStage | "all">("all");
  const [activeContractId, setActiveContractId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadedAt, setLoadedAt] = useState("");
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetchJson<LegalPayload>("/api/legal/overview", undefined, "法务数据加载失败");
      setPayload(data);
      setError(null);
      setLoadedAt(new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "法务数据加载失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const submitContract = useCallback(
    async (action: LegalDecisionAction, note: string) => {
      if (!activeContractId) return "未选择合同";
      setBusy(true);
      try {
        const result = await apiFetchJson<{ contract: LegalContract; workflowId?: string }>(
          "/api/legal/decide",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contractId: activeContractId, action, note }),
          },
          "决策提交失败"
        );
        await load();
        setActiveContractId(null);
        setToast({
          text: result.workflowId
            ? "已批准起诉，生成案件 " + result.workflowId + "，可在「案件」页进入工作台"
            : "决策已记录：" + ACTION_LABEL[action],
          tone: "ok",
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : "决策提交失败";
      } finally {
        setBusy(false);
      }
    },
    [activeContractId, load]
  );

  const submitCaseItem = useCallback(
    async (item: LegalDecisionItem, approve: boolean) => {
      setBusy(true);
      try {
        await apiFetchJson(
          "/api/legal/decision",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: item.id, approve, note: approve ? "" : "总监驳回，退回补充材料" }),
          },
          "审批提交失败"
        );
        await load();
        setToast({ text: (approve ? "已批准：" : "已驳回：") + item.subject, tone: "ok" });
      } catch (err) {
        setToast({ text: err instanceof Error ? err.message : "审批提交失败", tone: "error" });
      } finally {
        setBusy(false);
      }
    },
    [load]
  );

  const activeContract = payload && activeContractId
    ? payload.contracts.find((contract) => contract.id === activeContractId) ?? null
    : null;
  const pendingContracts = payload
    ? payload.contracts.filter((contract) => !contract.decision && contract.advice !== "deferred").length
    : 0;
  const urgentRisks = payload ? payload.overview.risks.filter((risk) => risk.level === "高").length : 0;

  const badgeOf = (key: CockpitTab): number | null => {
    if (!payload) return null;
    if (key === "contracts") return pendingContracts;
    if (key === "cases") return payload.cases.filter((item) => !item.archived).length;
    if (key === "collections") return payload.collections.length;
    if (key === "risks") return urgentRisks;
    if (key === "firms") return payload.firms.fees.filter((row) => row.status === "超支").length;
    return null;
  };

  const exportLedger = () => {
    if (!payload) return;
    const header = ["日期", "类别", "对象", "动作", "金额(元)", "决策人", "备注", "关联案号"];
    const body = payload.ledger.map((row) => [
      row.at,
      row.kind,
      row.target,
      row.action,
      String(row.amount),
      row.by,
      row.note,
      row.caseCode,
    ]);
    const csv = [header, ...body]
      .map((cols) => cols.map((cell) => String(cell).replace(/"/g, '""')).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "法务决策台账-" + new Date().toISOString().slice(0, 10) + ".csv";
    link.click();
    URL.revokeObjectURL(url);
    setToast({ text: "已导出 " + payload.ledger.length + " 条决策记录", tone: "ok" });
  };

  return (
    <div className="h-full flex flex-col bg-t-shell text-t-text">
      <header className="shrink-0 px-4 pt-3 pb-2 bg-t-surface border-b border-t-border">
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4" style={{ color: c.cyan }} />
              <h1 className="text-[15px] font-semibold leading-none text-t-text">法务驾驶舱</h1>
              <Pill text="总部法务" color={c.cyan} />
            </div>
            <p className="mt-1 text-[11px] text-t-muted">
              {"合同准入 → 立案 → 审理 → 执行 → 回款全链路 · 数据截止 " + (loadedAt || "—")}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-md border border-t-border px-2 py-1 bg-t-input">
              <span className="w-[5px] h-[5px] rounded-full" style={{ background: canDecide ? c.green : c.gray }} />
              <span className="text-[11px] text-t-text-2">{canDecide ? "法务总监 · 陈岚" : "主管视图 · 顾明远"}</span>
              <button
                type="button"
                onClick={() => onSwitchRole(canDecide ? "manager" : "approver")}
                className="text-[11px] text-t-accent hover:underline cursor-pointer"
              >
                {canDecide ? "切回主管" : "切换为总监"}
              </button>
            </div>
            <button
              type="button"
              onClick={exportLedger}
              className="h-6 px-2 rounded-md border border-t-border text-[11px] text-t-text-2 hover:bg-t-elevated cursor-pointer inline-flex items-center gap-1 transition-colors"
            >
              <Download className="w-3 h-3" />
              导出台账
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="h-6 px-2 rounded-md border border-t-border text-[11px] text-t-text-2 hover:bg-t-elevated cursor-pointer transition-colors"
            >
              刷新
            </button>
          </div>
        </div>
        {payload ? (
          <div className="mt-2.5">
            <KpiStrip overview={payload.overview} c={c} />
          </div>
        ) : null}
        <nav role="tablist" aria-label="法务驾驶舱分区" className="mt-2.5 flex items-center gap-0.5 -mb-2">
          {TABS.map((item) => {
            const active = tab === item.key;
            const badge = badgeOf(item.key);
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-tab={item.key}
                onClick={() => setTab(item.key)}
                className="relative h-8 px-2.5 text-xs cursor-pointer transition-colors inline-flex items-center gap-1"
                style={{ color: active ? c.cyan : c.subtle, fontWeight: active ? 600 : 400 }}
              >
                {item.label}
                {badge !== null && badge > 0 ? (
                  <span
                    className="tabular-nums text-[11px] px-1.5 rounded-full leading-[15px]"
                    style={{
                      background: active ? c.cyan + "1F" : c.track,
                      color: active ? c.cyan : c.subtle,
                    }}
                  >
                    {badge}
                  </span>
                ) : null}
                {active ? (
                  <span className="absolute left-2 right-2 -bottom-[1px] h-[2px] rounded-full" style={{ background: c.cyan }} />
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {error ? (
          <div className="rounded-md border border-t-danger-border bg-[#FEF2F2] dark:bg-[#F87171]/10 px-3 py-2 text-[11px]" style={{ color: c.red }}>
            {error}
          </div>
        ) : null}
        {!payload && !error ? (
          <div className="py-16 text-center text-[11px] text-t-muted">加载案件中…</div>
        ) : null}
        {payload ? (
          <>
            {tab === "overview" ? (
              <OverviewTab
                overview={payload.overview}
                canDecide={canDecide}
                c={c}
                onOpenContract={(contractId) => {
                  setActiveContractId(contractId);
                  setTab("contracts");
                }}
                onDecideCase={(item, approve) => void submitCaseItem(item, approve)}
                onPickStage={(stage) => {
                  setCaseStage(stage);
                  setTab("cases");
                }}
              />
            ) : null}
            {tab === "contracts" ? (
              <ContractsTab
                contracts={payload.contracts}
                canDecide={canDecide}
                c={c}
                onOpen={(contract) => setActiveContractId(contract.id)}
              />
            ) : null}
            {tab === "cases" ? (
              <CasesTab
                cases={payload.cases}
                stage={caseStage}
                c={c}
                onStageChange={setCaseStage}
                onOpenCase={onOpenCase}
              />
            ) : null}
            {tab === "collections" ? (
              <CollectionsTab collections={payload.collections} c={c} onOpenCase={onOpenCase} />
            ) : null}
            {tab === "risks" ? (
              <RisksTab risks={payload.overview.risks} c={c} onOpenCase={onOpenCase} />
            ) : null}
            {tab === "firms" ? <FirmsTab firms={payload.firms} canDecide={canDecide} c={c} /> : null}
            {tab === "retro" ? <RetroTab retro={payload.retro} ledger={payload.ledger} c={c} /> : null}
          </>
        ) : null}
      </div>

      {toast ? (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-6 z-[60] px-3 py-1.5 rounded-md text-[11px] text-white shadow-lg flex items-center gap-1.5 border border-white/10"
          style={{ background: toast.tone === "error" ? c.red : c.blue }}
        >
          {toast.tone === "ok" ? <Check className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
          {toast.text}
        </div>
      ) : null}

      {activeContract ? (
        <DecisionDrawer
          contract={activeContract}
          canDecide={canDecide}
          busy={busy}
          c={c}
          onClose={() => setActiveContractId(null)}
          onDecide={submitContract}
        />
      ) : null}
    </div>
  );
}


