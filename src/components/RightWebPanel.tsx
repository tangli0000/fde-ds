import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ExternalLink,
  Globe,
  LayoutGrid,
  Megaphone,
  Plus,
  RotateCw,
  Scale,
  Search,
  SquareKanban,
  TrainFront,
  Trash2,
} from 'lucide-react';
import { OverlayScrollArea } from './OverlayScrollArea';

export interface RightWebTab {
  id: string;
  title: string;
  url: string;
}

interface RecommendedSite {
  id: string;
  title: string;
  url: string;
  subtitle: string;
}

const RECOMMENDED_SITES: RecommendedSite[] = [
  {
    id: 'rec-zxgk',
    title: '中国执行信息公开网',
    url: 'https://zxgk.court.gov.cn/',
    subtitle: 'zxgk.court.gov.cn',
  },
  {
    id: 'rec-gsxt',
    title: '国家企业信用信息公示系统',
    url: 'https://www.gsxt.gov.cn/',
    subtitle: 'www.gsxt.gov.cn',
  },
  {
    id: 'rec-wenshu',
    title: '中国裁判文书网',
    url: 'https://wenshu.court.gov.cn/',
    subtitle: 'wenshu.court.gov.cn',
  },
];

export function normalizeWebUrl(
  raw: string
): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '请输入网址' };
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: '仅支持 http:// 或 https:// 协议网址' };
    }
    const isLocalhost = parsed.hostname === 'localhost';
    if (!parsed.hostname || (!isLocalhost && !parsed.hostname.includes('.'))) {
      return { ok: false, error: '请输入有效的域名地址（例如 https://example.com）' };
    }
    return { ok: true, url: parsed.toString(), hostname: parsed.hostname };
  } catch {
    return { ok: false, error: '网址格式无效，请检查后重试' };
  }
}

interface RightWebPanelProps {
  tabs: RightWebTab[];
  activeTabId: string | 'overview';
  onSelectTab: (tabId: string | 'overview') => void;
  onUpdateTabUrl: (tabId: string, nextUrl: string, nextTitle?: string) => void;
  onRemoveTab: (tabId: string) => void;
  onCreateNewTab: () => void;
  onBackToMetro: () => void;
  onQuickAction?: (action: 'kanban' | 'legal' | 'supervision') => void;
}

