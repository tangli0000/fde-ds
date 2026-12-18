import {
  Suspense,
  lazy,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  Globe,
  LayoutDashboard,
  Loader2,
  Maximize2,
  Megaphone,
  MessageCircle,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Palette,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Settings,
  SquareKanban,
  Sun,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AgentBriefStat,
  AgentMessage,
  ChannelType,
  ChatAttachment,
  EngineTransitionAction,
  GroupBrowserScope,
  LinkedContractDebt,
  LitigationNodeActionPayload,
  LitigationTrack,
  PausedThinkingTrace,
  SupervisionCardMessage,
  WorkbenchOverviewPayload,
  WorkbenchRole,
  WorkflowDetailResponse,
  WorkflowDraftSession,
  WorkflowItem,
  WorkflowQueryResponse,
  WorkflowStep,
  WorkflowSummaryItem,
} from './types/workflow';
import { LITIGATION_PENDING_CONFIG } from './mock/litigationRules';
import { AgentBotAvatar } from './components/AgentBotAvatar';
import { AvatarWithFallback } from './components/AvatarWithFallback';
import { BrandLockup } from './components/BrandLockup';
import { GroupSettingsPanel } from './components/GroupSettingsPanel';
import { OverlayScrollArea } from './components/OverlayScrollArea';
import type { BatchActionType, KanbanQueryParams } from './components/KanbanView';
const KanbanView = lazy(() =>
  import('./components/KanbanView').then((m) => ({ default: m.KanbanView }))
);
const DraftGuideWorkspace = lazy(() =>
  import('./components/DraftGuideWorkspace').then((m) => ({ default: m.DraftGuideWorkspace }))
);
const SuperAgentWorkspace = lazy(() =>
  import('./components/SuperAgentWorkspace').then((m) => ({ default: m.SuperAgentWorkspace }))
);
import { VerticalMetroTimeline } from './components/VerticalMetroTimeline';
import { ExternalSystemPanel } from './components/ExternalSystemPanel';
import { RightWebPanel } from './components/RightWebPanel';
import type { RightWebTab } from './components/RightWebPanel';
const SupervisionCenterView = lazy(() =>
  import('./components/SupervisionCenterView').then((m) => ({ default: m.SupervisionCenterView }))
);
const H5TaskGuide = lazy(() =>
  import('./components/H5TaskGuide').then((m) => ({ default: m.H5TaskGuide }))
);
const LegalCockpitView = lazy(() => import('./components/LegalCockpitView'));

import { usePopoverPresence } from './hooks/usePopoverPresence';
import { PALETTE_OPTIONS, usePalette, useTheme } from './hooks/useTheme';
import { apiFetchJson } from './utils/apiClient';
import { getWorkbenchRoleMeta, WORKBENCH_ROLE_OPTIONS } from './utils/roleScope';

const WORKBENCH_ROLE_ICONS: Record<WorkbenchRole, typeof Eye> = {
  manager: Eye,
  executor: Upload,
  approver: UserCheck,
};

type ActiveView = 'workspace' | 'kanban' | 'supervision' | 'legal' | 'h5';

type RightTabId = 'metro' | 'group-settings' | 'web-overview' | string;
type RightPaneMode = 'split' | 'maximized' | 'collapsed';

interface WorkflowRightPaneState {
  groupSettingsTabOpen: boolean;
  activeRightTab: RightTabId;
  rightExternalStepId: string | null;
  rightPaneMode: RightPaneMode;
  highlightedStepId: string | null;
}

const DEFAULT_RIGHT_PANE_STATE: WorkflowRightPaneState = {
  groupSettingsTabOpen: false,
  activeRightTab: 'metro',
  rightExternalStepId: null,
  rightPaneMode: 'split',
  highlightedStepId: null,
};

const EMPTY_QUERY_RESULT: WorkflowQueryResponse = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 20,
  totalPages: 1,
};

function getFirstWorkflowInAll(
  ov: WorkbenchOverviewPayload | null
): { agentId: string; workflowId: string } | null {
  if (!ov?.agents) return null;
  for (const agent of ov.agents) {
    const items = ov.pinnedByAgent?.[agent.agentId];
    if (items && items.length > 0) {
      return { agentId: agent.agentId, workflowId: items[0].id };
    }
  }
  return null;
}

function createAbortError(): Error {
  const err = new Error('已暂停当前思考');
  err.name = 'AbortError';
  return err;
}

function waitAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(createAbortError());
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function buildPausedTrace(meta: {
  attachments: ChatAttachment[];
  startedAt: number;
  settledUpload: boolean;
  settledAt?: number;
}): PausedThinkingTrace {
  const total = meta.attachments.length;
  const elapsedMs = Math.max(200, Date.now() - meta.startedAt);
  const elapsedLabel = `${(elapsedMs / 1000).toFixed(1)}s`;
  if (!meta.settledUpload) {
    return {
      stoppedPhase: total > 0 ? '接收材料阶段' : '准备上下文阶段',
      elapsedLabel,
      totalAttachments: total > 0 ? total : undefined,
    };
  }
  const perFileMs = total > 0 ? Math.max(600, Math.min(950, Math.floor(4200 / total))) : 0;
  const thinkElapsed = meta.settledAt ? Math.max(0, Date.now() - meta.settledAt) : 0;
  const readPhaseMs = total * perFileMs;
  const readCount =
    total > 0 ? Math.min(total, Math.floor(thinkElapsed / Math.max(1, perFileMs)) + 1) : 0;
  const readAttachmentNames = meta.attachments.slice(0, readCount).map((a) => a.name);

  let stoppedPhase = '组织最终回答';
  if (total > 0 && thinkElapsed < readPhaseMs) {
    stoppedPhase = `读取材料 (${readCount}/${total})`;
  } else if (thinkElapsed < readPhaseMs + 950) {
    stoppedPhase = total > 0 ? '梳理材料要点并思考' : '理解当前问题';
  } else if (thinkElapsed < readPhaseMs + 1900) {
    stoppedPhase = '关联上下文进行推理';
  }

  return {
    stoppedPhase,
    elapsedLabel,
    readAttachmentNames: readAttachmentNames.length > 0 ? readAttachmentNames : undefined,
    totalAttachments: total > 0 ? total : undefined,
  };
}

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const { palette, paletteOption, setPalette } = usePalette();
  const [palettePreviewOpen, setPalettePreviewOpen] = useState(false);
  const [overview, setOverview] = useState<WorkbenchOverviewPayload | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<WorkflowDetailResponse | null>(null);
  const [queryResult, setQueryResult] = useState<WorkflowQueryResponse>(EMPTY_QUERY_RESULT);
  const [sidebarSearchItems, setSidebarSearchItems] = useState<WorkflowSummaryItem[] | null>(null);

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingQuery, setLoadingQuery] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<ActiveView>('workspace');
  const [role, setRole] = useState<WorkbenchRole>(() => {
    if (typeof window === 'undefined') return 'manager';
    const value = window.localStorage.getItem('flowpulse_demo_role');
    return value === 'executor' || value === 'approver' ? value : 'manager';
  });
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('wf-0918');
  const [sendingChat, setSendingChat] = useState<boolean>(false);
  const [simulatingStep, setSimulatingStep] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [resetting, setResetting] = useState<boolean>(false);
  const [creatingAgentId, setCreatingAgentId] = useState<string | null>(null);
  const [draftSession, setDraftSession] = useState<WorkflowDraftSession | null>(null);
  const [sendingDraftChat, setSendingDraftChat] = useState<boolean>(false);
  const [launchingDraft, setLaunchingDraft] = useState<boolean>(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const chatActiveMetaRef = useRef<{
    workflowId: string;
    userMessageId: string;
    attachments: ChatAttachment[];
    startedAt: number;
    settledUpload: boolean;
    settledAt?: number;
  } | null>(null);
  const draftAbortRef = useRef<AbortController | null>(null);
  const draftActiveMetaRef = useRef<{
    draftId: string;
    userMessageId: string;
    attachments: ChatAttachment[];
    startedAt: number;
    settledUpload: boolean;
    settledAt?: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort('unmount');
      draftAbortRef.current?.abort('unmount');
    };
  }, []);

  const [rightPaneByWorkflow, setRightPaneByWorkflow] = useState<
    Record<string, WorkflowRightPaneState>
  >({});
  const [draftRightPane, setDraftRightPane] = useState<WorkflowRightPaneState>(
    DEFAULT_RIGHT_PANE_STATE
  );
  const [chatWidthPct, setChatWidthPct] = useState<number>(() => {
    if (typeof window === 'undefined') return 60;
    try {
      const saved = Number(window.localStorage.getItem('flowpulse_split_chat_pct_v2'));
      if (Number.isFinite(saved) && saved >= 30 && saved <= 75) return saved;
    } catch {
      // Ignore storage restrictions
    }
    return 60;
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLElement>(null);
  const [guidedAnchor, setGuidedAnchor] = useState<{
    stepId: string;
    stepTitle: string;
    nonce: number;
    mode?: 'ask' | 'focus';
  } | null>(null);

  // Left-1 user profile popover + Left-2 collapsible + Left-3 role dropdown + Right-1 pane mode & web tabs
  const [userPopoverOpen, setUserPopoverOpen] = useState(false);
  const userPopover = usePopoverPresence(userPopoverOpen);
  const userCardRef = useRef<HTMLDivElement>(null);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const roleMenuRef = useRef<HTMLDivElement>(null);
  const [leftQueueOpen, setLeftQueueOpen] = useState(true);
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [sidebarOnlyBlocked, setSidebarOnlyBlocked] = useState(false);
  const justSwitchedToBlockedRef = useRef(false);
  const justSwitchedToAllRef = useRef(false);
  const [sidebarLoading, setSidebarLoading] = useState(false);
  const [collapsedAgentIds, setCollapsedAgentIds] = useState<Record<string, boolean>>({});
  const sidebarScrollViewportRef = useRef<HTMLDivElement | null>(null);
  const [pendingSidebarScrollTarget, setPendingSidebarScrollTarget] = useState<{
    selector: string;
    nonce: number;
  } | null>(null);
  const [hoveredAgentId, setHoveredAgentId] = useState<string | null>(null);
  const [left3AgentHovered, setLeft3AgentHovered] = useState(false);
  const [membersTriggerHovered, setMembersTriggerHovered] = useState(false);

  useEffect(() => {
    if (!pendingSidebarScrollTarget) return;
    const frameId = window.requestAnimationFrame(() => {
      const viewport = sidebarScrollViewportRef.current;
      if (!viewport) return;
      const target = viewport.querySelector<HTMLElement>(pendingSidebarScrollTarget.selector);
      if (!target) return;
      const viewportRect = viewport.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (viewportRect.height > 0 && targetRect.height > 0) {
        const offsetTop = targetRect.top - viewportRect.top + viewport.scrollTop;
        const desiredTop = Math.max(0, offsetTop - 48);
        if (typeof viewport.scrollTo === 'function') {
          viewport.scrollTo({ top: desiredTop, behavior: 'smooth' });
        } else {
          viewport.scrollTop = desiredTop;
        }
      } else if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
      setPendingSidebarScrollTarget(null);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [
    pendingSidebarScrollTarget,
    draftSession?.draftId,
    overview,
    selectedWorkflowId,
    leftQueueOpen,
    activeView,
    sidebarOnlyBlocked,
    sidebarQuery,
    collapsedAgentIds,
  ]);

  const [rightWebTabs, setRightWebTabs] = useState<RightWebTab[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('flowpulse_right_web_tabs');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter(
            (item): item is RightWebTab =>
              item &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.url === 'string'
          )
        : [];
    } catch {
      return [];
    }
  });

  const rawRightPane = draftSession
    ? draftRightPane
    : rightPaneByWorkflow[selectedWorkflowId] ?? DEFAULT_RIGHT_PANE_STATE;
  const groupSettingsTabOpen = !draftSession && rawRightPane.groupSettingsTabOpen;
  const rightExternalStepId = rawRightPane.rightExternalStepId;
  const rightPaneMode = rawRightPane.rightPaneMode;
  const highlightedStepId = rawRightPane.highlightedStepId;
  const activeRightTab =
    rawRightPane.activeRightTab === 'metro' ||
    rawRightPane.activeRightTab === 'web-overview' ||
    (rawRightPane.activeRightTab === 'group-settings' && groupSettingsTabOpen) ||
    rightWebTabs.some((t) => t.id === rawRightPane.activeRightTab)
      ? rawRightPane.activeRightTab
      : 'metro';

  const updateCurrentRightPane = useCallback(
    (updater: (prev: WorkflowRightPaneState) => WorkflowRightPaneState) => {
      if (draftSession) {
        setDraftRightPane((prev) => updater(prev));
        return;
      }
      setRightPaneByWorkflow((prev) => {
        const current = prev[selectedWorkflowId] ?? DEFAULT_RIGHT_PANE_STATE;
        const next = updater(current);
        if (next === current) return prev;
        return { ...prev, [selectedWorkflowId]: next };
      });
    },
    [draftSession, selectedWorkflowId]
  );

  const setHighlightedStepId = useCallback(
    (stepId: string | null) => {
      updateCurrentRightPane((prev) =>
        prev.highlightedStepId === stepId ? prev : { ...prev, highlightedStepId: stepId }
      );
    },
    [updateCurrentRightPane]
  );

  useEffect(() => {
    try {
      const persisted = rightWebTabs.filter((t) => Boolean(t.url));
      window.localStorage.setItem('flowpulse_right_web_tabs', JSON.stringify(persisted));
    } catch {
      // Ignore storage restrictions
    }
  }, [rightWebTabs]);

  useEffect(() => {
    if (!userPopoverOpen && !roleMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (userPopoverOpen && userCardRef.current && !userCardRef.current.contains(e.target as Node)) {
        setUserPopoverOpen(false);
      }
      if (roleMenuOpen && roleMenuRef.current && !roleMenuRef.current.contains(e.target as Node)) {
        setRoleMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserPopoverOpen(false);
        setRoleMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userPopoverOpen, roleMenuOpen]);

  // Kanban & Queue server-side query parameters (default 20/page)
  const [queryParams, setQueryParams] = useState<KanbanQueryParams>({
    stage: 'all',
    agentId: 'all',
    sortBy: 'urgency',
    q: '',
    page: 1,
    pageSize: 20,
  });

  const fetchOverview = useCallback(async () => {
    const data = await apiFetchJson<WorkbenchOverviewPayload>(
      '/api/overview',
      undefined,
      '加载工作台总览失败'
    );
    setOverview(data);
    return data;
  }, []);

  const fetchDetail = useCallback(async (id: string) => {
    const detail = await apiFetchJson<WorkflowDetailResponse>(
      `/api/workflows/${encodeURIComponent(id)}`,
      undefined,
      '加载流程实例详情失败'
    );
    setSelectedDetail(detail);
    return detail;
  }, []);

  const fetchQuery = useCallback(async (params: KanbanQueryParams) => {
    setLoadingQuery(true);
    try {
      const sp = new URLSearchParams({
        stage: params.stage,
        agentId: params.agentId,
        sortBy: params.sortBy,
        q: params.q,
        page: String(params.page),
        pageSize: String(params.pageSize),
      });
      const data = await apiFetchJson<WorkflowQueryResponse>(
        `/api/workflows/query?${sp.toString()}`,
        undefined,
        '查询队列失败'
      );
      setQueryResult(data);
    } catch {
      // Preserve current state on transient query error
    } finally {
      setLoadingQuery(false);
    }
  }, []);

  const loadInitialWorkspace = useCallback(
    async (targetId: string) => {
      setLoadingInitial(true);
      setLoadError(null);
      try {
        const ov = await fetchOverview();
        setOverview(ov);
        let resolvedId = targetId;
        let detail: WorkflowDetailResponse | null = null;
        let firstError: unknown = null;
        try {
          detail = await fetchDetail(targetId);
        } catch (err) {
          firstError = err;
          // A deep link can outlive the case (a newly created instance is in-memory
          // only) or point at a case the current role cannot see after a role switch.
          const fallbackId = ov.recommendedWorkflowId;
          if (fallbackId && fallbackId !== targetId) {
            resolvedId = fallbackId;
            detail = await fetchDetail(fallbackId);
          }
        }
        if (!detail) {
          throw firstError instanceof Error ? firstError : new Error('未找到指定流程实例。');
        }
        setSelectedWorkflowId(resolvedId);
        setSelectedDetail(detail);
        if (resolvedId !== targetId && new URLSearchParams(window.location.search).has('wf')) {
          const url = new URL(window.location.href);
          url.searchParams.set('wf', resolvedId);
          window.history.replaceState(null, '', url);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '无法连接工作台服务端');
      } finally {
        setLoadingInitial(false);
      }
    },
    [fetchDetail, fetchOverview]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const wfParam = params.get('wf');
    if (viewParam === 'h5') setActiveView('h5');
    if (viewParam === 'supervision') setActiveView('supervision');
    if (viewParam === 'kanban') setActiveView('kanban');
    if (viewParam === 'legal') setActiveView('legal');
    const initialId = wfParam || 'wf-0918';
    setSelectedWorkflowId(initialId);
    loadInitialWorkspace(initialId);
  }, [loadInitialWorkspace]);

  // Load Kanban/Queue data only when entering kanban view or updating filters while in kanban
  useEffect(() => {
    if (!overview || activeView !== 'kanban') return;
    fetchQuery(queryParams);
  }, [overview, activeView, queryParams, fetchQuery]);

  // Query flat urgency-sorted list ONLY when user searches or switches to "阻塞" in Left-2
  useEffect(() => {
    const qTrim = sidebarQuery.trim();
    if (!qTrim && !sidebarOnlyBlocked) {
      setSidebarSearchItems(null);
      setSidebarLoading(false);
      return;
    }
    let cancelled = false;
    setSidebarLoading(true);
    const delay = qTrim ? 180 : 0;
    const timer = setTimeout(async () => {
      try {
        const sp = new URLSearchParams({
          stage: sidebarOnlyBlocked ? 'blocked' : 'all',
          sortBy: 'urgency',
          q: qTrim,
          page: '1',
          pageSize: qTrim ? '500' : '200',
        });
        const data = await apiFetchJson<WorkflowQueryResponse>(
          `/api/workflows/query?${sp.toString()}`,
          undefined,
          '检索会话失败'
        );
        if (!cancelled) {
          setSidebarSearchItems(data.items);
          if (sidebarOnlyBlocked && justSwitchedToBlockedRef.current && data.items.length > 0) {
            justSwitchedToBlockedRef.current = false;
            void handleSelectInstance(data.items[0].id);
          } else if (!sidebarOnlyBlocked && justSwitchedToAllRef.current && data.items.length > 0) {
            justSwitchedToAllRef.current = false;
            void handleSelectInstance(data.items[0].id);
          }
        }
      } catch {
        // Ignore transient search error
      } finally {
        if (!cancelled) {
          setSidebarLoading(false);
        }
      }
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sidebarQuery, sidebarOnlyBlocked, overview]);

  const handleUpdateQuery = useCallback((patch: Partial<KanbanQueryParams>) => {
    setQueryParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const refreshAfterMutation = useCallback(
    async (nextOverview: WorkbenchOverviewPayload, nextDetail?: WorkflowDetailResponse | null) => {
      setOverview(nextOverview);
      if (nextDetail) {
        setSelectedDetail(nextDetail);
      }
      if (activeView === 'kanban') {
        await fetchQuery(queryParams);
      }
    },
    [activeView, fetchQuery, queryParams]
  );

  const switchView = useCallback((nextView: ActiveView) => {
    startTransition(() => {
      setActiveView(nextView);
    });
  }, []);

  const handleSelectInstance = async (id: string, targetView: ActiveView = 'workspace') => {
    chatAbortRef.current?.abort('navigation');
    chatAbortRef.current = null;
    chatActiveMetaRef.current = null;
    setSendingChat(false);
    draftAbortRef.current?.abort('navigation');
    draftAbortRef.current = null;
    draftActiveMetaRef.current = null;
    setSendingDraftChat(false);
    setDraftSession(null);
    setDraftError(null);
    setSelectedWorkflowId(id);
    setGuidedAnchor(null);
    setChatError(null);
    if (activeView !== targetView) {
      switchView(targetView);
    }
    try {
      await fetchDetail(id);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '加载实例详情失败');
    }
  };

  const handleSwitchToAllTab = useCallback(() => {
    const isAlreadyAll = !sidebarOnlyBlocked;
    setSidebarOnlyBlocked(false);
    justSwitchedToBlockedRef.current = false;

    if (sidebarQuery.trim().length > 0) {
      if (!isAlreadyAll) {
        justSwitchedToAllRef.current = true;
      }
      return;
    }

    const first = getFirstWorkflowInAll(overview);
    const targetId = first?.workflowId || 'wf-0918';
    const targetAgentId = first?.agentId || 'agent-clock';

    const isCurrentPinned = overview?.agents.some((ag) =>
      overview.pinnedByAgent[ag.agentId]?.some((it) => it.id === selectedWorkflowId)
    );

    if (!isAlreadyAll || !isCurrentPinned) {
      setCollapsedAgentIds((prev) => ({
        ...prev,
        [targetAgentId]: false,
      }));
      void handleSelectInstance(targetId);
    }
  }, [sidebarOnlyBlocked, sidebarQuery, overview, selectedWorkflowId]);

  const handleInspectAgentQueue = (agentId: string) => {
    setQueryParams((prev) => ({
      ...prev,
      agentId,
      stage: 'all',
      page: 1,
    }));
    switchView('kanban');
  };

  const handleStartDraftSession = async (
    agent: AgentBriefStat,
    trackOverride?: LitigationTrack
  ) => {
    if (creatingAgentId) return;
    const isLitigationManualEntry =
      Boolean(trackOverride) ||
      agent.agentId === 'agent-clock' ||
      agent.agentId === 'agent-store';
    const resolvedTrack: LitigationTrack =
      trackOverride ?? (agent.agentId === 'agent-store' ? 'store' : 'legal');

    if (
      draftSession?.agentId === agent.agentId &&
      (!isLitigationManualEntry || draftSession.litigationTrack === resolvedTrack)
    ) {
      switchView('workspace');
      return;
    }
    setCreatingAgentId(agent.agentId);
    setDraftError(null);
    try {
      const templateWorkflow =
        selectedDetail?.workflow.id === agent.templateWorkflowId
          ? selectedDetail.workflow
          : (
              await apiFetchJson<WorkflowDetailResponse>(
                `/api/workflows/${encodeURIComponent(agent.templateWorkflowId)}`,
                undefined,
                '加载流程模板失败'
              )
            ).workflow;

      const templateBlueprint: WorkflowItem = {
        ...templateWorkflow,
        stage: 'pending_action',
        engineState: 'running',
        slaState: 'normal',
        slaRemainingText: '待发起',
        anomaly: null,
        steps: templateWorkflow.steps.map((s) => ({
          ...s,
          status: 'pending',
          completedAt: undefined,
          pauseReason: undefined,
          attachments: [],
        })),
      };

      const initialFormData: Record<string, string> = {};
      for (const field of templateBlueprint.h5Fields) {
        initialFormData[field.key] = field.type === 'select' ? field.defaultValue ?? '' : '';
      }

      const nowStr = new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

      const fieldSummary =
        templateBlueprint.h5Fields.length > 0
          ? templateBlueprint.h5Fields.map((f) => `「${f.label}」`).join('、')
          : '基本事项说明';

      const candidateContracts: LinkedContractDebt[] =
        resolvedTrack === 'store'
          ? [
              {
                contractCode: 'MD-2025-0612',
                signedDate: '2025-06-12',
                salesAmount: 14800,
                preDeductionArrears: 3200,
                deductedArrears: 2800,
                lastExitSignedDate: '2025-09-18',
              },
              {
                contractCode: 'MD-2025-1024',
                signedDate: '2025-10-24',
                salesAmount: 11200,
                preDeductionArrears: 2700,
                deductedArrears: 2400,
                lastExitSignedDate: '2026-01-10',
              },
              {
                contractCode: 'MD-2026-0215',
                signedDate: '2026-02-15',
                salesAmount: 16500,
                preDeductionArrears: 3900,
                deductedArrears: 3600,
              },
            ]
          : [
              {
                contractCode: 'HT-2025-0318',
                signedDate: '2025-03-18',
                salesAmount: 68000,
                preDeductionArrears: 14500,
                deductedArrears: 12800,
                lastExitSignedDate: '2025-08-20',
              },
              {
                contractCode: 'HT-2025-0742',
                signedDate: '2025-07-12',
                salesAmount: 42000,
                preDeductionArrears: 9200,
                deductedArrears: 8400,
                lastExitSignedDate: '2025-11-05',
              },
              {
                contractCode: 'HT-2026-0109',
                signedDate: '2026-01-09',
                salesAmount: 21000,
                preDeductionArrears: 4600,
                deductedArrears: 4200,
              },
            ];

      const defaultSelectedCodes = candidateContracts.slice(0, 2).map((c) => c.contractCode);
      const autoIntakeMeta =
        resolvedTrack === 'store'
          ? {
              debtorName: '常州凯旋机械有限公司',
              fulfillmentCity: '江苏省常州市新北区',
              storeCity: '常州',
              storeName: '常州新北一店',
            }
          : {
              debtorName: '苏州智造精密部件有限公司',
              fulfillmentCity: '江苏省苏州市工业园区',
              storeCity: '苏州',
              storeName: '苏州园区一店',
            };

      const welcomeMsg: AgentMessage = {
        id: `draft-welcome-${Date.now()}`,
        role: 'agent',
        ownerRole: 'executor',
        timestamp: nowStr,
        content: isLitigationManualEntry
          ? `你好，我是${agent.name}。已打开「${
              resolvedTrack === 'store' ? '发起门店自诉' : '发起法务诉讼'
            }」独立 001 入口：客户、履行地、归属门店与欠款明细已自动带出，仅需选择「发起原因」并勾选同欠款人需合并的合同即可送 002 门店店长审批（001 阶段无需上传附件）。`
          : `你好，我是${agent.name}（${agent.processType}）。已为你开启临时发起对话，本会话暂不写入正式队列。\n\n你可以直接用自然语言描述要发起的业务诉求，或上传合同、账单等附件，我将自动梳理并预填 ${fieldSummary}；核对右侧 0/${templateBlueprint.steps.length} 全链路路线与下方引导卡无误后，点击「确认发起」即可生成正式实例并启动推进。`,
      };

      const nextDraftId = `draft-${agent.agentId}-${resolvedTrack}-${Date.now()}`;
      setDraftSession({
        draftId: nextDraftId,
        agentId: agent.agentId,
        agentName: agent.name,
        templateWorkflowId: agent.templateWorkflowId,
        title: isLitigationManualEntry
          ? resolvedTrack === 'store'
            ? `${autoIntakeMeta.debtorName}门店自诉申请`
            : `${autoIntakeMeta.debtorName}欠款法务诉讼申请`
          : `新建${templateBlueprint.category}流程`,
        priority: '高优',
        formData: initialFormData,
        attachments: [],
        messages: [welcomeMsg],
        templateWorkflow: templateBlueprint,
        ...(isLitigationManualEntry
          ? {
              litigationEntry: 'entry_1_manual' as const,
              litigationTrack: resolvedTrack,
              candidateContracts,
              selectedContractCodes: defaultSelectedCodes,
              reason001: LITIGATION_PENDING_CONFIG.reasonOptions001.options[0],
              autoIntakeMeta,
            }
          : {}),
      });
      setSidebarOnlyBlocked(false);
      setSidebarQuery('');
      setLeftQueueOpen(true);
      setCollapsedAgentIds((prev) =>
        prev[agent.agentId] ? { ...prev, [agent.agentId]: false } : prev
      );
      setPendingSidebarScrollTarget({
        selector: `[data-draft-id="${nextDraftId}"]`,
        nonce: Date.now(),
      });
      setDraftRightPane({
        ...DEFAULT_RIGHT_PANE_STATE,
        highlightedStepId: templateBlueprint.steps[0]?.id ?? null,
      });
      setGuidedAnchor(null);
      setChatError(null);
      switchView('workspace');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '打开临时发起对话失败');
    } finally {
      setCreatingAgentId(null);
    }
  };

  const handleLaunchDraftWorkflow = async (draftOverride?: WorkflowDraftSession) => {
    const target = draftOverride ?? draftSession;
    if (!target || launchingDraft) return;
    setLaunchingDraft(true);
    setDraftError(null);
    try {
      const isLitigation001 = target.litigationEntry === 'entry_1_manual';
      const selectedSet = new Set(target.selectedContractCodes ?? []);
      const linkedContracts = (target.candidateContracts ?? []).filter((c) =>
        selectedSet.has(c.contractCode)
      );

      const data = await apiFetchJson<{
        createdId: string;
        overview: WorkbenchOverviewPayload;
        detail: WorkflowDetailResponse;
      }>(
        '/api/workflows/create-instance',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            templateWorkflowId: target.templateWorkflowId,
            title: target.title.trim() || undefined,
            priority: target.priority,
            formData: target.formData,
            attachments: isLitigation001 ? [] : target.attachments,
            draftMessages: target.messages,
            ...(isLitigation001
              ? {
                  litigationEntry: target.litigationEntry,
                  litigationTrack: target.litigationTrack,
                  linkedContracts,
                  reason001: target.reason001,
                }
              : {}),
          }),
        },
        '确认发起正式流程失败'
      );
      setDraftSession(null);
      setDraftError(null);
      setDraftRightPane(DEFAULT_RIGHT_PANE_STATE);
      setSelectedWorkflowId(data.createdId);
      setSidebarOnlyBlocked(false);
      setSidebarQuery('');
      setLeftQueueOpen(true);
      setCollapsedAgentIds((prev) =>
        prev[target.agentId] ? { ...prev, [target.agentId]: false } : prev
      );
      setPendingSidebarScrollTarget({
        selector: `[data-workflow-id="${data.createdId}"]`,
        nonce: Date.now(),
      });
      setGuidedAnchor(null);
      switchView('workspace');
      setChatError(null);
      await refreshAfterMutation(data.overview, data.detail);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '确认发起正式流程失败');
    } finally {
      setLaunchingDraft(false);
    }
  };

  const handleStopDraftChat = useCallback(() => {
    const controller = draftAbortRef.current;
    const meta = draftActiveMetaRef.current;
    draftAbortRef.current = null;
    draftActiveMetaRef.current = null;
    controller?.abort('user_paused');
    setSendingDraftChat(false);

    if (!meta) return;
    const pausedTrace = buildPausedTrace(meta);
    const pausedMsg: AgentMessage = {
      id: `agent-draft-paused-${Date.now()}`,
      role: 'agent',
      ownerRole: 'executor',
      timestamp: new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      content: '已暂停当前思考。你可以继续补充业务诉求或上传材料，我会继续帮你预填引导卡。',
      pausedTrace,
    };

    setDraftSession((current) => {
      if (!current || current.draftId !== meta.draftId) return current;
      return {
        ...current,
        messages: [
          ...current.messages.map((m) =>
            m.id === meta.userMessageId
              ? {
                  ...m,
                  status: 'sent' as const,
                  attachments: m.attachments?.map((att) => ({
                    ...att,
                    status: 'ready' as const,
                    isUploading: false,
                    uploadProgress: 100,
                  })),
                }
              : m
          ),
          pausedMsg,
        ],
      };
    });
  }, []);

  const handleSendDraftMessage = async (
    text: string,
    attachments?: ChatAttachment[]
  ) => {
    const activeDraft = draftSession;
    if (!activeDraft || sendingDraftChat || launchingDraft) return;

    const nowStr = new Date().toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const cleanText = text.trim();
    const initialQueueAttachments: ChatAttachment[] | undefined =
      attachments && attachments.length > 0
        ? attachments.map((att, idx) => ({
            ...att,
            status: idx === 0 ? 'uploading' : 'queued',
            isUploading: true,
            uploadProgress: idx === 0 ? 18 : 0,
          }))
        : undefined;
    const hasPendingUpload = Boolean(
      initialQueueAttachments && initialQueueAttachments.length > 0
    );

    const userMessage: AgentMessage = {
      id: hasPendingUpload ? `u-pending-draft-${Date.now()}` : `u-draft-sent-${Date.now()}`,
      role: 'user',
      ownerRole: 'executor',
      timestamp: nowStr,
      content:
        cleanText ||
        (initialQueueAttachments && initialQueueAttachments.length > 0
          ? `已上传 ${initialQueueAttachments.length} 份参考材料`
          : ''),
      attachments: initialQueueAttachments,
      status: hasPendingUpload ? 'sending' : 'sent',
    };

    const archivedAttachments =
      attachments && attachments.length > 0
        ? attachments.map((att) => ({
            name: att.name,
            sizeLabel: att.sizeLabel,
            stepTitle: activeDraft.templateWorkflow.steps[0]?.title || '流程发起',
            uploadedAt: nowStr,
          }))
        : [];

    const optimisticDraft: WorkflowDraftSession = {
      ...activeDraft,
      attachments:
        archivedAttachments.length > 0
          ? [...activeDraft.attachments, ...archivedAttachments]
          : activeDraft.attachments,
      messages: [...activeDraft.messages, userMessage],
    };

    draftAbortRef.current?.abort('superseded');
    const controller = new AbortController();
    const meta = {
      draftId: optimisticDraft.draftId,
      userMessageId: userMessage.id,
      attachments: attachments ?? [],
      startedAt: Date.now(),
      settledUpload: !hasPendingUpload,
      settledAt: !hasPendingUpload ? Date.now() : (undefined as number | undefined),
    };
    draftAbortRef.current = controller;
    draftActiveMetaRef.current = meta;

    setDraftSession(optimisticDraft);
    setSendingDraftChat(true);
    setDraftError(null);

    try {
      const isTestEnv =
        (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
        (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test');

      const queueProgressTask = async () => {
        if (!hasPendingUpload) return;
        if (isTestEnv) {
          await waitAbortable(5, controller.signal);
          return;
        }
        if (!initialQueueAttachments || initialQueueAttachments.length === 0) {
          return;
        }
        const steps = [38, 72, 94];
        const tickMs = 130;
        for (let i = 0; i < initialQueueAttachments.length; i++) {
          for (const pct of steps) {
            setDraftSession((current) => {
              if (!current || current.draftId !== optimisticDraft.draftId) return current;
              return {
                ...current,
                messages: current.messages.map((m) =>
                  m.id === userMessage.id && m.attachments
                    ? {
                        ...m,
                        attachments: m.attachments.map((att, idx) =>
                          idx === i
                            ? { ...att, status: 'uploading', isUploading: true, uploadProgress: pct }
                            : att
                        ),
                      }
                    : m
                ),
              };
            });
            await waitAbortable(tickMs, controller.signal);
          }
          setDraftSession((current) => {
            if (!current || current.draftId !== optimisticDraft.draftId) return current;
            return {
              ...current,
              messages: current.messages.map((m) =>
                m.id === userMessage.id && m.attachments
                  ? {
                      ...m,
                      attachments: m.attachments.map((att, idx) => {
                        if (idx === i) {
                          return { ...att, status: 'ready', isUploading: false, uploadProgress: 100 };
                        }
                        if (idx === i + 1) {
                          return { ...att, status: 'uploading', isUploading: true, uploadProgress: 20 };
                        }
                        return att;
                      }),
                    }
                  : m
              ),
            };
          });
        }
        await waitAbortable(140, controller.signal);
      };

      // Stage 1: Finish upload queue and settle user bubble cleanly before Agent reads & thinks
      await queueProgressTask();
      if (controller.signal.aborted) throw createAbortError();

      meta.settledUpload = true;
      meta.settledAt = Date.now();
      setDraftSession((current) => {
        if (!current || current.draftId !== optimisticDraft.draftId) return current;
        return {
          ...current,
          messages: current.messages.map((m) =>
            m.id === userMessage.id
              ? {
                  ...m,
                  status: 'sent' as const,
                  attachments: m.attachments?.map((att) => ({
                    ...att,
                    status: 'ready' as const,
                    isUploading: false,
                    uploadProgress: 100,
                  })),
                }
              : m
          ),
        };
      });

      // Stage 2: Agent reads uploaded materials sequentially and reasons over workflow context
      if (!isTestEnv) {
        const count = attachments?.length ?? 0;
        const perFileMs = count > 0 ? Math.max(600, Math.min(950, Math.floor(4200 / count))) : 0;
        const thinkMs = count > 0 ? count * perFileMs + 2200 : 2400;
        await waitAbortable(thinkMs, controller.signal);
      }
      if (controller.signal.aborted) throw createAbortError();

      const data = await apiFetchJson<{
        replyMessage: AgentMessage;
        readyToLaunch: boolean;
        suggestedTitle?: string;
        suggestedPriority?: '高优' | '紧急' | '常规';
        extractedFields?: Array<{ key: string; value: string }>;
      }>(
        '/api/workflows/draft-chat',
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            templateWorkflowId: optimisticDraft.templateWorkflowId,
            history: activeDraft.messages,
            message: cleanText,
            draftTitle: optimisticDraft.title,
            draftFormData: optimisticDraft.formData,
            attachments: attachments && attachments.length > 0 ? attachments : undefined,
          }),
        },
        '临时引导对话请求失败'
      );

      if (controller.signal.aborted) throw createAbortError();

      let nextDraftSnapshot: WorkflowDraftSession = optimisticDraft;
      setDraftSession((current) => {
        const base = current && current.draftId === optimisticDraft.draftId ? current : optimisticDraft;
        const mergedFormData = { ...base.formData };
        if (Array.isArray(data.extractedFields)) {
          for (const item of data.extractedFields) {
            if (item && typeof item.key === 'string' && typeof item.value === 'string' && item.value.trim()) {
              mergedFormData[item.key] = item.value.trim();
            }
          }
        }
        const settledMessages = base.messages.map((m) =>
          m.id === userMessage.id
            ? {
                ...m,
                status: 'sent' as const,
                attachments: m.attachments?.map((att) => ({
                  ...att,
                  status: 'ready' as const,
                  isUploading: false,
                  uploadProgress: 100,
                })),
              }
            : m
        );
        const next: WorkflowDraftSession = {
          ...base,
          title:
            typeof data.suggestedTitle === 'string' && data.suggestedTitle.trim()
              ? data.suggestedTitle.trim()
              : base.title,
          priority:
            data.suggestedPriority === '紧急' ||
            data.suggestedPriority === '高优' ||
            data.suggestedPriority === '常规'
              ? data.suggestedPriority
              : base.priority,
          formData: mergedFormData,
          messages: [...settledMessages, data.replyMessage],
        };
        nextDraftSnapshot = next;
        return next;
      });

      if (data.readyToLaunch) {
        await handleLaunchDraftWorkflow(nextDraftSnapshot);
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      setDraftSession((current) =>
        current && current.draftId === optimisticDraft.draftId
          ? {
              ...current,
              messages: current.messages.map((m) =>
                m.id === userMessage.id ? { ...m, status: 'error' as const } : m
              ),
            }
          : current
      );
      setDraftError(err instanceof Error ? err.message : '临时引导对话响应异常');
    } finally {
      if (draftAbortRef.current === controller) {
        draftAbortRef.current = null;
        draftActiveMetaRef.current = null;
        setSendingDraftChat(false);
      }
    }
  };

  const handleStopChat = useCallback(() => {
    const controller = chatAbortRef.current;
    const meta = chatActiveMetaRef.current;
    chatAbortRef.current = null;
    chatActiveMetaRef.current = null;
    controller?.abort('user_paused');
    setSendingChat(false);

    if (!meta) return;
    const pausedTrace = buildPausedTrace(meta);
    const pausedMsg: AgentMessage = {
      id: `agent-paused-${Date.now()}`,
      role: 'agent',
      ownerRole: role,
      timestamp: new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      content: '已暂停当前思考。你可以补充说明或重新提问，我会继续为你研判。',
      pausedTrace,
    };

    setSelectedDetail((prev) => {
      if (!prev || prev.workflow.id !== meta.workflowId) return prev;
      return {
        ...prev,
        messages: [
          ...prev.messages.map((m) =>
            m.id === meta.userMessageId
              ? {
                  ...m,
                  status: 'sent' as const,
                  attachments: m.attachments?.map((att) => ({
                    ...att,
                    status: 'ready' as const,
                    isUploading: false,
                    uploadProgress: 100,
                  })),
                }
              : m
          ),
          pausedMsg,
        ],
      };
    });
  }, [role]);

  const handleSendChat = async (
    workflowId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => {
    chatAbortRef.current?.abort('superseded');
    const controller = new AbortController();

    setSendingChat(true);
    setChatError(null);

    // 乐观回显：用户点发送后立即在对话里看到自己的消息和附件，不等接口返回。
    // 多附件在气泡内进入逐个上传排队队列，按顺序从排队中 -> 上传中 -> 已上传推进。
    const cleanText = text.trim();
    const optimisticAttachments: ChatAttachment[] | undefined =
      attachments && attachments.length > 0
        ? attachments.map((att, idx) => ({
            ...att,
            status: idx === 0 ? 'uploading' : 'queued',
            isUploading: true,
            uploadProgress: idx === 0 ? 18 : 0,
          }))
        : undefined;
    const hasPendingUpload = Boolean(
      optimisticAttachments && optimisticAttachments.length > 0
    );
    // 附件名称交给附件 chip 展示，正文不再重复文件名，避免一句话里同一份材料出现三次。
    const optimisticContent =
      cleanText ||
      (optimisticAttachments
        ? optimisticAttachments.every((a) => a.kind === 'image')
          ? `请结合当前流程分析这 ${optimisticAttachments.length} 张图片。`
          : `请核验这 ${optimisticAttachments.length} 份材料。`
        : '');
    const optimisticMessage: AgentMessage = {
      id: hasPendingUpload ? `u-pending-${Date.now()}` : `u-sent-${Date.now()}`,
      role: 'user',
      ownerRole: role,
      content: optimisticContent,
      timestamp: new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      attachments: optimisticAttachments,
      status: hasPendingUpload ? 'sending' : 'sent',
    };

    const meta = {
      workflowId,
      userMessageId: optimisticMessage.id,
      attachments: attachments ?? [],
      startedAt: Date.now(),
      settledUpload: !hasPendingUpload,
      settledAt: !hasPendingUpload ? Date.now() : (undefined as number | undefined),
    };
    chatAbortRef.current = controller;
    chatActiveMetaRef.current = meta;

    setSelectedDetail((prev) =>
      prev && prev.workflow.id === workflowId
        ? { ...prev, messages: [...prev.messages, optimisticMessage] }
        : prev
    );

    try {
      const isTestEnv =
        (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
        (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test');

      const queueProgressTask = async () => {
        if (!hasPendingUpload) return;
        if (isTestEnv) {
          await waitAbortable(5, controller.signal);
          return;
        }
        if (!optimisticAttachments || optimisticAttachments.length === 0) {
          return;
        }
        const steps = [38, 72, 94];
        const tickMs = 130;
        for (let i = 0; i < optimisticAttachments.length; i++) {
          for (const pct of steps) {
            setSelectedDetail((prev) =>
              prev && prev.workflow.id === workflowId
                ? {
                    ...prev,
                    messages: prev.messages.map((m) =>
                      m.id === optimisticMessage.id && m.attachments
                        ? {
                            ...m,
                            attachments: m.attachments.map((att, idx) =>
                              idx === i
                                ? { ...att, status: 'uploading', isUploading: true, uploadProgress: pct }
                                : att
                            ),
                          }
                        : m
                    ),
                  }
                : prev
            );
            await waitAbortable(tickMs, controller.signal);
          }
          setSelectedDetail((prev) =>
            prev && prev.workflow.id === workflowId
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === optimisticMessage.id && m.attachments
                      ? {
                          ...m,
                          attachments: m.attachments.map((att, idx) => {
                            if (idx === i) {
                              return { ...att, status: 'ready', isUploading: false, uploadProgress: 100 };
                            }
                            if (idx === i + 1) {
                              return { ...att, status: 'uploading', isUploading: true, uploadProgress: 20 };
                            }
                            return att;
                          }),
                        }
                      : m
                  ),
                }
              : prev
          );
        }
        await waitAbortable(140, controller.signal);
      };

      // Stage 1: Upload queue completes and user message settles to 'sent'
      await queueProgressTask();
      if (controller.signal.aborted) throw createAbortError();

      meta.settledUpload = true;
      meta.settledAt = Date.now();
      setSelectedDetail((prev) =>
        prev && prev.workflow.id === workflowId
          ? {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === optimisticMessage.id
                  ? {
                      ...m,
                      status: 'sent' as const,
                      attachments: m.attachments?.map((att) => ({
                        ...att,
                        status: 'ready' as const,
                        isUploading: false,
                        uploadProgress: 100,
                      })),
                    }
                  : m
              ),
            }
          : prev
      );

      // Stage 2: Agent reads uploaded files sequentially and reasons over workflow context
      if (!isTestEnv) {
        const count = attachments?.length ?? 0;
        const perFileMs = count > 0 ? Math.max(600, Math.min(950, Math.floor(4200 / count))) : 0;
        const thinkMs = count > 0 ? count * perFileMs + 2200 : 2400;
        await waitAbortable(thinkMs, controller.signal);
      }
      if (controller.signal.aborted) throw createAbortError();

      const data = await apiFetchJson<{
        overview: WorkbenchOverviewPayload;
        detail: WorkflowDetailResponse;
      }>(
        `/api/workflows/${encodeURIComponent(workflowId)}/chat`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            role,
            attachments: attachments && attachments.length > 0 ? attachments : undefined,
          }),
        },
        'SuperAgent 对话请求失败'
      );
      if (controller.signal.aborted) throw createAbortError();
      await refreshAfterMutation(data.overview, data.detail);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      setSelectedDetail((prev) =>
        prev && prev.workflow.id === workflowId
          ? {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === optimisticMessage.id ? { ...m, status: 'error' as const } : m
              ),
            }
          : prev
      );
      setChatError(err instanceof Error ? err.message : 'SuperAgent 响应异常');
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
        chatActiveMetaRef.current = null;
        setSendingChat(false);
      }
    }
  };

  const handleCompleteStepH5 = async (
    workflowId: string,
    formData: Record<string, string>,
    attachments?: Array<{ name: string; sizeLabel?: string }>
  ) => {
    const data = await apiFetchJson<{
      overview: WorkbenchOverviewPayload;
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(workflowId)}/complete-step`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formData, attachments, role }),
      },
      '提交任务交付件失败'
    );
    await refreshAfterMutation(data.overview, data.detail);
  };

  /** Approver records an opinion on an approval station that has not reached her yet. */
  const handlePreReview = async (stepId: string, note: string) => {
    if (!selectedDetail) return;
    const data = await apiFetchJson<{ detail: WorkflowDetailResponse }>(
      `/api/workflows/${encodeURIComponent(selectedDetail.workflow.id)}/pre-review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stepId, note }),
      },
      '预审意见提交失败'
    );
    setSelectedDetail(data.detail);
  };

  const handleApproveNext = async (workflowId: string, comment = '同意按标准推进') => {
    const data = await apiFetchJson<{
      overview: WorkbenchOverviewPayload;
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(workflowId)}/approve-next`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment, role }),
      },
      '审批推进失败'
    );
    await refreshAfterMutation(data.overview, data.detail);
  };

  const handleEngineTransition = async (
    workflowId: string,
    payload: {
      action: EngineTransitionAction;
      stepId?: string;
      targetStepId?: string;
      reason?: string;
      signPersonName?: string;
    }
  ) => {
    const data = await apiFetchJson<{
      overview: WorkbenchOverviewPayload;
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(workflowId)}/engine-transition`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, role }),
      },
      '流程引擎状态变更失败'
    );
    await refreshAfterMutation(data.overview, data.detail);
  };

  const handleExecuteLitigationAction = async (
    workflowId: string,
    payload: LitigationNodeActionPayload
  ): Promise<{ ok?: boolean; message?: string }> => {
    const data = await apiFetchJson<{
      ok: boolean;
      message: string;
      overview: WorkbenchOverviewPayload;
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(workflowId)}/litigation-action`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      '诉讼节点规则动作执行失败'
    );
    await refreshAfterMutation(data.overview, data.detail);
    return { ok: data.ok, message: data.message };
  };

  const handleSimulateStep = async (
    workflowId: string,
    mode: 'reset_zero' | 'next' | 'jump',
    targetStep?: number
  ) => {
    setSimulatingStep(true);
    setChatError(null);
    try {
      const data = await apiFetchJson<{
        stepIndex: number;
        totalSteps: number;
        parkedAtHuman: boolean;
        overview: WorkbenchOverviewPayload;
        detail: WorkflowDetailResponse;
      }>(
        `/api/workflows/${encodeURIComponent(workflowId)}/simulate-step`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, targetStep, role }),
        },
        '推演流程步态失败'
      );
      await refreshAfterMutation(data.overview, data.detail);
      const focusStep = data.parkedAtHuman
        ? data.detail.workflow.steps[data.stepIndex]
        : data.stepIndex > 0
        ? data.detail.workflow.steps[data.stepIndex - 1]
        : data.detail.workflow.steps[0];
      if (focusStep) {
        setRightPaneByWorkflow((prev) => {
          const current = prev[workflowId] ?? DEFAULT_RIGHT_PANE_STATE;
          return {
            ...prev,
            [workflowId]: { ...current, highlightedStepId: focusStep.id },
          };
        });
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '推演流程步态失败');
    } finally {
      setSimulatingStep(false);
    }
  };

  const handleDispatchCard = async (payload: {
    workflowId: string;
    channel: ChannelType;
    cardType: SupervisionCardMessage['cardType'];
    customNote: string;
    webhookUrl?: string;
  }) => {
    const data = await apiFetchJson<{
      overview: WorkbenchOverviewPayload;
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(payload.workflowId)}/supervise`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      '发送群督办卡片失败'
    );
    await refreshAfterMutation(data.overview, data.detail);
  };

  const handleBatchAction = async (
    workflowIds: string[],
    actionType: BatchActionType
  ): Promise<number> => {
    const data = await apiFetchJson<{
      processedCount: number;
      overview: WorkbenchOverviewPayload;
    }>(
      '/api/workflows/batch-action',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowIds, actionType }),
      },
      '批量处理失败'
    );
    const freshDetail = selectedWorkflowId
      ? await fetchDetail(selectedWorkflowId)
      : selectedDetail;
    await refreshAfterMutation(data.overview, freshDetail);
    return data.processedCount;
  };

  const handleResetDemo = async () => {
    if (resetting) return;
    chatAbortRef.current?.abort('reset');
    chatAbortRef.current = null;
    chatActiveMetaRef.current = null;
    setSendingChat(false);
    draftAbortRef.current?.abort('reset');
    draftAbortRef.current = null;
    draftActiveMetaRef.current = null;
    setSendingDraftChat(false);
    setResetting(true);
    try {
      const data = await apiFetchJson<{ overview: WorkbenchOverviewPayload }>(
        '/api/workflows/reset',
        { method: 'POST' },
        '重置工作台数据失败'
      );
      setSelectedWorkflowId('wf-0918');
      setDraftSession(null);
      setDraftError(null);
      setRightPaneByWorkflow({});
      setDraftRightPane(DEFAULT_RIGHT_PANE_STATE);
      setGuidedAnchor(null);
      setChatError(null);
      setSidebarQuery('');
      setSidebarOnlyBlocked(false);
      setSidebarSearchItems(null);
      setQueryParams({
        stage: 'all',
        agentId: 'all',
        sortBy: 'urgency',
        q: '',
        page: 1,
        pageSize: 20,
      });
      const freshDetail = await fetchDetail('wf-0918');
      await refreshAfterMutation(data.overview, freshDetail);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '重置工作台失败');
    } finally {
      setResetting(false);
    }
  };

  const handleAddWorkflowMember = async (payload: {
    memberId?: string;
    name?: string;
    role?: string;
    department?: string;
  }) => {
    const targetId = selectedDetail?.workflow.id;
    if (!targetId) return;
    const data = await apiFetchJson<{
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(targetId)}/members`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      '添加流程成员失败'
    );
    setSelectedDetail(data.detail);
  };

  const handleRemoveWorkflowMember = async (memberId: string) => {
    const targetId = selectedDetail?.workflow.id;
    if (!targetId) return;
    const data = await apiFetchJson<{
      detail: WorkflowDetailResponse;
    }>(
      `/api/workflows/${encodeURIComponent(targetId)}/members/${encodeURIComponent(memberId)}`,
      {
        method: 'DELETE',
      },
      '移除流程成员失败'
    );
    setSelectedDetail(data.detail);
  };

  const handleUpdateGroupSettings = async (payload: {
    title?: string;
    tagline?: string;
    instruction?: string;
    browserScope?: GroupBrowserScope;
  }) => {
    const targetId = selectedDetail?.workflow.id;
    if (!targetId) return;
    const data = await apiFetchJson<{
      detail: WorkflowDetailResponse;
      overview: WorkbenchOverviewPayload;
    }>(
      `/api/workflows/${encodeURIComponent(targetId)}/group-settings`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      '更新群组设置失败'
    );
    setSelectedDetail(data.detail);
    setOverview(data.overview);
  };

  const deferredQueryItems = useDeferredValue(queryResult.items);

  const priorityWorkflows = useMemo<WorkflowSummaryItem[]>(() => {
    if (!overview) return [];
    const seen = new Set<string>();
    const list: WorkflowSummaryItem[] = [];
    const add = (wf?: WorkflowSummaryItem | null) => {
      if (!wf || seen.has(wf.id)) return;
      seen.add(wf.id);
      list.push(wf);
    };

    for (const agent of overview.agents) {
      for (const item of overview.pinnedByAgent[agent.agentId] || []) {
        add(item);
      }
    }
    for (const item of deferredQueryItems) {
      add(item);
    }

    if (selectedDetail?.workflow) {
      const full = selectedDetail.workflow;
      const done = full.steps.filter((s) => s.status === 'completed').length;
      const activeStep =
        full.steps.find(
          (s) =>
            s.status === 'active' ||
            s.status === 'blocked' ||
            s.status === 'awaiting_approval'
        ) || full.steps[full.steps.length - 1];
      const liveSummary: WorkflowSummaryItem = {
        id: full.id,
        code: full.code,
        title: full.title,
        category: full.category,
        stage: full.stage,
        priority: full.priority,
        slaRemainingText: full.slaRemainingText,
        slaState: full.slaState,
        currentStageDwellHours: full.currentStageDwellHours,
        avgExpectedStageHours: full.avgExpectedStageHours,
        updatedAt: full.updatedAt,
        agentId: full.superAgent.agentId,
        agentName: full.superAgent.name,
        totalSteps: full.steps.length,
        completedSteps: done,
        progressPercent: Math.round((done / Math.max(1, full.steps.length)) * 100),
        currentStepIndex: activeStep?.index || full.steps.length,
        currentStepTitle: activeStep?.title || '全流程',
        currentStepOwner: activeStep?.assigneeName || '归档',
        currentStepAvatar: activeStep?.assigneeAvatar,
        anomalyTitle: full.anomaly?.active ? full.anomaly.title : null,
      };
      const existingIdx = list.findIndex((item) => item.id === full.id);
      if (existingIdx >= 0) {
        list[existingIdx] = liveSummary;
      } else {
        list.unshift(liveSummary);
      }
    }

    return list;
  }, [overview, selectedDetail, deferredQueryItems]);

  useEffect(() => {
    if (!isResizingSplit) return;
    const handlePointerMove = (e: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.round(Math.max(30, Math.min(75, rawPct)) * 10) / 10;
      setChatWidthPct(clamped);
    };
    const handlePointerUp = () => {
      setIsResizingSplit(false);
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isResizingSplit]);

  useEffect(() => {
    try {
      window.localStorage.setItem('flowpulse_split_chat_pct_v2', String(chatWidthPct));
    } catch {
      // Ignore storage restrictions
    }
  }, [chatWidthPct]);

  const activeRightWorkflow = draftSession
    ? draftSession.templateWorkflow
    : selectedDetail?.workflow;

  const activeExternalStep = useMemo(
    () =>
      rightExternalStepId && activeRightWorkflow
        ? activeRightWorkflow.steps.find(
            (s) => s.id === rightExternalStepId && Boolean(s.externalAction)
          ) ?? null
        : null,
    [rightExternalStepId, activeRightWorkflow]
  );

  const handleOpenExternalStep = useCallback(
    (step: WorkflowStep) => {
      if (!step.externalAction) return;
      updateCurrentRightPane((prev) => ({
        ...prev,
        highlightedStepId: step.id,
        rightExternalStepId: step.id,
        activeRightTab: 'metro',
        rightPaneMode: prev.rightPaneMode === 'collapsed' ? 'split' : prev.rightPaneMode,
      }));
    },
    [updateCurrentRightPane]
  );

  const handleOpenNewWebTab = useCallback(() => {
    const existingBlank = rightWebTabs.find((t) => !t.url);
    const targetId = existingBlank ? existingBlank.id : `web-${Date.now()}`;
    if (!existingBlank) {
      setRightWebTabs((prev) => [...prev, { id: targetId, title: '新标签页', url: '' }]);
    }
    updateCurrentRightPane((prev) => ({
      ...prev,
      rightExternalStepId: null,
      activeRightTab: targetId,
      rightPaneMode: prev.rightPaneMode === 'collapsed' ? 'split' : prev.rightPaneMode,
    }));
  }, [rightWebTabs, updateCurrentRightPane]);

  const rightTabStripRef = useRef<HTMLDivElement>(null);
  const [rightTabStripWidth, setRightTabStripWidth] = useState(0);
  const [rightTabFade, setRightTabFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const closableRightTabCount =
    (activeExternalStep ? 1 : 0) +
    (groupSettingsTabOpen && !draftSession ? 1 : 0) +
    rightWebTabs.length;

  const MIN_RIGHT_TAB_WIDTH = 74;
  const MAX_RIGHT_TAB_WIDTH = 280;
  const leadFixedWidth =
    92 +
    (rightPaneMode === 'maximized' && !leftQueueOpen ? 36 : 0) +
    closableRightTabCount * 6;

  const rightTabMaxWidth =
    closableRightTabCount <= 0
      ? MAX_RIGHT_TAB_WIDTH
      : rightTabStripWidth > 0
      ? Math.max(
          MIN_RIGHT_TAB_WIDTH,
          Math.min(
            MAX_RIGHT_TAB_WIDTH,
            Math.floor(Math.max(0, rightTabStripWidth - leadFixedWidth) / closableRightTabCount)
          )
        )
      : closableRightTabCount <= 1
      ? 220
      : closableRightTabCount === 2
      ? 152
      : closableRightTabCount === 3
      ? 120
      : closableRightTabCount === 4
      ? 98
      : 80;

  const syncRightTabFade = useCallback(() => {
    const el = rightTabStripRef.current;
    if (!el) return;
    const cw = el.clientWidth;
    if (cw > 0) {
      setRightTabStripWidth((prev) => (prev === cw ? prev : cw));
    }
    const maxScroll = el.scrollWidth - cw;
    if (maxScroll <= 2) {
      setRightTabFade((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < maxScroll - 2;
    setRightTabFade((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  useEffect(() => {
    syncRightTabFade();
    const el = rightTabStripRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncRightTabFade());
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    syncRightTabFade,
    rightWebTabs,
    groupSettingsTabOpen,
    rightExternalStepId,
    rightPaneMode,
    leftQueueOpen,
    activeRightTab,
    rightTabMaxWidth,
  ]);

  useEffect(() => {
    const el = rightTabStripRef.current;
    if (!el) return;
    const activeNode = el.querySelector('[data-right-tab-active="true"]') as HTMLElement | null;
    activeNode?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [activeRightTab, rightExternalStepId, groupSettingsTabOpen, rightWebTabs.length]);

  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-t-shell flex flex-col items-center justify-center gap-5 p-6">
        <BrandLockup size="lg" />
        <div className="flex items-center gap-2 text-[11px] text-t-muted">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-t-accent" />
          <span>正在载入工作台...</span>
        </div>
      </div>
    );
  }

  if (loadError || !overview || !selectedDetail) {
    const isAuthIssue = loadError?.includes('Cookie');
    return (
      <div className="min-h-screen bg-t-shell flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 bg-t-surface border border-t-border rounded-xl space-y-4 text-center shadow-xs">
          <AlertTriangle className="w-7 h-7 text-t-danger mx-auto" />
          <div className="text-sm font-semibold text-t-text">工作台加载失败</div>
          <p className="text-xs text-t-muted leading-relaxed">{loadError || '未知错误'}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => loadInitialWorkspace(selectedWorkflowId)}
              className="px-4 py-2 text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium text-t-text bg-t-subtle hover:bg-t-elevated border border-t-border-strong rounded-lg cursor-pointer"
            >
              刷新页面
            </button>
            {isAuthIssue && (
              <button
                type="button"
                onClick={() => {
                  window.location.assign(
                    `/__cookie_check.html?return_url=${encodeURIComponent(window.location.href)}`
                  );
                }}
                className="px-4 py-2 text-xs font-medium text-t-accent bg-t-accent-soft hover:opacity-90 border border-t-accent-border rounded-lg cursor-pointer"
              >
                前往 Cookie 授权
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const selectedWorkflow = selectedDetail.workflow;
  const workflowMembers = selectedDetail.members ?? [];
  const availableMembers = selectedDetail.availableMembers ?? [];

  const handleSwitchRole = async (targetRole: WorkbenchRole, stay = false) => {
    if (targetRole === role) return;
    try {
        const data = await apiFetchJson<{
        currentUser: WorkbenchOverviewPayload['currentUser'];
        role: WorkbenchRole;
        recommendedWorkflowId: string;
        overview: WorkbenchOverviewPayload;
      }>('/api/session/switch-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: targetRole }),
      }, '切换演示角色失败');
      setRole(data.role);
      setOverview(data.overview);
      setDraftSession(null);
      setGuidedAnchor(null);
      if (stay || data.recommendedWorkflowId === selectedWorkflowId) {
        setHighlightedStepId(null);
      }
      if (stay) {
        await fetchDetail(selectedWorkflowId);
        return;
      }
      if (data.recommendedWorkflowId !== selectedWorkflowId) {
        await handleSelectInstance(data.recommendedWorkflowId, 'workspace');
      } else if (activeView !== 'workspace') {
        switchView('workspace');
      } else {
        await fetchDetail(selectedWorkflowId);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '切换演示角色失败');
    }
  };

  const handleJumpToRoleSample = async (targetRole: WorkbenchRole) => {
    await handleSwitchRole(targetRole);
  };

  const handleGuideToChat = (step: WorkflowStep, suggestedRole: WorkbenchRole) => {
    setHighlightedStepId(step.id);
    if (activeView !== 'workspace') {
      switchView('workspace');
    }
    updateCurrentRightPane((prev) =>
      prev.rightPaneMode === 'maximized' ? { ...prev, rightPaneMode: 'split' } : prev
    );

    const isActionable =
      step.status === 'awaiting_approval' ||
      step.status === 'active' ||
      step.status === 'blocked' ||
      step.status === 'stalled' ||
      step.status === 'paused' ||
      step.status === 'rolled_back';

    if (!isActionable) {
      setGuidedAnchor({
        stepId: step.id,
        stepTitle: `第 ${step.index} 站「${step.title}」`,
        nonce: Date.now(),
        mode: 'ask',
      });
      if (!sendingChat && selectedWorkflow) {
        void handleSendChat(
          selectedWorkflow.id,
          `请解读第 ${step.index} 站「${step.title}」的办理详情与对当前进度的影响`
        );
      }
      return;
    }

    if (role !== suggestedRole) {
      void handleSwitchRole(suggestedRole);
    }
    setGuidedAnchor({
      stepId: step.id,
      stepTitle: `第 ${step.index} 站「${step.title}」`,
      nonce: Date.now(),
      mode: 'focus',
    });
  };

  const viewBreadcrumb =
    activeView === 'workspace'
      ? '工作台'
      : activeView === 'kanban'
      ? '状态看板'
      : activeView === 'supervision'
      ? '群督办'
      : activeView === 'legal'
      ? '法务驾驶舱'
      : '微信群';

  return (
    <div
      data-view={activeView}
      data-role={role}
      data-theme={isDark ? 'dark' : 'light'}
      data-palette={palette}
      data-user-id={overview.currentUser.id}
      data-workflow-id={selectedWorkflow.id}
      className="min-h-screen lg:h-screen bg-t-shell text-t-text flex flex-col lg:flex-row lg:overflow-hidden"
    >
      {/* 左1：最左侧竖形图标切换轨（通体 #F4F6FA / dark #0B0F17，与顶栏无缝同色） */}
      <aside
        aria-label="主功能导航"
        className="relative z-40 w-full lg:w-[54px] shrink-0 bg-t-shell flex flex-row lg:flex-col items-center justify-between px-3 py-2 lg:px-0 lg:pt-0 lg:pb-3 gap-2 lg:h-full select-none"
      >
        <div className="flex flex-row lg:flex-col items-center gap-2 lg:gap-2 lg:w-full">
          {/* Brand Orbit Mark — aligns vertically with Left-2 h-11 擎天智流 header */}
          <div className="lg:h-11 lg:w-full flex items-center justify-center shrink-0">
            <button
              type="button"
              onClick={() => switchView('workspace')}
              title="擎天智流 · 返回工作台"
              aria-label="擎天智流 · 返回工作台"
              className="group relative w-9 h-8 rounded-xl flex items-center justify-center hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            >
              <img
                src="/src/assets/brand/logo-mark.svg"
                alt=""
                aria-hidden="true"
                className="w-6 h-4 object-contain"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 left-1/2 -translate-x-1/2 lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 lg:translate-x-0 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
              >
                擎天智流 · 工作台
              </span>
            </button>
          </div>

          {/* Primary Vertical View Icons */}
          <nav
            aria-label="视图切换"
            className="flex flex-row lg:flex-col items-center gap-1 lg:gap-1.5"
          >
            <button
              type="button"
              data-nav="workspace"
              aria-current={activeView === 'workspace' ? 'page' : undefined}
              aria-label="工作台"
              onClick={() => switchView('workspace')}
              className={`group icon-anim-btn icon-anim-dashboard relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
                activeView === 'workspace'
                  ? 'bg-t-surface dark:bg-t-elevated text-t-cta dark:text-t-text shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-none dark:ring-1 dark:ring-white/[0.12]'
                  : 'text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text'
              }`}
            >
              {activeView === 'workspace' ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                  className="w-[18px] h-[18px]"
                >
                  <rect width="8.5" height="10.5" x="2" y="2" rx="2" />
                  <rect width="8.5" height="6.5" x="13.5" y="2" rx="2" />
                  <rect width="8.5" height="10.5" x="13.5" y="11.5" rx="2" />
                  <rect width="8.5" height="6.5" x="2" y="15.5" rx="2" />
                </svg>
              ) : (
                <LayoutDashboard className="w-[18px] h-[18px]" />
              )}
              <span className="sr-only">工作台</span>
              <span
                aria-hidden="true"
                className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 left-1/2 -translate-x-1/2 lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 lg:translate-x-0 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
              >
                工作台
              </span>
            </button>

            <button
              type="button"
              data-nav="kanban"
              aria-current={activeView === 'kanban' ? 'page' : undefined}
              aria-label="状态看板"
              onClick={() => switchView('kanban')}
              className={`group icon-anim-btn icon-anim-kanban relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
                activeView === 'kanban'
                  ? 'bg-t-surface dark:bg-t-elevated text-t-cta dark:text-t-text [--icon-cut:var(--t-surface)] dark:[--icon-cut:var(--t-elevated)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-none dark:ring-1 dark:ring-white/[0.12]'
                  : 'text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text'
              }`}
            >
              {activeView === 'kanban' ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="w-[18px] h-[18px]"
                >
                  <rect width="20" height="20" x="2" y="2" rx="3" fill="currentColor" />
                  <path
                    d="M7.5 6.5v8"
                    stroke="var(--icon-cut)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M12 6.5v4.5"
                    stroke="var(--icon-cut)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M16.5 6.5v10.5"
                    stroke="var(--icon-cut)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <SquareKanban className="w-[18px] h-[18px]" />
              )}
              <span className="sr-only">状态看板</span>
              <span
                aria-hidden="true"
                className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 left-1/2 -translate-x-1/2 lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 lg:translate-x-0 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
              >
                状态看板
              </span>
            </button>

            <button
              type="button"
              data-nav="legal"
              aria-current={activeView === 'legal' ? 'page' : undefined}
              aria-label="法务驾驶舱"
              onClick={() => switchView('legal')}
              className={`group icon-anim-btn icon-anim-scale relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
                activeView === 'legal'
                  ? 'bg-t-surface dark:bg-t-elevated text-t-cta dark:text-t-text shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-none dark:ring-1 dark:ring-white/[0.12]'
                  : 'text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text'
              }`}
            >
              {activeView === 'legal' ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="w-[18px] h-[18px]"
                >
                  <path
                    d="M12 3v18"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                  />
                  <path
                    d="M7 21h10"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="12" cy="4.8" r="1.4" fill="currentColor" />
                  <path
                    d="m2 15.5 3-7.5 3 7.5"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M1.8 15.4h6.4a3.45 3.45 0 0 1-6.4 0Z"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinejoin="round"
                  />
                  <path
                    d="m16 15.5 3-7.5 3 7.5"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M15.8 15.4h6.4a3.45 3.45 0 0 1-6.4 0Z"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <Scale className="w-[18px] h-[18px]" />
              )}
              <span className="sr-only">法务驾驶舱</span>
              <span
                aria-hidden="true"
                className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 left-1/2 -translate-x-1/2 lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 lg:translate-x-0 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
              >
                法务驾驶舱
              </span>
            </button>

            <button
              type="button"
              data-nav="h5"
              aria-current={activeView === 'h5' ? 'page' : undefined}
              aria-label="微信群"
              onClick={() => switchView('h5')}
              className={`group icon-anim-btn icon-anim-chat relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
                activeView === 'h5'
                  ? 'bg-t-surface dark:bg-t-elevated text-[#06AD56] dark:text-[#10B981] [--icon-cut:var(--t-surface)] dark:[--icon-cut:var(--t-elevated)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-none dark:ring-1 dark:ring-white/[0.12]'
                  : 'text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text'
              }`}
            >
              {activeView === 'h5' ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="w-[18px] h-[18px]"
                >
                  <path
                    d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="8.5" cy="12" r="1.2" fill="var(--icon-cut)" />
                  <circle cx="12" cy="12" r="1.2" fill="var(--icon-cut)" />
                  <circle cx="15.5" cy="12" r="1.2" fill="var(--icon-cut)" />
                </svg>
              ) : (
                <MessageCircle className="w-[18px] h-[18px]" />
              )}
              <span className="sr-only">微信群</span>
              <span
                aria-hidden="true"
                className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 left-1/2 -translate-x-1/2 lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 lg:translate-x-0 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
              >
                微信群
              </span>
            </button>

            <button
              type="button"
              data-nav="supervision"
              aria-current={activeView === 'supervision' ? 'page' : undefined}
              aria-label="群督办"
              onClick={() => switchView('supervision')}
              className={`group icon-anim-btn icon-anim-megaphone relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
                activeView === 'supervision'
                  ? 'bg-t-surface dark:bg-t-elevated text-t-cta dark:text-t-text [--icon-cut:var(--t-surface)] dark:[--icon-cut:var(--t-elevated)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-none dark:ring-1 dark:ring-white/[0.12]'
                  : 'text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text'
              }`}
            >
              {activeView === 'supervision' ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="w-[18px] h-[18px]"
                >
                  <path
                    d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 6.2v7.6"
                    stroke="var(--icon-cut)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <Megaphone className="w-[18px] h-[18px]" />
              )}
              <span className="sr-only">群督办</span>
              <span
                aria-hidden="true"
                className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 left-1/2 -translate-x-1/2 lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 lg:translate-x-0 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
              >
                群督办
              </span>
            </button>
          </nav>
        </div>

        {/* Bottom Utilities & User Avatar */}
        <div className="flex flex-row lg:flex-col items-center gap-1.5 lg:gap-2">
          <button
            type="button"
            data-palette-toggle="true"
            onClick={() => setPalettePreviewOpen((prev) => !prev)}
            aria-pressed={palettePreviewOpen}
            aria-label="配色方案预览"
            className={`group icon-anim-btn icon-anim-palette relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
              palettePreviewOpen
                ? 'bg-t-surface dark:bg-t-elevated text-t-cta dark:text-t-text [--icon-cut:var(--t-surface)] dark:[--icon-cut:var(--t-elevated)] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:shadow-none dark:ring-1 dark:ring-white/[0.12]'
                : 'text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text'
            }`}
          >
            {palettePreviewOpen ? (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="w-[17px] h-[17px]"
              >
                <path
                  d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="13.5" cy="6.5" r="1.35" fill="var(--icon-cut)" />
                <circle cx="17.5" cy="10.5" r="1.35" fill="var(--icon-cut)" />
                <circle cx="6.5" cy="12.5" r="1.35" fill="var(--icon-cut)" />
                <circle cx="8.5" cy="7.5" r="1.35" fill="var(--icon-cut)" />
              </svg>
            ) : (
              <Palette className="w-[17px] h-[17px]" />
            )}
            <span className="sr-only">配色方案预览</span>
            <span
              aria-hidden="true"
              className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 right-0 lg:right-auto lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
            >
              配色预览 · {paletteOption.name}
            </span>
          </button>

          <button
            type="button"
            data-theme-toggle="true"
            onClick={toggleTheme}
            aria-pressed={isDark}
            aria-label={isDark ? '切换浅色模式' : '切换深色模式'}
            className="group icon-anim-btn icon-anim-theme relative w-9 h-9 rounded-xl flex items-center justify-center text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text transition-all active:scale-95 cursor-pointer"
          >
            {isDark ? (
              <Sun className="w-[17px] h-[17px]" />
            ) : (
              <Moon className="w-[17px] h-[17px]" />
            )}
            <span className="sr-only">{isDark ? '浅色模式' : '深色模式'}</span>
            <span
              aria-hidden="true"
              className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 right-0 lg:right-auto lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
            >
              {isDark ? '切换浅色模式' : '切换深色模式'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            aria-label="重置演示数据"
            className="group icon-anim-btn icon-anim-reset relative w-9 h-9 rounded-xl flex items-center justify-center text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text transition-all active:scale-95 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className={`w-[17px] h-[17px] ${resetting ? 'animate-spin' : ''}`} />
            <span className="sr-only">重置数据</span>
            <span
              aria-hidden="true"
              className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 right-0 lg:right-auto lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
            >
              重置演示数据
            </span>
          </button>

          <div ref={userCardRef} className="relative">
            <button
              type="button"
              aria-label="当前登录用户"
              aria-expanded={userPopoverOpen}
              onClick={() => setUserPopoverOpen((prev) => !prev)}
              className={`group relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.90] cursor-pointer ${
                userPopoverOpen
                  ? 'bg-t-surface shadow-[0_2px_8px_rgba(15,23,42,0.12)] ring-1 ring-t-border-strong/80 dark:bg-t-elevated dark:ring-white/15'
                  : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09]'
              }`}
            >
              <AvatarWithFallback
                src={overview.currentUser.avatarUrl}
                name={overview.currentUser.name}
                sizeClass={`w-7 h-7 rounded-lg transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105 ${
                  userPopoverOpen ? 'scale-105' : ''
                }`}
              />
              {!userPopover.shouldRender && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 absolute z-50 top-full mt-1.5 right-0 lg:right-auto lg:top-1/2 lg:-translate-y-1/2 lg:mt-0 lg:left-full lg:ml-2 px-2.5 py-1 rounded-lg bg-t-cta text-white text-[11px] font-medium whitespace-nowrap shadow-md dark:ring-1 dark:ring-white/[0.12]"
                >
                  {overview.currentUser.name} · {overview.currentUser.role}
                </span>
              )}
            </button>

            {userPopover.shouldRender && (() => {
              const currentMeta = getWorkbenchRoleMeta(role);
              const activeRoleIdx = Math.max(
                0,
                WORKBENCH_ROLE_OPTIONS.findIndex((item) => item.id === role)
              );
              return (
                <div
                  role="dialog"
                  aria-label="当前用户信息"
                  data-popover-state={userPopover.stateAttr}
                  className={`origin-top-right lg:origin-bottom-left absolute right-0 top-full mt-2 lg:right-auto lg:top-auto lg:mt-0 lg:left-full lg:bottom-0 lg:ml-2.5 z-50 w-[280px] bg-t-surface/96 backdrop-blur-xl rounded-2xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] p-3.5 space-y-3 text-left ${userPopover.animClass}`}
                >
                  <div
                    className="flex items-center gap-2.5 rail-card-stagger"
                    style={{ '--stagger-delay': '20ms' } as CSSProperties}
                  >
                    <AvatarWithFallback
                      src={overview.currentUser.avatarUrl}
                      name={overview.currentUser.name}
                      sizeClass="w-10 h-10 rounded-xl ring-1 ring-black/[0.06] dark:ring-white/[0.12]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-sm font-semibold text-t-text truncate">
                          {overview.currentUser.name}
                        </span>
                        <span className="text-[10.5px] font-mono text-t-muted tabular-nums shrink-0">
                          {overview.currentUser.id}
                        </span>
                      </div>
                      <div className="text-xs text-t-text-2 truncate mt-0.5">
                        {overview.currentUser.role}
                      </div>
                      <div className="text-[11px] text-t-muted truncate">
                        {overview.currentUser.department}
                      </div>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-2 divide-x divide-t-border rounded-xl bg-t-subtle/90 border border-t-border/80 overflow-hidden rail-card-stagger"
                    style={{ '--stagger-delay': '45ms' } as CSSProperties}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('workspace');
                        setSidebarOnlyBlocked(true);
                        setUserPopoverOpen(false);
                      }}
                      className="group/stat px-3 py-2 text-left hover:bg-t-surface active:scale-[0.98] transition-all duration-150 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] text-t-muted">
                        <span>待我处理</span>
                        <ChevronRight className="w-3 h-3 opacity-0 -translate-x-1 group-hover/stat:opacity-75 group-hover/stat:translate-x-0 transition-all duration-150" />
                      </div>
                      <div className="mt-0.5 text-base font-mono font-semibold text-t-text tabular-nums">
                        {overview.pendingCount}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('workspace');
                        handleSwitchToAllTab();
                        setUserPopoverOpen(false);
                      }}
                      className="group/stat px-3 py-2 text-left hover:bg-t-surface active:scale-[0.98] transition-all duration-150 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] text-t-muted">
                        <span>我的流程</span>
                        <ChevronRight className="w-3 h-3 opacity-0 -translate-x-1 group-hover/stat:opacity-75 group-hover/stat:translate-x-0 transition-all duration-150" />
                      </div>
                      <div className="mt-0.5 text-base font-mono font-semibold text-t-text tabular-nums">
                        {overview.myTotalCount}
                      </div>
                    </button>
                  </div>

                  <div
                    className="space-y-1.5 rail-card-stagger"
                    style={{ '--stagger-delay': '70ms' } as CSSProperties}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-t-muted">
                        切换演示身份
                      </span>
                      <span className="text-[11px] text-t-text-3 truncate">
                        {currentMeta.desc}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="切换演示身份"
                      className="relative grid grid-cols-3 p-0.5 rounded-xl bg-t-elevated/90 border border-t-border/80"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-[9px] bg-t-surface shadow-[0_1px_3px_rgba(15,23,42,0.10)] dark:ring-1 dark:ring-white/10 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
                        style={{
                          width: 'calc((100% - 4px) / 3)',
                          transform: `translate3d(${activeRoleIdx * 100}%, 0, 0)`,
                        }}
                      />
                      {WORKBENCH_ROLE_OPTIONS.map((item) => {
                        const active = role === item.id;
                        const Icon = WORKBENCH_ROLE_ICONS[item.id];
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              void handleSwitchRole(item.id);
                              setGuidedAnchor(null);
                              setUserPopoverOpen(false);
                            }}
                            className={`relative z-10 h-7 inline-flex items-center justify-center gap-1 rounded-[9px] text-xs transition-colors duration-150 active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                              active
                                ? 'text-t-text font-semibold'
                                : 'text-t-text-3 hover:text-t-text font-medium'
                            }`}
                          >
                            <Icon
                              className={`w-3 h-3 shrink-0 transition-colors duration-150 ${
                                active ? 'text-t-text-2' : 'text-t-muted'
                              }`}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </aside>

      {/* Right Shell: Unified Shell Top Bar + (Left-2 | Left-3 | Right-1) */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-full bg-t-shell">
        {palettePreviewOpen && (
          <div
            role="region"
            aria-label="配色方案实时预览"
            className="px-3 py-1.5 bg-t-shell border-b border-t-border flex flex-wrap items-center justify-between gap-2 shrink-0 animate-panel-enter"
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-t-text-2 pr-1 shrink-0">
                <Palette className="w-3.5 h-3.5 text-t-accent" />
                <span>配色预览</span>
              </span>

              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="选择配色方案">
                {PALETTE_OPTIONS.map((opt) => {
                  const active = palette === opt.id;
                  const sw = isDark ? opt.swatches.dark : opt.swatches.light;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-palette-option={opt.id}
                      onClick={() => setPalette(opt.id)}
                      title={`${opt.shortLabel} ${opt.name}：${opt.subtitle}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-t-surface border-t-accent text-t-text font-semibold shadow-2xs ring-1 ring-t-accent/20'
                          : 'bg-t-subtle/70 border-t-border text-t-text-3 hover:bg-t-surface hover:text-t-text font-normal'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="inline-flex items-center -space-x-1 shrink-0"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/15 dark:border-white/20"
                          style={{ backgroundColor: sw.shell }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: sw.cta }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: sw.accent }}
                        />
                      </span>
                      <span>
                        {opt.shortLabel}·{opt.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span className="hidden xl:inline text-[11px] text-t-muted pl-1 truncate max-w-[260px]">
                {paletteOption.subtitle}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                className="icon-anim-btn icon-anim-theme inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-t-surface border border-t-border text-t-text-2 hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer whitespace-nowrap"
              >
                {isDark ? <Sun className="w-3 h-3 text-t-warn" /> : <Moon className="w-3 h-3 text-t-accent" />}
                <span>{isDark ? '浅色对比' : '深色对比'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPalettePreviewOpen(false)}
                aria-label="收起配色预览栏"
                title="收起配色预览栏（可从左下角调色板图标重新打开）"
                className="icon-anim-btn icon-anim-close inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] text-t-muted hover:text-t-text hover:bg-t-elevated transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                <span>收起</span>
              </button>
            </div>
          </div>
        )}
        {activeView === 'workspace' ? (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden">
            {/* 左2：纯白流程实例队列栏（顶部 h-11 与左1、顶栏同色，下方纯白/深炭蓝队列体） */}
            {leftQueueOpen && (
              <aside
                aria-label="流程实例队列"
                className="w-full lg:w-[244px] shrink-0 bg-t-shell lg:border-r lg:border-t-border flex flex-col lg:h-full"
              >
                <div className="h-11 pl-2.5 lg:pl-0 pr-2.5 bg-t-shell flex items-center justify-between gap-2 shrink-0">
                  <span className="font-display font-bold text-[13px] tracking-tight text-t-text whitespace-nowrap">
                    擎天智流
                  </span>
                  <button
                    type="button"
                    onClick={() => setLeftQueueOpen(false)}
                    aria-label="收起流程实例栏"
                    title="收起流程实例栏"
                    className="icon-anim-btn icon-anim-panel-left-close w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer shrink-0"
                  >
                    <PanelLeftClose className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 flex flex-col bg-t-subtle lg:rounded-tl-2xl border-t border-l border-t-border overflow-hidden">
                  {/* Search & Underline Filter Tabs */}
                  <div className="px-2.5 pt-2.5 pb-1.5 space-y-2 shrink-0">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        aria-label="检索流程实例"
                        value={sidebarQuery}
                        onChange={(e) => setSidebarQuery(e.target.value)}
                        placeholder="检索编号或名称..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs bg-t-elevated text-t-text border border-transparent rounded-xl placeholder:text-t-muted/80 focus:outline-none focus:bg-t-input focus:border-t-accent transition-colors"
                      />
                      {sidebarQuery.trim().length > 0 && (
                        <button
                          type="button"
                          aria-label="清除搜索"
                          onClick={() => setSidebarQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-t-elevated hover:bg-t-border text-t-muted hover:text-t-text flex items-center justify-center cursor-pointer text-xs"
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-4 px-0.5 border-b border-t-border">
                      <button
                        type="button"
                        onClick={handleSwitchToAllTab}
                        className={`relative pb-1.5 text-xs transition-colors cursor-pointer ${
                          !sidebarOnlyBlocked
                            ? 'font-semibold text-t-text'
                            : 'font-normal text-t-muted hover:text-t-text'
                        }`}
                      >
                        <span>全部</span>
                        {!sidebarOnlyBlocked && (
                          <span className="absolute left-0 right-0 -bottom-px h-[2px] rounded-full bg-t-accent" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-pressed={sidebarOnlyBlocked}
                        onClick={() => {
                          if (!sidebarOnlyBlocked) {
                            setSidebarOnlyBlocked(true);
                            justSwitchedToBlockedRef.current = true;
                            if (sidebarSearchItems && sidebarSearchItems.length > 0) {
                              justSwitchedToBlockedRef.current = false;
                              void handleSelectInstance(sidebarSearchItems[0].id);
                            }
                          } else {
                            handleSwitchToAllTab();
                          }
                        }}
                        className={`relative pb-1.5 text-xs transition-colors cursor-pointer inline-flex items-center gap-1 ${
                          sidebarOnlyBlocked
                            ? 'font-semibold text-t-danger'
                            : 'font-normal text-t-muted hover:text-t-text'
                        }`}
                      >
                        <span>阻塞</span>
                        {overview.blockedCount > 0 && (
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              sidebarOnlyBlocked ? 'text-t-danger/90' : 'text-t-muted/80'
                            }`}
                          >
                            {overview.blockedCount}
                          </span>
                        )}
                        {sidebarOnlyBlocked && (
                          <span className="absolute left-0 right-0 -bottom-px h-[2px] rounded-full bg-t-danger" />
                        )}
                      </button>
                    </div>

                    {/* 001 Dual Independent Entry Buttons (never a track switch on the same form) */}
                    {(() => {
                      const agents = overview.agents ?? [];
                      const legalAgent =
                        agents.find((a) => a.agentId === 'agent-clock') ?? agents[0];
                      const storeAgent =
                        agents.find((a) => a.agentId === 'agent-store') ??
                        agents[agents.length - 1];
                      if (!legalAgent || !storeAgent) return null;
                      return (
                        <div className="grid grid-cols-2 gap-1.5 pt-1">
                          <button
                            type="button"
                            data-testid="entry-001-legal"
                            disabled={creatingAgentId !== null}
                            onClick={() => void handleStartDraftSession(legalAgent, 'legal')}
                            className="inline-flex items-center justify-center gap-1 h-7 px-2 text-[11px] font-medium rounded-md border border-t-border-strong/70 bg-t-surface text-t-text hover:border-t-accent hover:text-t-accent transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Plus className="w-3 h-3 shrink-0" />
                            <span>发起法务诉讼</span>
                          </button>
                          <button
                            type="button"
                            data-testid="entry-001-store"
                            disabled={creatingAgentId !== null}
                            onClick={() => void handleStartDraftSession(storeAgent, 'store')}
                            className="inline-flex items-center justify-center gap-1 h-7 px-2 text-[11px] font-medium rounded-md border border-t-border-strong/70 bg-t-surface text-t-text hover:border-t-accent hover:text-t-accent transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Plus className="w-3 h-3 shrink-0" />
                            <span>发起门店自诉</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Instance List: Grouped by Agent in "全部", Urgency-sorted flat list in "阻塞"/Search */}
                  <OverlayScrollArea
                    className="flex-1"
                    viewportRef={sidebarScrollViewportRef}
                    viewportClassName="px-2 pb-2.5 space-y-2"
                  >
                    {(() => {
                      const highlightMatch = (text: string, query: string) => {
                        const q = query.trim();
                        if (!q) return text;
                        const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                        const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
                        if (parts.length <= 1) return text;
                        return parts.map((part, i) =>
                          i % 2 === 1 ? (
                            <mark
                              key={i}
                              className="bg-transparent text-t-accent font-semibold"
                            >
                              {part}
                            </mark>
                          ) : (
                            part
                          )
                        );
                      };

                      const isFlatMode = sidebarOnlyBlocked || sidebarQuery.trim().length > 0;
                      const renderSidebarItem = (wf: WorkflowSummaryItem, showAgentName: boolean) => {
                        const isSelected = !draftSession && wf.id === selectedWorkflow.id;
                        const stageBadge =
                          wf.stage === 'blocked'
                            ? {
                                label: '阻塞',
                                badgeCls: 'bg-t-danger-soft text-t-danger',
                              }
                            : wf.stage === 'pending_action'
                            ? {
                                label: '待我',
                                badgeCls: 'bg-t-accent-soft text-t-accent',
                              }
                            : wf.stage === 'awaiting_approval'
                            ? {
                                label: '审批',
                                badgeCls: 'bg-t-warn-soft text-t-warn',
                              }
                            : {
                                label: '归档',
                                badgeCls: isSelected
                                  ? 'bg-t-surface/80 text-t-muted'
                                  : 'bg-t-elevated/85 text-t-muted',
                              };
                        return (
                          <button
                            key={wf.id}
                            type="button"
                            data-workflow-id={wf.id}
                            data-stage={wf.stage}
                            aria-current={isSelected ? 'true' : undefined}
                            onClick={() => handleSelectInstance(wf.id)}
                            className={`sidebar-queue-item group/wf w-full text-left px-2.5 py-2 rounded-lg cursor-pointer ${
                              isSelected
                                ? 'sidebar-queue-item-selected bg-[color-mix(in_srgb,var(--t-elevated)_94%,var(--t-accent)_6%)] dark:bg-t-elevated text-t-text'
                                : 'bg-transparent text-t-text-2'
                            }`}
                          >
                            <div className="sidebar-queue-item-inner">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1 min-w-0">
                                  <span
                                    className={`font-mono text-[10px] tracking-[0.02em] truncate transition-colors duration-200 ${
                                      isSelected ? 'text-t-text-3' : 'text-t-muted/85 group-hover/wf:text-t-text-3'
                                    }`}
                                  >
                                    {highlightMatch(wf.code, sidebarQuery)}
                                  </span>
                                  {showAgentName && (
                                    <>
                                      <span className="text-[10px] text-t-muted/60 shrink-0">·</span>
                                      <span
                                        className={`text-[10px] shrink-0 transition-colors duration-200 ${
                                          isSelected ? 'text-t-text-2 font-medium' : 'text-t-muted group-hover/wf:text-t-text-2'
                                        }`}
                                      >
                                        {highlightMatch(wf.agentName, sidebarQuery)}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <span
                                  className={`inline-flex items-center justify-center h-[18px] px-1.5 rounded-[4px] text-[10px] leading-none font-medium tracking-[0.02em] shrink-0 ${stageBadge.badgeCls}`}
                                >
                                  {stageBadge.label}
                                </span>
                              </div>
                              <div
                                className={`mt-1 text-[13px] leading-snug truncate transition-colors duration-200 ${
                                  isSelected
                                    ? 'font-semibold text-t-text'
                                    : 'font-normal text-t-text-2 group-hover/wf:text-t-text'
                                }`}
                                title={wf.title || '未命名流程'}
                              >
                                {highlightMatch(wf.title || '未命名流程', sidebarQuery)}
                              </div>
                            </div>
                          </button>
                        );
                      };

                      if (isFlatMode) {
                        const flatItems = sidebarSearchItems ?? [];
                        if (sidebarLoading && sidebarSearchItems === null) {
                          return (
                            <div className="px-2.5 py-8 flex items-center justify-center gap-1.5 text-xs text-t-muted">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>加载中...</span>
                            </div>
                          );
                        }
                        if (flatItems.length === 0) {
                          return (
                            <div className="px-2.5 py-8 text-center text-xs text-t-muted">
                              {sidebarOnlyBlocked
                                ? sidebarQuery.trim()
                                  ? '暂无匹配的阻塞流程'
                                  : '当前无阻塞流程'
                                : '未找到匹配的流程'}
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-1 pt-0.5">
                            {flatItems.map((wf) => renderSidebarItem(wf, true))}
                          </div>
                        );
                      }

                      return overview.agents.map((agent, agentIdx) => {
                        const baseItems = overview.pinnedByAgent[agent.agentId] || [];
                        const isCollapsed = Boolean(collapsedAgentIds[agent.agentId]);

                        return (
                          <div
                            key={agent.agentId}
                            data-agent-id={agent.agentId}
                            className={`space-y-1 ${
                              agentIdx > 0 ? 'pt-2 border-t border-t-border/75' : ''
                            }`}
                          >
                            <div
                              onMouseEnter={() => setHoveredAgentId(agent.agentId)}
                              onMouseLeave={() =>
                                setHoveredAgentId((curr) =>
                                  curr === agent.agentId ? null : curr
                                )
                              }
                              className="sidebar-agent-header px-1.5 py-0.5 rounded-lg flex items-center justify-between gap-1 group"
                            >
                              <button
                                type="button"
                                aria-expanded={!isCollapsed}
                                onClick={() =>
                                  setCollapsedAgentIds((prev) => ({
                                    ...prev,
                                    [agent.agentId]: !prev[agent.agentId],
                                  }))
                                }
                                className="flex items-center gap-1 min-w-0 flex-1 text-left text-xs font-semibold text-t-text-2 hover:text-t-text transition-colors cursor-pointer py-0.5"
                              >
                                <ChevronDown
                                  className={`w-3 h-3 text-t-muted transition-transform shrink-0 ${
                                    isCollapsed ? '-rotate-90' : ''
                                  }`}
                                />
                                <AgentBotAvatar
                                  agentId={agent.agentId}
                                  agentName={agent.name}
                                  size={34}
                                  hovered={hoveredAgentId === agent.agentId}
                                />
                                <span className="truncate">{agent.name}</span>
                                <span className="font-mono text-[10px] font-normal text-t-muted/80 tabular-nums shrink-0">
                                  {baseItems.length}
                                </span>
                              </button>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleInspectAgentQueue(agent.agentId)}
                                  aria-label={`查看 ${agent.name} 看板队列`}
                                  title={`查看 ${agent.name} 看板队列`}
                                  className="icon-anim-btn icon-anim-arrow-right p-1 rounded-lg text-t-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-t-text hover:bg-t-elevated transition-all cursor-pointer"
                                >
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`发起 ${agent.name} 临时流程对话`}
                                  title={`发起 ${agent.name} 临时引导对话`}
                                  disabled={creatingAgentId === agent.agentId}
                                  onClick={() => handleStartDraftSession(agent)}
                                  className={`icon-anim-btn icon-anim-plus p-1 rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                                    draftSession?.agentId === agent.agentId
                                      ? 'text-t-accent bg-t-accent-soft'
                                      : 'text-t-muted hover:text-t-accent hover:bg-t-elevated'
                                  }`}
                                >
                                  {creatingAgentId === agent.agentId ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {!isCollapsed && (
                              <div className="space-y-0.5">
                                {draftSession?.agentId === agent.agentId && (
                                  <div
                                    data-draft-id={draftSession.draftId}
                                    className={`sidebar-queue-item group/draft relative flex items-start justify-between gap-1 px-2.5 py-2 rounded-lg ${
                                      activeView === 'workspace'
                                        ? 'sidebar-queue-item-selected bg-[color-mix(in_srgb,var(--t-elevated)_94%,var(--t-accent)_6%)] dark:bg-t-elevated text-t-text'
                                        : 'bg-t-elevated/60 text-t-text-2'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => switchView('workspace')}
                                      className="flex-1 min-w-0 text-left cursor-pointer"
                                    >
                                      <div className="flex items-center justify-between gap-1.5">
                                        <span className="font-mono text-[10px] font-medium text-t-accent truncate">
                                          临时发起
                                        </span>
                                        <span className="inline-flex items-center justify-center h-[18px] px-1.5 rounded-[4px] bg-t-accent-soft text-[10px] leading-none font-medium tracking-[0.02em] text-t-accent shrink-0">
                                          引导中
                                        </span>
                                      </div>
                                      <div className="mt-1 text-[13px] leading-snug font-semibold text-t-text truncate">
                                        {draftSession.title || '新建流程草稿'}
                                      </div>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="取消临时发起对话"
                                      title="取消临时对话"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setDraftSession(null);
                                          setDraftError(null);
                                          setDraftRightPane(DEFAULT_RIGHT_PANE_STATE);
                                        }}
                                      className="icon-anim-btn icon-anim-close p-0.5 text-t-muted hover:text-t-danger rounded cursor-pointer shrink-0"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}

                                {baseItems.length === 0 ? (
                                  <div className="px-2.5 py-1.5 text-xs text-t-muted">
                                    暂无流程
                                  </div>
                                ) : (
                                  baseItems.map((wf) => renderSidebarItem(wf, false))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      });
                    })()}
                  </OverlayScrollArea>
                </div>
              </aside>
            )}

            {/* 左3 + 右1：统一顶栏 + 统一 bg-t-subtle 双栏底色，浮起纯白卡片与气泡，中间以 1px 细线分隔 */}
            <main
              ref={splitContainerRef}
              key="workspace"
              style={{ '--chat-pane-width': `${chatWidthPct}%` } as CSSProperties}
              className={`animate-panel-enter flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden bg-t-shell ${
                isResizingSplit ? 'select-none' : ''
              }`}
            >
              {/* 左3：对话与执行/审批主画布 */}
              {rightPaneMode !== 'maximized' && (
                <section
                  aria-label="SuperAgent 视角工作台"
                  className={`${
                    rightPaneMode === 'collapsed'
                      ? 'w-full lg:flex-1'
                      : 'w-full lg:w-[var(--chat-pane-width)] lg:shrink-0'
                  } min-h-[560px] lg:h-full min-w-0 bg-t-shell flex flex-col overflow-hidden ${
                    isResizingSplit ? 'pointer-events-none' : ''
                  }`}
                >
                  {/* 左3 标题栏 */}
                  <div
                    className={`h-11 bg-t-shell flex items-center justify-between gap-2 shrink-0 ${
                      !leftQueueOpen ? 'pl-0 pr-4' : 'px-4'
                    }`}
                  >
                    <div
                      onMouseEnter={() => setLeft3AgentHovered(true)}
                      onMouseLeave={() => setLeft3AgentHovered(false)}
                      className="flex items-center gap-2 min-w-0"
                    >
                      {!leftQueueOpen && (
                        <button
                          type="button"
                          onClick={() => setLeftQueueOpen(true)}
                          aria-label="展开流程实例栏"
                          title="展开流程实例栏"
                          className="icon-anim-btn icon-anim-panel-left-open w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer shrink-0"
                        >
                          <PanelLeftOpen className="w-4 h-4" />
                        </button>
                      )}
                      <AgentBotAvatar
                        agentId={draftSession ? draftSession.agentId : selectedWorkflow.superAgent.agentId}
                        agentName={draftSession ? draftSession.agentName : selectedWorkflow.superAgent.name}
                        size={32}
                        hovered={left3AgentHovered}
                      />
                      <span className="text-xs font-semibold text-t-text truncate">
                        {draftSession
                          ? `临时发起 · ${draftSession.agentName}`
                          : `${selectedWorkflow.code} · ${selectedWorkflow.superAgent.name}`}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* 合同流程群组（包含 Agent 与真人成员，点击在抽屉内查看详情与添加成员） */}
                      {!draftSession && (() => {
                        const humanMembers = workflowMembers.filter((m) => m.kind !== 'agent');
                        const agentMembers = workflowMembers.filter((m) => m.kind === 'agent');
                        return (
                          <button
                            type="button"
                            data-testid="workflow-members-trigger"
                            data-stack-hovered={membersTriggerHovered ? 'true' : 'false'}
                            aria-label={`打开群组设置（共 ${workflowMembers.length} 人，含 ${humanMembers.length} 位协作成员、${agentMembers.length} 个 Agent）`}
                            title="打开群组设置与成员管理"
                            onMouseEnter={() => setMembersTriggerHovered(true)}
                            onMouseLeave={() => setMembersTriggerHovered(false)}
                            onClick={() => {
                              updateCurrentRightPane((prev) => ({
                                ...prev,
                                groupSettingsTabOpen: true,
                                activeRightTab: 'group-settings',
                                rightPaneMode:
                                  prev.rightPaneMode === 'collapsed' ? 'split' : prev.rightPaneMode,
                              }));
                            }}
                            className="group/members inline-flex items-center px-1.5 py-0.5 rounded-full transition-all duration-200 hover:bg-t-surface hover:shadow-[0_1px_3px_rgba(15,23,42,0.06)] hover:ring-1 hover:ring-t-border cursor-pointer shrink-0"
                          >
                            <div className="flex items-center -space-x-1.5">
                              {workflowMembers.slice(0, 4).map((member, idx) =>
                                member.kind === 'agent' ? (
                                  <span
                                    key={member.id}
                                    data-group-agent-id={member.agentId || member.id}
                                    data-member-avatar-slot="true"
                                    style={{ '--avatar-delay': `${idx * 45}ms` } as CSSProperties}
                                    className="avatar-stack-slot relative z-10 w-7 h-7 inline-flex items-center justify-center shrink-0 hover:z-30"
                                  >
                                    <AgentBotAvatar
                                      agentId={member.agentId || member.id}
                                      agentName={member.name}
                                      size={28}
                                      hovered={false}
                                      activeOnHover={false}
                                    />
                                  </span>
                                ) : (
                                  <span
                                    key={member.id}
                                    data-member-avatar-slot="true"
                                    style={{ '--avatar-delay': `${idx * 45}ms` } as CSSProperties}
                                    className="avatar-stack-slot relative z-10 inline-flex rounded-full hover:z-30"
                                  >
                                    <AvatarWithFallback
                                      src={member.avatarUrl}
                                      name={member.name}
                                      shape="circle"
                                      sizeClass="w-7 h-7"
                                      textSizeClass="text-[11px]"
                                      className={`ring-2 transition-colors duration-200 ${
                                        membersTriggerHovered
                                          ? 'ring-t-surface shadow-2xs'
                                          : 'ring-t-shell'
                                      }`}
                                    />
                                  </span>
                                )
                              )}
                              {workflowMembers.length > 4 && (
                                <span
                                  data-member-avatar-slot="true"
                                  style={
                                    {
                                      '--avatar-delay': `${Math.min(4, workflowMembers.length) * 45}ms`,
                                    } as CSSProperties
                                  }
                                  className={`avatar-stack-slot relative z-10 w-7 h-7 rounded-full text-[11px] font-mono font-semibold flex items-center justify-center ring-2 shrink-0 hover:z-30 transition-colors duration-200 ${
                                    membersTriggerHovered
                                      ? 'bg-t-accent-soft text-t-accent ring-t-surface'
                                      : 'bg-t-elevated text-t-text-2 ring-t-shell'
                                  }`}
                                >
                                  +{workflowMembers.length - 4}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })()}

                      {/* 紧凑角色下拉切换（保留 data-role-tab 于 DOM 便于直达点击与测试） */}
                      {!draftSession && (() => {
                        const currentRoleMeta = getWorkbenchRoleMeta(role);
                        const CurrentRoleIcon = WORKBENCH_ROLE_ICONS[role];
                        return (
                          <div ref={roleMenuRef} className="relative">
                            <button
                              type="button"
                              aria-haspopup="true"
                              aria-expanded={roleMenuOpen}
                              title={`当前视角：${currentRoleMeta.label} · ${overview.currentUser.name}`}
                              onClick={() => setRoleMenuOpen((v) => !v)}
                              className={`h-7 inline-flex items-center gap-1.5 px-2.5 text-xs rounded-lg border transition-all duration-150 active:scale-[0.96] cursor-pointer whitespace-nowrap ${
                                roleMenuOpen
                                  ? 'bg-t-elevated/80 border-t-border-strong text-t-text shadow-2xs'
                                  : 'bg-t-surface hover:bg-t-subtle border-t-border text-t-text shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                              }`}
                            >
                              <CurrentRoleIcon className="w-3.5 h-3.5 text-t-text-2 shrink-0" />
                              <span className="font-medium">{currentRoleMeta.label}</span>
                              <ChevronDown
                                className={`w-3 h-3 text-t-muted transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] shrink-0 ${
                                  roleMenuOpen ? 'rotate-180 text-t-accent' : ''
                                }`}
                              />
                            </button>

                            <div
                              role="tablist"
                              aria-label="工作台使用视角"
                              data-popover-state={roleMenuOpen ? 'open' : 'closed'}
                              className={`origin-top-right absolute right-0 top-full mt-1.5 z-50 w-56 bg-t-surface/96 backdrop-blur-xl rounded-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] p-1.5 space-y-0.5 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                                roleMenuOpen
                                  ? 'opacity-100 scale-100 translate-y-0 blur-0 pointer-events-auto'
                                  : 'opacity-0 scale-90 -translate-y-1 blur-[1.5px] pointer-events-none'
                              }`}
                            >
                              <div className="flex items-center justify-between px-2 pt-0.5 pb-1.5 mb-0.5 border-b border-t-border/70">
                                <span className="text-[11px] font-medium text-t-muted">工作台视角</span>
                                <span className="text-[10.5px] text-t-text-3">{overview.currentUser.name}</span>
                              </div>
                              {WORKBENCH_ROLE_OPTIONS.map(({ id, label, desc, personaName }) => {
                                const active = role === id;
                                const Icon = WORKBENCH_ROLE_ICONS[id];
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    role="tab"
                                    data-role-tab={id}
                                    aria-selected={active}
                                    onClick={() => {
                                      void handleSwitchRole(id);
                                      setGuidedAnchor(null);
                                      setRoleMenuOpen(false);
                                    }}
                                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left rounded-lg transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                                      active
                                        ? 'bg-t-elevated/90 text-t-text'
                                        : 'text-t-text-2 hover:bg-t-subtle hover:text-t-text'
                                    }`}
                                  >
                                    <Icon
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        active ? 'text-t-text' : 'text-t-muted'
                                      }`}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 leading-tight">
                                        <span className={`text-xs ${active ? 'font-semibold text-t-text' : 'font-medium'}`}>
                                          {label}
                                        </span>
                                        <span className="text-[11px] text-t-muted font-normal">
                                          · {personaName}
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-t-muted leading-tight mt-0.5">
                                        {desc}
                                      </div>
                                    </div>
                                    {active && <Check className="w-3.5 h-3.5 text-t-accent shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}

                      {/* 当右1收起时，在左3标题栏右侧提供新建网址标签页与图标化展开侧边面板入口 */}
                      {rightPaneMode === 'collapsed' && (
                        <>
                          <button
                            type="button"
                            onClick={handleOpenNewWebTab}
                            title="新建网址标签页"
                            aria-label="新建网址标签页"
                            className="icon-anim-btn icon-anim-plus w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateCurrentRightPane((prev) => ({
                                ...prev,
                                rightPaneMode: 'split',
                              }))
                            }
                            title="展开侧边面板"
                            aria-label="展开侧边面板"
                            className="icon-anim-btn icon-anim-panel-right-open w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer"
                          >
                            <PanelRightOpen className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 左3 内容区 */}
                  <div
                    className={`flex-1 min-h-0 overflow-hidden bg-t-subtle border-t border-t-border ${
                      !leftQueueOpen ? 'lg:rounded-tl-2xl border-l' : ''
                    }`}
                  >
                    <Suspense fallback={null}>
                    {draftSession ? (
                      <DraftGuideWorkspace
                        draft={draftSession}
                        sending={sendingDraftChat}
                        launching={launchingDraft}
                        draftError={draftError}
                        onUpdateDraft={(updater) =>
                          setDraftSession((prev) => (prev ? updater(prev) : prev))
                        }
                        onSendDraftMessage={handleSendDraftMessage}
                        onLaunchWorkflow={() => handleLaunchDraftWorkflow()}
                        onCancelDraft={() => {
                          draftAbortRef.current?.abort('cancel');
                          draftAbortRef.current = null;
                          draftActiveMetaRef.current = null;
                          setSendingDraftChat(false);
                          setDraftSession(null);
                          setDraftError(null);
                          setDraftRightPane(DEFAULT_RIGHT_PANE_STATE);
                        }}
                        onFocusStep={(stepId) => {
                          updateCurrentRightPane((prev) => ({
                            ...prev,
                            highlightedStepId: stepId,
                            rightExternalStepId: null,
                            activeRightTab: 'metro',
                            rightPaneMode:
                              prev.rightPaneMode === 'collapsed' ? 'split' : prev.rightPaneMode,
                          }));
                        }}
                        onOpenExternalStep={handleOpenExternalStep}
                        onStopThinking={handleStopDraftChat}
                      />
                    ) : (
                      <SuperAgentWorkspace
                        workflow={selectedWorkflow}
                        messages={selectedDetail.messages}
                        role={role}
                        participants={selectedDetail.participants}
                        sending={sendingChat}
                        simulatingStep={simulatingStep}
                        chatError={chatError}
                        onSendMessage={handleSendChat}
                        onCompleteStep={handleCompleteStepH5}
                        onEngineTransition={handleEngineTransition}
                        onSimulateStep={handleSimulateStep}
                        onOpenH5={(id) => handleSelectInstance(id, 'h5')}
                        onQuickSupervise={(id) => handleSelectInstance(id, 'supervision')}
                        onFocusStep={(stepId) => {
                          updateCurrentRightPane((prev) => ({
                            ...prev,
                            highlightedStepId: stepId,
                            rightExternalStepId: null,
                            activeRightTab: 'metro',
                            rightPaneMode:
                              prev.rightPaneMode === 'collapsed' ? 'split' : prev.rightPaneMode,
                          }));
                        }}
                        onOpenExternalStep={handleOpenExternalStep}
                        onJumpToRoleSample={handleJumpToRoleSample}
                        guidedAnchor={guidedAnchor}
                        onClearGuidedAnchor={() => setGuidedAnchor(null)}
                        onStopThinking={handleStopChat}
                        onExecuteLitigationAction={handleExecuteLitigationAction}
                      />
                    )}
                    </Suspense>
                  </div>
                </section>
              )}

              {/* 左3 与 右1 之间的连续 1px 连接分隔线（贯穿标题栏与内容区，支持拖拽调宽） */}
              {rightPaneMode === 'split' && (
                <div
                  role="separator"
                  tabIndex={0}
                  aria-orientation="vertical"
                  aria-label="拖拽调整对话区与右侧面板宽度占比"
                  aria-valuemin={30}
                  aria-valuemax={75}
                  aria-valuenow={Math.round(chatWidthPct)}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setIsResizingSplit(true);
                  }}
                  onDoubleClick={() => setChatWidthPct(60)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setChatWidthPct((p) => Math.max(30, Math.round((p - 2) * 10) / 10));
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setChatWidthPct((p) => Math.min(75, Math.round((p + 2) * 10) / 10));
                    } else if (e.key === '0') {
                      e.preventDefault();
                      setChatWidthPct(60);
                    }
                  }}
                  title="拖拽调整左右宽度（双击恢复默认）"
                  className="hidden lg:flex relative z-30 w-2 -mx-1 shrink-0 items-center justify-center cursor-col-resize group focus:outline-none"
                >
                  <div
                    className={`w-[1px] h-full transition-colors ${
                      isResizingSplit
                        ? 'bg-t-accent'
                        : 'bg-t-border group-hover:bg-t-accent'
                    }`}
                  />
                  <div
                    className={`absolute w-1 h-8 rounded-full transition-colors ${
                      isResizingSplit
                        ? 'bg-t-accent'
                        : 'bg-t-border-strong opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                    }`}
                  />
                </div>
              )}

              {/* 右1：竖向流程地铁推进图 / 外部系统 / 自定义网址面板 */}
              {rightPaneMode !== 'collapsed' && (
                <section
                  aria-label={
                    activeRightTab === 'group-settings' && groupSettingsTabOpen && !draftSession
                      ? '群组设置'
                      : activeRightTab !== 'metro'
                      ? '右侧网页浏览面板'
                      : activeExternalStep
                      ? '外部系统操作页面'
                      : '竖向流程地铁推进图'
                  }
                  className={`w-full lg:flex-1 min-h-[560px] lg:h-full min-w-0 bg-t-shell border-t lg:border-t-0 border-t-border flex flex-col overflow-hidden ${
                    isResizingSplit ? 'pointer-events-none' : ''
                  }`}
                >
                  {/* 右1 标题栏 */}
                  <div
                    className={`h-11 bg-t-shell flex items-center justify-between gap-2 shrink-0 ${
                      rightPaneMode === 'maximized' && !leftQueueOpen ? 'pl-0 pr-3' : 'px-3'
                    }`}
                  >
                    <div className="relative flex-1 min-w-0 flex items-center">
                      <div
                        ref={rightTabStripRef}
                        data-testid="right-tab-strip"
                        onScroll={syncRightTabFade}
                        onWheel={(e) => {
                          const el = rightTabStripRef.current;
                          if (!el) return;
                          if (
                            el.scrollWidth > el.clientWidth &&
                            Math.abs(e.deltaY) > Math.abs(e.deltaX)
                          ) {
                            el.scrollLeft += e.deltaY;
                          }
                        }}
                        className="flex items-center gap-0.5 min-w-0 w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-0.5"
                      >
                        {rightPaneMode === 'maximized' && !leftQueueOpen && (
                          <button
                            type="button"
                            onClick={() => setLeftQueueOpen(true)}
                            aria-label="展开流程实例栏"
                            title="展开流程实例栏"
                            className="icon-anim-btn icon-anim-panel-left-open w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer shrink-0 mr-1"
                          >
                            <PanelLeftOpen className="w-4 h-4" />
                          </button>
                        )}

                        {(() => {
                          const metroActive = activeRightTab === 'metro' && !activeExternalStep;
                          const extActive = Boolean(activeExternalStep && activeRightTab === 'metro');
                          const groupActive = Boolean(
                            groupSettingsTabOpen && !draftSession && activeRightTab === 'group-settings'
                          );
                          let prevTabActive = metroActive;

                          return (
                            <>
                              <button
                                type="button"
                                data-right-tab-active={metroActive ? 'true' : 'false'}
                                onClick={() => {
                                  updateCurrentRightPane((prev) => ({
                                    ...prev,
                                    activeRightTab: 'metro',
                                    rightExternalStepId: null,
                                  }));
                                }}
                                className={`h-7 px-2.5 text-xs rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  metroActive
                                    ? 'bg-t-surface text-t-text font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:bg-t-elevated dark:ring-1 dark:ring-white/10'
                                    : 'text-t-text-3 font-normal hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                }`}
                              >
                                流程地铁图
                              </button>

                              {activeExternalStep && (() => {
                                const showDivider = !prevTabActive && !extActive;
                                prevTabActive = extActive;
                                const extTitle =
                                  activeExternalStep.externalAction?.systemName ||
                                  activeExternalStep.title;
                                return (
                                  <div className="contents">
                                    {showDivider && (
                                      <span
                                        aria-hidden="true"
                                        className="w-px h-3.5 bg-t-border-strong/55 shrink-0 mx-0.5"
                                      />
                                    )}
                                    <div
                                      data-testid="right-external-tab"
                                      data-right-tab-active={extActive ? 'true' : 'false'}
                                      data-tab-max-width={rightTabMaxWidth}
                                      style={{ maxWidth: `${rightTabMaxWidth}px` }}
                                      className={`relative group/tab inline-flex items-center min-w-[74px] flex-[0_1_auto] h-7 rounded-lg text-xs transition-colors whitespace-nowrap select-none ${
                                        extActive
                                          ? 'bg-t-surface text-t-text font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:bg-t-elevated dark:ring-1 dark:ring-white/10'
                                          : 'text-t-text-3 font-normal hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateCurrentRightPane((prev) => ({
                                            ...prev,
                                            activeRightTab: 'metro',
                                          }))
                                        }
                                        title={extTitle}
                                        className={`w-full min-w-0 h-full inline-flex items-center pl-2.5 cursor-pointer text-left ${
                                          extActive
                                            ? 'pr-6'
                                            : 'pr-2.5 group-hover/tab:pr-6 group-focus-within/tab:pr-6'
                                        }`}
                                      >
                                        <span className="truncate">{extTitle}</span>
                                      </button>
                                      <button
                                        type="button"
                                        aria-label="关闭外部系统页"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          updateCurrentRightPane((prev) => ({
                                            ...prev,
                                            rightExternalStepId: null,
                                          }));
                                        }}
                                        className={`icon-anim-btn icon-anim-close absolute right-1 top-1/2 -translate-y-1/2 w-4 h-4 rounded-md inline-flex items-center justify-center text-t-muted hover:text-t-danger hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-opacity duration-150 cursor-pointer ${
                                          extActive
                                            ? 'opacity-100 pointer-events-auto'
                                            : 'opacity-0 pointer-events-none group-hover/tab:opacity-100 group-hover/tab:pointer-events-auto group-focus-within/tab:opacity-100 group-focus-within/tab:pointer-events-auto'
                                        }`}
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}

                              {groupSettingsTabOpen && !draftSession && (() => {
                                const showDivider = !prevTabActive && !groupActive;
                                prevTabActive = groupActive;
                                return (
                                  <div className="contents">
                                    {showDivider && (
                                      <span
                                        aria-hidden="true"
                                        className="w-px h-3.5 bg-t-border-strong/55 shrink-0 mx-0.5"
                                      />
                                    )}
                                    <div
                                      data-testid="right-tab-group-settings"
                                      data-right-tab-active={groupActive ? 'true' : 'false'}
                                      data-tab-max-width={rightTabMaxWidth}
                                      style={{ maxWidth: `${rightTabMaxWidth}px` }}
                                      className={`relative group/tab inline-flex items-center min-w-[74px] flex-[0_1_auto] h-7 rounded-lg text-xs transition-colors whitespace-nowrap select-none ${
                                        groupActive
                                          ? 'bg-t-surface text-t-text font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:bg-t-elevated dark:ring-1 dark:ring-white/10'
                                          : 'text-t-text-3 font-normal hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateCurrentRightPane((prev) => ({
                                            ...prev,
                                            activeRightTab: 'group-settings',
                                          }))
                                        }
                                        title="群组设置"
                                        className={`icon-anim-btn icon-anim-settings w-full min-w-0 h-full inline-flex items-center gap-1.5 pl-2.5 cursor-pointer text-left ${
                                          groupActive
                                            ? 'pr-6'
                                            : 'pr-2.5 group-hover/tab:pr-6 group-focus-within/tab:pr-6'
                                        }`}
                                      >
                                        <Settings className="w-3.5 h-3.5 text-current shrink-0" />
                                        <span className="truncate">群组设置</span>
                                      </button>
                                      <button
                                        type="button"
                                        aria-label="关闭群组设置"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          updateCurrentRightPane((prev) => ({
                                            ...prev,
                                            groupSettingsTabOpen: false,
                                            activeRightTab:
                                              prev.activeRightTab === 'group-settings'
                                                ? 'metro'
                                                : prev.activeRightTab,
                                          }));
                                        }}
                                        className={`icon-anim-btn icon-anim-close absolute right-1 top-1/2 -translate-y-1/2 w-4 h-4 rounded-md inline-flex items-center justify-center text-t-muted hover:text-t-danger hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-opacity duration-150 cursor-pointer ${
                                          groupActive
                                            ? 'opacity-100 pointer-events-auto'
                                            : 'opacity-0 pointer-events-none group-hover/tab:opacity-100 group-hover/tab:pointer-events-auto group-focus-within/tab:opacity-100 group-focus-within/tab:pointer-events-auto'
                                        }`}
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}

                              {rightWebTabs.map((tab) => {
                                const isActive = activeRightTab === tab.id;
                                const isBlank = !tab.url;
                                const showDivider = !prevTabActive && !isActive;
                                prevTabActive = isActive;
                                return (
                                  <div key={tab.id} className="contents">
                                    {showDivider && (
                                      <span
                                        aria-hidden="true"
                                        className="w-px h-3.5 bg-t-border-strong/55 shrink-0 mx-0.5"
                                      />
                                    )}
                                    <div
                                      data-testid="right-web-tab"
                                      data-right-tab-active={isActive ? 'true' : 'false'}
                                      data-tab-max-width={rightTabMaxWidth}
                                      style={{ maxWidth: `${rightTabMaxWidth}px` }}
                                      className={`relative group/tab inline-flex items-center min-w-[74px] flex-[0_1_auto] h-7 rounded-lg text-xs transition-colors whitespace-nowrap select-none ${
                                        isActive
                                          ? 'bg-t-surface text-t-text font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:bg-t-elevated dark:ring-1 dark:ring-white/10'
                                          : 'text-t-text-3 font-normal hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateCurrentRightPane((prev) => ({
                                            ...prev,
                                            activeRightTab: tab.id,
                                          }))
                                        }
                                        className={`icon-anim-btn ${
                                          isBlank ? 'icon-anim-plus' : 'icon-anim-globe'
                                        } w-full min-w-0 h-full inline-flex items-center gap-1.5 pl-2.5 cursor-pointer text-left ${
                                          isActive
                                            ? 'pr-6'
                                            : 'pr-2.5 group-hover/tab:pr-6 group-focus-within/tab:pr-6'
                                        }`}
                                        title={tab.url || '新标签页'}
                                      >
                                        {isBlank ? (
                                          <Plus className="w-3 h-3 text-current shrink-0" />
                                        ) : (
                                          <Globe className="w-3 h-3 text-current shrink-0" />
                                        )}
                                        <span className="truncate">{tab.title}</span>
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`关闭网址 ${tab.title}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setRightWebTabs((prev) =>
                                            prev.filter((t) => t.id !== tab.id)
                                          );
                                          updateCurrentRightPane((prev) =>
                                            prev.activeRightTab === tab.id
                                              ? { ...prev, activeRightTab: 'metro' }
                                              : prev
                                          );
                                        }}
                                        className={`icon-anim-btn icon-anim-close absolute right-1 top-1/2 -translate-y-1/2 w-4 h-4 rounded-md inline-flex items-center justify-center text-t-muted hover:text-t-danger hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-opacity duration-150 cursor-pointer ${
                                          isActive
                                            ? 'opacity-100 pointer-events-auto'
                                            : 'opacity-0 pointer-events-none group-hover/tab:opacity-100 group-hover/tab:pointer-events-auto group-focus-within/tab:opacity-100 group-focus-within/tab:pointer-events-auto'
                                        }`}
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </>
                          );
                        })()}
                      </div>

                      {rightTabFade.left && (
                        <div
                          aria-hidden="true"
                          data-testid="right-tab-fade-left"
                          className="pointer-events-none absolute inset-y-0 left-0 w-8 z-10 bg-gradient-to-r from-t-shell via-t-shell/75 to-transparent backdrop-blur-[2px] [mask-image:linear-gradient(to_right,black_35%,transparent)]"
                        />
                      )}
                      {rightTabFade.right && (
                        <div
                          aria-hidden="true"
                          data-testid="right-tab-fade-right"
                          className="pointer-events-none absolute inset-y-0 right-0 w-9 z-10 bg-gradient-to-l from-t-shell via-t-shell/75 to-transparent backdrop-blur-[2px] [mask-image:linear-gradient(to_left,black_35%,transparent)]"
                        />
                      )}
                    </div>

                    {/* 右上角动作组（+ / ... / ⤢ / [◫]） */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleOpenNewWebTab}
                        aria-label="添加网址"
                        title="新建网址标签页"
                        className="icon-anim-btn icon-anim-plus w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentRightPane((prev) => ({
                            ...prev,
                            activeRightTab:
                              prev.activeRightTab === 'web-overview' ? 'metro' : 'web-overview',
                          }))
                        }
                        aria-label="管理已添加网址"
                        title="已打开标签页总览"
                        className={`icon-anim-btn icon-anim-more w-7 h-7 rounded-lg flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                          activeRightTab === 'web-overview'
                            ? 'bg-t-surface text-t-text shadow-2xs dark:ring-1 dark:ring-white/10'
                            : 'text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentRightPane((prev) => ({
                            ...prev,
                            rightPaneMode:
                              prev.rightPaneMode === 'maximized' ? 'split' : 'maximized',
                          }))
                        }
                        aria-label={
                          rightPaneMode === 'maximized' ? '还原双栏布局' : '最大化侧边面板'
                        }
                        title={
                          rightPaneMode === 'maximized' ? '还原双栏布局' : '最大化侧边面板'
                        }
                        className={`icon-anim-btn ${
                          rightPaneMode === 'maximized' ? 'icon-anim-minimize' : 'icon-anim-maximize'
                        } w-7 h-7 rounded-lg flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                          rightPaneMode === 'maximized'
                            ? 'bg-t-surface text-t-text shadow-2xs dark:ring-1 dark:ring-white/10'
                            : 'text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        {rightPaneMode === 'maximized' ? (
                          <Minimize2 className="w-3.5 h-3.5" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentRightPane((prev) => ({
                            ...prev,
                            rightPaneMode: 'collapsed',
                          }))
                        }
                        aria-label="收起侧边面板"
                        title="收起侧边面板"
                        className="icon-anim-btn icon-anim-panel-right-close w-7 h-7 rounded-lg flex items-center justify-center text-t-text-3 hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer"
                      >
                        <PanelRightClose className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 右1 内容体 */}
                  <div
                    className={`flex-1 min-h-0 overflow-hidden bg-t-subtle border-t border-t-border ${
                      rightPaneMode === 'maximized' && !leftQueueOpen
                        ? 'lg:rounded-tl-2xl border-l'
                        : ''
                    }`}
                  >
                    {activeRightTab === 'group-settings' && groupSettingsTabOpen && !draftSession ? (
                      <GroupSettingsPanel
                        key={selectedWorkflow.id}
                        workflow={selectedWorkflow}
                        members={workflowMembers}
                        availableMembers={availableMembers}
                        currentUserName={overview.currentUser.name}
                        onUpdateSettings={handleUpdateGroupSettings}
                        onAddMember={handleAddWorkflowMember}
                        onRemoveMember={handleRemoveWorkflowMember}
                        onFocusStep={(stepId) => {
                          updateCurrentRightPane((prev) => ({
                            ...prev,
                            highlightedStepId: stepId,
                            rightExternalStepId: null,
                            activeRightTab: 'metro',
                          }));
                        }}
                      />
                    ) : activeRightTab !== 'metro' && activeRightTab !== 'group-settings' ? (
                      <RightWebPanel
                        tabs={rightWebTabs}
                        activeTabId={activeRightTab}
                        onSelectTab={(tabId) =>
                          updateCurrentRightPane((prev) => ({ ...prev, activeRightTab: tabId }))
                        }
                        onUpdateTabUrl={(tabId, nextUrl, nextTitle) =>
                          setRightWebTabs((prev) =>
                            prev.map((t) =>
                              t.id === tabId
                                ? { ...t, url: nextUrl, title: nextTitle || t.title }
                                : t
                            )
                          )
                        }
                        onRemoveTab={(tabId) => {
                          setRightWebTabs((prev) => prev.filter((t) => t.id !== tabId));
                          updateCurrentRightPane((prev) =>
                            prev.activeRightTab === tabId
                              ? { ...prev, activeRightTab: 'metro' }
                              : prev
                          );
                        }}
                        onCreateNewTab={handleOpenNewWebTab}
                        onBackToMetro={() =>
                          updateCurrentRightPane((prev) => ({ ...prev, activeRightTab: 'metro' }))
                        }
                        onQuickAction={(targetView) => switchView(targetView)}
                      />
                    ) : activeExternalStep && activeExternalStep.externalAction ? (
                      <ExternalSystemPanel
                        step={activeExternalStep}
                        externalAction={activeExternalStep.externalAction}
                      />
                    ) : (
                      <VerticalMetroTimeline
                        workflow={draftSession ? draftSession.templateWorkflow : selectedWorkflow}
                        role={draftSession ? 'manager' : role}
                        highlightedStepId={highlightedStepId}
                        onHighlightStep={setHighlightedStepId}
                        onGuideToChat={
                          draftSession
                            ? (step) => {
                                setHighlightedStepId(step.id);
                                void handleSendDraftMessage(
                                  `请介绍发起后第 ${step.index} 站「${step.title}」的办理要求与所需材料`
                                );
                              }
                            : handleGuideToChat
                        }
                        onOpenExternalStep={handleOpenExternalStep}
                        onPreReview={draftSession ? undefined : handlePreReview}
                      />
                    )}
                  </div>
                </section>
              )}
            </main>
          </div>
        ) : (
          /* 非工作台视图（状态看板 / 群督办 / 法务驾驶舱 / 微信群） */
          <>
            <header className="h-11 bg-t-shell flex items-center justify-between gap-2 shrink-0 pr-3 pl-2 lg:pl-0">
              <div className="flex items-stretch h-full min-w-0 flex-1">
                <div className="pl-2 pr-2 lg:pl-0 lg:pr-3 flex items-center shrink-0">
                  <span className="font-display font-bold text-[13px] tracking-tight text-t-text whitespace-nowrap">
                    擎天智流
                  </span>
                </div>
                <div className="flex items-end min-w-0 pt-1.5">
                  <div className="relative z-20 -mb-[1px] h-[38px] px-3.5 rounded-t-xl border-t border-x border-t-border bg-t-surface flex items-center gap-2 text-xs min-w-0">
                    <span className="w-2 h-2 rounded-full bg-t-accent shrink-0" />
                    <span className="font-semibold text-t-text truncate">{viewBreadcrumb}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeView === 'h5' ? (
                  <button
                    type="button"
                    onClick={() => switchView('workspace')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-normal text-t-text bg-t-surface hover:bg-t-subtle border border-black/[0.06] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(15,23,42,0.06)] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>返回工作台</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchView('h5')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#07C160] hover:bg-[#06AD56] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>微信群卡片</span>
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 min-h-0 flex flex-col lg:overflow-hidden bg-t-surface lg:rounded-tl-2xl border-t border-l border-t-border overflow-hidden">
              {activeView === 'kanban' ? (
            <main key="kanban" className="animate-panel-enter flex-1 flex flex-col min-h-0 bg-t-surface">
              <OverlayScrollArea className="flex-1">
                <Suspense fallback={null}>
                  <KanbanView
                    overview={overview}
                    queryResult={queryResult}
                    queryParams={queryParams}
                    loadingQuery={loadingQuery}
                    selectedWorkflowId={selectedWorkflow.id}
                    onUpdateQuery={handleUpdateQuery}
                    onSelectWorkflow={(id) => handleSelectInstance(id, 'workspace')}
                    onOpenH5={(id) => handleSelectInstance(id, 'h5')}
                    onQuickSupervise={(id) => handleSelectInstance(id, 'supervision')}
                    onBatchAction={handleBatchAction}
                  />
                </Suspense>
              </OverlayScrollArea>
            </main>
          ) : activeView === 'supervision' ? (
            <main key="supervision" className="animate-panel-enter flex-1 flex flex-col min-h-0 overflow-hidden bg-t-surface">
              <Suspense fallback={null}>
                <SupervisionCenterView
                  priorityWorkflows={priorityWorkflows}
                  groupMessages={overview.groupMessages}
                  initialWorkflowId={selectedWorkflow.id}
                  onDispatchCard={handleDispatchCard}
                  onOpenH5={(id) => handleSelectInstance(id, 'h5')}
                />
              </Suspense>
            </main>
          ) : activeView === 'legal' ? (
            <main key="legal" className="animate-panel-enter flex-1 overflow-hidden bg-t-surface">
              <Suspense fallback={null}>
                <LegalCockpitView
                  role={role}
                  onOpenCase={(id) => void handleSelectInstance(id, 'workspace')}
                  onSwitchRole={(next) => void handleSwitchRole(next, true)}
                />
              </Suspense>
            </main>
          ) : (
            <main key="h5" className="animate-panel-enter flex-1 flex flex-col min-h-0 overflow-hidden bg-t-surface">
              <Suspense fallback={null}>
                <H5TaskGuide
                  workflow={selectedWorkflow}
                  role={role}
                  workflows={priorityWorkflows}
                  groupMessages={overview.groupMessages}
                  participants={selectedDetail?.participants}
                  onSelectWorkflow={(id) => void handleSelectInstance(id, 'h5')}
                  onSwitchRole={(next) => void handleSwitchRole(next, true)}
                  onSendReminder={(workflowId, customNote) =>
                    handleDispatchCard({
                      workflowId,
                      channel: 'wechat',
                      cardType: 'supervision',
                      customNote,
                    })
                  }
                  onRefreshWorkflow={async (workflowId) => {
                    const fresh = await fetchDetail(workflowId);
                    if (fresh) setSelectedDetail(fresh);
                  }}
                  onCompleteStep={handleCompleteStepH5}
                  onApproveNext={handleApproveNext}
                  onRejectStep={(workflowId, stepId, reason) =>
                    handleEngineTransition(workflowId, {
                      action: 'reject',
                      stepId,
                      reason,
                    })
                  }
                  onBackToKanban={() => switchView('workspace')}
                />
              </Suspense>
            </main>
          )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
