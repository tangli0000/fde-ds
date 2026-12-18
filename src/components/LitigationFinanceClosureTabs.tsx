import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RotateCcw,
} from 'lucide-react';
import type {
  CaseClosureLabel,
  CourtPoolReceipt,
  JudgmentOutcomeKind,
  LitigationNodeActionPayload,
  WorkflowItem,
} from '../types/workflow';
import { CustomSelect } from './CustomSelect';

export type P2GateTabId = '012' | '014' | '020' | '024';

interface LitigationFinanceClosureTabsProps {
  activeTab: P2GateTabId;
  workflow: WorkflowItem;
  busy: boolean;
  onRunAction: (payload: LitigationNodeActionPayload) => Promise<void>;
}

const JUDGMENT_KIND_OPTIONS: Array<{ value: JudgmentOutcomeKind; label: string }> = [
  { value: 'full_win', label: '全额胜诉（122 → 015 回款）' },
  { value: 'partial_win', label: '部分胜诉（保留「裁判未支持」债权）' },
  { value: 'mediation', label: '调解书（阶段同记 014 · 独立 +3 天缓冲链）' },
  { value: 'loss', label: '败诉（121 → 推 500 减免 / 502 分摊人工审批）' },
];

const RECEIPT_SOURCE_OPTIONS: Array<{ value: CourtPoolReceipt['source']; label: string }> = [
  { value: 'court_pool', label: '法院回款池（016/017）' },
  { value: 'defendant_company', label: '被告直接打至我司账户（015）' },
  { value: 'court_refund_mixed', label: '法院执行款/退费并入账户（016）' },
];

const CLOSURE_LABEL_OPTIONS: Array<{ value: CaseClosureLabel; label: string }> = [
  { value: 'closed_settled', label: '结案结清（024 直接写回）' },
  { value: 'closed_unsettled', label: '结案未结清（保留余额·严禁标经营结清）' },
  { value: 'terminated_reward_pool', label: '023 终本入 501 悬赏池（停监控·保余额）' },
];

