import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  Mic,
  MoreHorizontal,
  PlusCircle,
  Smile,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { WorkbenchRole, WorkflowItem } from '../types/workflow';
import { AgentBotAvatar } from './AgentBotAvatar';
import { CustomSelect } from './CustomSelect';
import { OverlayScrollArea } from './OverlayScrollArea';

interface H5TaskGuideProps {
  workflow: WorkflowItem;
  role: WorkbenchRole;
  onCompleteStep: (workflowId: string, formData: Record<string, string>) => Promise<void>;
  onApproveNext: (workflowId: string, comment: string) => Promise<void>;
  onRejectStep?: (workflowId: string, stepId: string, reason: string) => Promise<void>;
  onBackToKanban: () => void;
}

function isHiddenMetricOn002(label: string, value: string | number): boolean {
  const combined = `${label} ${String(value)}`;
  return /6000|分诊|评分|AI\s*评分|阈值/i.test(combined);
}

export function H5TaskGuide({
  workflow,
  role,
  onCompleteStep,
  onApproveNext,
  onRejectStep,
  onBackToKanban,
}: H5TaskGuideProps) {
  const perspective: 'executor' | 'approver' = role === 'approver' ? 'approver' : 'executor';
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [approverComment, setApproverComment] = useState(
    '已核验交付件与风险说明，同意按标准推进下一站。'
  );
  const [rejectMode002, setRejectMode002] = useState(false);
  const [rejectReason002, setRejectReason002] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState<string | null>(null);
  const [submittedUserMsg, setSubmittedUserMsg] = useState<string | null>(null);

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
  const visibleMetrics =
    isStore002 && perspective === 'approver'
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

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const field of workflow.h5Fields) {
      initial[field.key] = workflow.h5SubmittedData?.[field.key] ?? field.defaultValue;
    }
    setFormValues(initial);
    setRejectMode002(false);
    setRejectReason002('');
    setSubmitError(null);
    setSubmittedSuccess(null);
    setSubmittedUserMsg(null);
  }, [workflow.id, workflow.stage, role]);

  const handleExecutorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onCompleteStep(workflow.id, formValues);
      setSubmittedUserMsg(
        `已在微信群推进卡片完成「${myStep?.title}」提交，请 @${nextStep?.assigneeName || '后续节点负责人'} 接力查收。`
      );
      setSubmittedSuccess(
        `已同步工作台与地铁轨道图！流程已自动推进，并已在本群 @${nextStep?.assigneeName || '归档中心'} 发送接力卡片提醒。`
      );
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
      setSubmittedUserMsg(
        `已通过微信群推进卡片确认同意「${awaitingStep?.title}」：${approverComment}`
      );
      setSubmittedSuccess(
        `审批已通过！轨道推进图已实时刷新，系统已自动在群内向后续环节同步通知卡片。`
      );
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
      setSubmittedUserMsg(`已确认通过「${awaitingStep?.title}」（免填意见）。`);
      setSubmittedSuccess('审批已通过，申请已进入后续诉讼流转节点。');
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
      setSubmittedUserMsg(`已不通过「${awaitingStep.title}」（作废退回）：${trimmed}`);
      setSubmittedSuccess('本诉讼申请已作废退回，如需再次提起请重新发起申请。');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '审批不通过提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const cardTopAccent =
    workflow.stage === 'blocked'
      ? '#FA5151'
      : workflow.stage === 'awaiting_approval'
      ? '#FF9700'
      : '#07C160';

  const groupTitle = `${workflow.superAgent.name} · ${workflow.code} 专项推进群`;

  return (
    <div data-workflow-id={workflow.id} data-perspective={perspective} className="max-w-[436px] mx-auto py-3 space-y-3">
      {/* Authentic WeChat Group Chat Frame */}
      <div className="w-full bg-[#EDEDED] border border-t-border-strong rounded-[24px] overflow-hidden flex flex-col shadow-sm dark:shadow-lg">
        {/* Authentic WeChat Group Header */}
        <div className="px-3.5 py-3 bg-[#F3F3F3] border-b border-[#DFDFDF] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToKanban}
            className="inline-flex items-center gap-0.5 text-xs font-medium text-[#1E1E1E] hover:text-[#07C160] transition-colors shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>返回</span>
          </button>

          <div className="min-w-0 text-center flex-1 text-[13px] font-semibold text-[#111827] truncate">
            {groupTitle} (6)
          </div>

          <button
            type="button"
            aria-label="群信息"
            className="p-1 text-[#4A4A4A] rounded hover:bg-[#E5E5E5] shrink-0"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* WeChat Chat Canvas */}
        <OverlayScrollArea
          className="flex-1 bg-[#EDEDED]"
          viewportClassName="p-3.5 space-y-3.5 max-h-[760px]"
        >
          <div className="text-center">
            <span className="inline-block px-2 py-0.5 text-[11px] text-[#595959] bg-[#E2E2E2]/80 rounded font-mono tabular-nums">
              {workflow.updatedAt || '今天 09:42'}
            </span>
          </div>

          {/* Bot Message Row with WeChat Group Advance Card */}
          <div className="flex items-start gap-2.5">
            <AgentBotAvatar
              agentId={workflow.superAgent.agentId}
              agentName={workflow.superAgent.name}
              size={42}
              thinking={submitting}
            />

            <div className="flex-1 min-w-0 space-y-1">
              <div className="text-[11px] text-[#7A7A7A]">
                {workflow.superAgent.name}
              </div>

              {/* Interactive WeChat Group Process Advancement Card */}
              <div className="bg-white border border-[#DCDCDC] rounded-xl overflow-hidden shadow-2xs">
                {/* Colored top bar */}
                <div className="h-1 w-full" style={{ backgroundColor: cardTopAccent }} />

                {/* Card Header */}
                <div className="px-3.5 py-2 border-b border-[#F0F0F0] flex items-center justify-between gap-2 bg-[#FAFAFA]">
                  <span className="text-[11px] font-mono text-[#6E6E6E] truncate">
                    {workflow.code} · {workflow.category}
                  </span>
                  <span
                    className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      workflow.stage === 'blocked'
                        ? 'text-[#FA5151]'
                        : workflow.stage === 'awaiting_approval'
                        ? 'text-[#D97706]'
                        : 'text-[#07C160]'
                    }`}
                  >
                    {isStore002 && perspective === 'approver'
                      ? '无审批时效约束'
                      : workflow.slaRemainingText}
                  </span>
                </div>

                {/* Card Body */}
                <div className="p-3.5 space-y-3">
                  <div>
                    <h3 className="text-[13px] font-semibold text-[#111827] leading-snug truncate" title={workflow.title || '未命名流程'}>
                      {workflow.title || '未命名流程'}
                    </h3>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#5C5C5C]">
                      <span className="truncate font-medium text-[#1E1E1E]">
                        {activeOrBlockedStep?.title}
                      </span>
                      <span className="font-mono tabular-nums text-[#07C160] font-semibold shrink-0">
                        {completedStepsCount}/{workflow.steps.length} · {progressPercent}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full bg-[#EFEFEF] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${progressPercent}%`,
                          backgroundColor: cardTopAccent,
                        }}
                      />
                    </div>
                  </div>

                  {/* Key Metrics Snapshot (flat hairline grid, no nested bordered box) */}
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 py-2.5 border-y border-[#F0F0F0]">
                    {visibleMetrics.map((m) => (
                      <div key={m.label}>
                        <div className="text-[11px] text-[#595959]">{m.label}</div>
                        <div className="text-xs font-semibold font-mono text-[#1E1E1E] mt-0.5">
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>
                  {workflow.anomaly?.active && !(isStore002 && perspective === 'approver') && (
                    <div className="p-2 rounded bg-[#FFF5F5] border border-[#FED7D7] text-[11px] text-[#C53030] flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#FA5151] shrink-0 mt-0.5" />
                      <span>{workflow.anomaly.title}</span>
                    </div>
                  )}

                  {/* Inline Action Area inside WeChat Group Card */}
                  {submitError && (
                    <div className="p-2.5 bg-[#FFF5F3] border border-[#FFD3CA] rounded-lg text-[11px] text-[#C53030] flex items-start justify-between gap-2">
                      <span>{submitError}</span>
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="underline font-semibold shrink-0 cursor-pointer"
                      >
                        刷新
                      </button>
                    </div>
                  )}

                  {submittedSuccess ? (
                    <div className="p-3 bg-[#F2FBF6] border border-[#B7EBD0] rounded-lg space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#07C160]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>本推进卡片已办理并同步</span>
                      </div>
                      <p className="text-[11px] text-[#2C6B49] leading-relaxed">
                        {submittedSuccess}
                      </p>
                    </div>
                  ) : perspective === 'executor' ? (
                    <form onSubmit={handleExecutorSubmit} className="space-y-2.5 pt-2 border-t border-[#F0F0F0]">
                      <div className="text-[11px] font-semibold text-[#1E1E1E]">
                        @{myStep?.assigneeName || '执行人'} · {myStep?.title}
                      </div>

                      {workflow.h5Fields.map((field) => {
                        const fieldId = `h5-${workflow.id}-${field.key}`;
                        return (
                          <div key={field.key} className="space-y-1">
                            <label htmlFor={fieldId} className="block text-[11px] font-medium text-[#4A4A4A]">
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
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#07C160]"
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
                                className="w-full min-h-[36px] px-2.5 py-1.5 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#07C160] font-mono"
                              />
                            )}
                          </div>
                        );
                      })}

                      <button
                        type="submit"
                        disabled={submitting || myStep?.status === 'completed'}
                        className="w-full min-h-[38px] px-3 py-2 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {myStep?.status === 'completed'
                            ? '当前站已提交'
                            : `提交并 @${nextStep ? nextStep.assigneeName : '归档'}`}
                        </span>
                      </button>
                    </form>
                  ) : awaitingStep && isStore002 ? (
                    <div
                      data-testid="h5-002-minimal-approval"
                      className="space-y-2.5 pt-2 border-t border-[#F0F0F0]"
                    >
                      <div className="space-y-1 pb-2 border-b border-[#F0F0F0]">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9A5B00]">
                          <UserCheck className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                          <span>@{awaitingStep.assigneeName} · {awaitingStep.title}</span>
                        </div>
                        <div className="text-[11px] text-[#5C5C5C] leading-snug">
                          通过免填意见；不通过须填写原因，申请将直接作废退回。
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="h5-002-pass"
                          disabled={submitting}
                          onClick={() => void handleStore002Pass()}
                          className="min-h-[38px] px-2.5 py-2 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {submitting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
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
                          className={`min-h-[38px] px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                            rejectMode002
                              ? 'bg-[#FFF5F5] border-[#FA5151] text-[#FA5151]'
                              : 'bg-white border-[#DCDCDC] text-[#FA5151] hover:bg-[#FFF5F5]'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>不通过（作废退回）</span>
                        </button>
                      </div>

                      {rejectMode002 && (
                        <div className="p-2.5 rounded-lg bg-[#FFF5F5] border border-[#FED7D7] space-y-2">
                          <label
                            htmlFor={`h5-002-reject-${workflow.id}`}
                            className="block text-[11px] font-medium text-[#C53030]"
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
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#FEB2B2] rounded-md focus:outline-none focus:border-[#FA5151]"
                          />
                          <button
                            type="button"
                            data-testid="h5-002-reject-confirm"
                            disabled={submitting}
                            onClick={() => void handleStore002Reject()}
                            className="w-full min-h-[34px] px-3 py-1.5 text-xs font-semibold text-white bg-[#FA5151] hover:bg-[#E04343] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            确认不通过并作废
                          </button>
                        </div>
                      )}
                    </div>
                  ) : awaitingStep ? (
                    <form onSubmit={handleApproverSubmit} className="space-y-2.5 pt-2 border-t border-[#F0F0F0]">
                      <div className="space-y-1 pb-2 border-b border-[#F0F0F0]">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9A5B00]">
                          <UserCheck className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                          <span>@{awaitingStep.assigneeName} · {awaitingStep.title}</span>
                        </div>
                        {myStep?.outputSummary && (
                          <div className="text-[11px] text-[#5C5C5C] leading-snug">
                            {myStep.outputSummary}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`h5-approve-${workflow.id}`}
                          className="block text-[11px] font-medium text-[#4A4A4A]"
                        >
                          审批意见
                        </label>
                        <textarea
                          id={`h5-approve-${workflow.id}`}
                          rows={2}
                          value={approverComment}
                          onChange={(e) => setApproverComment(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#07C160]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full min-h-[38px] px-3 py-2 text-xs font-semibold text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>同意并通知下游</span>
                      </button>
                    </form>
                  ) : (
                    <div className="pt-2 border-t border-[#F0F0F0] flex items-center justify-between gap-2">
                      <span className="text-xs text-[#5C5C5C]">
                        {workflow.stage === 'completed'
                          ? '已全站审批归档'
                          : '暂无待审批环节'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Post-Submission Group Chat Bubbles */}
          {submittedUserMsg && (
            <div className="flex items-start justify-end gap-2.5 animate-message-enter">
              <div className="max-w-[78%] px-3 py-2 rounded-xl rounded-tr-xs bg-[#95EC69] text-[#111827] text-xs leading-relaxed shadow-2xs">
                {submittedUserMsg}
              </div>
              <div className="w-9 h-9 rounded-md bg-t-cta text-white text-xs font-semibold flex items-center justify-center shrink-0">
                我
              </div>
            </div>
          )}

          {submittedSuccess && (
            <div className="flex items-start gap-2.5 animate-message-enter">
              <AgentBotAvatar
                agentId={workflow.superAgent.agentId}
                agentName={workflow.superAgent.name}
                size={42}
              />
              <div className="flex-1 min-w-0 space-y-1">
                <div className="text-[11px] text-[#7A7A7A]">
                  {workflow.superAgent.name}
                </div>
                <div className="p-3 rounded-xl rounded-tl-xs bg-white border border-[#DCDCDC] text-xs text-[#1E1E1E] space-y-2 shadow-2xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#07C160]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>已同步</span>
                  </div>
                  <p className="text-[#4A4A4A] leading-relaxed">{submittedSuccess}</p>
                  <button
                    type="button"
                    onClick={onBackToKanban}
                    className="w-full py-1.5 px-3 text-xs font-medium text-[#07C160] bg-[#F2FBF6] hover:bg-[#E2F7EC] border border-[#B7EBD0] rounded-md transition-colors cursor-pointer"
                  >
                    返回工作台
                  </button>
                </div>
              </div>
            </div>
          )}
        </OverlayScrollArea>

        {/* Authentic WeChat Bottom Input Bar */}
        <div className="px-3 py-2.5 bg-[#F7F7F7] border-t border-[#DCDCDC] flex items-center gap-2 text-[#5C5C5C]">
          <Mic className="w-5 h-5 shrink-0" />
          <div className="flex-1 h-8 px-3 bg-white border border-[#E5E5E5] rounded-md" />
          <Smile className="w-5 h-5 shrink-0" />
          <PlusCircle className="w-5 h-5 shrink-0" />
        </div>
      </div>
    </div>
  );
}
