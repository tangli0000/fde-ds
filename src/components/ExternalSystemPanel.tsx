import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Maximize2,
  Minimize2,
  RotateCw,
} from 'lucide-react';
import type { ExternalActionMeta, WorkflowStep } from '../types/workflow';

/** 允许嵌入的外部系统域名；演示地址输入只能落在这些 https 域名内。 */
const ALLOWED_EXTERNAL_HOSTS = ['admin.prod.dahuangf.com'];

function isAllowedExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

interface ExternalSystemPanelProps {
  step: WorkflowStep;
  externalAction: ExternalActionMeta;
  isWidePane: boolean;
  onToggleWidePane: () => void;
  onBackToTimeline: () => void;
}

export function ExternalSystemPanel({
  step,
  externalAction,
  isWidePane,
  onToggleWidePane,
  onBackToTimeline,
}: ExternalSystemPanelProps) {
  const [activeUrl, setActiveUrl] = useState(externalAction.url);
  const [draftUrl, setDraftUrl] = useState(externalAction.url);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    setActiveUrl(externalAction.url);
    setDraftUrl(externalAction.url);
    setUrlError(null);
    setReloadNonce((n) => n + 1);
  }, [step.id, externalAction.url]);

  const handleSubmitUrl = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draftUrl.trim();
    if (!trimmed) return;
    if (!isAllowedExternalUrl(trimmed)) {
      setUrlError(`地址不在允许的外部系统范围内（${ALLOWED_EXTERNAL_HOSTS.join('、')}）。`);
      return;
    }
    setUrlError(null);
    setActiveUrl(trimmed);
    setReloadNonce((n) => n + 1);
  };

  return (
    <div className="flex flex-col h-full bg-t-subtle" data-external-panel="true">
      {/* Top Bar */}
      <div className="px-3.5 py-2.5 bg-t-subtle border-b border-t-border text-t-text flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackToTimeline}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-normal bg-t-surface hover:bg-t-elevated text-t-text border border-black/[0.07] dark:border-white/[0.08] rounded-lg transition-colors shrink-0 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>路线图</span>
          </button>
          <span className="text-[11px] font-mono font-semibold tabular-nums text-t-muted shrink-0">
            {String(step.index).padStart(2, '0')}
          </span>
          <h2 className="text-xs font-semibold text-t-text truncate">{step.title}</h2>
          {externalAction.systemName && (
            <span className="text-[11px] text-t-muted truncate hidden sm:inline">
              · {externalAction.systemName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleWidePane}
            title={isWidePane ? '恢复默认宽度' : '加宽外部操作区'}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-normal bg-t-surface hover:bg-t-elevated text-t-text-3 border border-black/[0.07] dark:border-white/[0.08] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {isWidePane ? (
              <Minimize2 className="w-3 h-3" />
            ) : (
              <Maximize2 className="w-3 h-3" />
            )}
            <span>{isWidePane ? '收窄' : '加宽'}</span>
          </button>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            aria-label="刷新外部页面"
            className="p-1.5 bg-t-surface hover:bg-t-elevated text-t-text-3 border border-black/[0.07] dark:border-white/[0.08] rounded-lg transition-colors cursor-pointer"
          >
            <RotateCw className="w-3 h-3" />
          </button>
          <a
            href={activeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-t-accent-soft text-t-accent hover:bg-t-accent-soft rounded-lg transition-colors whitespace-nowrap"
          >
            <span>新标签打开</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* URL Address Strip */}
      <form
        onSubmit={handleSubmitUrl}
        className="px-3 py-1.5 bg-t-subtle border-b border-t-border flex items-center gap-2 shrink-0"
      >
        <input
          type="url"
          aria-label="外部系统页面地址"
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
          className="flex-1 min-w-0 px-2.5 py-1 text-[11px] font-mono text-t-text bg-t-input border border-black/[0.08] dark:border-white/[0.1] rounded-lg focus:outline-none focus:border-t-accent"
        />
        <button
          type="submit"
          className="px-2.5 py-1 text-[11px] font-medium text-t-text bg-t-surface hover:bg-t-elevated border border-black/[0.08] dark:border-white/[0.08] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          载入
        </button>
      </form>
      {urlError && (
        <p role="alert" className="px-3 py-1 text-[11px] text-t-danger bg-t-danger-soft border-b border-t-danger-border shrink-0">
          {urlError}
        </p>
      )}

      {/* Embedded Frame */}
      <div className="flex-1 min-h-0 p-2.5 relative bg-t-subtle flex flex-col">
        <div className="flex-1 min-h-0 rounded-xl bg-t-surface border border-black/[0.07] dark:border-white/[0.08] overflow-hidden flex flex-col">
          <iframe
            key={`${step.id}-${reloadNonce}`}
            src={isAllowedExternalUrl(activeUrl) ? activeUrl : 'about:blank'}
            title={`${step.title} - ${externalAction.systemName || '外部系统'}`}
            sandbox="allow-scripts allow-forms allow-popups allow-same-origin"
            className="w-full flex-1 border-0 bg-white"
            referrerPolicy="no-referrer"
          />
        </div>
      </div>
    </div>
  );
}
