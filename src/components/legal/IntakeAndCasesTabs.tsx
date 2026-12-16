import { useMemo, useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import type {
  LegalCaseRow,
  LegalCollectionRow,
  LegalContract,
  LegalQueue,
  LitigationStage,
} from "../../types/workflow";
import {
  ACTION_LABEL,
  CockpitSearchInput,
  CockpitSortSelect,
  Dot,
  EvidenceDots,
  KpiCell,
  Meter,
  PrecisionDonutSvg,
  STAGE_LABELS,
  STAGE_SEQUENCE,
  ToneBadge,
  levelTone,
  ratio,
  toneColor,
  toneSoftStyle,
  wan,
} from "./cockpitPrimitives";
import type { CockpitTone } from "./cockpitPrimitives";

const QUEUE_META: { key: LegalQueue; label: string; tone: CockpitTone }[] = [
  { key: "mandatory", label: "强制起诉", tone: "danger" },
  { key: "recommend", label: "建议起诉", tone: "accent" },
  { key: "pending", label: "暂缓观察", tone: "warn" },
  { key: "decided", label: "已决策", tone: "muted" },
];

function queueOf(contract: LegalContract): LegalQueue {
  if (contract.advice === "deferred") return "pending";
  if (contract.decision) return "decided";
  if (contract.advice === "mandatory") return "mandatory";
  return "recommend";
}

export function ContractsTab({
  contracts,
  canDecide,
  onOpen,
}: {
  contracts: LegalContract[];
  canDecide: boolean;
  onOpen: (contract: LegalContract) => void;
}) {
  const [queue, setQueue] = useState<LegalQueue | "all">("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"default" | "score" | "principal" | "limitation">("default");

  const counts = useMemo(() => {
    const map: Record<LegalQueue, { count: number; amount: number }> = {
      mandatory: { count: 0, amount: 0 },
      recommend: { count: 0, amount: 0 },
      pending: { count: 0, amount: 0 },
      decided: { count: 0, amount: 0 },
    };
    contracts.forEach((contract) => {
      const key = queueOf(contract);
      map[key].count += 1;
      map[key].amount += contract.principal;
    });
    return map;
  }, [contracts]);

  const rows = useMemo(() => {
    const order: Record<LegalQueue, number> = { mandatory: 0, recommend: 1, pending: 2, decided: 3 };
    const qLower = query.trim().toLowerCase();
    return contracts
      .filter((contract) => queue === "all" || queueOf(contract) === queue)
      .filter((contract) => {
        if (!qLower) return true;
        return (
          contract.customer.toLowerCase().includes(qLower) ||
          contract.code.toLowerCase().includes(qLower) ||
          contract.contractName.toLowerCase().includes(qLower)
        );
      })
      .sort((a, b) => {
        if (sortBy === "score") return b.score - a.score;
        if (sortBy === "principal") return b.principal - a.principal;
        if (sortBy === "limitation") return a.limitationDaysLeft - b.limitationDaysLeft;
        const diff = order[queueOf(a)] - order[queueOf(b)];
        return diff !== 0 ? diff : b.score - a.score;
      });
  }, [contracts, queue, query, sortBy]);

  const totalPrincipal = rows.reduce((n, item) => n + item.principal, 0);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setQueue("all")}
          className={`h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            queue === "all"
              ? "bg-t-accent-soft text-t-accent border-t-accent-border font-semibold"
              : "bg-t-surface text-t-text-2 border-t-border hover:bg-t-elevated"
          }`}
        >
          全部 <span className="font-mono tabular-nums">{contracts.length}</span>
        </button>
        {QUEUE_META.map((meta) => {
          const active = queue === meta.key;
          const stat = counts[meta.key];
          return (
            <button
              key={meta.key}
              type="button"
              onClick={() => setQueue(meta.key)}
              className={`h-7 px-2.5 rounded-lg text-xs border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                active
                  ? "font-semibold"
                  : "bg-t-surface text-t-text-2 border-t-border hover:bg-t-elevated"
              }`}
              style={active ? toneSoftStyle(meta.tone) : undefined}
            >
              <Dot tone={meta.tone} />
              <span>{meta.label}</span>
              <span className="font-mono tabular-nums font-semibold">{stat.count}</span>
              <span className="font-mono tabular-nums text-t-muted">{wan(stat.amount)}万</span>
            </button>
          );
        })}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <CockpitSearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索客户、合同号或名称..."
            ariaLabel="搜索准入合同"
          />
          <CockpitSortSelect
            value={sortBy}
            onChange={setSortBy}
            ariaLabel="准入合同排序"
            options={[
              { value: "default", label: "队列优先级" },
              { value: "limitation", label: "时效最紧迫" },
              { value: "principal", label: "本金从高到低" },
              { value: "score", label: "评分从高到低" },
            ]}
          />
          <span className="text-[11px] text-t-muted font-mono tabular-nums">
            {rows.length} 份 · {wan(totalPrincipal)} 万
          </span>
          {!canDecide ? (
            <span className="text-[11px] font-medium text-t-accent">仅总监可决策</span>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border border-t-border bg-t-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 bg-t-subtle/80 border-b border-t-border">
                <th className="text-left font-medium px-3.5 py-2.5 w-[25%]">客户 / 合同</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">本金(万)</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[8%]">逾期</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[8%]">时效</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[8%]">证据</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[10%]">命中规则</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[6%]">评分</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[9%]">建议</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[9%]">状态</th>
                <th className="text-right font-medium px-3.5 py-2.5 w-[8%]">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {rows.map((contract) => {
                const q = queueOf(contract);
                const meta = QUEUE_META.find((m) => m.key === q);
                const rowTone: CockpitTone = meta?.tone ?? "muted";
                const urgent = contract.limitationDaysLeft <= 90;
                return (
                  <tr
                    key={contract.id}
                    data-contract-id={contract.id}
                    onClick={() => onOpen(contract)}
                    className="hover:bg-t-elevated/45 cursor-pointer transition-colors"
                  >
                    <td className="px-3.5 py-2.5">
                      <div className="min-w-0 leading-[18px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-semibold truncate text-t-text">
                            {contract.customer}
                          </span>
                          <span className="text-[11px] font-mono leading-none text-t-muted">
                            {contract.customerRating}
                          </span>
                        </div>
                        <div className="text-[11px] leading-[16px] text-t-muted truncate mt-0.5">
                          <span className="font-mono">{contract.code}</span> ·{" "}
                          {contract.contractName}
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-t-text">
                      {wan(contract.principal)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-t-text-2">
                      {contract.overdueDays} 天
                    </td>
                    <td
                      className={`px-2.5 py-2.5 text-right font-mono tabular-nums font-medium ${
                        urgent
                          ? "text-t-danger font-semibold"
                          : contract.limitationDaysLeft <= 180
                          ? "text-t-warn font-semibold"
                          : "text-t-text-2"
                      }`}
                    >
                      {contract.limitationDaysLeft} 天
                    </td>
                    <td className="px-2.5 py-2.5">
                      <EvidenceDots items={contract.evidenceItems} />
                    </td>
                    <td className="px-2.5 py-2.5">
                      {contract.triggers.length > 0 ? (
                        <span className="inline-flex flex-wrap gap-1">
                          {contract.triggers.map((code) => (
                            <span
                              key={code}
                              className="px-1.5 py-[0.5px] rounded text-[11px] font-mono leading-[16px] tabular-nums font-medium border"
                              style={toneSoftStyle("danger")}
                            >
                              {code}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-xs text-t-muted">—</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                      <span
                        className={`font-semibold ${
                          contract.score >= 70 ? "text-t-accent" : "text-t-text-2"
                        }`}
                      >
                        {contract.score}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5">
                      <ToneBadge
                        text={
                          contract.advice === "mandatory"
                            ? "强制"
                            : contract.advice === "deferred"
                            ? "暂缓"
                            : contract.advice === "sued"
                            ? "已诉"
                            : "建议"
                        }
                        tone={
                          contract.advice === "mandatory"
                            ? "danger"
                            : contract.advice === "deferred"
                            ? "warn"
                            : contract.advice === "sued"
                            ? "ok"
                            : "accent"
                        }
                      />
                    </td>
                    <td className="px-2.5 py-2.5">
                      {contract.decision ? (
                        <div className="min-w-0 leading-[18px]">
                          <div className="text-xs font-medium text-t-text-2 truncate">
                            {ACTION_LABEL[contract.decision.action]}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums leading-[16px] text-t-muted truncate">
                            {contract.decision.at}
                          </div>
                        </div>
                      ) : (
                        <span
                          className="text-xs font-medium"
                          style={{ color: toneColor(rowTone) }}
                        >
                          {q === "mandatory"
                            ? "待批准起诉"
                            : q === "pending"
                            ? "复核中"
                            : "待评估"}
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <span className="inline-flex items-center gap-0.5 text-xs font-medium text-t-accent hover:underline">
                        {contract.decision ? "查看" : canDecide ? "决策" : "查看"}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-t-muted">没有符合条件的准入合同</div>
        ) : null}
      </div>
    </div>
  );
}

export function CasesTab({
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
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"default" | "claim" | "dwell">("default");

  const rows = useMemo(() => {
    const qLower = query.trim().toLowerCase();
    return cases
      .filter((item) => (stage === "all" ? true : item.stage === stage))
      .filter((item) => (hideArchived ? !item.archived : true))
      .filter((item) => {
        if (!qLower) return true;
        return (
          item.debtor.toLowerCase().includes(qLower) ||
          item.code.toLowerCase().includes(qLower) ||
          item.court.toLowerCase().includes(qLower) ||
          item.lawFirm.toLowerCase().includes(qLower)
        );
      })
      .sort((a, b) => {
        if (sortBy === "claim") return b.claimAmount - a.claimAmount;
        if (sortBy === "dwell") return b.dwellDays - a.dwellDays;
        return 0;
      });
  }, [cases, stage, hideArchived, query, sortBy]);

  const totalClaim = rows.reduce((n, item) => n + item.claimAmount, 0);
  const totalRecovered = rows.reduce((n, item) => n + item.recoveredAmount, 0);
  const archivedCount = cases.filter((item) => item.archived).length;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onStageChange("all")}
          className={`h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            stage === "all"
              ? "bg-t-accent-soft text-t-accent border-t-accent-border font-semibold"
              : "bg-t-surface text-t-text-2 border-t-border hover:bg-t-elevated"
          }`}
        >
          全部 <span className="font-mono tabular-nums">{cases.length}</span>
        </button>
        {STAGE_SEQUENCE.map((item) => {
          const count = cases.filter((row) => row.stage === item).length;
          const active = stage === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => onStageChange(item)}
              className={`h-7 px-2.5 rounded-lg text-xs border cursor-pointer inline-flex items-center gap-1 transition-colors ${
                active
                  ? "bg-t-accent-soft text-t-accent border-t-accent-border font-semibold"
                  : "bg-t-surface text-t-text-2 border-t-border hover:bg-t-elevated"
              } ${count === 0 ? "opacity-50" : ""}`}
            >
              {STAGE_LABELS[item]}
              <span className="font-mono tabular-nums font-semibold">{count}</span>
            </button>
          );
        })}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <CockpitSearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索债务人、案号、法院..."
            ariaLabel="搜索诉讼案件"
          />
          <CockpitSortSelect
            value={sortBy}
            onChange={setSortBy}
            ariaLabel="案件排序"
            options={[
              { value: "default", label: "阶段与停留" },
              { value: "claim", label: "标的从高到低" },
              { value: "dwell", label: "停留天数从长到短" },
            ]}
          />
          <label className="inline-flex items-center gap-1 text-xs text-t-text-3 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={hideArchived}
              onChange={(event) => setHideArchived(event.target.checked)}
              className="w-3.5 h-3.5 accent-t-accent cursor-pointer"
            />
            隐藏已归档（<span className="font-mono tabular-nums">{archivedCount}</span>）
          </label>
          <span className="text-[11px] text-t-muted font-mono tabular-nums">
            标的 {wan(totalClaim)} 万 · 已回 {wan(totalRecovered)} 万
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-t-border bg-t-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 bg-t-subtle/80 border-b border-t-border">
                <th className="text-left font-medium px-3.5 py-2.5 w-[24%]">案号 / 债务人</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[8%]">阶段</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">标的(万)</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">已回款</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[10%]">回款进度</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[8%]">停留</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[13%]">下一步</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[10%]">律所 / 主办</th>
                <th className="text-right font-medium px-3.5 py-2.5 w-[9%]">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {rows.map((item) => {
                const rate =
                  item.claimAmount > 0
                    ? Math.round((item.recoveredAmount / item.claimAmount) * 100)
                    : 0;
                const slow = item.dwellDays > item.expectedDays;
                return (
                  <tr
                    key={item.id}
                    onClick={() => (item.workflowId ? onOpenCase(item.workflowId) : undefined)}
                    className={
                      item.workflowId
                        ? "hover:bg-t-elevated/45 cursor-pointer transition-colors"
                        : "opacity-75"
                    }
                  >
                    <td className="px-3.5 py-2.5">
                      <div className="min-w-0 leading-[18px]">
                        <div className="flex items-center gap-1.5">
                          <Dot tone={levelTone(item.riskLevel)} />
                          <span className="text-[13px] font-semibold truncate text-t-text">{item.debtor}</span>
                          {item.archived ? (
                            <span className="text-[11px] leading-[16px] text-t-muted">
                              · 归档
                            </span>
                          ) : null}
                          {item.relatedCount > 1 ? (
                            <span
                              className="text-[11px] font-mono leading-[16px] rounded px-1.5 border"
                              style={toneSoftStyle("accent")}
                            >
                              关联 {item.relatedCount}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] leading-[16px] text-t-muted truncate mt-0.5 pl-3">
                          <span className="font-mono">{item.code}</span> · {item.court}
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5">
                      <span className="text-xs text-t-text-2">{STAGE_LABELS[item.stage]}</span>
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-t-text">
                      {wan(item.claimAmount)}
                    </td>
                    <td
                      className={`px-2.5 py-2.5 text-right font-mono tabular-nums ${
                        item.recoveredAmount > 0 ? "text-t-ok font-semibold" : "text-t-muted"
                      }`}
                    >
                      {item.recoveredAmount > 0 ? wan(item.recoveredAmount) : "—"}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Meter
                          value={rate}
                          tone={rate >= 80 ? "ok" : rate >= 40 ? "accent" : "warn"}
                          label={`${rate}%`}
                        />
                      </div>
                    </td>
                    <td
                      className={`px-2.5 py-2.5 text-right font-mono tabular-nums ${
                        slow ? "text-t-danger font-semibold" : "text-t-text-2"
                      }`}
                    >
                      {item.dwellDays} / {item.expectedDays}
                    </td>
                    <td className="px-2.5 py-2.5 min-w-0 leading-[18px]">
                      <div className="text-xs font-medium text-t-text truncate">{item.currentStep}</div>
                      <div className="text-[11px] leading-[16px] text-t-muted truncate">
                        {item.postJudgmentTag
                          ? item.postJudgmentTag
                          : item.nextMilestone
                          ? `${item.nextMilestone.label} · ${item.nextMilestone.date}`
                          : item.enforcement ?? ""}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 min-w-0 leading-[18px]">
                      <div className="text-xs text-t-text-2 truncate">{item.lawFirm}</div>
                      <div className="text-[11px] leading-[16px] text-t-muted truncate">
                        {item.owner}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {item.workflowId ? (
                        <span className="inline-flex items-center gap-0.5 text-xs font-medium text-t-accent hover:underline">
                          工作台
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      ) : (
                        <span className="text-xs text-t-muted">仅画像</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-t-muted">没有匹配的诉讼案件</div>
        ) : null}
      </div>
    </div>
  );
}

export function CollectionsTab({
  collections,
  onOpenCase,
}: {
  collections: LegalCollectionRow[];
  onOpenCase: (workflowId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"gap" | "progress" | "judgment">("gap");
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);

  const judged = collections.reduce((n, row) => n + row.judgmentAmount, 0);
  const recovered = collections.reduce((n, row) => n + row.recoveredAmount, 0);
  const plan = collections.reduce((n, row) => n + row.nextPlanAmount, 0);
  const gap = Math.max(0, judged - recovered);
  const plannedCoverage = Math.min(gap, plan);
  const unplannedGap = Math.max(0, gap - plannedCoverage);
  const rate = judged > 0 ? Math.round((recovered / judged) * 100) : 0;
  const stall = collections.filter(
    (row) => row.nextPlanAt === null && row.recoveredAmount < row.judgmentAmount
  ).length;

  const structureSegments: Array<{
    key: string;
    label: string;
    value: number;
    tone: CockpitTone;
  }> = [
    { key: "recovered", label: "已回款", value: recovered, tone: "ok" },
    { key: "planned", label: "在途计划", value: plannedCoverage, tone: "accent" },
    { key: "unplanned", label: "无计划缺口", value: unplannedGap, tone: "danger" },
  ];

  const rows = useMemo(() => {
    const qLower = query.trim().toLowerCase();
    return collections
      .filter((row) => {
        if (!qLower) return true;
        return (
          row.debtor.toLowerCase().includes(qLower) ||
          row.code.toLowerCase().includes(qLower) ||
          row.measure.toLowerCase().includes(qLower)
        );
      })
      .sort((a, b) => {
        if (sortBy === "judgment") return b.judgmentAmount - a.judgmentAmount;
        if (sortBy === "progress") {
          const ra = a.judgmentAmount > 0 ? a.recoveredAmount / a.judgmentAmount : 0;
          const rb = b.judgmentAmount > 0 ? b.recoveredAmount / b.judgmentAmount : 0;
          return rb - ra;
        }
        return b.judgmentAmount - b.recoveredAmount - (a.judgmentAmount - a.recoveredAmount);
      });
  }, [collections, query, sortBy]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-t-border bg-t-surface overflow-hidden grid grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-t-border">
        {/* Left 4 Cols: Compact Precision Donut Breakdown (replaces full-width StackBar) */}
        <div className="col-span-12 xl:col-span-4 px-4 py-3 flex items-center gap-4 bg-t-subtle/35">
          <PrecisionDonutSvg
            segments={structureSegments}
            centerLabel="判决兑现率"
            centerValue={`${ratio(recovered, judged)}%`}
            size={104}
            strokeWidth={8.5}
            activeKey={hoveredBucket}
            onHoverKey={setHoveredBucket}
          />
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="text-[11.5px] font-semibold text-t-text leading-none">
              判决执行兑现结构
            </div>
            <ul className="space-y-1">
              {structureSegments.map((item) => {
                const active = hoveredBucket === item.key;
                return (
                  <li
                    key={item.key}
                    onMouseEnter={() => setHoveredBucket(item.key)}
                    onMouseLeave={() => setHoveredBucket(null)}
                    className={`flex items-center gap-1.5 px-1.5 py-0.5 -mx-1.5 rounded text-[11px] transition-colors cursor-default ${
                      active ? "bg-t-elevated/80" : "hover:bg-t-elevated/50"
                    }`}
                  >
                    <Dot tone={item.tone} />
                    <span className="text-t-text-2 truncate">{item.label}</span>
                    <span className="ml-auto font-mono tabular-nums font-semibold text-t-text">
                      {wan(item.value)}万
                    </span>
                    <span className="w-10 text-right font-mono tabular-nums text-[10.5px] text-t-muted">
                      {ratio(item.value, judged)}%
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Right 8 Cols: 4-Column Execution KPIs */}
        <div className="col-span-12 xl:col-span-8 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-t-border">
          <KpiCell
            label="已判决金额"
            value={wan(judged)}
            unit="万"
            hint={`${collections.length} 件已进入执行口径`}
          />
          <KpiCell
            label="已回款"
            value={wan(recovered)}
            unit="万"
            hint={`判决兑现率 ${rate}%`}
            tone="ok"
          />
          <KpiCell
            label="下批计划回款"
            value={wan(plan)}
            unit="万"
            hint={`剩余未回 ${wan(gap)} 万`}
            tone="accent"
          />
          <KpiCell
            label="执行停滞"
            value={String(stall)}
            unit="件"
            hint="无在途回款计划的案件"
            tone={stall > 0 ? "danger" : "ok"}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-t-muted">点击案件行可直接跳回工作台跟踪执行节点</span>
        <div className="flex items-center gap-2">
          <CockpitSearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索债务人、案号或执行措施..."
            ariaLabel="搜索回款案件"
          />
          <CockpitSortSelect
            value={sortBy}
            onChange={setSortBy}
            ariaLabel="回款排序"
            options={[
              { value: "gap", label: "未回缺口从高到低" },
              { value: "progress", label: "回款进度从高到低" },
              { value: "judgment", label: "判决金额从高到低" },
            ]}
          />
        </div>
      </div>

      <div className="rounded-xl border border-t-border bg-t-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-xs table-fixed">
            <thead>
              <tr className="text-[11px] text-t-text-3 bg-t-subtle/80 border-b border-t-border">
                <th className="text-left font-medium px-3.5 py-2.5 w-[23%]">债务人 / 案号</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[10%]">判决金额(万)</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[10%]">已回款(万)</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[12%]">进度</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[10%]">上次回款</th>
                <th className="text-left font-medium px-2.5 py-2.5 w-[10%]">下次计划</th>
                <th className="text-right font-medium px-2.5 py-2.5 w-[9%]">计划金额</th>
                <th className="text-left font-medium px-3.5 py-2.5 w-[16%]">执行措施</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-t-border">
              {rows.map((row) => {
                const progress =
                  row.judgmentAmount > 0
                    ? Math.round((row.recoveredAmount / row.judgmentAmount) * 100)
                    : 0;
                const paid = row.recoveredAmount >= row.judgmentAmount;
                return (
                  <tr
                    key={row.code}
                    onClick={() => (row.workflowId ? onOpenCase(row.workflowId) : undefined)}
                    className={
                      row.workflowId
                        ? "hover:bg-t-elevated/45 cursor-pointer transition-colors"
                        : ""
                    }
                  >
                    <td className="px-3.5 py-2.5 min-w-0 leading-[18px]">
                      <div className="text-[13px] font-semibold truncate text-t-text">{row.debtor}</div>
                      <div className="text-[11px] leading-[16px] text-t-muted truncate mt-0.5">
                        <span className="font-mono">{row.code}</span> · {STAGE_LABELS[row.stage]}
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-t-text">
                      {wan(row.judgmentAmount)}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-t-ok font-semibold">
                      {wan(row.recoveredAmount)}
                    </td>
                    <td className="px-2.5 py-2.5">
                      <Meter
                        value={progress}
                        tone={progress >= 80 ? "ok" : progress >= 40 ? "accent" : "warn"}
                        label={`${progress}%`}
                      />
                    </td>
                    <td className="px-2.5 py-2.5 text-xs text-t-text-2 font-mono tabular-nums">
                      {row.lastPaymentAt ?? "—"}
                    </td>
                    <td
                      className={`px-2.5 py-2.5 text-xs font-mono tabular-nums ${
                        row.nextPlanAt
                          ? "text-t-text-2 font-medium"
                          : paid
                          ? "text-t-muted"
                          : "text-t-danger font-semibold"
                      }`}
                    >
                      {row.nextPlanAt ?? (paid ? "—" : "无计划")}
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-xs text-t-text font-semibold">
                      {row.nextPlanAmount > 0 ? wan(row.nextPlanAmount) : "—"}
                    </td>
                    <td className="px-3.5 py-2.5 text-xs text-t-text-2 truncate">
                      {row.measure}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-t-muted">暂无匹配的判决回款数据</div>
        ) : null}
      </div>
    </div>
  );
}
