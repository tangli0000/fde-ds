import { useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  FileWarning,
  Loader2,
  Receipt,
  Stamp,
  X,
} from 'lucide-react';
import type {
  GlobalExceptionKind,
  LitigationNodeActionPayload,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import { OverlayScrollArea } from './OverlayScrollArea';

interface GlobalExceptionDrawerProps {
  workflow: WorkflowItem;
  currentStep?: WorkflowStep | null;
  stateAttr: string;
  animClass: string;
  onClose: () => void;
  onExecuteLitigationAction: (
    workflowId: string,
    payload: LitigationNodeActionPayload
  ) => Promise<{ ok?: boolean; message?: string } | void>;
}

const EXCEPTION_MODES: Array<{
  kind: GlobalExceptionKind;
  label: string;
  hint: string;
  icon: typeof FileWarning;
}> = [
  {
    kind: 'withdraw_suit',
    label: '撤诉',
    hint: '任何环节可发起；未开庭可直接撤，已开庭须律师同意且涉律师费。',
    icon: FileWarning,
  },
  {
    kind: 'ad_hoc_repayment',
    label: '随时回款',
    hint: '判决前/执行中/终本后均可能到账，直达 015/020 核销。',
    icon: Banknote,
  },
  {
    kind: 'expense_or_refund_111',
    label: '111 报销/退费',
    hint: '走 111 报销流；多余诉讼费退回记为「退费」，不是回款。',
    icon: Receipt,
  },
  {
    kind: 'multi_scene_seal_009',
    label: '009 多场景用印',
    hint: '撤诉、执行立案、结案申请等复用 009 用印申请，不绑定立案节点。',
    icon: Stamp,
  },
];

export function GlobalExceptionDrawer({
  workflow,
  currentStep,
  stateAttr,
  animClass,
  onClose,
  onExecuteLitigationAction,
}: GlobalExceptionDrawerProps) {
  const [kind, setKind] = useState<GlobalExceptionKind>('withdraw_suit');
  const [detail, setDetail] = useState('');
  const [hearingStarted, setHearingStarted] = useState(false);
  const [isExcessFeeRefund, setIsExcessFeeRefund] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const activeMeta = EXCEPTION_MODES.find((m) => m.kind === kind) ?? EXCEPTION_MODES[0];
  const history = workflow.globalExceptions ?? [];

  const handleSubmit = async () => {
    const trimmed = detail.trim();
    if (!trimmed) {
      setFeedback({ tone: 'error', text: '请填写具体的例外说明或凭证依据（群聊口头不算事实）。' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onExecuteLitigationAction(workflow.id, {
        action: 'global_exception_trigger',
        kind,
        detail: trimmed,
        triggeredAtStepId: currentStep?.id,
        hearingStarted: kind === 'withdraw_suit' ? hearingStarted : undefined,
        isExcessFeeRefund: kind === 'expense_or_refund_111' ? isExcessFeeRefund : undefined,
      });
      setDetail('');
      setFeedback({
        tone: 'ok',
        text: res?.message || `${activeMeta.label}已登记留痕。`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : '登记全局例外失败',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="全局例外抽屉"
      data-testid="global-exception-drawer"
      data-popover-state={stateAttr}
      className={`origin-top-right absolute right-5 top-full mt-1.5 z-40 w-[min(560px,calc(100vw-2.5rem))] ${animClass}`}
    >
      <div className="rounded-2xl border border-t-border-strong/75 dark:border-white/[0.1] bg-t-surface/96 backdrop-blur-xl shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-t-border bg-t-subtle/85 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-t-text min-w-0">
            <FileWarning className="w-3.5 h-3.5 text-t-warn shrink-0" />
            <span className="truncate">全局例外插单（由你发起 · Agent 校验留痕）</span>
            <span className="font-mono text-[11px] font-normal tabular-nums text-t-muted shrink-0">
              已留痕 {history.length} 条
            </span>
          </div>
          <button
            type="button"
            aria-label="关闭全局例外抽屉"
            onClick={onClose}
            className="icon-anim-btn icon-anim-close p-1 rounded-md text-t-muted hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-3.5 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {EXCEPTION_MODES.map((item) => {
              const Icon = item.icon;
              const active = kind === item.kind;
              return (
                <button
                  key={item.kind}
                  type="button"
                  data-testid={`exception-kind-${item.kind}`}
                  onClick={() => {
                    setKind(item.kind);
                    setFeedback(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1 h-8 px-2 text-[11.5px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-t-accent-soft border-t-accent text-t-accent font-semibold'
                      : 'bg-t-surface border-t-border text-t-text-2 hover:text-t-text hover:bg-t-elevated'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="text-[11px] text-t-text-2 leading-relaxed">{activeMeta.hint}</div>

          {kind === 'withdraw_suit' && (
            <div className="space-y-1.5 text-[11px]">
              <label className="inline-flex items-center gap-2 text-t-text cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="exception-withdraw-hearing-started"
                  checked={hearingStarted}
                  onChange={(e) => setHearingStarted(e.target.checked)}
                  className="w-3.5 h-3.5 accent-t-accent"
                />
                <span>案件已开庭（勾选后标记「需律师同意且涉律师费」）</span>
              </label>
              <div className="text-t-warn flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  现行系统提示：撤诉后案件状态将直接变「完结」不可再跟进；T04 回款撤诉合并结案结清方案待确认。
                </span>
              </div>
            </div>
          )}

          {kind === 'expense_or_refund_111' && (
            <label className="inline-flex items-center gap-2 text-[11px] text-t-text cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="exception-refund-not-repayment"
                checked={isExcessFeeRefund}
                onChange={(e) => setIsExcessFeeRefund(e.target.checked)}
                className="w-3.5 h-3.5 accent-t-accent"
              />
              <span>多余诉讼费退回（严格记为「退费」，不记为合同回款）</span>
            </label>
          )}

          <div className="space-y-1.5">
            <textarea
              rows={2}
              aria-label="全局例外说明"
              data-testid="exception-detail-input"
              value={detail}
              onChange={(e) => {
                setDetail(e.target.value);
                if (feedback) setFeedback(null);
              }}
              placeholder={
                kind === 'withdraw_suit'
                  ? '填写撤诉原因、律师确认凭证及当前节点依据...'
                  : kind === 'ad_hoc_repayment'
                  ? '填写到账银行流水号、金额及付款方（直达 015/020 核销）...'
                  : kind === 'expense_or_refund_111'
                  ? '填写 111 报销/退费事由、费用金额及法院退费凭证...'
                  : '填写本次多场景 009 用印的文件名、份数及使用场景（撤诉/强执/结案）...'
              }
              className="w-full px-3 py-2 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border-strong/70 rounded-lg focus:outline-none focus:border-t-accent"
            />

            {feedback && (
              <div
                data-testid="exception-feedback"
                className={`text-[11px] flex items-start gap-1.5 ${
                  feedback.tone === 'error' ? 'text-t-danger' : 'text-t-ok'
                }`}
              >
                {feedback.tone === 'error' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-t-muted truncate">
                由你本人提交 · 触发节点：{currentStep ? `第 ${currentStep.index} 站` : '任意节点'}（提交后 Agent 校验留痕）
              </span>
              <button
                type="button"
                data-testid="exception-submit-btn"
                disabled={busy}
                onClick={() => void handleSubmit()}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>由我提交「{activeMeta.label}」</span>
              </button>
            </div>
          </div>

          {history.length > 0 && (
            <div className="pt-2.5 border-t border-t-border/70">
              <div className="text-[11px] font-semibold text-t-muted mb-1.5">
                已提交例外记录（人发起 · Agent 已校验留痕）
              </div>
              <OverlayScrollArea
                autoHeight
                className="-mx-3.5"
                viewportClassName="max-h-[160px] pl-3.5 pr-5 divide-y divide-t-border/50"
              >
                {history.map((rec) => (
                  <div key={rec.id} className="py-1.5 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-t-text truncate">{rec.summary}</span>
                      <span className="font-mono text-t-muted shrink-0">
                        提交人：{rec.actorName} · {rec.at}
                      </span>
                    </div>
                    <div className="text-t-text-2 leading-snug break-words">{rec.detail}</div>
                  </div>
                ))}
              </OverlayScrollArea>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
