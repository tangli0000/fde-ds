import { useState, useEffect } from 'react';
import {
  AlertTriangle,
  BellRing,
  Bot,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquare,
  Send,
  Smartphone,
} from 'lucide-react';
import type {
  ChannelType,
  SupervisionCardMessage,
  WorkflowSummaryItem,
} from '../types/workflow';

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

export function SupervisionCenterView({
  priorityWorkflows,
  groupMessages,
  initialWorkflowId,
  onDispatchCard,
  onOpenH5,
}: SupervisionCenterViewProps) {
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(initialWorkflowId);
  const [channel, setChannel] = useState<ChannelType>('dingtalk');
  const [cardType, setCardType] = useState<SupervisionCardMessage['cardType']>('supervision');
  const [customNote, setCustomNote] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | 'dingtalk' | 'wechat'>('all');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedWorkflowId(initialWorkflowId);
  }, [initialWorkflowId]);

  const selectedWorkflow =
    priorityWorkflows.find((w) => w.id === selectedWorkflowId) || priorityWorkflows[0];

  const filteredMessages =
    channelFilter === 'all'
      ? groupMessages
      : groupMessages.filter((m) => m.channel === channelFilter);

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorkflow || sending) return;
    setSending(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await onDispatchCard({
        workflowId: selectedWorkflow.id,
        channel,
        cardType,
        customNote,
        webhookUrl: webhookUrl.trim() || undefined,
      });
      setCustomNote('');
      setSuccessMsg('已派发至目标群聊');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '发送失败');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      data-workflow-id={selectedWorkflow?.id}
      className="grid grid-cols-1 xl:grid-cols-12 min-h-full bg-white xl:divide-x xl:divide-[#E6E6E6]"
    >
      {/* Left: Dispatch Inspector */}
      <div className="xl:col-span-5 p-6 space-y-5 bg-white">
        <h2 className="text-sm font-semibold text-[#1E1E1E]">
          派发群督办
        </h2>

        <form onSubmit={handleDispatch} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="supervise-workflow" className="block text-xs font-medium text-[#3C3C3C]">
              流程实例
            </label>
            <select
              id="supervise-workflow"
              value={selectedWorkflow?.id || ''}
              onChange={(e) => setSelectedWorkflowId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#0D99FF]"
            >
              {priorityWorkflows.map((wf) => (
                <option key={wf.id} value={wf.id}>
                  [{wf.code}] {wf.title} · {wf.currentStageDwellHours}h
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#3C3C3C]">
              渠道
            </span>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#EFEFEF] rounded-md">
              {(
                [
                  { id: 'dingtalk', label: '钉钉群' },
                  { id: 'wechat', label: '企业微信' },
                  { id: 'both', label: '双群' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannel(opt.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    channel === opt.id
                      ? 'bg-white text-[#1E1E1E] shadow-xs'
                      : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#3C3C3C]">
              类型
            </span>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#EFEFEF] rounded-md">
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
                  onClick={() => setCardType(t.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    cardType === t.id
                      ? 'bg-white text-[#1E1E1E] shadow-xs'
                      : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="supervise-note" className="block text-xs font-medium text-[#3C3C3C]">
              附言
            </label>
            <textarea
              id="supervise-note"
              rows={3}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="留空自动生成"
              className="w-full px-3 py-2 text-xs bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#0D99FF]"
            />
          </div>

          <div className="space-y-1.5 pt-3 border-t border-[#F0F0F0]">
            <label htmlFor="supervise-webhook" className="block text-xs font-medium text-[#3C3C3C]">
              Webhook
            </label>
            <input
              id="supervise-webhook"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://oapi.dingtalk.com/robot/send?access_token=..."
              className="w-full px-3 py-2 text-xs font-mono bg-[#FAFAFA] border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#0D99FF]"
            />
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-md bg-[#FFF5F3] border border-[#FFD3CA] text-xs text-[#F24822] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-2.5 rounded-md bg-[#F2FBF6] border border-[#B2E8CA] text-xs text-[#0E7A40] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={sending || !selectedWorkflow}
            className="w-full py-2.5 px-4 text-xs font-medium text-white bg-[#0D99FF] hover:bg-[#007BE5] rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>派发群卡片</span>
          </button>
        </form>
      </div>

      {/* Right: Seamless Live Group Message Stream */}
      <div className="xl:col-span-7 bg-[#FAFAFA] flex flex-col">
        <div className="px-6 py-3.5 border-b border-[#E6E6E6] bg-white flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#1E1E1E]">
            群聊卡片流
          </h2>

          <div className="flex items-center gap-0.5 p-0.5 bg-[#EFEFEF] rounded-md">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'dingtalk', label: '钉钉' },
                { id: 'wechat', label: '企业微信' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChannelFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  channelFilter === tab.id
                    ? 'bg-white text-[#1E1E1E] shadow-xs'
                    : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-4 flex-1 overflow-y-auto">
          {filteredMessages.length === 0 ? (
            <div className="p-10 text-center bg-white border border-[#E6E6E6] rounded-lg">
              <MessageSquare className="w-7 h-7 text-[#CCCCCC] mx-auto" />
              <div className="mt-2 text-xs font-medium text-[#5C5C5C]">暂无该渠道督办卡片</div>
            </div>
          ) : (
            filteredMessages.map((card) => {
              const isDing = card.channel === 'dingtalk';
              return (
                <div key={card.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#8C8C8C] px-0.5">
                    <div className="flex items-center gap-1.5">
                      <Bot className="w-3.5 h-3.5 text-[#0D99FF]" />
                      <span className="font-medium text-[#4A4A4A]">{card.senderAgentName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{isDing ? '钉钉项目群' : '企业微信群'}</span>
                      <span aria-hidden="true">/</span>
                      <span>{card.groupName}</span>
                    </div>
                    <span className="font-mono tabular-nums">{card.timestamp}</span>
                  </div>

                  {/* Seamless Figma Action Card */}
                  <div className="bg-white border border-[#E6E6E6] rounded-lg overflow-hidden">
                    <div
                      className={`px-4 py-2 border-b border-[#EFEFEF] flex items-center justify-between gap-3 ${
                        card.severity === 'critical'
                          ? 'bg-[#FFF5F3]'
                          : card.severity === 'warning'
                          ? 'bg-[#FFF9EE]'
                          : isDing
                          ? 'bg-[#F2F9FF]'
                          : 'bg-[#F2FBF6]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {card.severity === 'critical' || card.severity === 'warning' ? (
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              card.severity === 'critical' ? 'text-[#F24822]' : 'text-[#FFA629]'
                            }`}
                          />
                        ) : (
                          <BellRing
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isDing ? 'text-[#0D99FF]' : 'text-[#14AE5C]'
                            }`}
                          />
                        )}
                        <span className="text-xs font-semibold text-[#1E1E1E] truncate">
                          {card.headline}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#6E6E6E] whitespace-nowrap shrink-0">
                        {card.workflowCode}
                      </span>
                    </div>

                    <div className="p-4 space-y-3">
                      <div className="text-[13px] font-semibold text-[#1E1E1E]">
                        {card.workflowTitle}
                      </div>
                      <p className="text-xs text-[#5C5C5C] leading-relaxed">{card.summary}</p>

                      <div className="grid grid-cols-3 divide-x divide-[#E6E6E6] py-2 border-y border-[#F0F0F0] text-xs">
                        <div className="pr-3">
                          <div className="text-[11px] text-[#8C8C8C]">当前节点</div>
                          <div className="mt-0.5 font-medium text-[#1E1E1E] truncate">
                            {card.currentStepTitle}
                          </div>
                        </div>
                        <div className="px-3">
                          <div className="text-[11px] text-[#8C8C8C]">负责人</div>
                          <div className="mt-0.5 font-medium text-[#0D99FF]">
                            {card.assigneeMention}
                          </div>
                        </div>
                        <div className="pl-3">
                          <div className="text-[11px] text-[#8C8C8C]">SLA</div>
                          <div className="mt-0.5 font-mono font-medium text-[#1E1E1E]">
                            {card.slaText}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        {card.webhookStatusText ? (
                          <span className="text-[11px] text-[#0E7A40]">
                            {card.webhookStatusText}
                          </span>
                        ) : (
                          <span />
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenH5(card.workflowId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0D99FF] hover:bg-[#007BE5] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>{card.h5ActionLabel}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