export function LitigationFinanceClosureTabs({
  activeTab,
  workflow,
  busy,
  onRunAction,
}: LitigationFinanceClosureTabsProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const defaultArrears = workflow.deductedArrearsAmount ?? 50000;

  // 012 state
  const [feeType012, setFeeType012] = useState<'litigation_fee' | 'attorney_fee'>('litigation_fee');
  const [arrears012, setArrears012] = useState(String(defaultArrears));

  // 014 state
  const [judgmentKind, setJudgmentKind] = useState<JudgmentOutcomeKind>('partial_win');
  const [docDate014, setDocDate014] = useState(todayIso);
  const [repaymentDueDate014, setRepaymentDueDate014] = useState(() =>
    new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10)
  );
  const [claimAmount014, setClaimAmount014] = useState(String(defaultArrears));
  const [supportedAmount014, setSupportedAmount014] = useState(
    String(Math.round(defaultArrears * 0.8))
  );
  const [paidBefore014, setPaidBefore014] = useState(false);
  const [allocation502Note, setAllocation502Note] = useState('');

  // 017-020 state
  const [serialNo017, setSerialNo017] = useState(`BANK-${workflow.code}-001`);
  const [amount017, setAmount017] = useState(String(Math.round(defaultArrears * 0.7)));
  const [receivedDate017, setReceivedDate017] = useState(todayIso);
  const [source017, setSource017] = useState<CourtPoolReceipt['source']>('court_pool');

  // 023-025 state
  const [closureLabel024, setClosureLabel024] = useState<CaseClosureLabel>('closed_unsettled');
  const [lawyerFeedback024, setLawyerFeedback024] = useState(false);
  const [arrears024, setArrears024] = useState(String(defaultArrears));
  const [judgmentAmt024, setJudgmentAmt024] = useState(String(defaultArrears));
  const [recoveredAmt024, setRecoveredAmt024] = useState(String(Math.round(defaultArrears * 0.8)));
  const [negativeArrears025, setNegativeArrears025] = useState('-3200');

  useEffect(() => {
    const base = workflow.deductedArrearsAmount ?? 50000;
    setArrears012(String(base));
    setClaimAmount014(String(base));
    setSupportedAmount014(String(Math.round(base * 0.8)));
    setSerialNo017(`BANK-${workflow.code}-001`);
    setAmount017(String(Math.round(Math.max(1000, base * 0.7))));
    setArrears024(String(base));
    setJudgmentAmt024(String(base));
    setRecoveredAmt024(String(Math.round(base * 0.8)));
  }, [workflow.id, workflow.code, workflow.deductedArrearsAmount]);

  if (activeTab === '012') {
    return (
      <div data-testid="gate-panel-012" className="space-y-3 text-xs">
        <div className="text-[11px] text-t-text-2 leading-relaxed">
          012 规则：律师费与诉讼费分开审批（111）；缴费前强制校验系统欠款——若已回款归零（≤0），立即停缴并提醒审批人决定，同步推送负责律师。
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-t-text">费用类型（独立审批流）</span>
            <CustomSelect
              ariaLabel="012 费用类型"
              size="sm"
              value={feeType012}
              options={[
                { value: 'litigation_fee', label: '诉讼费独立审批流（111）' },
                { value: 'attorney_fee', label: '律师费独立审批流（111）' },
              ]}
              onChange={(v) => setFeeType012(v as 'litigation_fee' | 'attorney_fee')}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`fee-012-arrears-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              当前系统欠款（元，输入 0 模拟已回款拦截）
            </label>
            <input
              id={`fee-012-arrears-${workflow.id}`}
              data-testid="fee-012-arrears-input"
              type="number"
              value={arrears012}
              onChange={(e) => setArrears012(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
        </div>
        <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-t-muted">
            校验通过后触发 111 独立审批，欠款 ≤ 0 将立即停缴并提醒
          </span>
          <button
            type="button"
            data-testid="fee-012-check-btn"
            disabled={busy}
            onClick={() =>
              void onRunAction({
                action: 'payment_fee_012_guard',
                feeType: feeType012,
                systemArrears: Number(arrears012),
              })
            }
            className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            执行 012 缴费前欠款校验
          </button>
        </div>
      </div>
    );
  }

  if (activeTab === '014') {
    const existingOutcome = workflow.judgmentOutcome;
    return (
      <div data-testid="gate-panel-014" className="space-y-3 text-xs">
        <div className="text-[11px] text-t-text-2 leading-relaxed">
          014 规则：判决与调解系统同记 014，事后计时严格分开（判决按文书日期起算 20 天；调解按约定还款日 +3 天缓冲）；121 败诉仅推 500/502 单据与金额（不算比例、一律人工审批）；部分胜诉未支持金额保留债权并标「裁判未支持」。
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-t-text">014 审理分流结果</span>
            <CustomSelect
              ariaLabel="014 审理结果"
              size="sm"
              value={judgmentKind}
              options={JUDGMENT_KIND_OPTIONS}
              onChange={(v) => setJudgmentKind(v as JudgmentOutcomeKind)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`doc-date-014-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              文书载明日期（非阶段更新时间）
            </label>
            <input
              id={`doc-date-014-${workflow.id}`}
              data-testid="judgment-014-doc-date"
              type="date"
              value={docDate014}
              onChange={(e) => setDocDate014(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor={`claim-014-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              原诉请/系统欠款金额（元）
            </label>
            <input
              id={`claim-014-${workflow.id}`}
              data-testid="judgment-014-claim"
              type="number"
              value={claimAmount014}
              onChange={(e) => setClaimAmount014(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>

          {judgmentKind === 'mediation' ? (
            <div className="space-y-1">
              <label htmlFor={`repay-014-${workflow.id}`} className="text-[11px] font-medium text-t-text">
                调解书约定还款日（独立 +3 天缓冲起点）
              </label>
              <input
                id={`repay-014-${workflow.id}`}
                data-testid="judgment-014-repayment-due"
                type="date"
                value={repaymentDueDate014}
                onChange={(e) => setRepaymentDueDate014(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
              />
            </div>
          ) : judgmentKind !== 'loss' ? (
            <div className="space-y-1">
              <label htmlFor={`support-014-${workflow.id}`} className="text-[11px] font-medium text-t-text">
                裁判支持金额（元）
              </label>
              <input
                id={`support-014-${workflow.id}`}
                data-testid="judgment-014-supported"
                type="number"
                value={supportedAmount014}
                onChange={(e) => setSupportedAmount014(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
              />
            </div>
          ) : (
            <div className="space-y-1">
              <label htmlFor={`loss-502-${workflow.id}`} className="text-[11px] font-medium text-t-text">
                502 分摊推送备注（仅推单据，不算比例）
              </label>
              <input
                id={`loss-502-${workflow.id}`}
                data-testid="judgment-014-loss-note"
                type="text"
                value={allocation502Note}
                onChange={(e) => setAllocation502Note(e.target.value)}
                placeholder="例如：因退场单未签举证不足，推销管与财务人工审批"
                className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
              />
            </div>
          )}
        </div>

        {judgmentKind !== 'loss' && (
          <label className="flex items-center gap-2 text-[11.5px] text-t-text-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={paidBefore014}
              onChange={(e) => setPaidBefore014(e.target.checked)}
              className="w-3.5 h-3.5 accent-t-accent cursor-pointer"
            />
            <span>客户到期前已足额还款（勾选后截断强执提醒链）</span>
          </label>
        )}

        {existingOutcome && (
          <div className="px-3 py-2.5 rounded-lg bg-t-subtle/60 border border-t-border text-[11px] space-y-1">
            <div className="font-semibold text-t-text">
              当前已登记 014 结果：<span className="font-mono">{existingOutcome.kind}</span>
              （文书日 <span className="font-mono tabular-nums">{existingOutcome.docDate}</span>）
            </div>
            {existingOutcome.unsupportedTag && (
              <div className="text-t-warn">
                未支持债权{' '}
                <span className="font-mono tabular-nums">
                  ¥{(existingOutcome.unsupportedClaimAmount ?? 0).toLocaleString()}
                </span>{' '}
                · 已标「{existingOutcome.unsupportedTag}」（保留债权，不得直接结清）
              </div>
            )}
            {existingOutcome.lossReliefPush && (
              <div className="text-t-danger">
                121 败诉推送：500 减免{' '}
                <span className="font-mono tabular-nums">
                  ¥{existingOutcome.lossReliefPush.relief500Amount.toLocaleString()}
                </span>{' '}
                · {existingOutcome.lossReliefPush.allocation502Note}
              </div>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-t-muted">
            {existingOutcome
              ? `已登记 ${existingOutcome.docDate} 审理结果，重新提交将更新分流`
              : '核对文书日期与支持金额后提交，自动分流后续节点'}
          </span>
          <button
            type="button"
            data-testid="judgment-014-submit"
            disabled={busy}
            onClick={() =>
              void onRunAction({
                action: 'judgment_014_record',
                kind: judgmentKind,
                docDate: docDate014,
                repaymentDueDate: judgmentKind === 'mediation' ? repaymentDueDate014 : undefined,
                claimAmount: Number(claimAmount014),
                supportedAmount:
                  judgmentKind === 'full_win'
                    ? Number(claimAmount014)
                    : judgmentKind === 'loss'
                    ? 0
                    : Number(supportedAmount014),
                paidBeforeDeadline: paidBefore014,
                allocation502Note: allocation502Note.trim() || undefined,
              })
            }
            className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            登记 014 审理结果并分流
          </button>
        </div>
      </div>
    );
  }

  if (activeTab === '020') {
    const receipts = workflow.courtReceipts ?? [];
    const plans = workflow.paymentAllocations ?? [];
    return (
      <div data-testid="gate-panel-020" className="space-y-3 text-xs">
        <div className="text-[11px] text-t-text-2 leading-relaxed">
          017–020 规则：法院回款池原始流水以「流水号|金额|到账日」唯一键防重且锁定不可改；020 跨合同拆分严格按「老合同优先（签署日升序）」核销，金额守恒、超额差额挂「待认领」，须财务确认后正式入账。
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor={`pool-serial-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              017 银行流水号（唯一键）
            </label>
            <input
              id={`pool-serial-${workflow.id}`}
              data-testid="pool-017-serial"
              type="text"
              value={serialNo017}
              onChange={(e) => setSerialNo017(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`pool-amt-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              到账金额（元）
            </label>
            <input
              id={`pool-amt-${workflow.id}`}
              data-testid="pool-017-amount"
              type="number"
              value={amount017}
              onChange={(e) => setAmount017(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`pool-date-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              到账日期
            </label>
            <input
              id={`pool-date-${workflow.id}`}
              data-testid="pool-017-date"
              type="date"
              value={receivedDate017}
              onChange={(e) => setReceivedDate017(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-t-text">回款路径</span>
            <CustomSelect
              ariaLabel="017 回款路径"
              size="sm"
              value={source017}
              options={RECEIPT_SOURCE_OPTIONS}
              onChange={(v) => setSource017(v as CourtPoolReceipt['source'])}
            />
          </div>
        </div>

        <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-t-muted">
            登记后锁定流水唯一键，按签署日升序自动生成拆账方案
          </span>
          <button
            type="button"
            data-testid="pool-017-register-btn"
            disabled={busy}
            onClick={() =>
              void onRunAction({
                action: 'court_pool_017_register',
                serialNo: serialNo017,
                amount: Number(amount017),
                receivedDate: receivedDate017,
                source: source017,
                caseCode: workflow.code,
              })
            }
            className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            登记 017 法院回款池并生成老合同优先拆账
          </button>
        </div>

        {receipts.length > 0 && (
          <div className="pt-3 border-t border-t-border/70 space-y-2.5">
            <div className="text-[11px] font-medium text-t-muted">
              已登记回款与拆账记录（<span className="font-mono tabular-nums">{receipts.length}</span>）
            </div>
            {receipts.map((rec) => {
              const plan = plans.find((p) => p.receiptUniqueKey === rec.uniqueKey);
              return (
                <div
                  key={rec.uniqueKey}
                  data-testid={`receipt-row-${rec.serialNo}`}
                  className="p-2.5 rounded-lg border border-t-border bg-t-subtle/40 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Lock className="w-3 h-3 text-t-muted shrink-0" />
                      <span className="font-mono font-semibold text-t-text truncate">
                        {rec.uniqueKey}
                      </span>
                    </div>
                    {rec.financeConfirmed ? (
                      <span className="inline-flex items-center gap-1 text-t-ok font-medium shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>财务已确认入账（020）</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`confirm-020-${rec.serialNo}`}
                        disabled={busy}
                        onClick={() =>
                          void onRunAction({
                            action: 'allocation_020_confirm',
                            receiptUniqueKey: rec.uniqueKey,
                          })
                        }
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        财务确认入账（020）
                      </button>
                    )}
                  </div>

                  {plan && (
                    <div className="space-y-1 text-[11px]">
                      <div className="grid grid-cols-4 gap-2 text-t-muted border-b border-t-border/60 pb-1">
                        <span>合同（老优先）</span>
                        <span className="text-right">核销前</span>
                        <span className="text-right">本次分摊</span>
                        <span className="text-right">核销后</span>
                      </div>
                      {plan.lines.map((line) => (
                        <div
                          key={line.contractCode}
                          className="grid grid-cols-4 gap-2 font-mono tabular-nums text-t-text"
                        >
                          <span className="truncate" title={`${line.contractCode} · 签 ${line.signedDate}`}>
                            {line.contractCode}
                          </span>
                          <span className="text-right">¥{line.arrearsBefore.toLocaleString()}</span>
                          <span className="text-right font-semibold text-t-accent">
                            ¥{line.allocatedAmount.toLocaleString()}
                          </span>
                          <span className="text-right">¥{line.arrearsAfter.toLocaleString()}</span>
                        </div>
                      ))}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-t-border/60 text-t-text-2">
                        <span>
                          金额守恒：{plan.amountConserved ? '通过' : '异常'} · 实收{' '}
                          <span className="font-mono tabular-nums">
                            ¥{plan.totalReceived.toLocaleString()}
                          </span>
                        </span>
                        {plan.suspenseUnclaimedAmount > 0 && (
                          <span className="text-t-warn font-semibold font-mono tabular-nums">
                            超额差额挂「待认领」：¥{plan.suspenseUnclaimedAmount.toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // activeTab === '024' (023 终本 + 024 直接写回 + 025 负欠款自动调账与回滚)
  const adjustments = workflow.revenueAdjustments ?? [];
  return (
    <div data-testid="gate-panel-024" className="space-y-4 text-xs">
      {/* 023 / 024 Closure Write-Back */}
      <div className="space-y-3">
        <div className="text-[11px] text-t-text-2 leading-relaxed">
          023/024 规则：遵循「律师先说、系统再动」，严禁因系统欠款归零自动结案；状态直接写回（不再生成阶段更新申请单），状态标签与账务分支严格解耦；终本入 501 悬赏池并停监控，余额保留严禁标经营结清。
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-t-text">024 结案状态标签</span>
            <CustomSelect
              ariaLabel="024 结案状态标签"
              size="sm"
              value={closureLabel024}
              options={CLOSURE_LABEL_OPTIONS}
              onChange={(v) => setClosureLabel024(v as CaseClosureLabel)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`close-arrears-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              当前系统欠款（元，决定账务分支）
            </label>
            <input
              id={`close-arrears-${workflow.id}`}
              data-testid="closure-024-arrears"
              type="number"
              value={arrears024}
              onChange={(e) => setArrears024(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`close-judge-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              判决金额（元，用于差额预警校验）
            </label>
            <input
              id={`close-judge-${workflow.id}`}
              type="number"
              value={judgmentAmt024}
              onChange={(e) => setJudgmentAmt024(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={`close-rec-${workflow.id}`} className="text-[11px] font-medium text-t-text">
              累计实回金额（元）
            </label>
            <input
              id={`close-rec-${workflow.id}`}
              type="number"
              value={recoveredAmt024}
              onChange={(e) => setRecoveredAmt024(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-[11.5px] text-t-text cursor-pointer select-none">
          <input
            type="checkbox"
            data-testid="closure-024-lawyer-feedback"
            checked={lawyerFeedback024}
            onChange={(e) => setLawyerFeedback024(e.target.checked)}
            className="w-3.5 h-3.5 accent-t-accent cursor-pointer"
          />
          <span>已收到律师主动结案反馈/终本裁定凭证（未勾选将触发防误结案拦截）</span>
        </label>

        <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-t-muted">
            遵循「律师先说、系统再动」，核验后直接写回结案状态
          </span>
          <button
            type="button"
            data-testid="closure-024-submit"
            disabled={busy}
            onClick={() =>
              void onRunAction({
                action: 'closure_024_update',
                closureLabel: closureLabel024,
                triggeredByLawyerFeedback: lawyerFeedback024,
                systemArrears: Number(arrears024),
                judgmentAmount: Number(judgmentAmt024),
                recoveredAmount: Number(recoveredAmt024),
              })
            }
            className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            直接写回 024 结案状态
          </button>
        </div>
      </div>

      {/* 025 Agent Revenue Auto-Adjustment & Rollback */}
      <div className="pt-3 border-t border-t-border space-y-2.5">
        <div className="text-[11.5px] font-semibold text-t-text">
          025 Agent 后台营收自动调账（仅系统欠款为负触发 · 免事前审批 · 可按案回滚）
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-t-muted whitespace-nowrap">系统欠款（元）</span>
            <input
              type="number"
              aria-label="025 系统欠款数值"
              data-testid="revenue-025-arrears-input"
              value={negativeArrears025}
              onChange={(e) => setNegativeArrears025(e.target.value)}
              className="w-36 h-9 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
            />
          </div>
          <button
            type="button"
            data-testid="revenue-025-execute-btn"
            disabled={busy}
            onClick={() =>
              void onRunAction({
                action: 'revenue_025_adjust',
                mode: 'execute',
                systemArrears: Number(negativeArrears025),
              })
            }
            className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            执行 025 负欠款转违约金调平
          </button>
        </div>

        {adjustments.length > 0 && (
          <div className="divide-y divide-t-border/60 border-t border-t-border/60 pt-1">
            {adjustments.map((rec) => (
              <div
                key={rec.id}
                data-testid={`rev-025-row-${rec.id}`}
                className="py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-mono tabular-nums text-t-text">
                    原欠款 ¥{rec.originalArrears.toLocaleString()} → 转违约金 ¥
                    {rec.transferredPenalty.toLocaleString()} → 调平 ¥{rec.adjustedArrears}
                  </div>
                  <div className="text-t-muted">
                    {rec.id} · {rec.agentVersion} · {rec.adjustedAt}
                    {rec.rolledBack && rec.rolledBackAt ? ` · 已于 ${rec.rolledBackAt} 回滚` : ''}
                  </div>
                </div>
                {rec.rolledBack ? (
                  <span className="inline-flex items-center gap-1 text-t-warn font-medium whitespace-nowrap shrink-0">
                    <AlertTriangle className="w-3 h-3" />
                    <span>已按案回滚</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid={`rollback-025-${rec.id}`}
                    disabled={busy}
                    onClick={() =>
                      void onRunAction({
                        action: 'revenue_025_adjust',
                        mode: 'rollback',
                        recordId: rec.id,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-t-danger border border-t-danger-border bg-t-danger-soft/60 hover:bg-t-danger-soft rounded cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>按案回滚</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
