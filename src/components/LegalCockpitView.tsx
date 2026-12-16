import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, Download, Eye, RefreshCw, Upload, UserCheck } from "lucide-react";
import { apiFetchJson } from "../utils/apiClient";
import type {
  LegalCaseRow,
  LegalClauseFix,
  LegalCollectionRow,
  LegalContract,
  LegalDecisionAction,
  LegalDecisionItem,
  LegalFirmPayload,
  LegalLedgerRow,
  LegalOverviewPayload,
  LegalRetroPayload,
  LegalRiskType,
  LitigationStage,
  WorkbenchRole,
} from "../types/workflow";
import { ACTION_LABEL, toneSoftStyle } from "./legal/cockpitPrimitives";
import { CaseDecisionModal } from "./legal/CaseDecisionModal";
import { DecisionDrawer } from "./legal/DecisionDrawer";
import { CasesTab, CollectionsTab, ContractsTab } from "./legal/IntakeAndCasesTabs";
import { OverviewTab } from "./legal/OverviewTab";
import { FirmsTab, RetroTab, RisksTab } from "./legal/RiskFirmRetroTabs";
import { OverlayScrollArea } from "./OverlayScrollArea";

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

type CockpitTab =
  | "overview"
  | "contracts"
  | "cases"
  | "collections"
  | "risks"
  | "firms"
  | "retro";

const TABS: { key: CockpitTab; label: string }[] = [
  { key: "overview", label: "总览" },
  { key: "contracts", label: "合同准入" },
  { key: "cases", label: "案件" },
  { key: "collections", label: "回款" },
  { key: "risks", label: "风险" },
  { key: "firms", label: "律所与费用" },
  { key: "retro", label: "复盘" },
];

const ROLE_DISPLAY: Record<WorkbenchRole, string> = {
  approver: "法务总监 · 陈岚",
  manager: "法务主管 · 林知远",
  executor: "执行人 · 顾明远",
};

function initialTab(): CockpitTab {
  if (typeof window === "undefined") return "overview";
  const value = new URLSearchParams(window.location.search).get("tab");
  return value === "contracts" ||
    value === "cases" ||
    value === "collections" ||
    value === "risks" ||
    value === "firms" ||
    value === "retro"
    ? value
    : "overview";
}

