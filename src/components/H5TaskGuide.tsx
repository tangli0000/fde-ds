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
} from 'lucide-react';
import type { WorkbenchRole, WorkflowItem } from '../types/workflow';
import { AgentBotAvatar } from './AgentBotAvatar';

interface H5TaskGuideProps {
  workflow: WorkflowItem;
  role: WorkbenchRole;
  onCompleteStep: (workflowId: string, formData: Record<string, string>) => Promise<void>;
  onApproveNext: (workflowId: string, comment: string) => Promise<void>;
  onBackToKanban: () => void;
}

export function H5TaskGuide({
  workflow,
  role,
  onCompleteStep,
  onApproveNext,
  onBackToKanban,
}: H5TaskGuideProps) {
  const perspective: 'executor' | 'approver' = role === 'approver' ? 'approver' : 'executor';
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [approverComment, setApproverComment] = useState(
    '已核验交付件与风险说明，同意按标准推进下一站。'
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState<string | null>(null);
  const [submittedUserMsg, setSubmittedUserMsg] = useState<string | null>(null);

  const myStep = workflow.steps.find((s) => s.isMyStep);
  const myIndex = workflow.steps.findIndex((s) => s.isMyStep);
  const nextStep =
    myIndex >= 0 && myIndex + 1 < workflow.steps.length ? workflow.steps[myIndex + 1] : null;
  const awaitingStep = workflow.steps.find((s) => s.status === 'awaiting_approval');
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
        <div className="p-3.5 space-y-3.5 bg-[#EDEDED] flex-1 max-h-[760px] overflow-y-auto">
          <div className="text-center">
            <span className="inline-block px-2 py-0.5 text-[11px] text-[#595959] bg-[#E2E2E2]/80 rounded font-mono tabular-nums">
              {workflow.updatedAt || '今天 09:42'}
            </span>
          </div>

          {/* Bot Message Row with WeChat Group Advance Card */}
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-md bg-[#1B2232] flex items-center justify-center shrink-0 shadow-2xs">
              <AgentBotAvatar
                agentId={workflow.superAgent.agentId}
                agentName={workflow.superAgent.name}
                size={30}
                forceTheme="dark"
                thinking={submitting}
              />
            </div>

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
                    {workflow.slaRemainingText}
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
                    {workflow.metrics.map((m) => (
                      <div key={m.label}>
                        <div className="text-[11px] text-[#595959]">{m.label}</div>
                        <div className="text-xs font-semibold font-mono text-[#1E1E1E] mt-0.5">
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>
                  {workflow.anomaly?.active && (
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
                            {field.type === 'select' ? (
                              <select
                                id={fieldId}
                                value={formValues[field.key] ?? field.defaultValue}
                                onChange={(e) =>
                                  setFormValues((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.value,
                                  }))
                                }
                                className="w-full min-h-[36px] px-2.5 py-1.5 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#07C160]"
                              >
                                {field.options?.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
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
              <div className="w-9 h-9 rounded-md bg-[#1B2232] flex items-center justify-center shrink-0 shadow-2xs">
                <AgentBotAvatar
                  agentId={workflow.superAgent.agentId}
                  agentName={workflow.superAgent.name}
                  size={30}
                  forceTheme="dark"
                />
              </div>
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
        </div>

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
