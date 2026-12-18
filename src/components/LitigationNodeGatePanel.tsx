import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  ShieldAlert,
  Stamp,
  Upload,
} from 'lucide-react';
import type {
  CourtReviewOutcome,
  LitigationNodeActionPayload,
  SupplementMissingType,
  WorkflowItem,
  WorkflowStep,
} from '../types/workflow';
import {
  getSupplementGuidance008,
  MANDATORY_FILING_DOCS_010,
  validateSupplementFeedback007,
} from '../mock/litigationRules';
import { CustomSelect } from './CustomSelect';
import {
  LitigationFinanceClosureTabs,
  type P2GateTabId,
} from './LitigationFinanceClosureTabs';

type GateTabId =
  | '005'
  | '007'
  | '009'
  | '010'
  | '011'
  | '012'
  | '013'
  | '014'
  | '020'
  | '024';

interface LitigationNodeGatePanelProps {
  workflow: WorkflowItem;
  focusedStep?: WorkflowStep | null;
  onExecuteLitigationAction: (
    workflowId: string,
    payload: LitigationNodeActionPayload
  ) => Promise<{ ok?: boolean; message?: string } | void>;
}

const MISSING_TYPE_OPTIONS: Array<{ value: SupplementMissingType; label: string }> = [
  { value: 'id_card', label: '身份证照片不全（号码缺失/截断）' },
  { value: 'contract_seal', label: '合同未盖章' },
  { value: 'exit_sheet_unsigned', label: '退场单未签' },
  { value: 'damage_sheet_unsigned', label: '定损单未签' },
  { value: 'other', label: '其他证据缺漏' },
];

const TAB_LABELS: Record<GateTabId, string> = {
  '005': '005 派所 R7',
  '007': '007-008 补件',
  '009': '009 用印 SLA',
  '010': '010 立案门禁',
  '011': '011 法院审核',
  '012': '012 缴费校验',
  '013': '013 传票附件',
  '014': '014 判决分流',
  '020': '017-020 回款拆账',
  '024': '023-025 结案调账',
};

function detectStepGates(step: WorkflowStep): GateTabId[] {
  const tag = step.stageTag || '';
  const title = step.title || '';
  const tabs: GateTabId[] = [];
  if (tag.startsWith('005') || title.includes('确认案件需求')) tabs.push('005');
  if (
    tag.startsWith('007') ||
    tag.startsWith('008') ||
    title.includes('补充资料') ||
    title.includes('补充对应资料')
  ) {
    tabs.push('007');
  }
  if (tag.startsWith('009') || tag.startsWith('028') || title.includes('用印')) tabs.push('009');
  if (tag.startsWith('010') || tag.startsWith('029') || title.includes('发起立案申请')) {
    tabs.push('010');
  }
  if (tag.startsWith('011') || title.includes('审核案件申请')) tabs.push('011');
  if (
    tag.startsWith('012') ||
    tag.startsWith('030') ||
    title.includes('缴费') ||
    title.includes('垫缴')
  ) {
    tabs.push('012');
  }
  if (tag.startsWith('013') || title.includes('传票')) tabs.push('013');
  if (
    tag.startsWith('014') ||
    title.includes('审理判决') ||
    title.includes('判决') ||
    title.includes('调解') ||
    title.includes('开庭')
  ) {
    tabs.push('014');
  }
  if (
    tag.startsWith('015') ||
    tag.startsWith('016') ||
    tag.startsWith('017') ||
    tag.startsWith('018') ||
    tag.startsWith('019') ||
    tag.startsWith('020') ||
    tag.startsWith('032') ||
    title.includes('回款') ||
    title.includes('领款') ||
    title.includes('核销')
  ) {
    tabs.push('020');
  }
  if (
    tag.startsWith('023') ||
    tag.startsWith('024') ||
    tag.startsWith('025') ||
    title.includes('终本') ||
    title.includes('结案') ||
    title.includes('营收') ||
    title.includes('调账')
  ) {
    tabs.push('024');
  }
  return tabs;
}

