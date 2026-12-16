import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ExternalLink, RotateCw } from 'lucide-react';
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
}

export function ExternalSystemPanel({
  step,
  externalAction,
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
      {/* Single Slim Address & Action Bar (back/widen live in the top Right-1 tab bar) */}
      <form
        onSubmit={handleSubmitUrl}
        className="px-3 py-2 bg-t-subtle border-b border-t-border flex items-center gap-1.5 shrink-0"
      >
        <span
          title={`第 ${step.index} 站 · ${step.title}`}
          className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums text-t-accent bg-t-accent-soft border border-t-accent-border/50 shrink-0"
        >
          第 {step.index} 站
        </span>
        <input
          type="url"
          aria-label="外部系统页面地址"
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
          className="flex-1 min-w-0 px-2.5 py-1 text-[11.5px] font-mono text-t-text bg-t-input border border-black/[0.08] dark:border-white/[0.1] rounded-lg focus:outline-none focus:border-t-accent"
        />
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          aria-label="刷新外部页面"
          title="刷新页面"
          className="icon-anim-btn icon-anim-refresh p-1.5 bg-t-surface hover:bg-t-elevated text-t-text-3 hover:text-t-text border border-black/[0.07] dark:border-white/[0.08] rounded-lg transition-colors cursor-pointer shrink-0"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
        <a
          href={activeUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="在新标签页打开"
          className="icon-anim-btn icon-anim-external inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-t-accent-soft text-t-accent hover:brightness-97 border border-t-accent-border/45 rounded-lg transition-all whitespace-nowrap shrink-0"
        >
          <span>新标签打开</span>
          <ExternalLink className="w-3 h-3" />
        </a>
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
