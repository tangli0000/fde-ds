import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  CircleDot,
  ExternalLink,
  Info,
  Loader2,
  MessageSquareWarning,
  MoreHorizontal,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Wifi,
  XCircle,
} from 'lucide-react';
import type {
  ConversationParticipant,
  SupervisionCardMessage,
  WorkbenchRole,
  WorkflowItem,
  WorkflowSummaryItem,
} from '../types/workflow';
import { AgentBotAvatar } from './AgentBotAvatar';
import { CustomSelect } from './CustomSelect';
import { OverlayScrollArea } from './OverlayScrollArea';

export interface H5TaskGuideProps {
  workflow: WorkflowItem;
  role: WorkbenchRole;
  onCompleteStep: (workflowId: string, formData: Record<string, string>) => Promise<void>;
  onApproveNext: (workflowId: string, comment: string) => Promise<void>;
  onRejectStep?: (workflowId: string, stepId: string, reason: string) => Promise<void>;
  onBackToKanban: () => void;
  /** Optional full-module props passed from App.tsx */
  workflows?: WorkflowSummaryItem[];
  groupMessages?: SupervisionCardMessage[];
  participants?: ConversationParticipant[];
  onSelectWorkflow?: (workflowId: string) => void;
  onSwitchRole?: (nextRole: WorkbenchRole) => void;
  onSendReminder?: (workflowId: string, customNote: string) => Promise<void>;
  onRefreshWorkflow?: (workflowId: string) => Promise<void>;
}

type PhoneScreen = 'chat' | 'miniprogram' | 'group_info';

interface LocalWeChatEvent {
  id: string;
  kind: 'user_bubble' | 'oral_guard' | 'sync_card' | 'manager_remind';
  text: string;
  timestamp: string;
  subText?: string;
}

/** Persist local WeChat demo bubbles across case switches in the same browser session. */
const localWeChatEventsByWorkflow = new Map<string, LocalWeChatEvent[]>();

function isHiddenMetricOn002(label: string, value: string | number): boolean {
  const combined = `${label} ${String(value)}`;
  return /6000|分诊|评分|AI\s*评分|阈值/i.test(combined);
}

function containsSensitive002Text(text: string): boolean {
  return /6000|AI\s*评分|分诊阈值/i.test(text);
}

