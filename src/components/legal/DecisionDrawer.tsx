import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { ArrowRight, Gavel, Scale, X } from "lucide-react";
import type { LegalContract, LegalDecisionAction } from "../../types/workflow";
import {
  ACTION_LABEL,
  EvidenceDots,
  ToneBadge,
  toneColor,
  toneSoftStyle,
  wan,
} from "./cockpitPrimitives";
import { OverlayScrollArea } from "../OverlayScrollArea";

export function DecisionDrawer({
  contract,
  canDecide,
  busy,
  onClose,
  onDecide,
  onOpenCase,
}: {
  contract: LegalContract;
  canDecide: boolean;
  busy: boolean;
  onClose: () => void;
  onDecide: (action: LegalDecisionAction, note: string) => Promise<string | null>;
  onOpenCase: (workflowId: string) => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mandatory = contract.advice === "mandatory" && !contract.decision;
  const closed = Boolean(contract.decision) && contract.decision?.action !== "defer";

  useEffect(() => {
    setNote("");
    setError(null);
  }, [contract.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const submit = async (action: LegalDecisionAction) => {
    setError(null);
    if (action !== "sue" && note.trim().length < 4) {
      setError(action === "settle" ? "不诉需写明特批理由与替代方案" : "暂缓需写明原因与复核安排");
      return;
    }
    const message = await onDecide(action, note.trim());
    if (message) setError(message);
  };

  const field = (label: string, value: ReactNode, toneClass?: string) => (
    <div className="min-w-0">
      <dt className="text-[11px] text-t-muted leading-none">{label}</dt>
      <dd
        className={`mt-1 text-xs font-mono tabular-nums leading-none truncate ${
          toneClass ?? "text-t-text"
        }`}
      >
        {value}
      </dd>
    </div>
  );

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex justify-end">
      <div
        data-testid="decision-drawer-backdrop"
        className="absolute inset-0 bg-white/10 dark:bg-slate-950/15 backdrop-blur-sm"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="合同准入决策"
        className="relative w-[460px] max-w-full h-full bg-t-surface border-l border-t-border-strong/70 shadow-[-12px_0_36px_-8px_rgba(15,23,42,0.12)] dark:shadow-2xl flex flex-col animate-panel-enter"
      >
        <header className="px-4 py-3 border-b border-t-border flex items-start gap-2.5 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-t-accent shrink-0" />
              <span className="text-[13px] font-semibold truncate text-t-text">
                {contract.customer}
              </span>
              <ToneBadge
                text={mandatory ? "强制起诉" : closed ? "已决策" : "建议起诉"}
                tone={mandatory ? "danger" : closed ? "muted" : "accent"}
              />
            </div>
            <div className="mt-1 text-[11px] text-t-muted font-mono truncate">
              {contract.code} · <span className="font-sans">{contract.contractName}</span> ·{" "}
              <span className="font-sans">{contract.jurisdiction}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭决策抽屉"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-t-muted hover:text-t-text hover:bg-t-elevated cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <OverlayScrollArea className="flex-1" viewportClassName="px-4 py-3.5 space-y-4">
          <section>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-3">
              {field("本金", `${wan(contract.principal)} 万`)}
              {field(
                "逾期",
                `${contract.overdueDays} 天`,
                contract.overdueDays >= 730 ? "text-t-danger font-semibold" : undefined
              )}
              {field(
                "时效剩余",
                `${contract.limitationDaysLeft} 天`,
                contract.limitationDaysLeft <= 90
                  ? "text-t-danger font-semibold"
                  : contract.limitationDaysLeft <= 180
                  ? "text-t-warn font-semibold"
                  : undefined
              )}
              {field("担保", contract.guarantee ?? "无")}
              {field("客户评级", `${contract.customerRating} 级`)}
              {field("证据完整度", `${contract.evidenceScore} / 100`)}
              {field("预计回收率", `${contract.recoveryRate}%`)}
              {field("诉讼成本", `${wan(contract.costEstimate)} 万`)}
              {field(
                "净回收估算",
                `${wan(Math.round((contract.principal * contract.recoveryRate) / 100 - contract.costEstimate))} 万`,
                "text-t-ok font-semibold"
              )}
            </dl>
          </section>

          <section className="rounded-xl border border-t-border bg-t-subtle/60 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-t-text-2">证据清单</span>
              <EvidenceDots items={contract.evidenceItems} />
            </div>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {contract.evidenceItems.map((item) => (
                <li key={item.name} className="flex items-center gap-1.5 text-[11px]">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      item.present ? "bg-t-ok" : "bg-t-border-strong"
                    }`}
                  />
                  <span className={item.present ? "text-t-text-2" : "text-t-muted"}>
                    {item.name}
                  </span>
                </li>
              ))}
            </ul>
            {contract.evidenceGaps.length > 0 ? (
              <p className="mt-2 text-[11px] leading-[16px] text-t-danger">
                缺：{contract.evidenceGaps.join("、")}，将直接影响举证与保全
              </p>
            ) : null}
          </section>

          <section>
            <div className="text-[11px] font-semibold text-t-text-2 mb-2">催收轨迹</div>
            <ol className="space-y-2">
              {contract.collectionTrail.map((step) => (
                <li key={step.at + step.channel} className="flex items-start gap-2">
                  <span
                    className={`mt-[5px] w-1.5 h-1.5 rounded-full shrink-0 ${
                      step.broken ? "bg-t-danger" : "bg-t-accent"
                    }`}
                  />
                  <span className="w-[70px] shrink-0 text-[11px] text-t-muted font-mono tabular-nums">
                    {step.at}
                  </span>
                  <span className="w-[56px] shrink-0 text-[11px] text-t-text-2">
                    {step.channel}
                  </span>
                  <span
                    className={`flex-1 text-[11px] leading-[16px] ${
                      step.broken ? "text-t-danger font-medium" : "text-t-text-3"
                    }`}
                  >
                    {step.result}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section
            className="rounded-xl border px-3 py-2.5"
            style={toneSoftStyle(mandatory ? "danger" : "accent")}
          >
            <div
              className="text-[11px] font-semibold"
              style={{ color: toneColor(mandatory ? "danger" : "accent") }}
            >
              {mandatory
                ? `命中强制起诉规则 ${contract.triggers.join(" / ")}`
                : `评分 ${contract.score} 分（建议线 70）`}
            </div>
            <p className="mt-1 text-[11px] leading-[16px] text-t-text-2">{contract.reason}</p>
            {contract.triageRouteHint ? (
              <p className="mt-1.5 pt-1.5 border-t border-t-border/60 text-[10.5px] leading-[15px] font-mono text-t-text-3">
                口径：{contract.triageRouteHint}
              </p>
            ) : null}
          </section>

          {contract.decision ? (
            <section className="rounded-xl border border-t-border px-3 py-2.5 bg-t-subtle">
              <div className="text-[11px] text-t-muted">决策记录</div>
              <div className="mt-1 text-xs font-medium text-t-text">
                {ACTION_LABEL[contract.decision.action]} · {contract.decision.by} ·{" "}
                <span className="font-mono tabular-nums">{contract.decision.at}</span>
              </div>
              {contract.decision.note ? (
                <p className="mt-1 text-[11px] leading-[16px] text-t-text-3">
                  {contract.decision.note}
                </p>
              ) : null}
              {contract.caseWorkflowId ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCase(contract.caseWorkflowId as string);
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-t-accent hover:underline cursor-pointer"
                >
                  <span>进入案件工作台 {contract.caseWorkflowId}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              ) : null}
            </section>
          ) : null}
        </OverlayScrollArea>

        <footer className="border-t border-t-border px-4 py-3 space-y-2 bg-t-surface shrink-0">
          {error ? <div className="text-[11px] text-t-danger">{error}</div> : null}
          {!closed ? (
            <>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder={
                  mandatory ? "特批不诉需说明理由与替代方案" : "决策意见：暂缓须写原因与复核日期"
                }
                className="w-full px-3 py-2 text-xs leading-[18px] rounded-xl border border-t-border-strong bg-t-input text-t-text placeholder:text-t-muted/80 outline-none focus:border-t-accent resize-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canDecide || busy}
                  onClick={() => void submit("sue")}
                  className="flex-1 h-8 rounded-lg text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Gavel className="w-3.5 h-3.5" />
                  批准起诉
                </button>
                {!mandatory ? (
                  <button
                    type="button"
                    disabled={!canDecide || busy}
                    onClick={() => void submit("defer")}
                    className="h-8 px-3 rounded-lg text-xs border border-t-border-strong bg-t-surface text-t-text-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-t-elevated transition-colors"
                  >
                    暂缓
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={!canDecide || busy}
                  onClick={() => void submit("settle")}
                  className="h-8 px-3 rounded-lg text-xs border border-t-border-strong bg-t-surface text-t-text-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer hover:bg-t-elevated transition-colors"
                >
                  {mandatory ? "特批不诉" : "转调解"}
                </button>
              </div>
              {!canDecide ? (
                <div className="text-[11px] text-t-muted">
                  当前身份不可决策，切换到法务总监后可提交
                </div>
              ) : null}
            </>
          ) : (
            <div className="text-[11px] text-t-muted">该合同已完成决策，动作已入库留痕</div>
          )}
        </footer>
      </aside>
    </div>,
    document.body
  );
}
