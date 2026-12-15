import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Check, X } from "lucide-react";
import type { LegalDecisionItem } from "../../types/workflow";
import { DECISION_LABEL, ToneBadge, wan } from "./cockpitPrimitives";

export function CaseDecisionModal({
  item,
  canDecide,
  busy,
  onClose,
  onSubmit,
  onOpenCase,
}: {
  item: LegalDecisionItem;
  canDecide: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (item: LegalDecisionItem, approve: boolean, note: string) => Promise<string | null>;
  onOpenCase: (workflowId: string) => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNote("");
    setError(null);
  }, [item.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleAction = async (approve: boolean) => {
    setError(null);
    const trimmed = note.trim();
    if (!approve && trimmed.length < 3) {
      setError("驳回请填写具体原因或补充要求（至少 3 个字）");
      return;
    }
    const err = await onSubmit(item, approve, trimmed);
    if (err) {
      setError(err);
    } else {
      onClose();
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-center justify-center p-4">
      <div
        data-testid="case-decision-backdrop"
        className="absolute inset-0 bg-white/10 dark:bg-slate-950/15 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="审批事项详情"
        className="relative w-full max-w-[460px] rounded-2xl border border-t-border-strong bg-t-surface shadow-2xl overflow-hidden animate-panel-enter"
      >
        <header className="px-4 py-3 border-b border-t-border flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <ToneBadge
              text={DECISION_LABEL[item.kind]}
              tone={item.kind === "write_off" ? "muted" : item.kind === "fee" ? "warn" : "accent"}
            />
            <span className="text-[13px] font-semibold text-t-text truncate">{item.subject}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭审批弹窗"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="px-4 py-3.5 space-y-3">
          <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-t-border bg-t-subtle/70 p-3">
            <div>
              <div className="text-[11px] text-t-muted">关联编号</div>
              <div className="mt-1 text-xs font-mono tabular-nums text-t-text truncate">
                {item.refCode}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-t-muted">涉及金额</div>
              <div className="mt-1 text-xs font-semibold font-mono tabular-nums text-t-text">
                {wan(item.amount)} 万
              </div>
            </div>
            <div>
              <div className="text-[11px] text-t-muted">等待时长</div>
              <div className="mt-1 text-xs font-mono tabular-nums text-t-warn font-medium">
                {item.waitingDays} 天
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-t-border bg-t-surface p-3">
            <div className="text-[11px] font-medium text-t-muted">事项依据与说明</div>
            <p className="mt-1 text-xs leading-relaxed text-t-text-2">{item.reason}</p>
            {item.workflowId ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCase(item.workflowId as string);
                }}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-t-accent hover:underline cursor-pointer"
              >
                <span>查看对应案件工作台</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            ) : null}
          </div>

          <div>
            <label className="block text-[11px] font-medium text-t-text-2 mb-1">
              审批意见（驳回必填，批准选填）
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="例如：同意一次性和解，须 5 个工作日内到账 / 驳回，请补充财务核销凭证"
              className="w-full px-3 py-2 text-xs leading-[18px] rounded-xl border border-t-border-strong bg-t-input text-t-text placeholder:text-t-muted/80 outline-none focus:border-t-accent resize-none"
            />
            {error ? <p className="mt-1 text-[11px] text-t-danger">{error}</p> : null}
          </div>
        </div>

        <footer className="px-4 py-3 border-t border-t-border flex items-center justify-between gap-2 bg-t-subtle/40">
          {!canDecide ? (
            <span className="text-[11px] text-t-muted">仅法务总监（陈岚）可执行审批</span>
          ) : (
            <span className="text-[11px] text-t-muted">审批动作将自动记入决策台账</span>
          )}
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={!canDecide || busy}
              onClick={() => void handleAction(false)}
              className="h-8 px-3 rounded-lg text-xs border border-t-danger-border bg-t-surface text-t-danger hover:bg-t-danger-soft disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              驳回
            </button>
            <button
              type="button"
              disabled={!canDecide || busy}
              onClick={() => void handleAction(true)}
              className="h-8 px-3.5 rounded-lg text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              批准
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}