function nowTimeStr(): string {
  return new Date().toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function stageLabel(stage: WorkflowSummaryItem['stage']): { label: string; cls: string } {
  if (stage === 'blocked') {
    return { label: '阻塞', cls: 'text-t-danger' };
  }
  if (stage === 'awaiting_approval') {
    return { label: '待审批', cls: 'text-t-warn' };
  }
  if (stage === 'pending_action') {
    return { label: '待办理', cls: 'text-t-ok' };
  }
  return { label: '已归档', cls: 'text-t-muted' };
}

function cleanAgentLabel(name: string): string {
  const cleaned = name.replace(/\s*[·•\-—]?\s*SuperAgent\b/gi, '').trim();
  return cleaned || name;
}

export function H5TaskGuide({
  workflow,
  role,
  onCompleteStep,
  onApproveNext,
  onRejectStep,
  onBackToKanban,
  workflows,
  groupMessages = [],
  participants = [],
  onSelectWorkflow,
  onSwitchRole,
  onSendReminder,
  onRefreshWorkflow,
}: H5TaskGuideProps) {
  const isFullDesktopMode = Array.isArray(workflows) && workflows.length > 0;
  const perspective: WorkbenchRole = role;

  const myStep = workflow.steps.find((s) => s.isMyStep);
  const myIndex = workflow.steps.findIndex((s) => s.isMyStep);
  const nextStep =
    myIndex >= 0 && myIndex + 1 < workflow.steps.length ? workflow.steps[myIndex + 1] : null;
  const awaitingStep = workflow.steps.find((s) => s.status === 'awaiting_approval');
  const isStore002 = Boolean(
    awaitingStep &&
      (awaitingStep.stageTag?.startsWith('002') ||
        awaitingStep.title.includes('门店店长审批') ||
        awaitingStep.triageGate === '6000_threshold')
  );
  const hideSensitive002 = isStore002 && perspective === 'approver';

  const getInitialScreen = (): PhoneScreen =>
    !isFullDesktopMode && isStore002 && perspective === 'approver' ? 'miniprogram' : 'chat';

  const [phoneScreen, setPhoneScreen] = useState<PhoneScreen>(getInitialScreen);
  const [listQuery, setListQuery] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'blocked' | 'pending'>('all');

  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [approverComment, setApproverComment] = useState(
    '已核验交付件与风险说明，同意按标准推进下一站。'
  );
  const [rejectMode002, setRejectMode002] = useState(false);
  const [rejectReason002, setRejectReason002] = useState('');
  const [managerNote, setManagerNote] = useState('');

  const [oralInput, setOralInput] = useState('');
  const [localEvents, setLocalEvents] = useState<LocalWeChatEvent[]>(
    () => localWeChatEventsByWorkflow.get(workflow.id) ?? []
  );

  const [submitting, setSubmitting] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState<string | null>(null);

  const chatViewportRef = useRef<HTMLDivElement | null>(null);

  const visibleMetrics = hideSensitive002
    ? workflow.metrics.filter((m) => !isHiddenMetricOn002(m.label, m.value))
    : workflow.metrics;

  const activeOrBlockedStep =
    workflow.steps.find(
      (s) => s.status === 'active' || s.status === 'blocked' || s.status === 'awaiting_approval'
    ) || workflow.steps[workflow.steps.length - 1];

  const completedStepsCount = workflow.steps.filter((s) => s.status === 'completed').length;
  const progressPercent =
    workflow.steps.length > 0
      ? Math.round((completedStepsCount / workflow.steps.length) * 100)
      : 0;

  const groupMembers = useMemo(() => {
    const map = new Map<string, { name: string; roleLabel: string; isAgent?: boolean }>();
    for (const p of participants) {
      if (!map.has(p.name)) {
        map.set(p.name, { name: p.name, roleLabel: p.roleLabel });
      }
    }
    for (const step of workflow.steps) {
      if (step.assigneeName && !map.has(step.assigneeName)) {
        map.set(step.assigneeName, {
          name: step.assigneeName,
          roleLabel: step.assigneeRole || '节点负责人',
        });
      }
    }
    map.set(workflow.superAgent.name, {
      name: workflow.superAgent.name,
      roleLabel: '流程机器人',
      isAgent: true,
    });
    return Array.from(map.values());
  }, [workflow.superAgent.name, workflow.steps, participants]);

  const caseGroupMessages = useMemo(() => {
    const matched = groupMessages.filter((m) => m.workflowId === workflow.id);
    if (!hideSensitive002) return matched;
    return matched.filter(
      (m) => !containsSensitive002Text(`${m.headline} ${m.summary} ${m.slaText}`)
    );
  }, [groupMessages, workflow.id, hideSensitive002]);

  const caseAutoReminders = useMemo(() => {
    const logs = workflow.autoReminderLog ?? [];
    if (!hideSensitive002) return logs.slice(-3);
    return logs.filter((entry) => !containsSensitive002Text(entry)).slice(-3);
  }, [workflow.autoReminderLog, hideSensitive002]);

  const filteredWorkflows = useMemo(() => {
    if (!workflows) return [];
    const q = listQuery.trim().toLowerCase();
    return workflows.filter((wf) => {
      if (listFilter === 'blocked' && wf.stage !== 'blocked') return false;
      if (
        listFilter === 'pending' &&
        wf.stage !== 'pending_action' &&
        wf.stage !== 'awaiting_approval'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        wf.title.toLowerCase().includes(q) ||
        wf.code.toLowerCase().includes(q) ||
        wf.agentName.toLowerCase().includes(q) ||
        wf.currentStepTitle.toLowerCase().includes(q)
      );
    });
  }, [workflows, listQuery, listFilter]);

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const field of workflow.h5Fields) {
      initial[field.key] = workflow.h5SubmittedData?.[field.key] ?? field.defaultValue;
    }
    setFormValues(initial);
    setRejectMode002(false);
    setRejectReason002('');
    setManagerNote('');
    setSubmitError(null);
    setSubmittedSuccess(null);
    setPhoneScreen(
      !isFullDesktopMode && isStore002 && perspective === 'approver' ? 'miniprogram' : 'chat'
    );
    setLocalEvents(localWeChatEventsByWorkflow.get(workflow.id) ?? []);
  }, [
    workflow.id,
    workflow.stage,
    role,
    workflow.h5Fields,
    workflow.h5SubmittedData,
    isFullDesktopMode,
    isStore002,
    perspective,
  ]);

  const scrollChatToBottom = () => {
    window.requestAnimationFrame(() => {
      const viewport = chatViewportRef.current;
      if (!viewport) return;
      if (typeof viewport.scrollTo === 'function') {
        viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' });
      } else {
        viewport.scrollTop = viewport.scrollHeight;
      }
    });
  };

  const appendLocalEvents = (entries: LocalWeChatEvent[]) => {
    setLocalEvents((prev) => {
      const next = [...prev, ...entries];
      localWeChatEventsByWorkflow.set(workflow.id, next);
      return next;
    });
    scrollChatToBottom();
  };

  const handleExecutorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onCompleteStep(workflow.id, formValues);
      const t = nowTimeStr();
      const successText = `已在系统完成留痕并同步轨道图，已在本群 @${
        nextStep?.assigneeName || '归档中心'
      } 推送接力提醒卡片。`;
      setSubmittedSuccess(successText);
      setPhoneScreen('chat');
      appendLocalEvents([
        {
          id: `sync-${Date.now()}`,
          kind: 'sync_card',
          text: `「${myStep?.title || '当前节点'}」已通过小程序留痕办理`,
          subText: successText,
          timestamp: t,
        },
      ]);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '提交推进失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onApproveNext(workflow.id, approverComment);
      const t = nowTimeStr();
      const successText = '审批结果已写入系统正式留痕，并向本群下游负责人推送接力提醒。';
      setSubmittedSuccess(successText);
      setPhoneScreen('chat');
      appendLocalEvents([
        {
          id: `approve-sync-${Date.now()}`,
          kind: 'sync_card',
          text: `「${awaitingStep?.title || '审批节点'}」审批已通过`,
          subText: `${approverComment}（系统已正式留痕）`,
          timestamp: t,
        },
      ]);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '审批推进失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStore002Pass = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onApproveNext(workflow.id, '');
      const t = nowTimeStr();
      const successText = '002 门店店长审批已通过（免填意见），申请已进入后续流转节点。';
      setSubmittedSuccess(successText);
      setPhoneScreen('chat');
      appendLocalEvents([
        {
          id: `002-pass-${Date.now()}`,
          kind: 'sync_card',
          text: `「${awaitingStep?.title || '门店店长审批'}」已通过`,
          subText: successText,
          timestamp: t,
        },
      ]);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '审批通过失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStore002Reject = async () => {
    if (submitting || !awaitingStep) return;
    const trimmed = rejectReason002.trim();
    if (!trimmed) {
      setSubmitError('002 审批不通过必须填写原因');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (onRejectStep) {
        await onRejectStep(workflow.id, awaitingStep.id, trimmed);
      }
      const t = nowTimeStr();
      const successText = '本诉讼申请已作废退回，如需再次提起请重新发起申请。';
      setSubmittedSuccess(successText);
      setPhoneScreen('chat');
      appendLocalEvents([
        {
          id: `002-reject-${Date.now()}`,
          kind: 'sync_card',
          text: `「${awaitingStep.title}」审批不通过（已作废退回）`,
          subText: `不通过原因：${trimmed}`,
          timestamp: t,
        },
      ]);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '审批不通过提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManagerSendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reminding) return;
    const note =
      managerNote.trim() ||
      `请 @${activeOrBlockedStep?.assigneeName || '当前负责人'} 尽快进入擎天智流办理「${
        activeOrBlockedStep?.title || '当前节点'
      }」，并在系统内留痕。`;
    setReminding(true);
    setSubmitError(null);
    try {
      if (onSendReminder) {
        await onSendReminder(workflow.id, note);
      }
      const t = nowTimeStr();
      setManagerNote('');
      setSubmittedSuccess('微信群催办卡片已推送并同步留痕。');
      setPhoneScreen('chat');
      if (!onSendReminder) {
        appendLocalEvents([
          {
            id: `remind-${Date.now()}`,
            kind: 'manager_remind',
            text: `主管催办提醒 · @${activeOrBlockedStep?.assigneeName || '负责人'}`,
            subText: note,
            timestamp: t,
          },
        ]);
      } else {
        scrollChatToBottom();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '发送微信群催办失败');
    } finally {
      setReminding(false);
    }
  };

  const handleSendOralMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const text = oralInput.trim();
    if (!text) return;
    const t = nowTimeStr();
    setOralInput('');
    appendLocalEvents([
      {
        id: `oral-user-${Date.now()}`,
        kind: 'user_bubble',
        text,
        timestamp: t,
      },
      {
        id: `oral-guard-${Date.now() + 1}`,
        kind: 'oral_guard',
        text: '系统边界拦截：微信群内口头确认与聊天附件不计入正式审批或交付事实，请点击上方小程序卡片在系统内留痕办理。',
        timestamp: t,
      },
    ]);
  };

  const handleLocalRefresh = async () => {
    setSubmitError(null);
    if (!onRefreshWorkflow) return;
    setRefreshing(true);
    try {
      await onRefreshWorkflow(workflow.id);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '同步案件数据失败');
    } finally {
      setRefreshing(false);
    }
  };

  const cardTopAccent =
    workflow.stage === 'blocked'
      ? 'var(--t-danger)'
      : workflow.stage === 'awaiting_approval'
      ? 'var(--t-warn)'
      : '#07C160';

  const agentDisplayName = cleanAgentLabel(workflow.superAgent.name);
  const groupTitle = `${agentDisplayName} · ${workflow.code} 推进群`;

  const actionCtaLabel =
    perspective === 'manager'
      ? '打开小程序督办台（发群催办）'
      : perspective === 'approver'
      ? isStore002
        ? '进入 002 极简审批页'
        : awaitingStep
        ? '进入正式审批页'
        : '查看审批状态'
      : myStep?.status === 'completed'
      ? '查看已办结留痕回执'
      : '进入小程序办理页（系统留痕）';

  const roleSummaryLabel =
    perspective === 'manager'
      ? '主管督办'
      : perspective === 'approver'
      ? '审批人'
      : '执行人';

  const statusBarBg = 'bg-t-surface text-t-text';

  return (
    <div
      data-workflow-id={workflow.id}
      data-perspective={perspective}
      className={
        isFullDesktopMode
          ? 'flex-1 min-h-0 h-full flex flex-col lg:flex-row overflow-hidden bg-t-subtle'
          : 'py-4 px-3 flex justify-center bg-transparent'
      }
    >
      {/* Slim Left Preview Switcher (Case Group + Mobile Role Selector) — ONLY in desktop full mode */}
      {isFullDesktopMode && (
        <aside
          aria-label="案件微信群列表"
          data-testid="wechat-session-list"
          className="w-full lg:w-[276px] shrink-0 border-b lg:border-b-0 lg:border-r border-t-border flex flex-col max-h-[200px] lg:max-h-none min-h-0 bg-t-surface"
        >
          <div className="p-3 border-b border-t-border space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-t-text">
                <Smartphone className="w-3.5 h-3.5 text-[#07C160]" />
                <span>手机微信预览</span>
              </div>
              {onSwitchRole && (
                <div
                  role="group"
                  aria-label="切换手机预览视角"
                  className="inline-flex items-center p-0.5 rounded-lg bg-t-elevated border border-t-border"
                >
                  {(
                    [
                      { id: 'manager', label: '主管' },
                      { id: 'executor', label: '执行' },
                      { id: 'approver', label: '审批' },
                    ] as const
                  ).map((item) => {
                    const active = perspective === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`wechat-role-switch-${item.id}`}
                        onClick={() => onSwitchRole(item.id)}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-t-surface text-t-text font-semibold shadow-xs'
                            : 'text-t-muted hover:text-t-text'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="搜索案件微信群"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder="搜索案件群或节点…"
                className="w-full h-8 pl-8 pr-2.5 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
              />
            </div>

            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-t-elevated border border-t-border">
              {(
                [
                  { id: 'all', label: '全部', count: workflows.length },
                  {
                    id: 'blocked',
                    label: '阻塞',
                    count: workflows.filter((w) => w.stage === 'blocked').length,
                  },
                  {
                    id: 'pending',
                    label: '待办',
                    count: workflows.filter(
                      (w) => w.stage === 'pending_action' || w.stage === 'awaiting_approval'
                    ).length,
                  },
                ] as const
              ).map((tab) => {
                const active = listFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setListFilter(tab.id)}
                    className={`flex-1 py-1 px-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-t-surface text-t-text font-semibold shadow-xs'
                        : 'text-t-muted hover:text-t-text'
                    }`}
                  >
                    <span>{tab.label}</span>{' '}
                    <span className="font-mono tabular-nums">{tab.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <OverlayScrollArea className="flex-1 min-h-0" viewportClassName="p-2 space-y-1">
            {filteredWorkflows.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-t-muted">
                没有匹配的案件微信群
              </div>
            ) : (
              filteredWorkflows.map((wf) => {
                const selected = wf.id === workflow.id;
                const st = stageLabel(wf.stage);
                const latestMsg = groupMessages.find((m) => m.workflowId === wf.id);
                const cleanWfAgent = cleanAgentLabel(wf.agentName);
                return (
                  <button
                    key={wf.id}
                    type="button"
                    data-testid={`wechat-session-${wf.id}`}
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onSelectWorkflow?.(wf.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl block cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#ECFDF5] dark:bg-[#10B981]/15 ring-1 ring-[#07C160]/30'
                        : 'silky-hover-card'
                    }`}
                  >
                    <div className="silky-hover-card-inner min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-t-text leading-[1.42] truncate">
                          {wf.title}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-t-muted shrink-0">
                          {latestMsg?.timestamp || wf.updatedAt}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-t-text-2 truncate">
                          {latestMsg ? latestMsg.headline : wf.currentStepTitle}
                        </span>
                        <span className={`font-medium shrink-0 ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[10.5px] text-t-muted">
                        <span className="font-mono tabular-nums truncate">{wf.code}</span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <AgentBotAvatar
                            agentId={wf.agentId}
                            agentName={cleanWfAgent}
                            size={16}
                          />
                          <span className="truncate max-w-[84px]">{cleanWfAgent}</span>
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </OverlayScrollArea>
        </aside>
      )}

      {/* Center Stage: Authentic Mobile WeChat Phone Preview */}
      <section
        aria-label="手机微信预览画布"
        className={
          isFullDesktopMode
            ? 'flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center p-3 sm:p-5 overflow-hidden gap-2.5'
            : 'w-full flex flex-col items-center'
        }
      >
        {/* Subtle Phone Mode Switcher Above Device (lets user jump between Chat & Mini-Program at a glance) */}
        {isFullDesktopMode && (
          <div className="flex items-center gap-3 text-[11px] text-t-muted shrink-0">
            <span>当前手机视角：{roleSummaryLabel}</span>
            <span aria-hidden="true">·</span>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-t-elevated border border-t-border">
              {(
                [
                  { id: 'chat', label: '微信群聊' },
                  { id: 'miniprogram', label: '小程序办理页' },
                  { id: 'group_info', label: '聊天信息' },
                ] as const
              ).map((mode) => {
                const active = phoneScreen === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setPhoneScreen(mode.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                      active
                        ? 'bg-t-surface text-t-text font-semibold shadow-xs'
                        : 'text-t-muted hover:text-t-text'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-[#07C160] shrink-0"
                      />
                    )}
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Realistic Mobile Device Shell */}
        <div
          data-testid="wechat-mobile-device"
          data-phone-screen={phoneScreen}
          className={`w-full max-w-[402px] ${
            isFullDesktopMode ? 'flex-1 min-h-0 max-h-[760px]' : 'h-[740px]'
          } rounded-[40px] p-[10px] bg-[#181B22] dark:bg-[#222631] shadow-[0_26px_64px_-16px_rgba(15,23,42,0.34),0_6px_18px_-4px_rgba(15,23,42,0.14)] dark:shadow-[0_30px_76px_-12px_rgba(0,0,0,0.82)] ring-1 ring-black/15 dark:ring-white/10 flex flex-col`}
        >
          {/* Inner Phone Viewport — Clean Luminous Surface (Reference Image 3) */}
          <div className="flex-1 min-h-0 rounded-[30px] overflow-hidden flex flex-col bg-t-surface">
            {/* Mobile Status Bar with Dynamic Island */}
            <div
              className={`h-8 px-6 flex items-center justify-between text-[11px] font-mono tabular-nums font-semibold shrink-0 select-none ${statusBarBg}`}
            >
              <span>09:42</span>
              <div
                aria-hidden="true"
                className="w-[74px] h-[18px] rounded-full bg-[#0F1115]"
              />
              <div className="flex items-center gap-1.5">
                <Wifi className="w-3 h-3" />
                <span className="inline-flex items-center justify-center w-5 h-2.5 rounded-[3px] border border-current p-[1px]">
                  <span className="block w-full h-full bg-current rounded-[1px]" />
                </span>
              </div>
            </div>

            {/* ================= SCREEN 1: WECHAT GROUP CHAT ================= */}
            {phoneScreen === 'chat' && (
              <>
                {/* Luminous Mobile Group Navigation Bar */}
                <div className="px-3.5 py-2.5 bg-t-surface border-b border-t-border/80 flex items-center justify-between gap-2.5 shrink-0">
                  <button
                    type="button"
                    aria-label="返回微信"
                    onClick={onBackToKanban}
                    className="w-8 h-8 rounded-full bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#06AD56] dark:text-[#34D399] hover:bg-[#D1FAE5] dark:hover:bg-[#10B981]/25 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div
                    data-testid="wechat-group-title"
                    className="min-w-0 flex-1 text-[13px] font-semibold text-t-text truncate"
                  >
                    {groupTitle} (
                    <span className="font-mono tabular-nums">{groupMembers.length}</span>)
                  </div>

                  <button
                    type="button"
                    aria-label="群信息"
                    data-testid="wechat-group-info-btn"
                    onClick={() => setPhoneScreen('group_info')}
                    className="w-8 h-8 rounded-full bg-t-elevated/90 text-t-text-2 hover:text-t-text hover:bg-t-elevated inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </div>

                {/* Single-Scroll Clean Luminous Chat Stream */}
                <OverlayScrollArea
                  className="flex-1 min-h-0 bg-t-surface"
                  viewportRef={chatViewportRef}
                  viewportClassName="px-3.5 py-4 space-y-3.5"
                >
                  <div className="text-center">
                    <span className="inline-block px-2.5 py-0.5 text-[10.5px] text-t-muted bg-t-subtle border border-t-border/70 rounded-full font-mono tabular-nums">
                      {workflow.updatedAt || '今天 09:42'}
                    </span>
                  </div>

                  <div
                    data-testid="wechat-group-boundary-notice"
                    className="mx-0.5 px-3 py-2 rounded-xl bg-t-subtle/85 border border-t-border/70 text-[10.5px] leading-relaxed text-t-text-2 text-center"
                  >
                    群聊边界：微信群只做提醒与跳转，不存正式资料，群内口头确认不算事实；正式凭证与操作均以系统留痕为准。
                  </div>

                  {/* Historical Auto Reminder System Notices */}
                  {caseAutoReminders.map((log, idx) => (
                    <div
                      key={`sys-log-${idx}`}
                      className="px-3 text-[10.5px] text-t-muted text-center leading-relaxed"
                    >
                      {log}
                    </div>
                  ))}

                  {/* Historical Dispatched Supervision Cards */}
                  {caseGroupMessages.map((msg) => {
                    const senderName = cleanAgentLabel(
                      msg.senderAgentName || workflow.superAgent.name
                    );
                    return (
                      <div key={msg.id} className="flex items-start gap-2">
                        <AgentBotAvatar
                          agentId={workflow.superAgent.agentId}
                          agentName={senderName}
                          size={28}
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="font-medium text-t-text-2">{senderName}</span>
                            <span className="text-[10.5px] text-t-muted font-mono tabular-nums">
                              {msg.timestamp}
                            </span>
                          </div>
                          <div className="bg-t-surface border border-t-border dark:ring-1 dark:ring-white/[0.08] rounded-2xl overflow-hidden shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06)]">
                            <div className="px-3 py-2 bg-t-subtle/85 border-b border-t-border/75 flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-t-text truncate">
                                {msg.headline}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#06AD56] dark:text-[#34D399] text-[10px] font-medium shrink-0">
                                {msg.assigneeMention}
                              </span>
                            </div>
                            <div className="px-3 py-2.5 text-xs text-t-text-2 leading-relaxed">
                              {msg.summary}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Lightweight WeChat Mini-Program Reminder Card (NO embedded form!) */}
                  <div className="flex items-start gap-2">
                    <AgentBotAvatar
                      agentId={workflow.superAgent.agentId}
                      agentName={agentDisplayName}
                      size={28}
                      thinking={submitting || reminding}
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="font-medium text-t-text-2">{agentDisplayName}</span>
                        <span className="text-[10.5px] text-t-muted">现在</span>
                      </div>

                      <div
                        data-testid="wechat-reminder-card"
                        className="bg-t-surface border border-t-border dark:ring-1 dark:ring-white/[0.08] rounded-2xl overflow-hidden shadow-[0_4px_18px_-6px_rgba(15,23,42,0.09)]"
                      >
                        <div className="h-[3px] w-full" style={{ backgroundColor: cardTopAccent }} />

                        <div className="px-3 py-2 border-b border-t-border/75 flex items-center justify-between gap-2 bg-t-subtle/80">
                          <span className="text-[10.5px] text-t-muted truncate">
                            <span className="font-mono tabular-nums">{workflow.code}</span> ·{' '}
                            {workflow.category}
                          </span>
                          <span
                            className={`text-[10.5px] font-semibold font-mono tabular-nums whitespace-nowrap shrink-0 ${
                              workflow.stage === 'blocked'
                                ? 'text-t-danger'
                                : workflow.stage === 'awaiting_approval'
                                ? 'text-t-warn'
                                : 'text-t-ok'
                            }`}
                          >
                            {hideSensitive002 ? '无审批时效约束' : workflow.slaRemainingText}
                          </span>
                        </div>

                        <div className="p-3 space-y-2.5">
                          <div>
                            <h3
                              className="text-[13px] font-semibold text-t-text leading-[1.42] line-clamp-2"
                              title={workflow.title || '未命名流程'}
                            >
                              {workflow.title || '未命名流程'}
                            </h3>
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-t-text-2">
                              <span className="truncate font-medium text-t-text">
                                {activeOrBlockedStep?.title}
                              </span>
                              <span className="font-mono tabular-nums text-t-ok font-semibold shrink-0">
                                {completedStepsCount}/{workflow.steps.length} · {progressPercent}%
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 w-full bg-t-elevated rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${progressPercent}%`,
                                  backgroundColor: cardTopAccent,
                                }}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 py-2 border-y border-t-border/75">
                            {visibleMetrics.slice(0, 4).map((m) => (
                              <div key={m.label}>
                                <div className="text-[10.5px] text-t-muted">
                                  {m.label}
                                </div>
                                <div className="text-xs font-semibold font-mono tabular-nums text-t-text mt-0.5">
                                  {m.value}
                                </div>
                              </div>
                            ))}
                          </div>

                          {workflow.anomaly?.active && !hideSensitive002 && (
                            <div className="p-2 rounded-xl bg-t-danger-soft border border-t-danger-border text-[10.5px] text-t-danger flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{workflow.anomaly.title}</span>
                            </div>
                          )}

                          <button
                            type="button"
                            data-testid="wechat-open-h5-btn"
                            onClick={() => setPhoneScreen('miniprogram')}
                            className="icon-anim-btn w-full h-9 px-3.5 rounded-full bg-[#07C160] hover:bg-[#06AD56] text-xs font-semibold text-white flex items-center justify-between gap-2 transition-colors cursor-pointer"
                          >
                            <span className="truncate">{actionCtaLabel}</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0 icon-anim-arrow-right" />
                          </button>
                        </div>

                        <div className="px-3 py-1.5 border-t border-t-border/70 bg-t-subtle/50 flex items-center justify-between text-[10px] text-t-muted">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 text-[#07C160]" />
                            <span>擎天智流小程序</span>
                          </span>
                          <span>点击进入系统留痕</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Persisted Local Chat Events */}
                  {localEvents.map((evt) => {
                    if (evt.kind === 'user_bubble') {
                      return (
                        <div
                          key={evt.id}
                          className="flex items-start justify-end gap-2 animate-message-enter"
                        >
                          <div className="max-w-[78%] px-3.5 py-2 rounded-2xl rounded-tr-sm bg-[#ECFDF5] dark:bg-[#10B981]/20 border border-[#07C160]/20 text-t-text text-[13px] leading-relaxed break-words">
                            {evt.text}
                          </div>
                          <div className="w-8 h-8 rounded-full bg-[#07C160] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                            我
                          </div>
                        </div>
                      );
                    }

                    if (evt.kind === 'oral_guard') {
                      return (
                        <div
                          key={evt.id}
                          data-testid="wechat-oral-guard-notice"
                          className="mx-0.5 px-3 py-2 rounded-xl bg-t-warn-soft border border-t-warn-border text-[11px] text-t-warn flex items-start gap-1.5 leading-relaxed animate-message-enter"
                        >
                          <MessageSquareWarning className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{evt.text}</span>
                        </div>
                      );
                    }

                    return (
                      <div key={evt.id} className="flex items-start gap-2 animate-message-enter">
                        <AgentBotAvatar
                          agentId={workflow.superAgent.agentId}
                          agentName={agentDisplayName}
                          size={28}
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="font-medium text-t-text-2">{agentDisplayName}</span>
                            <span className="text-[10.5px] text-t-muted font-mono tabular-nums">
                              {evt.timestamp}
                            </span>
                          </div>
                          <div className="p-3 rounded-2xl rounded-tl-sm bg-t-surface border border-t-border dark:ring-1 dark:ring-white/[0.08] text-xs text-t-text space-y-1 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06)]">
                            <div className="flex items-center gap-1.5 font-semibold text-t-ok">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{evt.text}</span>
                            </div>
                            {evt.subText && (
                              <p className="text-xs text-t-text-2 leading-relaxed">
                                {evt.subText}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </OverlayScrollArea>

                {/* Floating Pill Mobile Input Bar (Reference Image 3) */}
                <form
                  onSubmit={handleSendOralMessage}
                  className="px-3.5 pt-1.5 pb-2 bg-t-surface shrink-0"
                >
                  <div className="flex items-center gap-1.5 pl-3.5 pr-1.5 py-1.5 rounded-full bg-t-surface border border-t-border-strong/75 shadow-[0_4px_16px_-4px_rgba(15,23,42,0.10)] focus-within:border-[#07C160] transition-colors">
                    <input
                      type="text"
                      aria-label="微信群聊输入框"
                      data-testid="wechat-oral-input"
                      value={oralInput}
                      onChange={(e) => setOralInput(e.target.value)}
                      placeholder="发消息体验口头确认拦截…"
                      className="flex-1 h-7 text-xs bg-transparent text-t-text placeholder:text-t-muted focus:outline-none"
                    />
                    <button
                      type="submit"
                      data-testid="wechat-oral-send"
                      disabled={!oralInput.trim()}
                      className="h-7 px-3 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-full transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      发送
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* ================= SCREEN 2: IN-PHONE WECHAT MINI-PROGRAM / H5 SHEET ================= */}
            {phoneScreen === 'miniprogram' && (
              <div
                data-testid="h5-formal-action-sheet"
                className="flex-1 min-h-0 flex flex-col bg-t-surface"
              >
                {/* Authentic WeChat Mini-Program Navigation Bar with Capsule */}
                <div className="px-3 py-2 bg-t-surface border-b border-t-border flex items-center justify-between gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="wechat-miniprogram-back"
                    onClick={() => setPhoneScreen('chat')}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-t-text hover:text-[#07C160] transition-colors shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>群聊</span>
                  </button>

                  <div className="min-w-0 flex-1 text-center text-xs font-semibold text-t-text truncate">
                    擎天智流 · 系统留痕
                  </div>

                  {/* Authentic WeChat Mini-Program Capsule */}
                  <div className="inline-flex items-center rounded-full border border-t-border-strong bg-t-subtle px-2 py-1 gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label="小程序信息"
                      onClick={() => setPhoneScreen('group_info')}
                      className="text-t-text hover:text-[#07C160] cursor-pointer"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-px h-3 bg-t-border-strong" />
                    <button
                      type="button"
                      aria-label="退出小程序返回微信群"
                      onClick={() => setPhoneScreen('chat')}
                      className="text-t-text hover:text-[#07C160] cursor-pointer"
                    >
                      <CircleDot className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Mini-Program Official Body */}
                <OverlayScrollArea
                  className="flex-1 min-h-0"
                  viewportClassName="p-3.5 space-y-3.5"
                >
                  {/* Official Trace Banner */}
                  <div className="flex items-center justify-between gap-2 text-[11px] text-t-ok">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#07C160] shrink-0" />
                      <span>系统正式留痕页 · {roleSummaryLabel}</span>
                    </span>
                    <span className="font-mono tabular-nums text-t-muted">
                      {completedStepsCount}/{workflow.steps.length} · {progressPercent}%
                    </span>
                  </div>

                  {/* Case Header */}
                  <div className="pb-3 border-b border-t-border space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-t-muted">
                      <span className="truncate">
                        <span className="font-mono tabular-nums">{workflow.code}</span> ·{' '}
                        {workflow.category}
                      </span>
                      <span
                        className={`font-semibold font-mono tabular-nums whitespace-nowrap shrink-0 ${
                          workflow.stage === 'blocked'
                            ? 'text-t-danger'
                            : workflow.stage === 'awaiting_approval'
                            ? 'text-t-warn'
                            : 'text-t-ok'
                        }`}
                      >
                        {hideSensitive002 ? '无审批时效约束' : workflow.slaRemainingText}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-t-text leading-snug line-clamp-2">
                      {workflow.title || '未命名流程'}
                    </h3>
                    <div className="text-[11px] text-t-text-2">
                      当前站：{activeOrBlockedStep?.title}
                    </div>
                  </div>

                  {/* Local Error Banner */}
                  {submitError && (
                    <div
                      data-testid="h5-submit-error"
                      className="p-2.5 bg-t-danger-soft border border-t-danger-border rounded-lg text-[11px] text-t-danger flex items-start justify-between gap-2"
                    >
                      <span>{submitError}</span>
                      <button
                        type="button"
                        disabled={refreshing}
                        onClick={() => void handleLocalRefresh()}
                        className="inline-flex items-center gap-1 underline font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                        <span>重试</span>
                      </button>
                    </div>
                  )}

                  {submittedSuccess && (
                    <div className="p-2.5 bg-t-ok-soft border border-t-ok-border rounded-lg text-[11px] text-t-ok leading-relaxed">
                      {submittedSuccess}
                    </div>
                  )}

                  {/* Perspective 1: Manager Supervision */}
                  {perspective === 'manager' ? (
                    <div data-testid="h5-manager-supervision" className="space-y-3.5">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2 pb-3 border-b border-t-border">
                        {visibleMetrics.slice(0, 4).map((m) => (
                          <div key={m.label}>
                            <div className="text-[10.5px] text-t-muted">
                              {m.label}
                            </div>
                            <div className="text-xs font-semibold font-mono tabular-nums text-t-text mt-0.5">
                              {m.value}
                            </div>
                          </div>
                        ))}
                      </div>

                      <form onSubmit={handleManagerSendReminder} className="space-y-2.5">
                        <label
                          htmlFor={`h5-manager-note-${workflow.id}`}
                          className="text-xs font-semibold text-t-text flex items-center gap-1.5"
                        >
                          <BellRing className="w-3.5 h-3.5 text-[#07C160]" />
                          <span>向微信群推送催办卡片</span>
                        </label>

                        <textarea
                          id={`h5-manager-note-${workflow.id}`}
                          data-testid="h5-manager-remind-input"
                          rows={3}
                          value={managerNote}
                          onChange={(e) => setManagerNote(e.target.value)}
                          placeholder={`填写催办内容（留空将自动催办 @${
                            activeOrBlockedStep?.assigneeName || '当前负责人'
                          }）…`}
                          className="w-full px-3 py-2 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent leading-relaxed"
                        />

                        <button
                          type="submit"
                          data-testid="h5-manager-remind-btn"
                          disabled={reminding}
                          className="w-full h-9 px-4 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {reminding ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>推送催办卡片到群聊</span>
                        </button>
                      </form>
                    </div>
                  ) : perspective === 'executor' ? (
                    myStep?.status === 'completed' ? (
                      <div data-testid="h5-executor-completed-receipt" className="space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-t-ok">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>当前办理站已完成并留痕</span>
                        </div>
                        <div className="text-xs text-t-text-2">
                          {myStep.title}
                          {myStep.completedAt ? (
                            <>
                              {' '}
                              · <span className="font-mono tabular-nums">{myStep.completedAt}</span>
                            </>
                          ) : null}
                        </div>
                        {myStep.outputSummary && (
                          <div className="p-2.5 rounded-lg bg-t-subtle border border-t-border text-xs text-t-text leading-relaxed">
                            {myStep.outputSummary}
                          </div>
                        )}
                        {workflow.h5Fields.length > 0 && (
                          <div className="divide-y divide-t-border border-t border-t-border">
                            {workflow.h5Fields.map((field) => (
                              <div
                                key={field.key}
                                className="py-2 flex items-start justify-between gap-3 text-xs"
                              >
                                <span className="text-t-muted shrink-0">
                                  {field.label}
                                </span>
                                <span className="text-t-text font-medium text-right break-words">
                                  {workflow.h5SubmittedData?.[field.key] ||
                                    formValues[field.key] ||
                                    '已提交'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <form onSubmit={handleExecutorSubmit} className="space-y-3">
                        <div className="text-xs font-semibold text-t-text">
                          @{myStep?.assigneeName || '执行人'} · {myStep?.title || '当前待办站'}
                        </div>

                        {workflow.h5Fields.map((field) => {
                          const fieldId = `h5-${workflow.id}-${field.key}`;
                          return (
                            <div key={field.key} className="space-y-1">
                              <label
                                htmlFor={fieldId}
                                className="block text-[11px] font-medium text-t-text-2"
                              >
                                {field.label}
                              </label>
                              {field.type === 'select' && field.options ? (
                                <CustomSelect
                                  id={fieldId}
                                  ariaLabel={field.label}
                                  variant="h5"
                                  value={formValues[field.key] ?? field.defaultValue ?? ''}
                                  options={field.options}
                                  onChange={(nextVal) =>
                                    setFormValues((prev) => ({
                                      ...prev,
                                      [field.key]: nextVal,
                                    }))
                                  }
                                />
                              ) : field.type === 'textarea' ? (
                                <textarea
                                  id={fieldId}
                                  rows={2}
                                  required={field.required}
                                  value={formValues[field.key] ?? field.defaultValue}
                                  onChange={(e) =>
                                    setFormValues((prev) => ({
                                      ...prev,
                                      [field.key]: e.target.value,
                                    }))
                                  }
                                  placeholder={field.placeholder}
                                  className="w-full px-3 py-2 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent leading-relaxed"
                                />
                              ) : (
                                <input
                                  id={fieldId}
                                  type={field.type}
                                  required={field.required}
                                  value={formValues[field.key] ?? field.defaultValue}
                                  onChange={(e) =>
                                    setFormValues((prev) => ({
                                      ...prev,
                                      [field.key]: e.target.value,
                                    }))
                                  }
                                  placeholder={field.placeholder}
                                  className="w-full h-9 px-3 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent font-mono tabular-nums"
                                />
                              )}
                            </div>
                          );
                        })}

                        <button
                          type="submit"
                          disabled={submitting}
                          className="icon-anim-btn w-full h-9 px-4 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {submitting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ArrowRight className="w-3.5 h-3.5 icon-anim-arrow-right" />
                          )}
                          <span>
                            提交留痕并通知 @{nextStep ? nextStep.assigneeName : '归档'}
                          </span>
                        </button>
                      </form>
                    )
                  ) : awaitingStep && isStore002 ? (
                    <div data-testid="h5-002-minimal-approval" className="space-y-3">
                      <div className="space-y-1 pb-2.5 border-b border-t-border">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-t-warn">
                          <UserCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            @{awaitingStep.assigneeName} · {awaitingStep.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-t-text-2 leading-snug">
                          通过免填意见；不通过须填写原因，申请将直接作废退回。
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="h5-002-pass"
                          disabled={submitting}
                          onClick={() => void handleStore002Pass()}
                          className="h-9 px-2.5 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {submitting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>通过（免填意见）</span>
                        </button>
                        <button
                          type="button"
                          data-testid="h5-002-reject-toggle"
                          disabled={submitting}
                          onClick={() => {
                            setSubmitError(null);
                            setRejectMode002((prev) => !prev);
                          }}
                          className={`h-9 px-2.5 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                            rejectMode002
                              ? 'bg-t-danger-soft border-t-danger text-t-danger'
                              : 'bg-t-surface border-t-danger-border text-t-danger hover:bg-t-danger-soft'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>不通过（作废退回）</span>
                        </button>
                      </div>

                      {rejectMode002 && (
                        <div className="p-2.5 rounded-lg bg-t-danger-soft border border-t-danger-border space-y-2">
                          <label
                            htmlFor={`h5-002-reject-${workflow.id}`}
                            className="block text-[11px] font-medium text-t-danger"
                          >
                            不通过原因（必填）
                          </label>
                          <textarea
                            id={`h5-002-reject-${workflow.id}`}
                            aria-label="002 不通过原因"
                            data-testid="h5-002-reject-reason"
                            rows={2}
                            value={rejectReason002}
                            onChange={(e) => {
                              setRejectReason002(e.target.value);
                              if (submitError) setSubmitError(null);
                            }}
                            placeholder="请填写不通过原因..."
                            className="w-full px-2.5 py-1.5 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-danger-border rounded-md focus:outline-none focus:border-t-danger"
                          />
                          <button
                            type="button"
                            data-testid="h5-002-reject-confirm"
                            disabled={submitting}
                            onClick={() => void handleStore002Reject()}
                            className="w-full h-9 px-3 text-xs font-semibold text-white bg-t-danger hover:opacity-90 rounded-md transition-opacity cursor-pointer disabled:opacity-50"
                          >
                            确认不通过并作废
                          </button>
                        </div>
                      )}
                    </div>
                  ) : awaitingStep ? (
                    <form onSubmit={handleApproverSubmit} className="space-y-3">
                      <div className="space-y-1 pb-2.5 border-b border-t-border">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-t-warn">
                          <UserCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            @{awaitingStep.assigneeName} · {awaitingStep.title}
                          </span>
                        </div>
                        {myStep?.outputSummary && (
                          <div className="text-[11px] text-t-text-2">
                            {myStep.outputSummary}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`h5-approve-${workflow.id}`}
                          className="block text-[11px] font-medium text-t-text-2"
                        >
                          审批意见
                        </label>
                        <textarea
                          id={`h5-approve-${workflow.id}`}
                          rows={3}
                          value={approverComment}
                          onChange={(e) => setApproverComment(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-border-strong/80 rounded-lg focus:outline-none focus:border-t-accent leading-relaxed"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full h-9 px-4 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>同意留痕并通知下游</span>
                      </button>
                    </form>
                  ) : (
                    <div className="py-4 text-xs text-t-muted">
                      {workflow.stage === 'completed'
                        ? '本案已全站审批归档，当前无待审批环节。'
                        : '本案当前处于非审批阶段，可切换视角查看。'}
                    </div>
                  )}
                </OverlayScrollArea>

                <div className="px-3.5 py-2 border-t border-t-border bg-t-subtle text-[10.5px] text-t-muted text-center shrink-0">
                  提交后直接写入擎天智流案卷留痕，自动返回微信群同步摘要
                </div>
              </div>
            )}

            {/* ================= SCREEN 3: IN-PHONE WECHAT GROUP INFO ================= */}
            {phoneScreen === 'group_info' && (
              <div
                data-testid="wechat-group-info-drawer"
                className="flex-1 min-h-0 flex flex-col bg-t-subtle"
              >
                <div className="px-3.5 py-2.5 bg-t-surface border-b border-t-border/80 flex items-center justify-between gap-2.5 shrink-0">
                  <button
                    type="button"
                    aria-label="返回群聊"
                    onClick={() => setPhoneScreen('chat')}
                    className="w-8 h-8 rounded-full bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#06AD56] dark:text-[#34D399] hover:bg-[#D1FAE5] dark:hover:bg-[#10B981]/25 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="flex-1 text-[13px] font-semibold text-t-text truncate">
                    聊天信息 (
                    <span className="font-mono tabular-nums">{groupMembers.length}</span>)
                  </div>
                  <div className="w-8 shrink-0" />
                </div>

                <OverlayScrollArea className="flex-1 min-h-0" viewportClassName="space-y-2.5 pb-4">
                  {/* Member Grid */}
                  <div className="bg-t-surface px-4 py-4 grid grid-cols-4 gap-3 border-b border-t-border/60">
                    {groupMembers.map((m) => (
                      <div key={m.name} className="flex flex-col items-center gap-1 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-xl flex items-center justify-center text-xs font-semibold ${
                            m.isAgent
                              ? 'bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#06AD56] dark:text-[#34D399]'
                              : 'bg-t-elevated text-t-text-2'
                          }`}
                        >
                          {cleanAgentLabel(m.name).slice(0, 1)}
                        </div>
                        <div className="text-[11px] font-medium text-t-text truncate max-w-full">
                          {cleanAgentLabel(m.name)}
                        </div>
                        <div className="text-[10px] text-t-muted truncate max-w-full">
                          {m.roleLabel}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Group Name & Announcement */}
                  <div className="bg-t-surface border-y border-t-border/60 divide-y divide-t-border/70">
                    <div className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <span className="text-t-text shrink-0">群聊名称</span>
                      <span className="text-t-muted truncate text-right">
                        {groupTitle}
                      </span>
                    </div>
                    <div className="px-4 py-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-t-text">
                        <Info className="w-3.5 h-3.5 text-[#07C160]" />
                        <span>群公告</span>
                      </div>
                      <p className="text-xs text-t-text-2 leading-relaxed">
                        1. 微信群只做节点提醒、超期催办与小程序跳转；
                        <br />
                        2. 不在群内沉淀正式案件材料与凭证；
                        <br />
                        3. 群内口头确认与聊天附件不算流程事实，一律以擎天智流系统留痕为准。
                      </p>
                    </div>
                  </div>

                  <div className="px-4 pt-1">
                    <button
                      type="button"
                      onClick={onBackToKanban}
                      className="icon-anim-btn w-full h-9 px-4 rounded-full bg-t-surface border border-t-border text-xs font-semibold text-[#06AD56] dark:text-[#34D399] hover:bg-[#ECFDF5] dark:hover:bg-[#10B981]/15 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 icon-anim-external" />
                      <span>在工作台打开本案完整卷宗</span>
                    </button>
                  </div>
                </OverlayScrollArea>
              </div>
            )}

            {/* Mobile Home Indicator */}
            <div
              className={`h-4 flex items-center justify-center shrink-0 ${
                phoneScreen === 'group_info' ? 'bg-t-subtle' : 'bg-t-surface'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-28 h-1 rounded-full bg-black/20 dark:bg-white/20"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
