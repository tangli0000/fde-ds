import { useEffect, useId, useMemo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { ThinkingOrb, type OrbState } from 'thinking-orbs';
import { useIsDark } from '../hooks/useTheme';
import type { ChatAttachment } from '../types/workflow';
import { AgentBotAvatar } from './AgentBotAvatar';
import { AttachmentTypeIcon } from './AttachmentBits';

function ThinkingStepSpinner({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  const gradId = useId();
  return (
    <svg
      className={`${className} text-t-accent animate-spin shrink-0`}
      style={{ animationDuration: '900ms' }}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="2" y1="2" x2="14" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.08" />
          <stop offset="55%" stopColor="currentColor" stopOpacity="0.55" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="1" />
        </linearGradient>
      </defs>
      <circle
        cx="8"
        cy="8"
        r="5.75"
        stroke="currentColor"
        strokeOpacity="0.14"
        strokeWidth="1.5"
      />
      <path
        d="M8 2.25A5.75 5.75 0 1 1 2.25 8"
        stroke={`url(#${gradId})`}
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface AgentThinkingCardProps {
  agentId: string;
  agentName: string;
  attachments: ChatAttachment[];
  isUploadingAttachments: boolean;
  contextLabel?: string;
}

export function AgentThinkingCard({
  agentId,
  agentName,
  attachments,
  isUploadingAttachments,
  contextLabel,
}: AgentThinkingCardProps) {
  const isDark = useIsDark();
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [readIdx, setReadIdx] = useState(0);
  const [reasoningIdx, setReasoningIdx] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);

  const isTestEnv =
    (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
    (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test');

  const attachmentKey = useMemo(
    () => attachments.map((a) => `${a.id}:${a.name}`).join('|'),
    [attachments]
  );

  useEffect(() => {
    setReadIdx(0);
    setReasoningIdx(0);
    setElapsedMs(0);
  }, [attachmentKey]);

  useEffect(() => {
    if (isTestEnv) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isTestEnv, attachmentKey]);

  useEffect(() => {
    if (isTestEnv || isUploadingAttachments) return;

    if (attachments.length > 0 && readIdx < attachments.length) {
      const perFileMs = Math.max(600, Math.min(950, Math.floor(4200 / attachments.length)));
      const timer = window.setTimeout(() => {
        setReadIdx((prev) => prev + 1);
      }, perFileMs);
      return () => window.clearTimeout(timer);
    }

    if (reasoningIdx < 2) {
      const stepMs = 950;
      const timer = window.setTimeout(() => {
        setReasoningIdx((prev) => Math.min(2, prev + 1));
      }, stepMs);
      return () => window.clearTimeout(timer);
    }
  }, [isTestEnv, isUploadingAttachments, attachments.length, readIdx, reasoningIdx]);

  const hasAttachments = attachments.length > 0;
  const allAttachmentsRead =
    !isUploadingAttachments && (!hasAttachments || readIdx >= attachments.length);

  let headline = '正在思考...';
  let orbState: OrbState = 'searching';

  if (isUploadingAttachments) {
    headline = '正在接收并同步材料...';
    orbState = 'listening';
  } else if (hasAttachments && readIdx < attachments.length) {
    const activeAtt = attachments[readIdx];
    headline = `正在读取 ${activeAtt.name} (${readIdx + 1}/${attachments.length})...`;
    orbState = 'searching';
  } else if (reasoningIdx === 0) {
    headline = hasAttachments ? '梳理材料要点并思考...' : '正在理解当前问题...';
    orbState = 'connecting';
  } else if (reasoningIdx === 1) {
    headline = '关联上下文进行推理...';
    orbState = 'working';
  } else {
    headline = '正在组织最终回答...';
    orbState = 'solving';
  }

  const reasoningSteps = useMemo(
    () => [
      hasAttachments
        ? `解析已读取的 ${attachments.length} 份材料与核心信息`
        : '解析当前提问意图与关注点',
      contextLabel
        ? `结合「${contextLabel}」及上下文线索交叉研判`
        : '结合现有上下文与历史记录交叉研判',
      '汇总思路并组织清晰回复',
    ],
    [hasAttachments, attachments.length, contextLabel]
  );

  const activeReasoningStep = allAttachmentsRead ? reasoningIdx : -1;

  return (
    <div
      data-testid="agent-thinking-card"
      className="flex items-start gap-2.5 animate-message-enter"
    >
      <AgentBotAvatar
        agentId={agentId}
        agentName={agentName}
        size={32}
        thinking
        slotClassName="mt-0.5"
      />

      <div className="min-w-0 flex-1 max-w-[min(94%,600px)] @[720px]/chat:max-w-[min(88%,780px)] pt-0.5">
        <div className="flex items-baseline gap-2 mb-0.5">
          <span className="text-xs font-semibold text-t-text">{agentName}</span>
          <span className="text-[11px] font-mono tabular-nums text-t-muted">
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        </div>

        {/* Universal cardless collapsible thinking status line */}
        <button
          type="button"
          onClick={() => setDetailsOpen((prev) => !prev)}
          aria-expanded={detailsOpen}
          aria-label={detailsOpen ? '收起思考过程' : '展开思考过程'}
          className="group inline-flex items-center gap-2 py-1 text-left cursor-pointer max-w-full"
        >
          <span className="shrink-0 flex items-center justify-center w-5 h-5">
            <ThinkingOrb
              state={orbState}
              size={20}
              theme={isDark ? 'dark' : 'light'}
              aria-label={headline}
            />
          </span>
          <span className="text-[13px] font-medium text-t-text-2 group-hover:text-t-text transition-colors truncate">
            {headline}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 text-t-muted group-hover:text-t-text transition-transform duration-150 ${
              detailsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Cardless vertical stepper timeline */}
        {detailsOpen && (
          <div className="mt-1.5 ml-[3px] text-[12px] text-t-text-2 max-w-[520px]">
            {hasAttachments && (
              <div className="relative pl-6 pb-3">
                <span
                  aria-hidden="true"
                  className={`absolute left-[6.5px] top-4 bottom-0 w-px transition-colors ${
                    allAttachmentsRead ? 'bg-emerald-500/35' : 'bg-t-border-strong/75'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-[2px] w-3.5 h-3.5 flex items-center justify-center bg-t-subtle"
                >
                  {allAttachmentsRead ? (
                    <span className="w-3.5 h-3.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                    </span>
                  ) : (
                    <ThinkingStepSpinner className="w-3.5 h-3.5" />
                  )}
                </span>

                <div className="flex items-center justify-between gap-3 text-[11.5px] leading-4">
                  <span
                    className={
                      allAttachmentsRead ? 'text-t-text-2 font-medium' : 'text-t-text font-medium'
                    }
                  >
                    材料读取
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-t-muted">
                    {isUploadingAttachments
                      ? `等待接收 ${attachments.length} 份`
                      : `${Math.min(readIdx, attachments.length)}/${attachments.length}`}
                  </span>
                </div>

                <div className="mt-1.5 space-y-0.5">
                  {attachments.map((att, idx) => {
                    const isReadDone = !isUploadingAttachments && idx < readIdx;
                    const isReadingNow = !isUploadingAttachments && idx === readIdx;

                    return (
                      <div
                        key={att.id}
                        className={`flex items-center justify-between gap-3 px-2 py-1 -mx-2 rounded-md text-[11px] transition-colors ${
                          isReadingNow ? 'bg-t-accent-soft/55' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <AttachmentTypeIcon
                            name={att.name}
                            mimeType={att.mimeType}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span
                            className={`truncate ${
                              isReadingNow
                                ? 'font-medium text-t-text'
                                : isReadDone
                                ? 'text-t-text-2'
                                : 'text-t-muted'
                            }`}
                          >
                            {att.name}
                          </span>
                          <span className="font-mono tabular-nums text-[10.5px] text-t-muted/75 shrink-0">
                            {att.sizeLabel}
                          </span>
                        </div>

                        <div className="shrink-0 whitespace-nowrap text-[11px]">
                          {isUploadingAttachments ? (
                            <span className="text-t-muted">待接收</span>
                          ) : isReadDone ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <Check className="w-3 h-3 stroke-[2.25]" />
                              <span>已读取</span>
                            </span>
                          ) : isReadingNow ? (
                            <span className="inline-flex items-center gap-1.5 text-t-accent font-medium">
                              <ThinkingStepSpinner className="w-3 h-3" />
                              <span>{att.kind === 'image' ? '识别图像中' : '提取文本中'}</span>
                            </span>
                          ) : (
                            <span className="text-t-muted/85">排队读取</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              {reasoningSteps.map((label, idx) => {
                const isDone = allAttachmentsRead && idx < activeReasoningStep;
                const isActive = allAttachmentsRead && idx === activeReasoningStep;
                const isLast = idx === reasoningSteps.length - 1;

                return (
                  <div
                    key={label}
                    className={`relative pl-6 text-[11.5px] leading-4 ${
                      isLast ? 'pb-0.5' : 'pb-2.5'
                    }`}
                  >
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-[6.5px] top-4 bottom-0 w-px transition-colors ${
                          isDone ? 'bg-emerald-500/35' : 'bg-t-border-strong/75'
                        }`}
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-[1.5px] w-3.5 h-3.5 flex items-center justify-center bg-t-subtle"
                    >
                      {isDone ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                        </span>
                      ) : isActive ? (
                        <ThinkingStepSpinner className="w-3.5 h-3.5" />
                      ) : (
                        <span className="w-[7px] h-[7px] rounded-full border-[1.5px] border-t-border-strong bg-t-subtle" />
                      )}
                    </span>
                    <span
                      className={`block truncate transition-colors ${
                        isActive
                          ? 'text-t-text font-medium'
                          : isDone
                          ? 'text-t-text-2'
                          : 'text-t-muted'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