export default function LegalCockpitView({
  role,
  onOpenCase,
  onSwitchRole,
}: LegalCockpitViewProps) {
  const canDecide = role === "approver";
  const canEditClauses = role === "approver" || role === "manager";

  const [payload, setPayload] = useState<LegalPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<CockpitTab>(initialTab);
  const [caseStage, setCaseStage] = useState<LitigationStage | "all">("all");
  const [riskType, setRiskType] = useState<LegalRiskType | "all">("all");
  const [activeContractId, setActiveContractId] = useState<string | null>(null);
  const [activeDecisionItem, setActiveDecisionItem] = useState<LegalDecisionItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyClause, setBusyClause] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState("");
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetchJson<LegalPayload>(
        "/api/legal/overview",
        undefined,
        "法务数据加载失败"
      );
      setPayload(data);
      setError(null);
      setLoadedAt(
        new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
      );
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
            ? `已批准起诉，生成案件 ${result.workflowId}，可在「案件」页进入工作台`
            : `决策已记录：${ACTION_LABEL[action]}`,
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
    async (item: LegalDecisionItem, approve: boolean, note: string) => {
      setBusy(true);
      try {
        await apiFetchJson(
          "/api/legal/decision",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: item.id, approve, note }),
          },
          "审批提交失败"
        );
        await load();
        setToast({ text: `${approve ? "已批准" : "已驳回"}：${item.subject}`, tone: "ok" });
        return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "审批提交失败";
        setToast({ text: msg, tone: "error" });
        return msg;
      } finally {
        setBusy(false);
      }
    },
    [load]
  );

  const updateClauseFix = useCallback(
    async (clause: string, nextStatus: LegalClauseFix["status"]) => {
      setBusyClause(clause);
      try {
        await apiFetchJson(
          "/api/legal/clause-fix",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clause, status: nextStatus }),
          },
          "条款状态更新失败"
        );
        await load();
        setToast({ text: `条款「${clause}」已更新为${nextStatus}`, tone: "ok" });
      } catch (err) {
        setToast({
          text: err instanceof Error ? err.message : "条款状态更新失败",
          tone: "error",
        });
      } finally {
        setBusyClause(null);
      }
    },
    [load]
  );

  const activeContract =
    payload && activeContractId
      ? payload.contracts.find((contract) => contract.id === activeContractId) ?? null
      : null;

  const pendingContracts = payload
    ? payload.contracts.filter((contract) => !contract.decision && contract.advice !== "deferred")
        .length
    : 0;
  const urgentRisks = payload
    ? payload.overview.risks.filter((risk) => risk.level === "高").length
    : 0;
  const unarchivedCasesCount = payload
    ? payload.cases.filter((item) => !item.archived).length
    : 0;

  const badgeOf = (key: CockpitTab): number | null => {
    if (!payload) return null;
    if (key === "contracts") return pendingContracts;
    if (key === "cases") return unarchivedCasesCount;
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
      .map((cols) => cols.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `法务决策台账-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setToast({ text: `已导出 ${payload.ledger.length} 条决策记录`, tone: "ok" });
  };

  return (
    <div className="h-full flex flex-col bg-t-subtle text-t-text">
      <header className="shrink-0 px-4 sm:px-6 bg-t-surface border-b border-t-border flex flex-wrap items-center justify-between gap-2 min-h-[44px]">
        <nav
          role="tablist"
          aria-label="法务驾驶舱分区"
          className="flex items-center gap-1 overflow-x-auto"
        >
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
                className={`relative h-11 px-2.5 text-xs cursor-pointer transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  active
                    ? "text-t-accent font-semibold"
                    : "text-t-text-2 hover:text-t-text font-medium"
                }`}
              >
                <span>{item.label}</span>
                {badge !== null && badge > 0 ? (
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? "text-t-accent/85" : "text-t-muted"
                    }`}
                  >
                    {badge}
                  </span>
                ) : null}
                {active ? (
                  <span className="absolute left-2.5 right-2.5 bottom-0 h-[2px] rounded-full bg-t-accent" />
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 py-1.5 shrink-0">
          <div
            role="group"
            aria-label="驾驶舱角色切换"
            className="inline-flex items-center p-0.5 h-7 rounded-lg bg-t-elevated/85 border border-t-border/80 gap-0.5"
          >
            {role === "executor" ? (
              <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[6px] bg-t-surface text-t-text text-[11px] font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-white/10 whitespace-nowrap">
                <Upload className="w-3 h-3 text-t-text-2 shrink-0" />
                <span>{ROLE_DISPLAY.executor}</span>
              </span>
            ) : null}
            <button
              type="button"
              aria-pressed={role === "manager"}
              onClick={() => onSwitchRole("manager")}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[6px] text-[11px] transition-all cursor-pointer whitespace-nowrap ${
                role === "manager"
                  ? "bg-t-surface text-t-text font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-white/10"
                  : "text-t-text-3 hover:text-t-text font-medium"
              }`}
            >
              <Eye
                className={`w-3 h-3 shrink-0 ${
                  role === "manager" ? "text-t-text-2" : "text-t-muted"
                }`}
              />
              <span>{role === "manager" ? ROLE_DISPLAY.manager : "切回主管"}</span>
            </button>
            <button
              type="button"
              aria-pressed={role === "approver"}
              onClick={() => onSwitchRole("approver")}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-[6px] text-[11px] transition-all cursor-pointer whitespace-nowrap ${
                role === "approver"
                  ? "bg-t-surface text-t-text font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-white/10"
                  : "text-t-text-3 hover:text-t-text font-medium"
              }`}
            >
              <UserCheck
                className={`w-3 h-3 shrink-0 ${
                  role === "approver" ? "text-t-text-2" : "text-t-muted"
                }`}
              />
              <span>{role === "approver" ? ROLE_DISPLAY.approver : "切换为总监"}</span>
            </button>
          </div>

          {loadedAt ? (
            <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-t-muted">
              截止 {loadedAt}
            </span>
          ) : null}

          <button
            type="button"
            onClick={exportLedger}
            className="h-7 px-2.5 rounded-lg border border-t-border-strong/75 bg-t-surface text-[11px] font-medium text-t-text-2 hover:bg-t-elevated cursor-pointer inline-flex items-center gap-1 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出台账</span>
          </button>

          <button
            type="button"
            onClick={() => void load()}
            aria-label="刷新数据"
            title="刷新数据"
            className="h-7 px-2.5 rounded-lg border border-t-border-strong/75 bg-t-surface text-[11px] font-medium text-t-text-2 hover:bg-t-elevated cursor-pointer inline-flex items-center gap-1 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </header>

      <OverlayScrollArea className="flex-1" viewportClassName="px-4 sm:px-6 py-4">
        {error ? (
            <div
              className="mb-3 rounded-xl border px-3.5 py-2.5 text-xs"
              style={toneSoftStyle("danger")}
            >
              {error}
            </div>
          ) : null}

          {!payload && !error ? (
            <div className="py-16 text-center text-xs text-t-muted">加载法务数据中…</div>
          ) : null}

          {payload ? (
          <>
            {tab === "overview" ? (
              <OverviewTab
                overview={payload.overview}
                unarchivedCount={unarchivedCasesCount}
                canDecide={canDecide}
                onOpenContract={(contractId) => {
                  setActiveContractId(contractId);
                  setTab("contracts");
                }}
                onOpenDecisionItem={(item) => setActiveDecisionItem(item)}
                onPickStage={(stage) => {
                  setCaseStage(stage);
                  setTab("cases");
                }}
                onPickRiskType={(nextType) => {
                  setRiskType(nextType);
                  setTab("risks");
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
              <RisksTab
                risks={payload.overview.risks}
                selectedType={riskType}
                onTypeChange={setRiskType}
                onOpenCase={onOpenCase}
              />
            ) : null}
            {tab === "firms" ? (
              <FirmsTab
                firms={payload.firms}
                canDecide={canDecide}
                onOpenCase={onOpenCase}
              />
            ) : null}
            {tab === "retro" ? (
              <RetroTab
                retro={payload.retro}
                ledger={payload.ledger}
                canEditClauses={canEditClauses}
                busyClause={busyClause}
                onUpdateClauseFix={(clause, nextStatus) =>
                  void updateClauseFix(clause, nextStatus)
                }
              />
            ) : null}
          </>
        ) : null}
      </OverlayScrollArea>

      {toast && typeof document !== "undefined"
        ? createPortal(
            <div
              role="status"
              className={`fixed left-1/2 -translate-x-1/2 bottom-6 z-[9998] px-3.5 py-2 rounded-xl text-xs font-medium text-white shadow-lg flex items-center gap-1.5 border border-white/10 ${
                toast.tone === "error" ? "bg-t-danger" : "bg-t-cta"
              }`}
            >
              {toast.tone === "ok" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              <span>{toast.text}</span>
            </div>,
            document.body
          )
        : null}

      {activeContract ? (
        <DecisionDrawer
          contract={activeContract}
          canDecide={canDecide}
          busy={busy}
          onClose={() => setActiveContractId(null)}
          onDecide={submitContract}
          onOpenCase={onOpenCase}
        />
      ) : null}

      {activeDecisionItem ? (
        <CaseDecisionModal
          item={activeDecisionItem}
          canDecide={canDecide}
          busy={busy}
          onClose={() => setActiveDecisionItem(null)}
          onSubmit={submitCaseItem}
          onOpenCase={onOpenCase}
        />
      ) : null}
    </div>
  );
}
