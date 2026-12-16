import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, FileText, Gavel, RefreshCw, Scale, ShieldAlert, X } from "lucide-react";
import type { WorkflowItem } from "../../types/workflow";
import { ToneBadge, toneColor, toneSoftStyle, wan } from "./cockpitPrimitives";
import { OverlayScrollArea } from "../OverlayScrollArea";

export function GlobalExceptionsModal({
  workflow,
  onClose,
  onTriggerAction,
}: {
  workflow: WorkflowItem;
  onClose: () => void;
  onTriggerAction: (actionTitle: string, note: string) => void;
}) {
  const [selectedKind, setSelectedKind] = useState<"withdrawal" | "repayment" | "reimbursement" | "sealing">("withdrawal");
  const [note, setNote] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleExecute = () => {
    const titles = {
      withdrawal: "全局例外：随时撤诉/撤案",
      repayment: "全局例外：回款认领/核销",
      reimbursement: "全局例外：诉讼费报销 (111)",
      sealing: "全局例外：应急用印申请 (009)",
    };
    const actionName = titles[selectedKind];
    onTriggerAction(actionName, note.trim() || "常规例外登记");
    setToast(`已成功触发 ${actionName} 并记录台账`);
    setTimeout(() => {
      onClose();
    }, 800);
  };

  if (typeof document === "undefined") return null;

  const entryLabel =
    workflow.litigationEntry === "entry_2_auto_910d"
      ? "入口二 · 系统自动发起 (910天到期)"
      : "入口一 · 业务经理主动发起 (自行催收无果)";

  const triageText = workflow.triageDecision
    ? `${workflow.triageDecision.reason}（阈值 ¥${workflow.triageDecision.thresholdYuan.toLocaleString()}，金额 ¥${workflow.deductedArrearsAmount?.toLocaleString() ?? 0}）`
    : "标准法务主轨（直连派所或门店自诉）";

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-white/10 dark:bg-slate-950/20 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局例外与双时间线管理"
        className="relative w-[620px] max-w-full max-h-[85vh] bg-t-surface border border-t-border-strong/80 rounded-2xl shadow-[0_24px_56px_-12px_rgba(15,23,42,0.22)] dark:shadow-2xl flex flex-col animate-panel-enter overflow-hidden"
      >
        <header className="px-5 py-3.5 border-b border-t-border flex items-center justify-between gap-3 bg-t-subtle/50 shrink-0">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-t-accent shrink-0" />
            <span className="text-[13.5px] font-semibold text-t-text">
              全局例外与双时间线控制台 · {workflow.code}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <OverlayScrollArea className="flex-1" viewportClassName="p-5 space-y-4">
          {workflow.voidedApplication ? (
            <section
              className="rounded-xl border p-3.5 space-y-1"
              style={toneSoftStyle("danger")}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: toneColor("danger") }}>
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>本次申请已作废 · 可重新发起</span>
              </div>
              <p className="text-[11.5px] text-t-text-2">
                原因：{workflow.voidedApplication.reason}（由 {workflow.voidedApplication.by} 于 {workflow.voidedApplication.at} 标记作废）。合同未被锁死，可再次发起。
              </p>
            </section>
          ) : null}

          <section className="rounded-xl border border-t-border bg-t-subtle/50 p-3.5 space-y-2">
            <div className="text-[11.5px] font-semibold text-t-text">当前案件分诊与入口属性</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
              <div className="rounded-lg bg-t-surface px-3 py-2 border border-t-border">
                <div className="text-[10.5px] text-t-muted">入口来源</div>
                <div className="font-medium text-t-text mt-0.5 truncate">{entryLabel}</div>
              </div>
              <div className="rounded-lg bg-t-surface px-3 py-2 border border-t-border">
                <div className="text-[10.5px] text-t-muted">6000 分诊门控</div>
                <div className="font-medium text-t-text mt-0.5 truncate">{triageText}</div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-t-border bg-t-surface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-t-text">双时间线引擎状态 (To-Be §7)</span>
              <ToneBadge text="双轨并行" tone="accent" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11.5px]">
              <div className="rounded-lg border border-t-border bg-t-subtle/40 p-3 space-y-1">
                <div className="font-medium text-t-text">判决书链路 (Judgment Chain)</div>
                <p className="text-[11px] text-t-muted leading-[16px]">
                  判决书日期 → 送达回证 → 15日上诉期 → 生效 → 履行期届满（约 20 天）→ 触发强执提醒。
                </p>
                <div className="pt-1 text-[10.5px] font-mono text-t-accent">
                  状态：正常计时（未超 20 天）
                </div>
              </div>
              <div className="rounded-lg border border-t-border bg-t-subtle/40 p-3 space-y-1">
                <div className="font-medium text-t-text">调解书独立线 (Mediation Chain)</div>
                <p className="text-[11px] text-t-muted leading-[16px]">
                  读取调解书约定还款日 → 新时间线 → 到期未还 + 3天缓冲 → 提醒强执（提前还款/欠款归零即截断）。
                </p>
                <div className="pt-1 text-[10.5px] font-mono text-t-ok">
                  状态：截断规则生效中（按期履约或未触发）
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-t-border bg-t-surface p-3.5 space-y-3">
            <div className="text-[11.5px] font-semibold text-t-text">随时插入全局例外 (R0–R7)</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { key: "withdrawal" as const, label: "撤诉/撤案", desc: "钱清/和解/改主意" },
                { key: "repayment" as const, label: "回款核销", desc: "法院/直接打款认领" },
                { key: "reimbursement" as const, label: "诉讼费报销", desc: "OA 报销流程汇聚" },
                { key: "sealing" as const, label: "应急用印", desc: "随时提用印申请" },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSelectedKind(item.key)}
                  className={`rounded-xl p-2.5 text-left border transition-all cursor-pointer ${
                    selectedKind === item.key
                      ? "bg-t-accent-soft text-t-accent border-t-accent-border font-semibold shadow-xs"
                      : "bg-t-subtle/50 text-t-text-2 border-t-border hover:bg-t-elevated"
                  }`}
                >
                  <div className="text-xs">{item.label}</div>
                  <div className="text-[10px] text-t-muted mt-0.5 truncate">{item.desc}</div>
                </button>
              ))}
            </div>

            <div className="space-y-1.5 pt-1">
              <label className="block text-[11px] font-medium text-t-text-2">
                例外登记说明与备注
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="请填写例外触发原因、凭证编号或对方沟通结果..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-t-border-strong bg-t-input text-t-text placeholder:text-t-muted/80 outline-none focus:border-t-accent resize-none"
              />
            </div>
          </section>
        </OverlayScrollArea>

        <footer className="border-t border-t-border px-5 py-3 flex items-center justify-between bg-t-subtle/60 shrink-0">
          {toast ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-t-ok">
              <Check className="w-4 h-4" />
              <span>{toast}</span>
            </div>
          ) : (
            <span className="text-[11px] text-t-muted">
              所有全局例外动作均实时写进诉讼日志与审计台账
            </span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3.5 rounded-lg text-xs font-medium border border-t-border bg-t-surface text-t-text-2 hover:bg-t-elevated cursor-pointer transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleExecute}
              className="h-8 px-4 rounded-lg text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover cursor-pointer transition-colors shadow-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              确认触发例外
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}
