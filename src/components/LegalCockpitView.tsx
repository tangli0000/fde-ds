import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, ArrowRight, Check, ChevronRight, Download, Gavel, Scale, X } from "lucide-react";
import { apiFetchJson } from "../utils/apiClient";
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

const C = {
  blue: "#007BE5",
  cyan: "#0E9AA7",
  amber: "#D98324",
  red: "#C9403A",
  violet: "#6E5BD8",
  green: "#12805C",
  gray: "#9A9A9A",
  track: "#EDEDED",
};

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

function levelColor(level: "低" | "中" | "高" | "危急"): string {
  if (level === "危急") return C.red;
  if (level === "高") return C.red;
  if (level === "中") return C.amber;
  return C.gray;
}

function SectionHead({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <h3 className="text-[11px] font-semibold tracking-tight text-[#1E1E1E]">{title}</h3>
      {hint ? <span className="text-[10px] text-[#9A9A9A] tabular-nums">{hint}</span> : null}
      <div className="ml-auto">{action}</div>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />;
}

function EvidenceDots({ items }: { items: LegalContract["evidenceItems"] }) {
  return (
    <span className="inline-flex items-center gap-[2px]">
      {items.map((item) => (
        <span
          key={item.name}
          title={item.name + (item.present ? " · 已齐" : " · 缺失")}
          className="inline-block w-[5px] h-[10px] rounded-[1px]"
          style={{ background: item.present ? C.cyan : "#E2E2E2" }}
        />
      ))}
    </span>
  );
}

function Meter({ value, color, width = 44, label }: { value: number; color: string; width?: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-[3px] rounded-full bg-[#EDEDED]" style={{ width }}>
        <span className="block h-[3px] rounded-full" style={{ width: (value / 100) * width, background: color }} />
      </span>
      <span className="text-[10px] tabular-nums text-[#4A4A4A]">{label ?? value}</span>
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
      <div className="absolute inset-[13px] rounded-full bg-white flex flex-col items-center justify-center">
        <span className="text-[16px] font-semibold tabular-nums leading-none text-[#1E1E1E]">{centerValue}</span>
        <span className="text-[9px] text-[#9A9A9A] mt-0.5">{centerLabel}</span>
      </div>
    </div>
  );
}

function StackBar({ segments }: { segments: { label: string; value: number; color: string }[] }) {
  const total = segments.reduce((sum, item) => sum + item.value, 0) || 1;
  return (
    <div className="flex w-full h-[6px] rounded-full overflow-hidden bg-[#EDEDED]">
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
      className="inline-flex items-center px-1 py-[1px] rounded text-[9px] leading-[13px] whitespace-nowrap"
      style={{ color, background: color + "14" }}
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
      <div className="text-[10px] text-[#8A8A8A] leading-none">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="text-[19px] font-semibold tabular-nums leading-none" style={{ color: tone || "#1E1E1E" }}>
          {value}
        </span>
        {unit ? <span className="text-[10px] text-[#8A8A8A]">{unit}</span> : null}
      </div>
      {hint ? <div className="mt-1 text-[10px] text-[#8A8A8A] tabular-nums truncate">{hint}</div> : null}
      {children}
    </div>
  );
}

function KpiStrip({ overview }: { overview: LegalOverviewPayload }) {
  const { exposure, recovery, limitation } = overview;
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-x divide-[#F0F0F0] border border-[#E6E6E6] rounded-lg bg-white overflow-hidden">
      <KpiCell
        label="风险敞口"
        value={wan(exposure.total)}
        unit="万"
        hint={"在诉 " + wan(exposure.inFlight) + " · 未诉 " + wan(exposure.preLitigation) + " · 终本 " + wan(exposure.terminated)}
        tone={C.red}
      >
        <div className="mt-1.5">
          <StackBar
            segments={[
              { label: "在诉", value: exposure.inFlight, color: C.blue },
              { label: "逾期未诉", value: exposure.preLitigation, color: C.amber },
              { label: "终本", value: exposure.terminated, color: C.gray },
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
        tone={C.green}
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
        tone={C.amber}
      />
      <KpiCell
        label="90 天内时效届满"
        value={String(limitation.count)}
        unit="件"
        hint={wan(limitation.amount) + " 万 · 最早 " + limitation.minDays + " 天"}
        tone={limitation.count > 0 ? C.red : undefined}
      />
    </div>
  );
}

function OverviewTab({
  overview,
  canDecide,
  onOpenContract,
  onDecideCase,
  onPickStage,
}: {
  overview: LegalOverviewPayload;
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
        <section className="col-span-12 xl:col-span-4 rounded-lg border border-[#E6E6E6] bg-white p-3">
          <SectionHead title="风险敞口构成" hint="全口径 · 万元" />
          <div className="flex items-center gap-4">
            <Donut
              segments={[
                { label: "在诉", value: exposure.inFlight, color: C.blue },
                { label: "逾期未诉", value: exposure.preLitigation, color: C.amber },
                { label: "终本", value: exposure.terminated, color: C.gray },
              ]}
              centerLabel="敞口合计"
              centerValue={wan(exposure.total)}
            />
            <ul className="flex-1 min-w-0 space-y-1.5">
              {[
                { label: "在诉（已立案至执行）", value: exposure.inFlight, color: C.blue },
                { label: "逾期未诉（准入待决）", value: exposure.preLitigation, color: C.amber },
                { label: "终本（已终结执行）", value: exposure.terminated, color: C.gray },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-2 text-[11px]">
                  <Dot color={item.color} />
                  <span className="text-[#4A4A4A] truncate">{item.label}</span>
                  <span className="ml-auto tabular-nums font-medium">{wan(item.value)}</span>
                  <span className="w-9 text-right tabular-nums text-[10px] text-[#9A9A9A]">
                    {ratio(item.value, exposure.total)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-2.5 text-[10px] leading-[15px] text-[#6B6B6B] border-t border-[#F0F0F0] pt-2">
            {overview.digest}
          </p>
        </section>

        <section className="col-span-12 xl:col-span-5 rounded-lg border border-[#E6E6E6] bg-white p-3 flex flex-col">
          <SectionHead
            title="案件生命周期"
            hint={"在办 " + stages.reduce((n, s) => n + s.count, 0) + " 件 · 平均结案 " + overview.avgCloseDays + " 天"}
            action={<span className="text-[10px] text-[#9A9A9A]">点击阶段筛选案件</span>}
          />
          <div className="flex-1 min-h-[86px] flex items-end gap-2">
            {stages.map((stage) => {
              const ratio = maxAmount > 0 ? stage.amount / maxAmount : 0;
              const height = "calc((100% - 16px) * " + Math.max(0.04, ratio).toFixed(3) + ")";
              const active = stage.count > 0;
              return (
                <button
                  key={stage.stage}
                  type="button"
                  onClick={() => onPickStage(stage.stage)}
                  className="flex-1 h-full flex flex-col items-center justify-end gap-1 cursor-pointer group"
                  title={stage.label + " · " + stage.count + " 件 · " + wan(stage.amount) + " 万"}
                >
                  <span className="text-[10px] tabular-nums text-[#4A4A4A]">{stage.count}</span>
                  <span
                    className="w-full rounded-[2px] transition-opacity group-hover:opacity-80 relative"
                    style={{
                      height,
                      background: active ? C.blue : "#E9E9E9",
                      opacity: active ? 0.9 : 1,
                    }}
                  >
                    {stage.overdue > 0 ? (
                      <span
                        className="absolute -top-[5px] left-1/2 -translate-x-1/2 w-[5px] h-[5px] rounded-full"
                        style={{ background: C.red }}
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
                <div className="text-[10px] text-[#4A4A4A] truncate">{stage.label}</div>
                <div className="text-[9px] text-[#9A9A9A] tabular-nums">{wan(stage.amount)} 万</div>
              </div>
            ))}
          </div>
          <div className="mt-auto pt-2 flex items-center gap-3 text-[10px] text-[#9A9A9A] border-t border-[#F0F0F0]">
            <span className="inline-flex items-center gap-1">
              <span className="w-[5px] h-[5px] rounded-full" style={{ background: C.red }} /> 超期阶段
            </span>
            <span>红色标记为超期阶段</span>
          </div>
        </section>

        <section className="col-span-12 xl:col-span-3 rounded-lg border border-[#E6E6E6] bg-white p-3 flex flex-col">
          <SectionHead
            title="待我决策"
            hint={decisions.length + " 件积压"}
            action={<Pill text="仅总监可批" color={C.violet} />}
          />
          <ul className="flex-1 divide-y divide-[#F4F4F4] -my-1">
            {decisions.slice(0, 6).map((item) => (
              <li key={item.id} className="py-1.5 flex items-start gap-2">
                <span
                  className="mt-[3px] w-[3px] h-[3px] rounded-full shrink-0"
                  style={{
                    background:
                      item.kind === "suit" ? C.red : item.kind === "write_off" ? C.gray : C.amber,
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Pill text={DECISION_LABEL[item.kind]} color={item.kind === "suit" ? C.red : C.blue} />
                    <span className="text-[11px] text-[#1E1E1E] truncate">{item.subject}</span>
                  </div>
                  <div className="text-[10px] text-[#9A9A9A] truncate mt-0.5">
                    {item.reason} · 已等 {item.waitingDays} 天
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] tabular-nums font-medium">{wan(item.amount)}万</div>
                  {item.contractId ? (
                    <button
                      type="button"
                      onClick={() => onOpenContract(item.contractId as string)}
                      className="mt-0.5 text-[10px] text-[#007BE5] hover:underline cursor-pointer"
                    >
                      进入准入
                    </button>
                  ) : (
                    <div className="mt-0.5 flex items-center gap-1 justify-end">
                      <button
                        type="button"
                        disabled={!canDecide}
                        onClick={() => onDecideCase(item, true)}
                        className="px-1 py-[1px] rounded text-[10px] border border-[#B8E0FF] text-[#007BE5] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        批准
                      </button>
                      <button
                        type="button"
                        disabled={!canDecide}
                        onClick={() => onDecideCase(item, false)}
                        className="px-1 py-[1px] rounded text-[10px] border border-[#E6E6E6] text-[#8A8A8A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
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
        <section className="col-span-12 xl:col-span-7 rounded-lg border border-[#E6E6E6] bg-white p-3 flex flex-col">
          <SectionHead
            title="回款趋势"
            hint={"近 12 个月 · 计划 " + wan(recovery.plan) + " 万 / 实收 " + wan(recovery.recovered) + " 万"}
            action={<Pill text={"缺口 " + wan(recovery.gap) + " 万"} color={C.amber} />}
          />
          <div className="flex-1 min-h-[74px] flex items-end gap-[6px]">
            {trend.map((point) => (
              <div key={point.month} className="flex-1 h-full flex items-end gap-[2px] group">
                <span
                  className="flex-1 rounded-t-[1px] bg-[#E4E4E4] group-hover:bg-[#D6D6D6]"
                  style={{ height: Math.max(2, Math.round((point.plan / maxTrend) * 100)) + "%" }}
                  title={point.month + " 计划 " + wan(point.plan) + " 万"}
                />
                <span
                  className="flex-1 rounded-t-[1px]"
                  style={{
                    height: Math.max(2, Math.round((point.recovered / maxTrend) * 100)) + "%",
                    background: point.recovered >= point.plan ? C.blue : C.blue + "99",
                  }}
                  title={point.month + " 实收 " + wan(point.recovered) + " 万"}
                />
              </div>
            ))}
          </div>
          <div className="flex gap-[6px] mt-1">
            {trend.map((point) => (
              <span key={point.month} className="flex-1 text-center text-[9px] text-[#9A9A9A] tabular-nums">
                {point.month.replace("月", "")}
              </span>
            ))}
          </div>
          <div className="mt-auto pt-2 flex items-center gap-3 text-[10px] text-[#9A9A9A] border-t border-[#F0F0F0]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[1px] bg-[#E4E4E4]" /> 月度计划
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[1px]" style={{ background: C.blue }} /> 实际回款
            </span>
            <span className="ml-auto">缺口月份已用浅色标注</span>
          </div>
        </section>

        <section className="col-span-12 xl:col-span-5 rounded-lg border border-[#E6E6E6] bg-white p-3">
          <SectionHead
            title="风险分布"
            hint={risks.length + " 项待处置"}
            action={<Pill text={"高 " + risks.filter((r) => r.level === "高").length} color={C.red} />}
          />
          <ul className="space-y-[7px]">
            {riskCounts.map(([type, count]) => {
              const label = RISK_LABEL[type as LegalRiskType] ?? type;
              const heavy = risks.filter((r) => r.type === type && r.level === "高").length;
              return (
                <li key={type} className="flex items-center gap-2">
                  <span className="w-[52px] shrink-0 text-[11px] text-[#4A4A4A]">{label}</span>
                  <span className="flex-1 h-[6px] rounded-full bg-[#F2F2F2] overflow-hidden">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: Math.round((count / Math.max(...riskCounts.map((r) => r[1]))) * 100) + "%",
                        background: heavy > 0 ? C.red : C.amber,
                        opacity: heavy > 0 ? 0.85 : 0.6,
                      }}
                    />
                  </span>
                  <span className="w-6 text-right text-[11px] tabular-nums font-medium">{count}</span>
                  <span className="w-8 text-right text-[10px] tabular-nums text-[#9A9A9A]">
                    {heavy > 0 ? "高 " + heavy : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#F0F0F0] pt-2">
            {(["高", "中", "低"] as const).map((level) => (
              <div key={level} className="text-center">
                <div className="text-[10px] text-[#9A9A9A]">{level}风险</div>
                <div className="text-[13px] font-semibold tabular-nums" style={{ color: levelColor(level) }}>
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

const QUEUE_META: { key: LegalQueue; label: string; color: string }[] = [
  { key: "mandatory", label: "强制起诉", color: C.red },
  { key: "recommend", label: "建议起诉", color: C.blue },
  { key: "pending", label: "暂缓观察", color: C.amber },
  { key: "decided", label: "已决策", color: C.gray },
];

function queueOf(contract: LegalContract): LegalQueue {
  if (contract.advice === "deferred") return "pending";
  if (contract.decision) return "decided";
  if (contract.advice === "mandatory") return "mandatory";
  return "recommend";
}

function ContractsTab({
  contracts,
  canDecide,
  onOpen,
}: {
  contracts: LegalContract[];
  canDecide: boolean;
  onOpen: (contract: LegalContract) => void;
}) {
  const [queue, setQueue] = useState<LegalQueue | "all">("all");
  const counts = useMemo(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    QUEUE_META.forEach((meta) => {
      map[meta.key] = { count: 0, amount: 0 };
    });
    contracts.forEach((contract) => {
      const key = queueOf(contract);
      map[key].count += 1;
      map[key].amount += contract.principal;
    });
    return map;
  }, [contracts]);

  const rows = useMemo(() => {
    const order: Record<LegalQueue, number> = { mandatory: 0, recommend: 1, pending: 2, decided: 3 };
    return contracts
      .filter((contract) => queue === "all" || queueOf(contract) === queue)
      .sort((a, b) => {
        const diff = order[queueOf(a)] - order[queueOf(b)];
        return diff !== 0 ? diff : b.score - a.score;
      });
  }, [contracts, queue]);

  const totalPrincipal = rows.reduce((n, c) => n + c.principal, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setQueue("all")}
          className="h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors"
          style={{
            borderColor: queue === "all" ? C.blue : "#E6E6E6",
            color: queue === "all" ? C.blue : "#4A4A4A",
            background: queue === "all" ? "#F2F8FF" : "#FFFFFF",
          }}
        >
          {"全部 " + contracts.length}
        </button>
        {QUEUE_META.map((meta) => {
          const active = queue === meta.key;
          const stat = counts[meta.key];
          return (
            <button
              key={meta.key}
              type="button"
              onClick={() => setQueue(meta.key)}
              className="h-6 px-2 rounded text-[11px] border cursor-pointer transition-colors inline-flex items-center gap-1.5"
              style={{
                borderColor: active ? meta.color : "#E6E6E6",
                color: active ? meta.color : "#4A4A4A",
                background: active ? meta.color + "0F" : "#FFFFFF",
              }}
            >
              <span className="w-[5px] h-[5px] rounded-full" style={{ background: meta.color }} />
              {meta.label}
              <span className="tabular-nums font-semibold">{stat.count}</span>
              <span className="tabular-nums text-[#9A9A9A]">{wan(stat.amount)}万</span>
            </button>
          );
        })}
        <span className="ml-auto text-[10px] text-[#9A9A9A] tabular-nums">
          {"当前 " + rows.length + " 份 · 标的 " + wan(totalPrincipal) + " 万"}
        </span>
        {!canDecide ? <Pill text="仅总监可决策" color={C.violet} /> : null}
      </div>

      <div className="rounded-lg border border-[#E6E6E6] bg-white overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2.5 py-[7px] w-[26%]">客户 / 合同</th>
              <th className="text-right font-medium px-2 py-[7px] w-[9%]">本金</th>
              <th className="text-right font-medium px-2 py-[7px] w-[8%]">逾期</th>
              <th className="text-right font-medium px-2 py-[7px] w-[8%]">时效</th>
              <th className="text-left font-medium px-2 py-[7px] w-[8%]">证据</th>
              <th className="text-left font-medium px-2 py-[7px] w-[10%]">命中规则</th>
              <th className="text-right font-medium px-2 py-[7px] w-[6%]">评分</th>
              <th className="text-left font-medium px-2 py-[7px] w-[9%]">建议</th>
              <th className="text-left font-medium px-2 py-[7px] w-[8%]">状态</th>
              <th className="text-right font-medium px-2.5 py-[7px] w-[8%]">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {rows.map((contract) => {
              const q = queueOf(contract);
              const meta = QUEUE_META.find((m) => m.key === q);
              const tone = meta?.color ?? C.gray;
              const urgent = contract.limitationDaysLeft <= 90;
              return (
                <tr
                  key={contract.id}
                  data-contract-id={contract.id}
                  onClick={() => onOpen(contract)}
                  className="hover:bg-[#F8FBFF] cursor-pointer transition-colors"
                >
                  <td className="px-2.5 py-[6px]">
                    <div className="flex items-center gap-1.5">
                      <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: tone }} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium truncate">{contract.customer}</span>
                          <span className="text-[10px] text-[#9A9A9A] px-[3px] rounded border border-[#EDEDED]">
                            {contract.customerRating}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#9A9A9A] truncate mt-[1px]">
                          {contract.code + " · " + contract.contractName}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums font-medium">{wan(contract.principal)}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums text-[#4A4A4A]">{contract.overdueDays} 天</td>
                  <td
                    className="px-2 py-[6px] text-right tabular-nums font-medium"
                    style={{ color: urgent ? C.red : contract.limitationDaysLeft <= 180 ? C.amber : "#4A4A4A" }}
                  >
                    {contract.limitationDaysLeft} 天
                  </td>
                  <td className="px-2 py-[6px]">
                    <EvidenceDots items={contract.evidenceItems} />
                  </td>
                  <td className="px-2 py-[6px]">
                    {contract.triggers.length > 0 ? (
                      <span className="inline-flex flex-wrap gap-[3px]">
                        {contract.triggers.map((code) => (
                          <span
                            key={code}
                            className="px-[3px] rounded text-[9px] leading-[14px] tabular-nums"
                            style={{ background: C.red + "12", color: C.red }}
                          >
                            {code}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-[10px] text-[#C4C4C4]">—</span>
                    )}
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums">
                    <span className="font-semibold" style={{ color: contract.score >= 70 ? C.blue : "#4A4A4A" }}>
                      {contract.score}
                    </span>
                  </td>
                  <td className="px-2 py-[6px]">
                    <Pill
                      text={contract.advice === "mandatory" ? "强制" : contract.advice === "deferred" ? "暂缓" : contract.advice === "sued" ? "已诉" : "建议"}
                      color={contract.advice === "mandatory" ? C.red : contract.advice === "deferred" ? C.amber : contract.advice === "sued" ? C.green : C.blue}
                    />
                  </td>
                  <td className="px-2 py-[6px]">
                    {contract.decision ? (
                      <div className="min-w-0">
                        <div className="text-[10px] text-[#4A4A4A] truncate">
                          {ACTION_LABEL[contract.decision.action]}
                        </div>
                        <div className="text-[9px] text-[#9A9A9A] truncate">{contract.decision.at}</div>
                      </div>
                    ) : (
                      <span className="text-[10px]" style={{ color: tone }}>
                        {q === "mandatory" ? "待批准起诉" : q === "pending" ? "复核中" : "待评估"}
                      </span>
                    )}
                  </td>
                  <td className="px-2.5 py-[6px] text-right">
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-[#007BE5]">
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
          <div className="py-10 text-center text-[11px] text-[#9A9A9A]">该队列暂无合同</div>
        ) : null}
      </div>
    </div>
  );
}

function DecisionDrawer({
  contract,
  canDecide,
  busy,
  onClose,
  onDecide,
}: {
  contract: LegalContract;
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
      <dt className="text-[10px] text-[#9A9A9A] leading-none">{label}</dt>
      <dd className="mt-1 text-[11px] tabular-nums leading-none truncate" style={{ color: tone || "#1E1E1E" }}>
        {value}
      </dd>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} />
      <aside
        role="dialog"
        aria-label="合同准入决策"
        className="relative w-[440px] max-w-full h-full bg-white border-l border-[#E6E6E6] shadow-xl flex flex-col animate-panel-enter"
      >
        <header className="px-3.5 py-2.5 border-b border-[#E6E6E6] flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5" style={{ color: C.blue }} />
              <span className="text-[13px] font-semibold truncate">{contract.customer}</span>
              <Pill
                text={mandatory ? "强制起诉" : closed ? "已决策" : "建议起诉"}
                color={mandatory ? C.red : closed ? C.gray : C.blue}
              />
            </div>
            <div className="mt-0.5 text-[10px] text-[#9A9A9A] truncate">
              {contract.code + " · " + contract.contractName + " · " + contract.jurisdiction}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭决策抽屉"
            className="p-1 rounded hover:bg-[#F2F2F2] cursor-pointer"
          >
            <X className="w-3.5 h-3.5 text-[#8A8A8A]" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5">
          <section>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-2.5">
              {field("本金", wan(contract.principal) + " 万")}
              {field("逾期", contract.overdueDays + " 天", contract.overdueDays >= 730 ? C.red : undefined)}
              {field("时效剩余", contract.limitationDaysLeft + " 天", contract.limitationDaysLeft <= 90 ? C.red : contract.limitationDaysLeft <= 180 ? C.amber : undefined)}
              {field("担保", contract.guarantee ?? "无")}
              {field("客户评级", contract.customerRating + " 级")}
              {field("证据完整度", contract.evidenceScore + " / 100")}
              {field("预计回收率", contract.recoveryRate + "%")}
              {field("诉讼成本", wan(contract.costEstimate) + " 万")}
              {field("净回收估算", wan(Math.round((contract.principal * contract.recoveryRate) / 100 - contract.costEstimate)) + " 万", C.green)}
            </dl>
          </section>

          <section className="rounded-md border border-[#F0F0F0] p-2">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-medium text-[#4A4A4A]">证据清单</span>
              <EvidenceDots items={contract.evidenceItems} />
            </div>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
              {contract.evidenceItems.map((item) => (
                <li key={item.name} className="flex items-center gap-1 text-[10px]">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: item.present ? C.green : "#DCDCDC" }}
                  />
                  <span className={item.present ? "text-[#4A4A4A]" : "text-[#B4B4B4]"}>{item.name}</span>
                </li>
              ))}
            </ul>
            {contract.evidenceGaps.length > 0 ? (
              <p className="mt-1.5 text-[10px] leading-[15px]" style={{ color: C.red }}>
                {"缺：" + contract.evidenceGaps.join("、") + "，将直接影响举证与保全"}
              </p>
            ) : null}
          </section>

          <section>
            <div className="text-[10px] font-medium text-[#4A4A4A] mb-1.5">催收轨迹</div>
            <ol className="space-y-1.5">
              {contract.collectionTrail.map((step) => (
                <li key={step.at + step.channel} className="flex items-start gap-2">
                  <span
                    className="mt-[4px] w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: step.broken ? C.red : C.blue }}
                  />
                  <span className="w-[62px] shrink-0 text-[10px] text-[#9A9A9A] tabular-nums">{step.at}</span>
                  <span className="w-[52px] shrink-0 text-[10px] text-[#4A4A4A]">{step.channel}</span>
                  <span className="flex-1 text-[10px] leading-[15px]" style={{ color: step.broken ? C.red : "#6B6B6B" }}>
                    {step.result}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-md px-2 py-1.5" style={{ background: mandatory ? C.red + "0A" : C.blue + "08" }}>
            <div className="text-[10px] font-medium" style={{ color: mandatory ? C.red : C.blue }}>
              {mandatory
                ? "命中强制起诉规则 " + contract.triggers.join(" / ")
                : "评分 " + contract.score + " 分（建议线 70）"}
            </div>
            <p className="mt-1 text-[10px] leading-[15px] text-[#4A4A4A]">{contract.reason}</p>
          </section>

          {contract.decision ? (
            <section className="rounded-md border border-[#EDEDED] px-2 py-1.5 bg-[#FAFAFA]">
              <div className="text-[10px] text-[#8A8A8A]">决策记录</div>
              <div className="mt-1 text-[11px] text-[#1E1E1E]">
                {ACTION_LABEL[contract.decision.action] + " · " + contract.decision.by + " · " + contract.decision.at}
              </div>
              {contract.decision.note ? (
                <p className="mt-1 text-[10px] leading-[15px] text-[#6B6B6B]">{contract.decision.note}</p>
              ) : null}
              {contract.caseWorkflowId ? (
                <div className="mt-1 text-[10px] text-[#007BE5]">{"已生成案件 " + contract.caseWorkflowId}</div>
              ) : null}
            </section>
          ) : null}
        </div>

        <footer className="border-t border-[#E6E6E6] px-3.5 py-2.5 space-y-2">
          {error ? <div className="text-[10px]" style={{ color: C.red }}>{error}</div> : null}
          {!closed ? (
            <>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder={mandatory ? "特批不诉需说明理由与替代方案" : "决策意见：暂缓须写原因与复核日期"}
                className="w-full px-2 py-1.5 text-[11px] leading-[16px] rounded-md border border-[#E6E6E6] outline-none focus:border-[#007BE5] resize-none"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canDecide || busy}
                  onClick={() => submit("sue")}
                  className="flex-1 h-7 rounded-md text-[11px] font-medium text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center gap-1"
                  style={{ background: C.blue }}
                >
                  <Gavel className="w-3 h-3" />
                  批准起诉
                </button>
                {!mandatory ? (
                  <button
                    type="button"
                    disabled={!canDecide || busy}
                    onClick={() => submit("defer")}
                    className="h-7 px-2.5 rounded-md text-[11px] border border-[#E6E6E6] text-[#4A4A4A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-[#F6F6F6]"
                  >
                    暂缓
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={!canDecide || busy}
                  onClick={() => submit("settle")}
                  className="h-7 px-2.5 rounded-md text-[11px] border border-[#E6E6E6] text-[#4A4A4A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-[#F6F6F6]"
                  >
                  {mandatory ? "特批不诉" : "转调解"}
                </button>
              </div>
              {!canDecide ? (
                <div className="text-[10px] text-[#9A9A9A]">当前身份不可决策，切换到法务总监后可提交</div>
              ) : null}
            </>
          ) : (
            <div className="text-[10px] text-[#9A9A9A]">该合同已完成决策，动作已入库留痕</div>
          )}
        </footer>
      </aside>
    </div>
  );
}

function CasesTab({
  cases,
  stage,
  onStageChange,
  onOpenCase,
}: {
  cases: LegalCaseRow[];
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
            borderColor: stage === "all" ? C.blue : "#E6E6E6",
            color: stage === "all" ? C.blue : "#4A4A4A",
            background: stage === "all" ? "#F2F8FF" : "#FFFFFF",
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
                borderColor: active ? C.blue : "#E6E6E6",
                color: active ? C.blue : "#4A4A4A",
                background: active ? "#F2F8FF" : "#FFFFFF",
                opacity: count === 0 ? 0.5 : 1,
              }}
            >
              {STAGE_LABELS[item]}
              <span className="tabular-nums font-semibold">{count}</span>
            </button>
          );
        })}
        <label className="ml-auto inline-flex items-center gap-1 text-[10px] text-[#6B6B6B] cursor-pointer">
          <input
            type="checkbox"
            checked={hideArchived}
            onChange={(event) => setHideArchived(event.target.checked)}
            className="w-3 h-3 accent-[#007BE5] cursor-pointer"
          />
          {"隐藏已归档（" + archivedCount + "）"}
        </label>
        <span className="text-[10px] text-[#9A9A9A] tabular-nums">
          {"标的 " + wan(totalClaim) + " 万 · 已回 " + wan(totalRecovered) + " 万"}
        </span>
      </div>

      <div className="rounded-lg border border-[#E6E6E6] bg-white overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2.5 py-[7px] w-[24%]">案号 / 债务人</th>
              <th className="text-left font-medium px-2 py-[7px] w-[8%]">阶段</th>
              <th className="text-right font-medium px-2 py-[7px] w-[9%]">标的</th>
              <th className="text-right font-medium px-2 py-[7px] w-[9%]">已回款</th>
              <th className="text-left font-medium px-2 py-[7px] w-[10%]">回款进度</th>
              <th className="text-right font-medium px-2 py-[7px] w-[8%]">停留</th>
              <th className="text-left font-medium px-2 py-[7px] w-[13%]">下一步</th>
              <th className="text-left font-medium px-2 py-[7px] w-[9%]">律所 / 主办</th>
              <th className="text-right font-medium px-2.5 py-[7px] w-[10%]">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {rows.map((item) => {
              const rate = item.claimAmount > 0 ? Math.round((item.recoveredAmount / item.claimAmount) * 100) : 0;
              const slow = item.dwellDays > item.expectedDays;
              return (
                <tr
                  key={item.id}
                  onClick={() => (item.workflowId ? onOpenCase(item.workflowId) : undefined)}
                  className={item.workflowId ? "hover:bg-[#F8FBFF] cursor-pointer transition-colors" : "opacity-70"}
                >
                  <td className="px-2.5 py-[6px]">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-[2px] h-[22px] rounded-full shrink-0"
                        style={{ background: levelColor(item.riskLevel) }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium truncate">{item.debtor}</span>
                          {item.archived ? (
                            <span className="text-[9px] text-[#9A9A9A] border border-[#EDEDED] rounded px-[3px]">归档</span>
                          ) : null}
                          {item.relatedCount > 1 ? (
                            <span className="text-[9px] text-[#6E5BD8] border border-[#E4E0FB] bg-[#F6F4FF] rounded px-[3px]">
                              {"关联 " + item.relatedCount}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[10px] text-[#9A9A9A] truncate mt-[1px]">
                          {item.code + " · " + item.court}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[6px]">
                    <span className="text-[10px] text-[#4A4A4A]">{STAGE_LABELS[item.stage]}</span>
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums font-medium">{wan(item.claimAmount)}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums" style={{ color: item.recoveredAmount > 0 ? C.green : "#B4B4B4" }}>
                    {item.recoveredAmount > 0 ? wan(item.recoveredAmount) : "—"}
                  </td>
                  <td className="px-2 py-[6px]">
                    <div className="flex items-center gap-1.5">
                      <Meter value={rate} color={rate >= 80 ? C.green : rate >= 40 ? C.blue : C.amber} />
                      <span className="text-[10px] tabular-nums text-[#6B6B6B] w-6">{rate}%</span>
                    </div>
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums" style={{ color: slow ? C.red : "#4A4A4A" }}>
                    {item.dwellDays + " / " + item.expectedDays}
                  </td>
                  <td className="px-2 py-[6px] min-w-0">
                    <div className="text-[10px] text-[#1E1E1E] truncate">{item.currentStep}</div>
                    <div className="text-[9px] text-[#9A9A9A] truncate">
                      {item.nextMilestone ? item.nextMilestone.label + " · " + item.nextMilestone.date : item.enforcement ?? ""}
                    </div>
                  </td>
                  <td className="px-2 py-[6px] min-w-0">
                    <div className="text-[10px] text-[#4A4A4A] truncate">{item.lawFirm}</div>
                    <div className="text-[9px] text-[#9A9A9A] truncate">{item.owner}</div>
                  </td>
                  <td className="px-2.5 py-[6px] text-right">
                    {item.workflowId ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-[#007BE5]">
                        工作台
                        <ArrowRight className="w-3 h-3" />
                      </span>
                    ) : (
                      <span className="text-[10px] text-[#B4B4B4]">仅画像</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-[#9A9A9A]">该阶段暂无案件</div>
        ) : null}
      </div>
    </div>
  );
}

function CollectionsTab({
  collections,
  onOpenCase,
}: {
  collections: LegalCollectionRow[];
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
        <div className="rounded-lg border border-[#E6E6E6] bg-white px-3 py-2">
          <div className="text-[10px] text-[#8A8A8A]">已判决金额</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none">{wan(judged)}</div>
          <div className="mt-1 text-[10px] text-[#9A9A9A]">{collections.length + " 件已进入执行口径"}</div>
        </div>
        <div className="rounded-lg border border-[#E6E6E6] bg-white px-3 py-2">
          <div className="text-[10px] text-[#8A8A8A]">已回款</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none" style={{ color: C.green }}>
            {wan(recovered)}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <Meter value={rate} color={C.green} />
            <span className="text-[10px] tabular-nums text-[#6B6B6B]">{rate + "%"}</span>
          </div>
        </div>
        <div className="rounded-lg border border-[#E6E6E6] bg-white px-3 py-2">
          <div className="text-[10px] text-[#8A8A8A]">下批计划回款</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none">{wan(plan)}</div>
          <div className="mt-1 text-[10px] text-[#9A9A9A]">{"未回 " + wan(judged - recovered) + " 万"}</div>
        </div>
        <div className="rounded-lg border border-[#E6E6E6] bg-white px-3 py-2">
          <div className="text-[10px] text-[#8A8A8A]">执行停滞</div>
          <div className="mt-1 text-[18px] font-semibold tabular-nums leading-none" style={{ color: stall > 0 ? C.red : "#1E1E1E" }}>
            {stall}
          </div>
          <div className="mt-1 text-[10px] text-[#9A9A9A]">无在途回款计划的案件</div>
        </div>
      </div>

      <div className="rounded-lg border border-[#E6E6E6] bg-white overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2.5 py-[7px] w-[24%]">债务人 / 案号</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">判决金额</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">已回款</th>
              <th className="text-left font-medium px-2 py-[7px] w-[12%]">进度</th>
              <th className="text-left font-medium px-2 py-[7px] w-[10%]">上次回款</th>
              <th className="text-left font-medium px-2 py-[7px] w-[11%]">下次计划</th>
              <th className="text-right font-medium px-2 py-[7px] w-[9%]">计划金额</th>
              <th className="text-left font-medium px-2 py-[7px] w-[14%]">执行措施</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {collections.map((row) => {
              const progress = row.judgmentAmount > 0 ? Math.round((row.recoveredAmount / row.judgmentAmount) * 100) : 0;
              const paid = row.recoveredAmount >= row.judgmentAmount;
              return (
                <tr
                  key={row.code}
                  onClick={() => (row.workflowId ? onOpenCase(row.workflowId) : undefined)}
                  className={row.workflowId ? "hover:bg-[#F8FBFF] cursor-pointer transition-colors" : ""}
                >
                  <td className="px-2.5 py-[6px] min-w-0">
                    <div className="font-medium truncate">{row.debtor}</div>
                    <div className="text-[10px] text-[#9A9A9A] truncate">{row.code + " · " + STAGE_LABELS[row.stage]}</div>
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums font-medium">{wan(row.judgmentAmount)}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums" style={{ color: C.green }}>
                    {wan(row.recoveredAmount)}
                  </td>
                  <td className="px-2 py-[6px]">
                    <div className="flex items-center gap-1.5">
                      <Meter value={progress} color={progress >= 80 ? C.green : progress >= 40 ? C.blue : C.amber} />
                      <span className="text-[10px] tabular-nums text-[#6B6B6B] w-6">{progress}%</span>
                    </div>
                  </td>
                  <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A] tabular-nums">
                    {row.lastPaymentAt ?? "—"}
                  </td>
                  <td
                    className="px-2 py-[6px] text-[10px] tabular-nums"
                    style={{ color: row.nextPlanAt ? "#4A4A4A" : paid ? "#B0B0B0" : C.red }}
                  >
                    {row.nextPlanAt ?? (paid ? "—" : "无计划")}
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums">{row.nextPlanAmount > 0 ? wan(row.nextPlanAmount) : "—"}</td>
                  <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A] truncate">{row.measure}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {collections.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-[#9A9A9A]">暂无判决回款数据</div>
        ) : null}
      </div>
    </div>
  );
}

function RisksTab({
  risks,
  onOpenCase,
}: {
  risks: LegalRiskItem[];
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
          className="h-6 px-2 rounded text-[11px] border cursor-pointer"
          style={{
            borderColor: type === "all" ? C.blue : "#E6E6E6",
            color: type === "all" ? C.blue : "#4A4A4A",
            background: type === "all" ? "#F2F8FF" : "#FFFFFF",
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
              className="h-6 px-2 rounded text-[11px] border cursor-pointer inline-flex items-center gap-1"
              style={{
                borderColor: active ? C.blue : "#E6E6E6",
                color: active ? C.blue : "#4A4A4A",
                background: active ? "#F2F8FF" : "#FFFFFF",
                opacity: count === 0 ? 0.5 : 1,
              }}
            >
              {RISK_LABEL[key]}
              <span className="tabular-nums font-semibold">{count}</span>
            </button>
          );
        })}
        <span className="ml-auto inline-flex items-center gap-2 text-[10px] text-[#9A9A9A]">
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: C.red }} /> 高
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: C.amber }} /> 中
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#B4B4B4" }} /> 低
          </span>
        </span>
      </div>

      <div className="rounded-lg border border-[#E6E6E6] bg-white overflow-hidden">
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2.5 py-[7px] w-[7%]">等级</th>
              <th className="text-left font-medium px-2 py-[7px] w-[9%]">类型</th>
              <th className="text-left font-medium px-2 py-[7px] w-[22%]">事项</th>
              <th className="text-left font-medium px-2 py-[7px] w-[27%]">说明</th>
              <th className="text-left font-medium px-2 py-[7px] w-[8%]">责任人</th>
              <th className="text-right font-medium px-2 py-[7px] w-[7%]">已持续</th>
              <th className="text-left font-medium px-2 py-[7px] w-[13%]">建议动作</th>
              <th className="text-right font-medium px-2.5 py-[7px] w-[7%]">案件</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {rows.map((risk) => (
              <tr key={risk.id} className="hover:bg-[#F8FBFF] transition-colors">
                <td className="px-2.5 py-[6px]">
                  <span
                    className="inline-flex items-center px-1 rounded text-[10px] leading-[15px] font-medium"
                    style={{ background: levelColor(risk.level) + "12", color: levelColor(risk.level) }}
                  >
                    {risk.level}
                  </span>
                </td>
                <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A]">{RISK_LABEL[risk.type]}</td>
                <td className="px-2 py-[6px] font-medium truncate">{risk.subject}</td>
                <td className="px-2 py-[6px] text-[10px] leading-[15px] text-[#6B6B6B]">{risk.detail}</td>
                <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A] truncate">{risk.owner}</td>
                <td className="px-2 py-[6px] text-right tabular-nums text-[#4A4A4A]">{risk.days} 天</td>
                <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A]">{risk.action}</td>
                <td className="px-2.5 py-[6px] text-right">
                  {risk.workflowId ? (
                    <button
                      type="button"
                      onClick={() => onOpenCase(risk.workflowId as string)}
                      className="text-[10px] text-[#007BE5] hover:underline cursor-pointer"
                    >
                      进入
                    </button>
                  ) : (
                    <span className="text-[10px] text-[#C4C4C4]">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-[#9A9A9A]">该类型暂无风险</div>
        ) : null}
      </div>
    </div>
  );
}

function FirmsTab({ firms, canDecide }: { firms: LegalFirmPayload; canDecide: boolean }) {
  const { totals } = firms;
  const over = firms.fees.filter((row) => row.status === "超支").length;
  const colors = [C.blue, C.cyan, C.violet, C.amber, C.green, C.gray];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-x divide-[#F0F0F0] border border-[#E6E6E6] rounded-lg bg-white overflow-hidden">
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
          tone={C.violet}
        />
        <KpiCell label="综合费率" value={String(totals.feeRate)} unit="%" hint="律所费占标的比重" />
        <KpiCell
          label="代理 SLA 达成"
          value={String(totals.onTimeRate)}
          unit="%"
          hint="按在办件数加权"
          tone={totals.onTimeRate >= 80 ? C.green : C.amber}
        />
        <KpiCell
          label="超预算案件"
          value={String(over)}
          unit="件"
          hint={"最大单家集中度 " + totals.topShare + "%"}
          tone={over > 0 ? C.red : undefined}
        />
      </div>

      <section className="rounded-lg border border-[#E6E6E6] bg-white p-3">
        <SectionHead
          title="律所组合"
          hint={"在办标的占比 · " + firms.firms.length + " 家"}
          action={<span className="text-[10px] text-[#9A9A9A]">{"最大 " + (firms.firms[0]?.name ?? "—") + " " + totals.topShare + "%"}</span>}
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
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-y border-[#E6E6E6]">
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
          <tbody className="divide-y divide-[#F2F2F2]">
            {firms.firms.map((firm, index) => {
              const usedPct = Math.round((firm.feeSpent / (firm.feeBudget || 1)) * 1000) / 10;
              return (
                <tr key={firm.name} className="hover:bg-[#F8FBFF]">
                  <td className="px-2 py-[6px]">
                    <div className="flex items-center gap-1.5">
                      <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: colors[index % colors.length] }} />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{firm.name}</div>
                        <div className="text-[10px] text-[#9A9A9A] truncate">{firm.partner + " · " + firm.feeModel}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums">{firm.openCount}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums font-medium">{wan(firm.amount)}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums" style={{ color: firm.recovered > 0 ? C.green : "#9A9A9A" }}>
                    {firm.recovered > 0 ? wan(firm.recovered) : "—"}
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums">{firm.feeRate}%</td>
                  <td className="px-2 py-[6px]">
                    <Meter value={firm.onTimeRate} color={firm.onTimeRate >= 80 ? C.green : C.amber} />
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums">{firm.avgDays} 天</td>
                  <td className="px-2 py-[6px]">
                    <Meter
                      value={Math.min(100, usedPct)}
                      label={usedPct + "%"}
                      color={usedPct > 100 ? C.red : usedPct > 85 ? C.amber : C.blue}
                    />
                  </td>
                  <td className="px-2 py-[6px]">
                    <Pill
                      text={firm.rating === "C" ? "关注" : firm.onTimeRate < 80 ? "待观察" : "稳定"}
                      color={firm.rating === "C" ? C.red : firm.onTimeRate < 80 ? C.amber : C.green}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {totals.topShare >= 50 ? (
          <div
            className="mt-2 rounded-md border border-[#F3E2CC] bg-[#FDF8F1] px-2 py-1.5 text-[10px]"
            style={{ color: C.amber }}
          >
            {"单家占比 " + totals.topShare + "%，超过 50% 集中度红线；新案优先给 " + (firms.firms[1]?.name ?? "第二家律所") + "，并做一次费率比价。"}
          </div>
        ) : null}
      </section>

      <section className="rounded-lg border border-[#E6E6E6] bg-white p-3">
        <SectionHead
          title="费用明细"
          hint={"按已发生费用排序 · " + firms.fees.length + " 件"}
          action={!canDecide ? <Pill text="费用追加需总监审批" color={C.violet} /> : null}
        />
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2.5 py-[7px] w-[26%]">案件 / 律所</th>
              <th className="text-left font-medium px-2 py-[7px] w-[13%]">计费方式</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">标的</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">已发生</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">预算</th>
              <th className="text-left font-medium px-2 py-[7px] w-[12%]">预算占用</th>
              <th className="text-right font-medium px-2 py-[7px] w-[9%]">占标的</th>
              <th className="text-left font-medium px-2 py-[7px] w-[10%]">状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {firms.fees.map((row) => {
              const usedPct = Math.round((row.spent / (row.budget || 1)) * 1000) / 10;
              const color = row.status === "超支" ? C.red : row.status === "临界" ? C.amber : C.green;
              return (
                <tr key={row.code} className="hover:bg-[#F8FBFF]">
                  <td className="px-2.5 py-[6px]">
                    <div className="flex items-center gap-1.5">
                      <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: color }} />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{row.debtor}</div>
                        <div className="text-[10px] text-[#9A9A9A] truncate">{row.code + " · " + row.firm}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A] truncate">{row.feeModel}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums">{wan(row.claim)}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums font-medium" style={{ color: row.status === "超支" ? C.red : "#1E1E1E" }}>
                    {wan(row.spent)}
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums text-[#4A4A4A]">{wan(row.budget)}</td>
                  <td className="px-2 py-[6px]">
                    <Meter value={Math.min(100, usedPct)} label={usedPct + "%"} color={color} />
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums text-[#4A4A4A]">{ratio(row.spent, row.claim)}%</td>
                  <td className="px-2 py-[6px]">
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

function RetroTab({ retro, ledger }: { retro: LegalRetroPayload; ledger: LegalLedgerRow[] }) {
  const maxOutcome = Math.max(1, ...retro.outcomes.map((item) => item.count));
  const maxFail = Math.max(1, ...retro.failReasons.map((item) => item.count));
  const clauseHits = retro.clauseFixes.reduce((sum, item) => sum + item.hitCount, 0);
  const clauseImpact = retro.clauseFixes.reduce((sum, item) => sum + item.impactAmount, 0);
  const pendingFix = retro.clauseFixes.filter((item) => item.status !== "已修订").length;
  const outcomeColor = (label: string) => (label === "败诉" ? C.red : label === "调解结案" ? C.amber : C.green);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-x divide-[#F0F0F0] border border-[#E6E6E6] rounded-lg bg-white overflow-hidden">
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
          tone={C.green}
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
          tone={C.amber}
        />
      </div>

      <div className="grid grid-cols-12 gap-3">
        <section className="col-span-12 xl:col-span-4 rounded-lg border border-[#E6E6E6] bg-white p-3 flex flex-col">
          <SectionHead title="结案结果" hint={"近两年 " + retro.closedCount + " 件"} />
          <div className="space-y-1.5">
            {retro.outcomes.map((item) => (
              <div key={item.label} className="flex items-center gap-2">
                <span className="w-[56px] shrink-0 text-[10px] text-[#4A4A4A]">{item.label}</span>
                <span className="flex-1 h-[10px] rounded-[1px] bg-[#F2F2F2]">
                  <span
                    className="block h-[10px] rounded-[1px]"
                    style={{ width: Math.max(2, Math.round((item.count / maxOutcome) * 100)) + "%", background: outcomeColor(item.label) }}
                  />
                </span>
                <span className="w-5 text-right text-[10px] tabular-nums text-[#4A4A4A]">{item.count}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 border-t border-[#F0F0F0] pt-2">
            <SectionHead title="失分原因" hint="按命中件数" />
            <div className="space-y-[3px]">
              {retro.failReasons.map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <span className="flex-1 truncate text-[10px] text-[#4A4A4A]">{item.label}</span>
                  <span className="w-[34px] text-right text-[10px] tabular-nums text-[#9A9A9A]">{item.count} 件</span>
                  <span className="w-[52px] h-[4px] rounded-full bg-[#F2F2F2]">
                    <span
                      className="block h-[4px] rounded-full"
                      style={{ width: Math.max(4, Math.round((item.count / maxFail) * 100)) + "%", background: C.amber }}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-auto pt-2 text-[10px] text-[#9A9A9A]">
            {"失败件 " + (retro.closedCount - retro.winCount) + " 件，其中调解 " + (retro.outcomes.find((item) => item.label === "调解结案")?.count ?? 0) + " 件、败诉 " + (retro.outcomes.find((item) => item.label === "败诉")?.count ?? 0) + " 件。"}
          </div>
        </section>

        <section className="col-span-12 xl:col-span-8 rounded-lg border border-[#E6E6E6] bg-white p-3">
          <SectionHead
            title="条款反哺"
            hint={"缺陷命中 → 模板修订 · 影响 " + wan(clauseImpact) + " 万"}
            action={<Pill text={pendingFix + " 类待修订"} color={pendingFix > 0 ? C.amber : C.green} />}
          />
          <table className="w-full text-[11px] table-fixed">
            <thead>
              <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-y border-[#E6E6E6]">
                <th className="text-left font-medium px-2 py-[6px] w-[30%]">条款</th>
                <th className="text-right font-medium px-2 py-[6px] w-[8%]">命中</th>
                <th className="text-right font-medium px-2 py-[6px] w-[10%]">影响</th>
                <th className="text-left font-medium px-2 py-[6px] w-[40%]">建议改法</th>
                <th className="text-left font-medium px-2 py-[6px] w-[12%]">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F2F2]">
              {retro.clauseFixes.map((item) => {
                const color = item.status === "已修订" ? C.green : item.status === "修订中" ? C.blue : C.amber;
                return (
                  <tr key={item.clause} className="hover:bg-[#F8FBFF]">
                    <td className="px-2 py-[6px]">
                      <div className="flex items-center gap-1.5">
                        <span className="w-[2px] h-[22px] rounded-full shrink-0" style={{ background: color }} />
                        <span className="truncate font-medium">{item.clause}</span>
                      </div>
                    </td>
                    <td className="px-2 py-[6px] text-right tabular-nums">{item.hitCount}</td>
                    <td className="px-2 py-[6px] text-right tabular-nums text-[#4A4A4A]">{wan(item.impactAmount)} 万</td>
                    <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A]">{item.suggestion}</td>
                    <td className="px-2 py-[6px]">
                      <Pill text={item.status} color={color} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] text-[#9A9A9A]">
            {"口径：只统计已结案且标注了缺陷的案件；影响金额按同类条款在争议案件中损失的标的合计估算。"}
          </p>
        </section>
      </div>

      <section className="rounded-lg border border-[#E6E6E6] bg-white p-3">
        <SectionHead title="结案明细" hint={"最近结案在前 · " + retro.cases.length + " 件"} />
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2.5 py-[7px] w-[26%]">案号 / 债务人</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">标的</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">回收</th>
              <th className="text-left font-medium px-2 py-[7px] w-[12%]">回收率</th>
              <th className="text-right font-medium px-2 py-[7px] w-[9%]">耗时</th>
              <th className="text-left font-medium px-2 py-[7px] w-[11%]">结果</th>
              <th className="text-left font-medium px-2 py-[7px] w-[22%]">失分 / 条款问题</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {retro.cases.map((row) => {
              const rate = ratio(row.recovered, row.claim);
              return (
                <tr key={row.code} className="hover:bg-[#F8FBFF]">
                  <td className="px-2.5 py-[6px]">
                    <div className="font-medium truncate">{row.debtor}</div>
                    <div className="text-[10px] text-[#9A9A9A] truncate">{row.code + " · " + row.closedAt + " 结案"}</div>
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums">{wan(row.claim)}</td>
                  <td className="px-2 py-[6px] text-right tabular-nums" style={{ color: rate >= 80 ? C.green : rate > 0 ? C.amber : C.red }}>
                    {row.recovered > 0 ? wan(row.recovered) : "0"}
                  </td>
                  <td className="px-2 py-[6px]">
                    <Meter value={rate} color={rate >= 80 ? C.green : rate > 0 ? C.amber : C.red} />
                  </td>
                  <td className="px-2 py-[6px] text-right tabular-nums text-[#4A4A4A]">{row.durationDays} 天</td>
                  <td className="px-2 py-[6px]">
                    <Pill text={row.outcome} color={outcomeColor(row.outcome)} />
                  </td>
                  <td className="px-2 py-[6px] text-[10px] text-[#4A4A4A] truncate">
                    {row.failReason ?? (row.clauseIssues.length > 0 ? row.clauseIssues.join("、") : "—")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border border-[#E6E6E6] bg-white p-3">
        <SectionHead
          title="决策台账"
          hint={"已留痕 " + ledger.length + " 条 · 起诉 / 暂缓 / 核销 / 审批"}
          action={<span className="text-[10px] text-[#9A9A9A]">「导出台账」可下载 CSV 交审计</span>}
        />
        <table className="w-full text-[11px] table-fixed">
          <thead>
            <tr className="text-[10px] text-[#8A8A8A] bg-[#FAFAFA] border-b border-[#E6E6E6]">
              <th className="text-left font-medium px-2 py-[7px] w-[11%]">日期</th>
              <th className="text-left font-medium px-2 py-[7px] w-[11%]">类别</th>
              <th className="text-left font-medium px-2 py-[7px] w-[26%]">对象</th>
              <th className="text-left font-medium px-2 py-[7px] w-[11%]">动作</th>
              <th className="text-right font-medium px-2 py-[7px] w-[10%]">金额</th>
              <th className="text-left font-medium px-2 py-[7px] w-[8%]">决策人</th>
              <th className="text-left font-medium px-2 py-[7px] w-[15%]">备注</th>
              <th className="text-left font-medium px-2 py-[7px] w-[8%]">案号</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F2F2]">
            {ledger.map((row, index) => (
              <tr key={row.at + row.target + index} className="hover:bg-[#F8FBFF]">
                <td className="px-2 py-[6px] tabular-nums text-[#4A4A4A]">{row.at}</td>
                <td className="px-2 py-[6px] text-[#4A4A4A]">{row.kind}</td>
                <td className="px-2 py-[6px] truncate font-medium">{row.target}</td>
                <td className="px-2 py-[6px]">
                  <Pill text={row.action} color={row.action === "暂缓起诉" ? C.amber : row.action === "驳回" ? C.red : C.blue} />
                </td>
                <td className="px-2 py-[6px] text-right tabular-nums">{wan(row.amount)}</td>
                <td className="px-2 py-[6px] text-[#4A4A4A]">{row.by}</td>
                <td className="px-2 py-[6px] text-[10px] text-[#9A9A9A] truncate">{row.note || "—"}</td>
                <td className="px-2 py-[6px] text-[10px] text-[#9A9A9A] truncate">{row.caseCode || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {ledger.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-[#9A9A9A]">暂无决策记录</div>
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
    <div className="h-full flex flex-col bg-[#F7F8FA]">
      <header className="shrink-0 px-4 pt-3 pb-2 bg-white border-b border-[#E6E6E6]">
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4" style={{ color: C.blue }} />
              <h1 className="text-[15px] font-semibold leading-none">法务驾驶舱</h1>
              <Pill text="总部法务" color={C.blue} />
            </div>
            <p className="mt-1 text-[10px] text-[#8A8A8A]">
              {"合同准入 → 立案 → 审理 → 执行 → 回款全链路 · 数据截止 " + (loadedAt || "—")}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-md border border-[#E6E6E6] px-2 py-1">
              <span className="w-[5px] h-[5px] rounded-full" style={{ background: canDecide ? C.green : C.gray }} />
              <span className="text-[10px] text-[#4A4A4A]">{canDecide ? "法务总监 · 陈岚" : "主管视图 · 顾明远"}</span>
              <button
                type="button"
                onClick={() => onSwitchRole(canDecide ? "manager" : "approver")}
                className="text-[10px] text-[#007BE5] hover:underline cursor-pointer"
              >
                {canDecide ? "切回主管" : "切换为总监"}
              </button>
            </div>
            <button
              type="button"
              onClick={exportLedger}
              className="h-6 px-2 rounded-md border border-[#E6E6E6] text-[10px] text-[#4A4A4A] hover:bg-[#F6F6F6] cursor-pointer inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              导出台账
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="h-6 px-2 rounded-md border border-[#E6E6E6] text-[10px] text-[#4A4A4A] hover:bg-[#F6F6F6] cursor-pointer"
            >
              刷新
            </button>
          </div>
        </div>
        {payload ? (
          <div className="mt-2.5">
            <KpiStrip overview={payload.overview} />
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
                className="relative h-8 px-2.5 text-[11px] cursor-pointer transition-colors inline-flex items-center gap-1"
                style={{ color: active ? C.blue : "#4A4A4A", fontWeight: active ? 600 : 400 }}
              >
                {item.label}
                {badge !== null && badge > 0 ? (
                  <span
                    className="tabular-nums text-[9px] px-1 rounded-full leading-[13px]"
                    style={{
                      background: active ? C.blue + "14" : "#F0F0F0",
                      color: active ? C.blue : "#6B6B6B",
                    }}
                  >
                    {badge}
                  </span>
                ) : null}
                {active ? (
                  <span className="absolute left-2 right-2 -bottom-[1px] h-[2px] rounded-full" style={{ background: C.blue }} />
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {error ? (
          <div className="rounded-md border border-[#F3D6D4] bg-[#FDF3F2] px-3 py-2 text-[11px]" style={{ color: C.red }}>
            {error}
          </div>
        ) : null}
        {!payload && !error ? (
          <div className="py-16 text-center text-[11px] text-[#9A9A9A]">加载案件中…</div>
        ) : null}
        {payload ? (
          <>
            {tab === "overview" ? (
              <OverviewTab
                overview={payload.overview}
                canDecide={canDecide}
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
                onOpen={(contract) => setActiveContractId(contract.id)}
              />
            ) : null}
            {tab === "cases" ? (
              <CasesTab
                cases={payload.cases}
                stage={caseStage}
                onStageChange={setCaseStage}
                onOpenCase={onOpenCase}
              />
            ) : null}
            {tab === "collections" ? (
              <CollectionsTab collections={payload.collections} onOpenCase={onOpenCase} />
            ) : null}
            {tab === "risks" ? (
              <RisksTab risks={payload.overview.risks} onOpenCase={onOpenCase} />
            ) : null}
            {tab === "firms" ? <FirmsTab firms={payload.firms} canDecide={canDecide} /> : null}
            {tab === "retro" ? <RetroTab retro={payload.retro} ledger={payload.ledger} /> : null}
          </>
        ) : null}
      </div>

      {toast ? (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-6 z-[60] px-3 py-1.5 rounded-md text-[11px] text-white shadow-lg flex items-center gap-1.5"
          style={{ background: toast.tone === "error" ? C.red : "#1E1E1E" }}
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
          onClose={() => setActiveContractId(null)}
          onDecide={submitContract}
        />
      ) : null}
    </div>
  );
}

