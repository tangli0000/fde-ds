import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  History,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ChannelType,
  SupervisionCardMessage,
  WorkflowSummaryItem,
} from '../types/workflow';
import { usePopoverPresence } from '../hooks/usePopoverPresence';
import { AgentBotAvatar } from './AgentBotAvatar';
import { CustomSelect } from './CustomSelect';
import { OverlayScrollArea } from './OverlayScrollArea';

interface SupervisionCenterViewProps {
  priorityWorkflows: WorkflowSummaryItem[];
  groupMessages: SupervisionCardMessage[];
  initialWorkflowId: string;
  onDispatchCard: (payload: {
    workflowId: string;
    channel: ChannelType;
    cardType: SupervisionCardMessage['cardType'];
    customNote: string;
    webhookUrl?: string;
  }) => Promise<void>;
  onOpenH5: (workflowId: string) => void;
}

const QUICK_NOTE_TEMPLATES: Record<
  Exclude<SupervisionCardMessage['cardType'], 'completion_sync'>,
  string[]
> = {
  supervision: [
    '请今日 18:00 前进入系统完成本节点并留痕，避免影响后续立案时效。',
    '当前节点已滞留，请核对材料清单后尽快推进下一站。',
    '如有特殊情况请直接在系统发起「全局例外」，勿仅在群内口头确认。',
  ],
  approval_reminder: [
    '本案已进入待审批节点，请抽空点击卡片进入系统完成审批确认。',
    '审批节点临近时效，请确认通过或填写具体不通过原因。',
  ],
  anomaly_alert: [
    '本案已触发超期/阻塞预警，请负责人立即核查卡点并上传正式凭证。',
    '请注意用印后 60 天立案与缴费时效红线，务必今日内反馈处理结果。',
  ],
};

function cardTypeMeta(
  type: SupervisionCardMessage['cardType'],
  channel: ChannelType
): {
  label: string;
  headline: string;
  severity: 'normal' | 'warning' | 'critical';
  accentColor: string;
} {
  if (type === 'anomaly_alert') {
    return {
      label: '异常预警',
      headline: '流程超期 / 阻塞异常预警',
      severity: 'critical',
      accentColor: 'var(--t-danger)',
    };
  }
  if (type === 'approval_reminder') {
    return {
      label: '审批催办',
      headline: '待审批节点催办提醒',
      severity: 'warning',
      accentColor: 'var(--t-warn)',
    };
  }
  return {
    label: '任务督办',
    headline: '节点推进专项督办',
    severity: 'normal',
    accentColor: channel === 'wechat' ? '#07C160' : 'var(--t-accent)',
  };
}

function formatAgentDisplayName(name: string): string {
  const cleaned = name.replace(/\s*[·•\-—]?\s*SuperAgent\b/gi, '').trim();
  return cleaned || name;
}

interface PreviewPopoverGeometry {
  left: number;
  bottom: number;
  width: number;
}