export function LitigationNodeGatePanel({
  workflow,
  focusedStep,
  onExecuteLitigationAction,
}: LitigationNodeGatePanelProps) {
  const availableTabs = useMemo<GateTabId[]>(() => {
    const found: GateTabId[] = [];
    for (const step of workflow.steps) {
      for (const g of detectStepGates(step)) {
        if (!found.includes(g)) found.push(g);
      }
    }
    return found;
  }, [workflow.steps]);

  const activeStepGate = useMemo<GateTabId | null>(() => {
    if (focusedStep) {
      const fromFocused = detectStepGates(focusedStep)[0];
      if (fromFocused) return fromFocused;
    }
    const frontier = workflow.steps.find(
      (s) =>
        s.status === 'active' ||
        s.status === 'blocked' ||
        s.status === 'stalled' ||
        s.status === 'rolled_back' ||
        s.status === 'awaiting_approval'
    );
    if (frontier) {
      const fromFrontier = detectStepGates(frontier)[0];
      if (fromFrontier) return fromFrontier;
    }
    return availableTabs[0] ?? null;
  }, [focusedStep, workflow.steps, availableTabs]);

  const [selectedTab, setSelectedTab] = useState<GateTabId | null>(activeStepGate);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(
    null
  );

  // 005 state
  const [fulfillmentCity, setFulfillmentCity] = useState('苏州');
  const [storeCity, setStoreCity] = useState('苏州');
  const [solePrimaryOnly, setSolePrimaryOnly] = useState(false);

  // 007-008 state
  const [missingType, setMissingType] = useState<SupplementMissingType>('exit_sheet_unsigned');
  const [supplementDetail, setSupplementDetail] = useState('');

  // 009 state
  const [sealKind, setSealKind] = useState<'seal' | 'borrow'>('seal');
  const [sealDocName, setSealDocName] = useState('民事起诉状及授权委托书');
  const [sealCopies, setSealCopies] = useState('3');
  const [borrowContractCode, setBorrowContractCode] = useState(
    workflow.linkedContracts?.[0]?.contractCode || 'HT-2024-0318'
  );
  const [borrowDefendant, setBorrowDefendant] = useState('恒昌智能装备有限公司');
  const [shippedDate, setShippedDate] = useState(() => {
    const d = new Date(Date.now() - 41 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });

  // 010 state
  const [checkedDocs010, setCheckedDocs010] = useState<string[]>([...MANDATORY_FILING_DOCS_010]);
  const [filingClaimAmount, setFilingClaimAmount] = useState(
    String(workflow.deductedArrearsAmount ?? 5120000)
  );
  const [contractSettlementAmount, setContractSettlementAmount] = useState(
    String(workflow.deductedArrearsAmount ?? 5120000)
  );

  // 011 state
  const [screenshotName, setScreenshotName] = useState('网上立案审核通过截图.png');
  const [newCourtName, setNewCourtName] = useState('被告住所地基层人民法院');

  // 013 state
  const [subpoenaFileName, setSubpoenaFileName] = useState(
    `法院开庭传票_${workflow.code}.pdf`
  );

  useEffect(() => {
    setSelectedTab(activeStepGate);
    setFeedback(null);
  }, [workflow.id, activeStepGate]);

  useEffect(() => {
    const defaultAmt = String(workflow.deductedArrearsAmount ?? 5120000);
    setFilingClaimAmount(defaultAmt);
    setContractSettlementAmount(defaultAmt);
    setBorrowContractCode(workflow.linkedContracts?.[0]?.contractCode || 'HT-2024-0318');
    setSubpoenaFileName(`法院开庭传票_${workflow.code}.pdf`);
  }, [workflow.id, workflow.code, workflow.deductedArrearsAmount, workflow.linkedContracts]);

  if (availableTabs.length === 0 || !selectedTab) return null;

  const currentTab: GateTabId = availableTabs.includes(selectedTab)
    ? selectedTab
    : availableTabs[0];

  const runAction = async (payload: LitigationNodeActionPayload) => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onExecuteLitigationAction(workflow.id, payload);
      if (res && res.ok === false) {
        setFeedback({ tone: 'warn', text: res.message || '门禁校验未通过，请补齐后重试。' });
      } else if (res?.message) {
        setFeedback({ tone: 'ok', text: res.message });
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : '操作执行失败，请检查必填项。',
      });
    } finally {
      setBusy(false);
    }
  };

  const guidance008 = getSupplementGuidance008(missingType);
  const sealSlaEval = (workflow.slaEvaluations ?? []).find(
    (e) => e.key === 'seal_to_filing_60d'
  );
  const step013 = workflow.steps.find(
    (s) => s.stageTag?.startsWith('013') || s.title.includes('传票')
  );

  return (
    <section
      data-testid="litigation-node-gate-panel"
      aria-label="诉讼节点规则门禁"
      className="w-full max-w-[min(96%,660px)] @[720px]/chat:max-w-[min(92%,880px)] rounded-2xl border border-t-border-strong/75 bg-t-surface overflow-hidden animate-panel-enter"
    >
      {/* Header + Segmented Gate Tabs */}
      <div className="px-4 py-2.5 bg-t-subtle/70 border-b border-t-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileCheck2 className="w-3.5 h-3.5 text-t-accent shrink-0" />
          <span className="text-[12px] font-semibold text-t-text whitespace-nowrap">
            诉讼节点规则门禁
          </span>
          <span aria-hidden="true" className="text-t-muted/50">
            ·
          </span>
          <span className="text-[11px] font-mono tabular-nums text-t-muted truncate">
            {workflow.code}
          </span>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto">
          {availableTabs.map((tabId) => {
            const active = tabId === currentTab;
            return (
              <button
                key={tabId}
                type="button"
                data-gate-tab={tabId}
                onClick={() => {
                  setSelectedTab(tabId);
                  setFeedback(null);
                }}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-t-surface text-t-accent border border-t-border-strong/80'
                    : 'text-t-text-3 hover:text-t-text hover:bg-t-elevated/70'
                }`}
              >
                {TAB_LABELS[tabId]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="p-4 space-y-3 text-xs">
        {currentTab === '005' && (
          <div data-testid="gate-panel-005" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-t-text-2">
              <span>
                005 律所接案确认：明确拒接或发现利益冲突触发 R7 顺延下一志愿；超时未回复仅提醒专员催办，绝不自动改派。
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="gate-005-fulfill" className="block text-[11px] text-t-muted">
                  合同履行地
                </label>
                <input
                  id="gate-005-fulfill"
                  type="text"
                  value={fulfillmentCity}
                  onChange={(e) => setFulfillmentCity(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="gate-005-store" className="block text-[11px] text-t-muted">
                  归属门店城市
                </label>
                <input
                  id="gate-005-store"
                  type="text"
                  value={storeCity}
                  onChange={(e) => setStoreCity(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
              <label className="flex items-end pb-1.5 gap-2 text-[11px] text-t-text-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={solePrimaryOnly}
                  onChange={(e) => setSolePrimaryOnly(e.target.checked)}
                  className="w-3.5 h-3.5 accent-t-accent cursor-pointer"
                />
                <span>仅主责律所（无备选志愿）</span>
              </label>
            </div>

            {fulfillmentCity.trim() !== storeCity.trim() && (
              <div className="text-[11px] text-t-warn">
                提示：合同履行地（{fulfillmentCity}）与门店（{storeCity}）不一致，按 003/005 规则须移交总部诉讼专员人工确认。
              </div>
            )}

            <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction({
                      action: 'dispatch_005_event',
                      event: 'explicit_reject',
                      fulfillmentCity,
                      storeCity,
                      solePrimaryOnly,
                    })
                  }
                  className="h-8 px-2.5 text-xs font-medium text-t-text-2 hover:text-t-text bg-t-subtle hover:bg-t-elevated border border-t-border rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                >
                  明确拒接 · R7 顺延
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction({
                      action: 'dispatch_005_event',
                      event: 'conflict_found',
                      fulfillmentCity,
                      storeCity,
                      solePrimaryOnly,
                    })
                  }
                  className="h-8 px-2.5 text-xs font-medium text-t-warn bg-t-warn-soft/70 hover:bg-t-warn-soft border border-t-border rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                >
                  发现利益冲突 · R7 顺延
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction({
                      action: 'dispatch_005_event',
                      event: 'timeout_no_reply',
                      fulfillmentCity,
                      storeCity,
                      solePrimaryOnly,
                    })
                  }
                  className="h-8 px-2.5 text-xs font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                >
                  超时未回 · 仅提醒专员
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction({
                    action: 'dispatch_005_event',
                    event: 'confirm_accept',
                    fulfillmentCity,
                    storeCity,
                  })
                }
                className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>确认接案（无利冲）</span>
              </button>
            </div>
          </div>
        )}

        {currentTab === '007' && (
          <div data-testid="gate-panel-007" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-t-text-2">
              <span>
                007/008 补件门禁：须逐条写清缺哪份文件、哪页或哪个章，严禁仅填「资料不全」。
              </span>
              <span className="font-mono tabular-nums font-semibold text-t-text">
                累计补件：{workflow.supplementCount ?? 0} 次（计入复盘）
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5 space-y-1">
                <label htmlFor="gate-007-type" className="block text-[11px] text-t-muted">
                  缺项分类（008 责任链）
                </label>
                <CustomSelect
                  id="gate-007-type"
                  ariaLabel="缺项分类"
                  value={missingType}
                  options={MISSING_TYPE_OPTIONS}
                  onChange={(val) => setMissingType(val as SupplementMissingType)}
                />
              </div>
              <div className="sm:col-span-7 space-y-1">
                <label htmlFor="gate-007-detail" className="block text-[11px] text-t-muted">
                  具体缺项说明（文件/页码/盖章项）
                </label>
                <input
                  id="gate-007-detail"
                  type="text"
                  value={supplementDetail}
                  onChange={(e) => setSupplementDetail(e.target.value)}
                  placeholder="例如：缺 HT-2024-0318 退场单客户签字页，需补物流单"
                  className="w-full h-9 px-3 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
            </div>

            <div className="text-[11px] text-t-text-2 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <span className="text-t-muted">建议补齐：</span>
                {guidance008.requiredMaterial}
              </span>
              <span>
                <span className="text-t-muted">责任链：</span>
                {guidance008.ownerChain}
              </span>
            </div>

            <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-t-muted">
                提交后计入补件次数并通知对应责任链补齐
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const v = validateSupplementFeedback007(supplementDetail);
                  if (!v.ok) {
                    setFeedback({ tone: 'error', text: v.error || '请写明具体缺失文件。' });
                    return;
                  }
                  void runAction({
                    action: 'supplement_007_request',
                    missingType,
                    detail: supplementDetail,
                  }).then(() => setSupplementDetail(''));
                }}
                className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <span>登记补件工单（补件数 +1）</span>
              </button>
            </div>

            {(workflow.supplementItems ?? []).length > 0 && (
              <div className="pt-2.5 border-t border-t-border/70 divide-y divide-t-border/60">
                {(workflow.supplementItems ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-t-text truncate">{item.detail}</div>
                      <div className="text-t-muted truncate">
                        责任链：{item.ownerChain} · {item.reportedAt}
                      </div>
                    </div>
                    {item.resolved ? (
                      <span className="text-t-ok font-medium whitespace-nowrap shrink-0">
                        已补齐
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction({ action: 'supplement_008_resolve', itemId: item.id })
                        }
                        className="px-2 py-1 text-[11px] font-medium text-t-accent hover:bg-t-accent-soft rounded cursor-pointer whitespace-nowrap shrink-0"
                      >
                        标记已补齐
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {currentTab === '009' && (
          <div data-testid="gate-panel-009" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-0.5 bg-t-subtle border border-t-border rounded-lg">
                <button
                  type="button"
                  onClick={() => setSealKind('seal')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    sealKind === 'seal'
                      ? 'bg-t-surface text-t-text shadow-2xs'
                      : 'text-t-text-3 hover:text-t-text'
                  }`}
                >
                  用印申请（文件+份数）
                </button>
                <button
                  type="button"
                  onClick={() => setSealKind('borrow')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    sealKind === 'borrow'
                      ? 'bg-t-surface text-t-text shadow-2xs'
                      : 'text-t-text-3 hover:text-t-text'
                  }`}
                >
                  原件借阅（合同号/被告）
                </button>
              </div>
              {sealSlaEval && (
                <span className="text-[11px] font-mono tabular-nums text-t-warn">
                  已过 {sealSlaEval.elapsedDays} 天 · 剩 {sealSlaEval.remainingDays} 天
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              {sealKind === 'seal' ? (
                <>
                  <div className="sm:col-span-5 space-y-1">
                    <label htmlFor="gate-009-doc" className="block text-[11px] text-t-muted">
                      用印文件名称 *
                    </label>
                    <input
                      id="gate-009-doc"
                      type="text"
                      value={sealDocName}
                      onChange={(e) => setSealDocName(e.target.value)}
                      className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                    />
                  </div>
                  <div className="sm:col-span-3 space-y-1">
                    <label htmlFor="gate-009-copies" className="block text-[11px] text-t-muted">
                      盖章份数 *
                    </label>
                    <input
                      id="gate-009-copies"
                      type="number"
                      min={1}
                      value={sealCopies}
                      onChange={(e) => setSealCopies(e.target.value)}
                      className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="sm:col-span-4 space-y-1">
                    <label htmlFor="gate-009-contract" className="block text-[11px] text-t-muted">
                      合同编号
                    </label>
                    <input
                      id="gate-009-contract"
                      type="text"
                      value={borrowContractCode}
                      onChange={(e) => setBorrowContractCode(e.target.value)}
                      className="w-full h-8 px-2.5 text-xs font-mono bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                    />
                  </div>
                  <div className="sm:col-span-4 space-y-1">
                    <label htmlFor="gate-009-defendant" className="block text-[11px] text-t-muted">
                      被告名称
                    </label>
                    <input
                      id="gate-009-defendant"
                      type="text"
                      value={borrowDefendant}
                      onChange={(e) => setBorrowDefendant(e.target.value)}
                      className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                    />
                  </div>
                </>
              )}
              <div className="sm:col-span-4 space-y-1">
                <label htmlFor="gate-009-shipped" className="block text-[11px] text-t-muted">
                  用印完成寄出日（60d SLA 起点）*
                </label>
                <input
                  id="gate-009-shipped"
                  type="date"
                  value={shippedDate}
                  onChange={(e) => setShippedDate(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-t-muted inline-flex items-center gap-1">
                <Clock className="w-3 h-3 shrink-0" />
                <span>60 天立案 SLA 自材料寄出日起算，不含申请至盖章排队时间。</span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction({
                    action: 'seal_009_ship',
                    requestKind: sealKind,
                    docName: sealDocName,
                    copies: Number(sealCopies),
                    contractCode: borrowContractCode,
                    defendantName: borrowDefendant,
                    shippedDate,
                  })
                }
                className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <Stamp className="w-3.5 h-3.5" />
                <span>登记寄出日并起算 60 天 SLA</span>
              </button>
            </div>
          </div>
        )}

        {currentTab === '010' && (
          <div data-testid="gate-panel-010" className="space-y-3">
            <div className="text-[11px] text-t-text-2">
              010 立案强门禁：G03 核验 5 类必备立案文书齐全；G04 核验起诉金额与合同/无减免结算单一致。
            </div>

            <div className="flex flex-wrap gap-3">
              {MANDATORY_FILING_DOCS_010.map((doc) => {
                const checked = checkedDocs010.includes(doc);
                return (
                  <label
                    key={doc}
                    className="inline-flex items-center gap-1.5 text-xs text-t-text cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCheckedDocs010((prev) =>
                          prev.includes(doc) ? prev.filter((x) => x !== doc) : [...prev, doc]
                        )
                      }
                      className="w-3.5 h-3.5 accent-t-accent cursor-pointer"
                    />
                    <span>{doc}</span>
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="gate-010-claim" className="block text-[11px] text-t-muted">
                  起诉金额（元）
                </label>
                <input
                  id="gate-010-claim"
                  type="number"
                  value={filingClaimAmount}
                  onChange={(e) => setFilingClaimAmount(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="gate-010-contract" className="block text-[11px] text-t-muted">
                  合同/无减免结算单金额（元）
                </label>
                <input
                  id="gate-010-contract"
                  type="number"
                  value={contractSettlementAmount}
                  onChange={(e) => setContractSettlementAmount(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-t-muted">
                须 5 类文书齐全且起诉金额与无减免结算单一致
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction({
                    action: 'filing_010_check',
                    submittedDocs: checkedDocs010,
                    filingClaimAmount: Number(filingClaimAmount),
                    contractSettlementAmount: Number(contractSettlementAmount),
                  })
                }
                className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>执行 G03/G04 门禁校验</span>
              </button>
            </div>
          </div>
        )}

        {currentTab === '011' && (
          <div data-testid="gate-panel-011" className="space-y-3">
            <div className="text-[11px] text-t-text-2">
              011 法院立案审查：凭网上审核通过截图更新「已建案待受理」（不另设节点），退回严格区分「资料不符原案重提」与「管辖不符关闭新建」。
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="gate-011-shot" className="block text-[11px] text-t-muted">
                  网上审核截图文件名
                </label>
                <input
                  id="gate-011-shot"
                  type="text"
                  value={screenshotName}
                  onChange={(e) => setScreenshotName(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="gate-011-court" className="block text-[11px] text-t-muted">
                  管辖退回时目标新法院（可选）
                </label>
                <input
                  id="gate-011-court"
                  type="text"
                  value={newCourtName}
                  onChange={(e) => setNewCourtName(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-t-border flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    {
                      outcome: 'accepted',
                      label: '补交正式受理通知书',
                    },
                    {
                      outcome: 'rejected_material',
                      label: '资料不符(100) · 原案重提',
                    },
                    {
                      outcome: 'rejected_jurisdiction',
                      label: '管辖不符(095) · 原案关闭新建',
                    },
                  ] as Array<{ outcome: CourtReviewOutcome; label: string }>
                ).map((item) => (
                  <button
                    key={item.outcome}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction({
                        action: 'court_review_011',
                        outcome: item.outcome,
                        newCourtName:
                          item.outcome === 'rejected_jurisdiction' ? newCourtName : undefined,
                      })
                    }
                    className={`h-8 px-2.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors ${
                      item.outcome === 'rejected_jurisdiction'
                        ? 'text-t-danger bg-t-danger-soft/70 hover:bg-t-danger-soft border border-t-border'
                        : 'text-t-text-2 hover:text-t-text bg-t-subtle hover:bg-t-elevated border border-t-border'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction({
                    action: 'court_review_011',
                    outcome: 'accepted_pending_notice',
                    screenshotName,
                  })
                }
                className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                网上截图 → 已建案待受理
              </button>
            </div>
          </div>
        )}

        {currentTab === '013' && (
          <div data-testid="gate-panel-013" className="space-y-3">
            <div className="text-[11px] text-t-text-2">
              013 接收传票已定口径：传票仅以附件形式上传留存，系统不设置「手填开庭时间」字段，由律师或跟进人查阅原件。
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                aria-label="传票附件名称"
                type="text"
                value={subpoenaFileName}
                onChange={(e) => setSubpoenaFileName(e.target.value)}
                placeholder="输入或选择法院传票附件名称"
                className="flex-1 min-w-[200px] h-9 px-3 text-xs bg-t-input text-t-text border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
              />
              <button
                type="button"
                disabled={busy || !subpoenaFileName.trim()}
                onClick={() =>
                  void runAction({
                    action: 'subpoena_013_upload',
                    attachmentName: subpoenaFileName,
                  })
                }
                className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>上传传票附件</span>
              </button>
            </div>

            {(step013?.attachments ?? []).length > 0 && (
              <div className="text-[11px] text-t-text-2 flex flex-wrap items-center gap-2">
                <span className="text-t-muted">已留存传票附件：</span>
                {(step013?.attachments ?? []).map((att, idx) => (
                  <span key={`${att.name}-${idx}`} className="font-mono text-t-text">
                    {att.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {(currentTab === '012' ||
          currentTab === '014' ||
          currentTab === '020' ||
          currentTab === '024') && (
          <LitigationFinanceClosureTabs
            activeTab={currentTab as P2GateTabId}
            workflow={workflow}
            busy={busy}
            onRunAction={runAction}
          />
        )}

        {/* Inline Rule Execution Result */}
        {busy && (
          <div className="flex items-center gap-1.5 text-[11px] text-t-muted">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>正在执行诉讼规则校验...</span>
          </div>
        )}
        {feedback && (
          <div
            data-testid="litigation-gate-feedback"
            className={`pt-2.5 border-t border-t-border/70 flex items-start gap-2 text-[11.5px] leading-relaxed ${
              feedback.tone === 'ok'
                ? 'text-t-ok'
                : feedback.tone === 'warn'
                ? 'text-t-warn'
                : 'text-t-danger'
            }`}
          >
            {feedback.tone === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    </section>
  );
}