export function RightWebPanel({
  tabs,
  activeTabId,
  onSelectTab,
  onUpdateTabUrl,
  onRemoveTab,
  onCreateNewTab,
  onBackToMetro,
  onQuickAction,
}: RightWebPanelProps) {
  const activeTab =
    activeTabId !== 'overview' ? tabs.find((t) => t.id === activeTabId) ?? null : null;

  const [newTabInput, setNewTabInput] = useState('');
  const [newTabError, setNewTabError] = useState<string | null>(null);
  const [draftUrl, setDraftUrl] = useState(activeTab?.url ?? '');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setDraftUrl(activeTab?.url ?? '');
    setUrlError(null);
    setNewTabInput('');
    setNewTabError(null);
    setReloadNonce((n) => n + 1);
  }, [activeTab?.id, activeTab?.url]);

  const savedWebTabs = useMemo(() => tabs.filter((t) => Boolean(t.url)), [tabs]);

  const filteredRecommendations = useMemo(() => {
    const q = newTabInput.trim().toLowerCase();
    const combined: RecommendedSite[] = [
      ...savedWebTabs.map((t) => {
        let host = t.url;
        try {
          host = new URL(t.url).hostname;
        } catch {
          // keep raw url
        }
        return {
          id: `saved-${t.id}`,
          title: t.title,
          url: t.url,
          subtitle: host,
        };
      }),
      ...RECOMMENDED_SITES.filter(
        (rec) => !savedWebTabs.some((t) => t.url === rec.url)
      ),
    ];

    if (!q) return combined;
    return combined.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [savedWebTabs, newTabInput]);

  const handleSubmitNewTab = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    const raw = newTabInput.trim();
    if (!raw) {
      setNewTabError('请输入网址或点击下方推荐网站');
      return;
    }

    const normalized = normalizeWebUrl(raw);
    if (normalized.ok) {
      setNewTabError(null);
      onUpdateTabUrl(activeTab.id, normalized.url, normalized.hostname);
      return;
    }

    if (filteredRecommendations.length === 1) {
      const target = filteredRecommendations[0];
      setNewTabError(null);
      onUpdateTabUrl(activeTab.id, target.url, target.title);
      return;
    }

    setNewTabError(normalized.error);
  };

  const handleSubmitAddress = (e: FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    const normalized = normalizeWebUrl(draftUrl);
    if (!normalized.ok) {
      setUrlError(normalized.error);
      return;
    }
    setUrlError(null);
    onUpdateTabUrl(activeTab.id, normalized.url, normalized.hostname);
    setReloadNonce((n) => n + 1);
  };

  // 总览视图（点击右上角 ... 时展示）
  if (!activeTab) {
    return (
      <OverlayScrollArea className="h-full bg-t-subtle" viewportClassName="p-4 flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-t-accent" />
            <h3 className="text-xs font-semibold text-t-text">已打开标签页</h3>
            <span className="text-[11px] font-mono text-t-muted">{savedWebTabs.length}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCreateNewTab}
              className="icon-anim-btn icon-anim-plus inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-t-text bg-t-surface hover:bg-t-elevated border border-black/[0.08] dark:border-white/[0.08] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新标签页</span>
            </button>
            <button
              type="button"
              onClick={onBackToMetro}
              className="px-2.5 py-1 text-[11px] font-medium text-t-text-3 hover:text-t-text bg-t-surface border border-black/[0.08] dark:border-white/[0.08] rounded-lg transition-colors cursor-pointer"
            >
              返回地铁图
            </button>
          </div>
        </div>

        {savedWebTabs.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 rounded-2xl border border-dashed border-black/[0.1] dark:border-white/[0.1] bg-t-surface/70">
            <Globe className="w-8 h-8 text-t-muted mb-2" />
            <div className="text-xs font-medium text-t-text">暂无已打开的网页</div>
            <p className="mt-1 text-[11px] text-t-muted max-w-[260px]">
              点击右上角「+」新建标签页，即可输入任意网址或快速打开外部常用系统。
            </p>
            <button
              type="button"
              onClick={onCreateNewTab}
              className="icon-anim-btn icon-anim-plus mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>打开新标签页</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {savedWebTabs.map((tab) => {
              let host = tab.url;
              try {
                host = new URL(tab.url).hostname;
              } catch {
                // Keep raw url
              }
              return (
                <div
                  key={tab.id}
                  className="group relative bg-t-surface rounded-xl border border-black/[0.07] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-t-accent/50 transition-all overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    className="w-full text-left p-3 space-y-2 cursor-pointer"
                  >
                    <div className="h-24 rounded-lg bg-t-input border border-black/[0.05] dark:border-white/[0.06] flex flex-col items-center justify-center px-3 text-center">
                      <Globe className="w-5 h-5 text-t-accent mb-1.5" />
                      <div className="text-xs font-semibold text-t-text truncate max-w-full">
                        {tab.title}
                      </div>
                      <div className="text-[11px] font-mono text-t-muted truncate max-w-full mt-0.5">
                        {host}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-t-text truncate">{tab.title}</span>
                      <span className="text-t-accent shrink-0">切换</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveTab(tab.id)}
                    aria-label={`移除网址 ${tab.title}`}
                    title="移除"
                    className="icon-anim-btn icon-anim-trash absolute top-2 right-2 p-1 rounded-lg bg-t-surface/90 text-t-muted hover:text-t-danger opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shadow-2xs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </OverlayScrollArea>
    );
  }

  // 新标签页（独立页面内居中胶囊输入 URL + 打开快捷卡片 + 推荐网站）
  if (!activeTab.url) {
    return (
      <OverlayScrollArea
        className="h-full bg-t-subtle"
        viewportClassName="flex flex-col"
        viewportProps={{ 'data-right-new-tab': 'true' }}
      >
        <div className="max-w-[540px] w-full mx-auto px-6 pt-16 pb-10 space-y-8 animate-panel-enter">
          <form onSubmit={handleSubmitNewTab} className="space-y-2">
            <div className="flex items-center gap-2.5 h-11 px-4 rounded-full bg-t-surface border border-black/[0.08] dark:border-white/[0.1] shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-t-accent focus-within:ring-2 focus-within:ring-t-accent/15 transition-all">
              <Search className="w-4 h-4 text-t-muted shrink-0" />
              <input
                type="text"
                aria-label="搜索或输入 URL"
                value={newTabInput}
                onChange={(e) => {
                  setNewTabInput(e.target.value);
                  if (newTabError) setNewTabError(null);
                }}
                placeholder="输入 URL 网址或搜索常用网站"
                autoFocus
                className="flex-1 min-w-0 bg-transparent text-[13px] text-t-text placeholder:text-t-muted/80 focus:outline-none"
              />
            </div>
            {newTabError && (
              <div role="alert" className="px-4 text-[11px] text-t-danger">
                {newTabError}
              </div>
            )}
          </form>

          {/* 打开 */}
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-t-muted px-0.5">打开</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={onBackToMetro}
                className="icon-anim-btn icon-anim-arrow-right h-[76px] p-3 rounded-xl bg-t-subtle hover:bg-t-elevated border border-t-border flex flex-col justify-between text-left transition-colors cursor-pointer"
              >
                <TrainFront className="w-4 h-4 text-t-text-3" />
                <span className="text-xs font-medium text-t-text truncate">流程地铁图</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickAction?.('kanban')}
                className="icon-anim-btn icon-anim-kanban h-[76px] p-3 rounded-xl bg-t-subtle hover:bg-t-elevated border border-t-border flex flex-col justify-between text-left transition-colors cursor-pointer"
              >
                <SquareKanban className="w-4 h-4 text-t-text-3" />
                <span className="text-xs font-medium text-t-text truncate">状态看板</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickAction?.('legal')}
                className="icon-anim-btn icon-anim-scale h-[76px] p-3 rounded-xl bg-t-subtle hover:bg-t-elevated border border-t-border flex flex-col justify-between text-left transition-colors cursor-pointer"
              >
                <Scale className="w-4 h-4 text-t-text-3" />
                <span className="text-xs font-medium text-t-text truncate">法务驾驶舱</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickAction?.('supervision')}
                className="icon-anim-btn icon-anim-megaphone h-[76px] p-3 rounded-xl bg-t-subtle hover:bg-t-elevated border border-t-border flex flex-col justify-between text-left transition-colors cursor-pointer"
              >
                <Megaphone className="w-4 h-4 text-t-text-3" />
                <span className="text-xs font-medium text-t-text truncate">群督办</span>
              </button>
            </div>
          </div>

          {/* 推荐 */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-t-muted px-0.5">推荐</div>
            {filteredRecommendations.length === 0 ? (
              <div className="px-3 py-4 text-xs text-t-muted">
                未匹配到常用网站，可直接输入完整网址后按回车打开。
              </div>
            ) : (
              <div className="space-y-1">
                {filteredRecommendations.map((site) => (
                  <button
                    key={site.id}
                    type="button"
                    onClick={() => onUpdateTabUrl(activeTab.id, site.url, site.title)}
                    className="icon-anim-btn icon-anim-globe w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.05] text-left transition-colors cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-t-surface border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center shrink-0">
                      <Globe className="w-3.5 h-3.5 text-t-muted" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-t-text truncate">
                        {site.title}
                      </div>
                      <div className="text-[11px] font-mono text-t-muted truncate">
                        {site.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </OverlayScrollArea>
    );
  }

  // 网页浏览态
  return (
    <div className="flex flex-col h-full bg-t-subtle" data-right-web-panel="true">
      {/* Address Bar */}
      <form
        onSubmit={handleSubmitAddress}
        className="px-3 py-2 bg-t-subtle border-b border-t-border flex items-center gap-1.5 shrink-0"
      >
        <button
          type="button"
          onClick={() => onSelectTab('overview')}
          title="查看已打开标签页"
          aria-label="查看已打开标签页"
          className="icon-anim-btn icon-anim-dashboard p-1.5 rounded-lg text-t-text-3 hover:text-t-text bg-t-surface border border-black/[0.07] dark:border-white/[0.08] transition-colors cursor-pointer shrink-0"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
        </button>
        <input
          type="text"
          aria-label="右侧网页地址栏"
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
          placeholder="输入 https:// 网址..."
          className="flex-1 min-w-0 px-2.5 py-1 text-xs font-mono text-t-text placeholder:text-t-muted/80 bg-t-surface border border-black/[0.08] dark:border-white/[0.1] rounded-lg focus:outline-none focus:border-t-accent"
        />
        <button
          type="submit"
          className="px-2.5 py-1 text-[11px] font-medium text-t-text bg-t-surface hover:bg-t-elevated border border-black/[0.08] dark:border-white/[0.08] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          前往
        </button>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          aria-label="刷新当前网址"
          title="刷新"
          className="icon-anim-btn icon-anim-refresh p-1.5 rounded-lg text-t-text-3 hover:text-t-text bg-t-surface border border-black/[0.08] dark:border-white/[0.08] transition-colors cursor-pointer shrink-0"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
        <a
          href={activeTab.url}
          target="_blank"
          rel="noopener noreferrer"
          title="在新标签页打开"
          className="icon-anim-btn icon-anim-external inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-t-accent bg-t-accent-soft hover:bg-t-accent-soft rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-3 h-3" />
          <span className="hidden sm:inline">新窗口</span>
        </a>
      </form>

      {urlError && (
        <div
          role="alert"
          className="px-3 py-1.5 text-[11px] text-t-danger bg-t-danger-soft border-b border-t-danger-border shrink-0"
        >
          {urlError}
        </div>
      )}

      {/* Embedded Web Frame */}
      <div className="flex-1 min-h-0 p-2.5 flex flex-col gap-2">
        <div className="flex-1 min-h-0 rounded-xl bg-t-surface border border-black/[0.07] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden flex flex-col">
          <iframe
            key={`${activeTab.id}-${activeTab.url}-${reloadNonce}`}
            src={activeTab.url}
            title={activeTab.title}
            sandbox="allow-scripts allow-forms allow-popups allow-same-origin"
            referrerPolicy="no-referrer"
            className="w-full flex-1 border-0 bg-white"
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-t-muted px-1 shrink-0">
          <span className="truncate">
            当前页面：{activeTab.title}（若目标站限制内嵌显示，可点右上角「新窗口」打开）
          </span>
          <button
            type="button"
            onClick={() => onRemoveTab(activeTab.id)}
            className="text-t-muted hover:text-t-danger shrink-0 cursor-pointer ml-2"
          >
            关闭标签
          </button>
        </div>
      </div>
    </div>
  );
}