export function SupervisionCenterView({
  priorityWorkflows,
  groupMessages,
  initialWorkflowId,
  onDispatchCard,
  onOpenH5,
}: SupervisionCenterViewProps) {
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(initialWorkflowId);
  const [channel, setChannel] = useState<ChannelType>('wechat');
  const [cardType, setCardType] = useState<SupervisionCardMessage['cardType']>('supervision');
  const [customNote, setCustomNote] = useState('');
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | 'wechat' | 'dingtalk'>('all');
  const [onlyCurrentCase, setOnlyCurrentCase] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [justDispatchedId, setJustDispatchedId] = useState<string | null>(null);

  // On-demand WYSIWYG preview popover anchored to the left action bar
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewPopover = usePopoverPresence(previewOpen);
  const [previewGeo, setPreviewGeo] = useState<PreviewPopoverGeometry | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previewPanelRef = useRef<HTMLDivElement | null>(null);

  const rightViewportRef = useRef<HTMLDivElement | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedWorkflowId(initialWorkflowId);
  }, [initialWorkflowId]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!previewOpen) return;

    const updateGeo = () => {
      const btn = previewTriggerRef.current;
      if (!btn || typeof window === 'undefined') return;
      const rect = btn.getBoundingClientRect();
      const viewportW = window.innerWidth || 1280;
      const viewportH = window.innerHeight || 800;
      const margin = 12;
      const width = Math.min(410, viewportW - margin * 2);
      const rightAlignedLeft = rect.right - width;
      const left = Math.min(
        Math.max(margin, rightAlignedLeft),
        Math.max(margin, viewportW - width - margin)
      );
      const bottom = Math.max(margin, viewportH - rect.top + 10);
      setPreviewGeo({ left, bottom, width });
    };

    updateGeo();

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        previewTriggerRef.current?.contains(target) ||
        previewPanelRef.current?.contains(target)
      ) {
        return;
      }
      setPreviewOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewOpen(false);
        previewTriggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', updateGeo);
    window.addEventListener('scroll', updateGeo, true);
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updateGeo);
      window.removeEventListener('scroll', updateGeo, true);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [previewOpen]);

  const selectedWorkflow =
    priorityWorkflows.find((w) => w.id === selectedWorkflowId) || priorityWorkflows[0];

  const filteredMessages = useMemo(() => {
    return groupMessages.filter((m) => {
      if (channelFilter !== 'all' && m.channel !== channelFilter) return false;
      if (onlyCurrentCase && selectedWorkflow && m.workflowId !== selectedWorkflow.id) {
        return false;
      }
      return true;
    });
  }, [groupMessages, channelFilter, onlyCurrentCase, selectedWorkflow]);

  const activeTemplates =
    QUICK_NOTE_TEMPLATES[
      cardType === 'completion_sync' ? 'supervision' : cardType
    ];

  const previewMeta = cardTypeMeta(cardType, channel);
  const previewChannelLabel =
    channel === 'both'
      ? '企业微信群 + 钉钉项目群'
      : channel === 'dingtalk'
      ? '钉钉项目群'
      : '企业微信 / 微信群';

  const autoGeneratedSummary = selectedWorkflow
    ? `当前卡点在「${selectedWorkflow.currentStepTitle}」（已滞留 ${selectedWorkflow.currentStageDwellHours}h，${selectedWorkflow.slaRemainingText}），请 @${selectedWorkflow.currentStepOwner} 点击下方入口进入擎天智流系统办理并留痕。`
    : '请选择目标流程实例以生成实时卡片预览。';

  const previewSummary = customNote.trim() || autoGeneratedSummary;

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkflow || sending) return;
    setSending(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const prevTopId = groupMessages[0]?.id;
    try {
      await onDispatchCard({
        workflowId: selectedWorkflow.id,
        channel,
        cardType,
        customNote,
        webhookUrl: webhookUrl.trim() || undefined,
      });
      setCustomNote('');
      setPreviewOpen(false);
      setSuccessMsg(`已派发至${previewChannelLabel}`);
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
      successTimerRef.current = window.setTimeout(() => {
        setSuccessMsg(null);
      }, 4000);

      setJustDispatchedId(prevTopId ? `after-${prevTopId}-${Date.now()}` : `new-${Date.now()}`);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setJustDispatchedId(null);
      }, 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '发送失败');
    } finally {
      setSending(false);
    }
  };

  const previewPopoverEl =
    previewPopover.shouldRender && previewGeo ? (
      <div
        ref={previewPanelRef}
        role="dialog"
        aria-label="待派发群卡片实时预览"
        data-testid="supervision-live-preview"
        data-popover-state={previewPopover.stateAttr}
        style={{
          position: 'fixed',
          left: previewGeo.left,
          bottom: previewGeo.bottom,
          width: previewGeo.width,
          zIndex: 9999,
        }}
        className={`origin-bottom-right rounded-2xl bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/80 dark:border-white/[0.1] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22),0_4px_14px_-2px_rgba(15,23,42,0.08)] dark:shadow-[0_24px_60px_-10px_rgba(0,0,0,0.72),0_0_0_1px_rgba(255,255,255,0.06)] p-3.5 space-y-2.5 ${previewPopover.animClass}`}
      >
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Eye className="w-3.5 h-3.5 text-t-accent shrink-0" />
            <span className="text-xs font-semibold text-t-text truncate">
              待派发卡片预览
            </span>
            <span className="text-[11px] text-t-muted truncate">· {previewChannelLabel}</span>
          </div>
          <button
            type="button"
            aria-label="关闭预览"
            onClick={() => setPreviewOpen(false)}
            className="icon-anim-btn p-1 rounded-md text-t-muted hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5 icon-anim-close" />
          </button>
        </div>

        <div className="bg-t-surface border border-t-border dark:ring-1 dark:ring-white/[0.08] rounded-xl overflow-hidden shadow-xs">
          <div
            className="h-[3px] w-full"
            style={{ backgroundColor: previewMeta.accentColor }}
          />
          <div className="px-3.5 py-2 border-b border-t-border flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {previewMeta.severity === 'normal' ? (
                <BellRing
                  className={`w-3.5 h-3.5 shrink-0 ${
                    channel === 'wechat' ? 'text-[#07C160]' : 'text-t-accent'
                  }`}
                />
              ) : (
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    previewMeta.severity === 'critical' ? 'text-t-danger' : 'text-t-warn'
                  }`}
                />
              )}
              <span className="text-xs font-semibold text-t-text truncate">
                {previewMeta.headline}
              </span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-t-muted shrink-0">
              {selectedWorkflow?.code || '—'}
            </span>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div className="text-[13px] font-semibold text-t-text leading-[1.42] line-clamp-2">
              {selectedWorkflow?.title || '请选择目标案件'}
            </div>
            <p
              data-testid="supervision-preview-summary"
              className="text-xs text-t-text-2 leading-relaxed break-words"
            >
              {previewSummary}
            </p>

            {selectedWorkflow && (
              <div className="grid grid-cols-3 divide-x divide-t-border py-2 border-y border-t-border text-[11px]">
                <div className="pr-2 min-w-0">
                  <div className="text-t-muted">当前节点</div>
                  <div className="mt-0.5 font-medium text-t-text truncate">
                    {selectedWorkflow.currentStepTitle}
                  </div>
                </div>
                <div className="px-2 min-w-0">
                  <div className="text-t-muted">负责人</div>
                  <div className="mt-0.5 font-medium text-t-accent truncate">
                    @{selectedWorkflow.currentStepOwner}
                  </div>
                </div>
                <div className="pl-2 min-w-0">
                  <div className="text-t-muted">SLA</div>
                  <div className="mt-0.5 font-mono tabular-nums font-medium text-t-text truncate">
                    {selectedWorkflow.slaRemainingText}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-t-muted">
              <span className="inline-flex items-center gap-1 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-t-ok shrink-0" />
                <span className="truncate">群聊仅提醒跳转，正式办理回系统留痕</span>
              </span>
              {selectedWorkflow && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewOpen(false);
                    onOpenH5(selectedWorkflow.id);
                  }}
                  className="icon-anim-btn inline-flex items-center gap-1 text-t-accent hover:underline font-medium shrink-0 cursor-pointer whitespace-nowrap"
                >
                  <span>手机预览</span>
                  <ExternalLink className="w-3 h-3 icon-anim-external" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <div
      data-workflow-id={selectedWorkflow?.id}
      data-testid="supervision-center-view"
      className="flex-1 min-h-0 h-full flex flex-col lg:flex-row overflow-hidden bg-t-surface"
    >
      {/* LEFT (~58%-62%): Fixed Primary Operation Workspace */}
      <section
        aria-label="群督办主操作区"
        data-testid="supervision-left-editor"
        className="flex-1 min-w-0 min-h-0 flex flex-col bg-t-surface lg:border-r lg:border-t-border"
      >
        {/* Primary Workspace Header */}
        <div className="px-6 py-4 border-b border-t-border shrink-0">
          <h2 className="text-sm font-semibold text-t-text">派发群督办</h2>
          <p className="mt-0.5 text-xs text-t-muted">
            搜索并选定卡点案件、渠道与督办话术，发送前可按需预览群卡片，右侧专注留存历史派发记录。
          </p>
        </div>

        {/* Form Body (independent scroll if viewport is short; never scrolls with right panel) */}
        <form
          id="supervision-dispatch-form"
          onSubmit={handleDispatch}
          className="flex-1 min-h-0 flex flex-col"
        >
          <OverlayScrollArea
            className="flex-1 min-h-0"
            viewportClassName="px-6 py-5"
          >
            <div className="max-w-[780px] mx-auto w-full space-y-5">
              {/* Step 1: Searchable Target Case Selector + Live Context Echo */}
              <div className="space-y-2">
                <label
                  htmlFor="supervise-workflow"
                  className="block text-xs font-semibold text-t-text"
                >
                  1. 目标流程实例
                </label>
                <CustomSelect
                  id="supervise-workflow"
                  ariaLabel="流程实例"
                  searchable
                  searchPlaceholder="输入案号、案名、卡点节点或负责人搜索…"
                  emptyText="未找到匹配的流程实例"
                  value={selectedWorkflow?.id || ''}
                  options={priorityWorkflows.map((wf) => ({
                    value: wf.id,
                    label: `[${wf.code}] ${wf.title} · ${wf.currentStageDwellHours}h`,
                    keywords: `${wf.code} ${wf.title} ${wf.currentStepTitle} ${wf.currentStepOwner} ${wf.agentName}`,
                  }))}
                  onChange={(nextId) => {
                    setSelectedWorkflowId(nextId);
                    if (successMsg) setSuccessMsg(null);
                  }}
                />

                {selectedWorkflow && (
                  <div
                    data-testid="supervision-case-context"
                    className="pt-2 pb-2.5 px-3 rounded-lg bg-t-subtle/80 border border-t-border text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-t-text-2">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <Clock className="w-3.5 h-3.5 text-t-muted shrink-0" />
                        <span className="truncate">
                          当前站：
                          <strong className="font-semibold text-t-text">
                            {selectedWorkflow.currentStepTitle}
                          </strong>
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-t-border-strong">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <UserCheck className="w-3.5 h-3.5 text-t-accent shrink-0" />
                        <span>
                          待催办：
                          <strong className="font-semibold text-t-accent">
                            @{selectedWorkflow.currentStepOwner}
                          </strong>
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-t-border-strong">
                        ·
                      </span>
                      <span
                        className={`font-medium shrink-0 ${
                          selectedWorkflow.slaState === 'overdue'
                            ? 'text-t-danger'
                            : selectedWorkflow.slaState === 'warning'
                            ? 'text-t-warn'
                            : 'text-t-text-2'
                        }`}
                      >
                        已滞留{' '}
                        <span className="font-mono tabular-nums">
                          {selectedWorkflow.currentStageDwellHours}h
                        </span>
                        （
                        <span className="font-mono tabular-nums">
                          {selectedWorkflow.slaRemainingText}
                        </span>
                        ）
                      </span>
                    </div>
                    {selectedWorkflow.anomalyTitle && (
                      <div className="flex items-start gap-1.5 text-[11px] text-t-danger">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>当前卡点预警：{selectedWorkflow.anomalyTitle}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Step 2: Channel & Card Type side-by-side */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-t-text">2. 推送渠道</span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-t-elevated rounded-lg border border-t-border">
                    {(
                      [
                        { id: 'wechat', label: '企微/微信' },
                        { id: 'dingtalk', label: '钉钉群' },
                        { id: 'both', label: '双群' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`supervise-channel-${opt.id}`}
                        onClick={() => setChannel(opt.id)}
                        className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          channel === opt.id
                            ? 'bg-t-surface text-t-text font-semibold shadow-xs'
                            : 'text-t-muted hover:text-t-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-t-text">3. 卡片类型</span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-t-elevated rounded-lg border border-t-border">
                    {(
                      [
                        { id: 'supervision', label: '任务督办' },
                        { id: 'approval_reminder', label: '审批催办' },
                        { id: 'anomaly_alert', label: '异常预警' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        data-testid={`supervise-type-${t.id}`}
                        onClick={() => setCardType(t.id)}
                        className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          cardType === t.id
                            ? 'bg-t-surface text-t-text font-semibold shadow-xs'
                            : 'text-t-muted hover:text-t-text'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Step 4: Supervision Note + One-Click Templates */}
              <div className="space-y-2">
                <label
                  htmlFor="supervise-note"
                  className="flex flex-wrap items-baseline gap-1 text-xs font-semibold text-t-text"
                >
                  <span>4. 督办附言</span>
                  <span className="text-[11px] font-normal text-t-muted">
                    （留空将按卡点自动生成，发送前可点击底部「预览卡片」核对）
                  </span>
                </label>
                <textarea
                  id="supervise-note"
                  data-testid="supervise-note-input"
                  rows={3}
                  value={customNote}
                  onChange={(e) => {
                    setCustomNote(e.target.value);
                    if (successMsg) setSuccessMsg(null);
                  }}
                  placeholder={autoGeneratedSummary}
                  className="w-full px-3 py-2.5 text-xs bg-t-input border border-t-border-strong/80 rounded-lg text-t-text placeholder:text-t-muted/75 focus:outline-none focus:border-t-accent leading-relaxed"
                />
                <div className="space-y-1">
                  <div className="text-[11px] text-t-muted">快捷督办话术（点击填入）：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeTemplates.map((tpl, idx) => (
                      <button
                        key={tpl}
                        type="button"
                        data-testid={`supervise-template-${idx}`}
                        onClick={() => setCustomNote(tpl)}
                        className="text-left px-2.5 py-1 text-[11px] text-t-text-2 bg-t-subtle hover:bg-t-elevated hover:text-t-text border border-t-border rounded-md transition-colors cursor-pointer"
                      >
                        {tpl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Collapsible Advanced Webhook */}
              <div className="pt-3 border-t border-t-border">
                <button
                  type="button"
                  data-testid="supervise-webhook-toggle"
                  aria-expanded={webhookOpen}
                  onClick={() => setWebhookOpen((prev) => !prev)}
                  className="icon-anim-btn inline-flex items-center gap-1.5 text-xs font-medium text-t-text-2 hover:text-t-text transition-colors cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-t-muted transition-transform ${
                      webhookOpen ? 'rotate-180' : '-rotate-90'
                    }`}
                  />
                  <span>高级设置：自定义机器人 Webhook（可选）</span>
                  {webhookUrl.trim() && (
                    <span className="text-[11px] text-t-ok font-normal">已配置</span>
                  )}
                </button>

                {webhookOpen && (
                  <div className="mt-2.5 space-y-1.5">
                    <label
                      htmlFor="supervise-webhook"
                      className="block text-[11px] text-t-muted"
                    >
                      填写外部群机器人 Webhook 地址，留空则仅推送至系统内置演示群
                    </label>
                    <input
                      id="supervise-webhook"
                      type="url"
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
                      className="w-full h-9 px-3 text-xs font-mono bg-t-input border border-t-border-strong/75 rounded-lg text-t-text placeholder:text-t-muted/75 focus:outline-none focus:border-t-accent"
                    />
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-t-danger-soft border border-t-danger-border text-xs text-t-danger flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          </OverlayScrollArea>

          {/* Pinned Bottom Action Bar: Aligned with Form Measure */}
          <div className="border-t border-t-border bg-t-surface shrink-0">
            <div className="max-w-[780px] mx-auto w-full px-6 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                {successMsg ? (
                  <span
                    data-testid="supervise-success-msg"
                    className="inline-flex items-center gap-1.5 text-t-ok font-medium"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">{successMsg}</span>
                  </span>
                ) : (
                  <span className="text-t-muted truncate block">
                    推送至：{previewChannelLabel} · 提醒与跳转，系统正式留痕
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  ref={previewTriggerRef}
                  type="button"
                  data-testid="supervise-preview-toggle"
                  aria-expanded={previewOpen}
                  aria-haspopup="dialog"
                  disabled={!selectedWorkflow}
                  onClick={() => setPreviewOpen((prev) => !prev)}
                  className={`icon-anim-btn h-9 px-3 text-xs font-medium rounded-lg border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                    previewOpen
                      ? 'bg-t-accent-soft border-t-accent text-t-accent'
                      : 'bg-t-surface border-t-border-strong text-t-text-2 hover:text-t-text hover:bg-t-subtle'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5 icon-anim-eye" />
                  <span>预览卡片</span>
                </button>

                <button
                  type="submit"
                  data-testid="supervise-dispatch-btn"
                  disabled={sending || !selectedWorkflow}
                  className="h-9 px-4 text-xs font-semibold text-white bg-t-cta hover:bg-t-cta-hover rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {sending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>派发群卡片</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      {/* RIGHT (~40%-42%, fluid up to 600px on wide screens): Dedicated Dispatched History Rail */}
      <aside
        aria-label="右侧已派发记录"
        data-testid="supervision-right-preview"
        className="w-full lg:w-[42%] lg:min-w-[420px] lg:max-w-[600px] shrink-0 min-h-0 flex flex-col bg-t-subtle"
      >
        <div className="px-4 py-3 border-b border-t-border bg-t-surface/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-t-text min-w-0">
            <History className="w-3.5 h-3.5 text-t-accent shrink-0" />
            <span className="truncate">
              已派发记录（
              <span className="font-mono tabular-nums">{filteredMessages.length}</span>）
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="supervise-only-current-toggle"
              aria-pressed={onlyCurrentCase}
              onClick={() => setOnlyCurrentCase((prev) => !prev)}
              className={`px-2 py-1 text-[11px] rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                onlyCurrentCase
                  ? 'bg-t-accent-soft border-t-accent text-t-accent font-medium'
                  : 'bg-t-surface border-t-border text-t-muted hover:text-t-text hover:border-t-border-strong'
              }`}
            >
              仅看当前案件
            </button>

            <div className="flex items-center gap-0.5 p-0.5 bg-t-elevated border border-t-border rounded-lg shrink-0">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'wechat', label: '企微' },
                  { id: 'dingtalk', label: '钉钉' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChannelFilter(tab.id)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    channelFilter === tab.id
                      ? 'bg-t-surface text-t-text font-semibold shadow-xs'
                      : 'text-t-muted hover:text-t-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <OverlayScrollArea
          className="flex-1 min-h-0"
          viewportRef={rightViewportRef}
          viewportClassName="p-4 space-y-4"
        >
          {filteredMessages.length === 0 ? (
            <div className="p-8 text-center bg-t-surface border border-t-border rounded-xl">
              <MessageSquare className="w-6 h-6 text-t-muted/50 mx-auto" />
              <div className="mt-2 text-xs text-t-muted">
                {onlyCurrentCase ? '当前案件暂无已派发督办记录' : '暂无该渠道督办卡片'}
              </div>
            </div>
          ) : (
            filteredMessages.map((card, idx) => {
              const isDing = card.channel === 'dingtalk';
              const isNewlyHighlighted = Boolean(justDispatchedId) && idx === 0;
              const agentDisplayName = formatAgentDisplayName(card.senderAgentName);
              const barColor =
                card.severity === 'critical'
                  ? 'var(--t-danger)'
                  : card.severity === 'warning'
                  ? 'var(--t-warn)'
                  : isDing
                  ? 'var(--t-accent)'
                  : '#07C160';

              return (
                <article
                  key={card.id}
                  data-testid={`supervise-history-card-${card.id}`}
                  onClick={() => setSelectedWorkflowId(card.workflowId)}
                  className={`silky-hover-card group/card bg-t-surface border rounded-xl overflow-hidden cursor-pointer ${
                    isNewlyHighlighted
                      ? 'border-t-accent ring-2 ring-t-accent/20'
                      : 'border-t-border hover:border-t-border-strong dark:ring-1 dark:ring-white/[0.08]'
                  }`}
                >
                  <div className="h-[2px] w-full" style={{ backgroundColor: barColor }} />

                  {/* Unified Card Band 1: Group Name Title + Channel Tag + Timestamp */}
                  <div className="px-3.5 py-2.5 bg-t-subtle/45 border-b border-t-border/75 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-semibold text-t-text truncate">
                        {card.groupName}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 whitespace-nowrap ${
                          isDing
                            ? 'bg-t-accent-soft text-t-accent'
                            : 'bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#06AD56] dark:text-[#34D399]'
                        }`}
                      >
                        {isDing ? '钉钉群' : '企微/微信群'}
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono tabular-nums text-t-muted shrink-0">
                      {card.timestamp}
                    </span>
                  </div>

                  {/* Unified Card Band 2: Severity Headline, Case Title, Summary & Node Context */}
                  <div className="silky-hover-card-inner px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {card.severity === 'critical' || card.severity === 'warning' ? (
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              card.severity === 'critical' ? 'text-t-danger' : 'text-t-warn'
                            }`}
                          />
                        ) : (
                          <BellRing
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isDing ? 'text-t-accent' : 'text-[#07C160]'
                            }`}
                          />
                        )}
                        <span
                          className={`text-[11px] font-semibold truncate ${
                            card.severity === 'critical'
                              ? 'text-t-danger'
                              : card.severity === 'warning'
                              ? 'text-t-warn'
                              : 'text-t-text-2'
                          }`}
                        >
                          {card.headline}
                        </span>
                      </div>
                      <span className="text-[10.5px] font-mono tabular-nums text-t-muted shrink-0">
                        {card.workflowCode}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-t-text leading-[1.42] line-clamp-2">
                      {card.workflowTitle}
                    </div>

                    <p className="text-xs text-t-text-2 leading-relaxed line-clamp-2">
                      {card.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-t-muted pt-1">
                      <span className="truncate text-t-text-2">{card.currentStepTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-t-accent font-medium">{card.assigneeMention}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{card.slaText}</span>
                    </div>
                  </div>

                  {/* Unified Card Band 3: Auxiliary Agent Info + Status & Quiet H5 Action */}
                  <div className="px-3.5 py-2 border-t border-t-border/60 bg-t-subtle/25 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-t-muted">
                      <AgentBotAvatar
                        agentId={
                          priorityWorkflows.find((w) => w.id === card.workflowId)?.agentId
                        }
                        agentName={agentDisplayName}
                        size={18}
                      />
                      <span className="font-medium text-t-text-2 shrink-0">
                        {agentDisplayName}
                      </span>
                      <span aria-hidden="true" className="text-t-border-strong shrink-0">
                        ·
                      </span>
                      <span className="text-[10.5px] text-t-ok truncate">
                        {card.webhookStatusText || '已同步群聊'}
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid={`supervise-open-h5-${card.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenH5(card.workflowId);
                      }}
                      className="icon-anim-btn inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-t-text-2 hover:text-t-text bg-t-surface hover:bg-t-elevated border border-t-border hover:border-t-border-strong rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>{card.h5ActionLabel}</span>
                      <ExternalLink className="w-3 h-3 icon-anim-external" />
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </OverlayScrollArea>
      </aside>

      {previewPopoverEl && typeof document !== 'undefined'
        ? createPortal(previewPopoverEl, document.body)
        : null}
    </div>
  );
}
