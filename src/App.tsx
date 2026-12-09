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
  Bot,
  Eye,
  Kanban,
  Loader2,
  MessageCircle,
  MessageSquare,
  Plus,
  RotateCcw,
  Scale,
  Search,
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
import { AvatarWithFallback } from './components/AvatarWithFallback';
import { BrandLockup } from './components/BrandLockup';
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
const SupervisionCenterView = lazy(() =>
  import('./components/SupervisionCenterView').then((m) => ({ default: m.SupervisionCenterView }))
);
const H5TaskGuide = lazy(() =>
  import('./components/H5TaskGuide').then((m) => ({ default: m.H5TaskGuide }))
);
const LegalCockpitView = lazy(() => import('./components/LegalCockpitView'));

import { useVirtualWindow } from './hooks/useVirtualWindow';
import { apiFetchJson } from './utils/apiClient';

type ActiveView = 'workspace' | 'kanban' | 'supervision' | 'legal' | 'h5';

const EMPTY_QUERY_RESULT: WorkflowQueryResponse = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 20,
  totalPages: 1,
};

export default function App() {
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
  const [highlightedStepId, setHighlightedStepId] = useState<string | null>(null);
  const [rightExternalStepId, setRightExternalStepId] = useState<string | null>(null);
  const [chatWidthPct, setChatWidthPct] = useState<number>(() => {
    if (typeof window === 'undefined') return 58;
    try {
      const saved = Number(window.localStorage.getItem('flowpulse_split_chat_pct'));
      if (Number.isFinite(saved) && saved >= 30 && saved <= 75) return saved;
    } catch {
      // Ignore storage restrictions
    }
    return 58;
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLElement>(null);
  const [guidedAnchor, setGuidedAnchor] = useState<{
    stepId: string;
    stepTitle: string;
    nonce: number;
  } | null>(null);

  // Left-1 Sidebar lightweight search/filter
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [sidebarOnlyBlocked, setSidebarOnlyBlocked] = useState(false);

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

  // Single lightweight query ONLY when user actively searches or toggles "只看阻塞" in Left-1
  useEffect(() => {
    const qTrim = sidebarQuery.trim();
    if (!qTrim && !sidebarOnlyBlocked) {
      setSidebarSearchItems(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const sp = new URLSearchParams({
          stage: sidebarOnlyBlocked ? 'blocked' : 'all',
          sortBy: 'urgency',
          q: qTrim,
          page: '1',
          pageSize: '12',
        });
        const data = await apiFetchJson<WorkflowQueryResponse>(
          `/api/workflows/query?${sp.toString()}`,
          undefined,
          '检索会话失败'
        );
        setSidebarSearchItems(data.items);
      } catch {
        // Ignore transient search error
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [sidebarQuery, sidebarOnlyBlocked]);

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
    setDraftSession(null);
    setDraftError(null);
    setSelectedWorkflowId(id);
    setHighlightedStepId(null);
    setRightExternalStepId(null);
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

  const handleInspectAgentQueue = (agentId: string) => {
    setQueryParams((prev) => ({
      ...prev,
      agentId,
      stage: 'all',
      page: 1,
    }));
    switchView('kanban');
  };

  const handleStartDraftSession = async (agent: AgentBriefStat) => {
    if (creatingAgentId) return;
    if (draftSession?.agentId === agent.agentId) {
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

      const welcomeMsg: AgentMessage = {
        id: `draft-welcome-${Date.now()}`,
        role: 'agent',
        ownerRole: 'executor',
        timestamp: nowStr,
        content: `你好，我是${agent.name}（${agent.processType}）。已为你开启临时发起对话，本会话暂不写入正式队列。\n\n你可以直接用自然语言描述要发起的业务诉求，或上传合同、账单等附件，我将自动梳理并预填 ${fieldSummary}；核对右侧 0/${templateBlueprint.steps.length} 全链路路线与下方引导卡无误后，点击「确认发起」即可生成正式实例并启动推进。`,
      };

      setDraftSession({
        draftId: `draft-${agent.agentId}-${Date.now()}`,
        agentId: agent.agentId,
        agentName: agent.name,
        templateWorkflowId: agent.templateWorkflowId,
        title: `新建${templateBlueprint.category}流程`,
        priority: '高优',
        formData: initialFormData,
        attachments: [],
        messages: [welcomeMsg],
        templateWorkflow: templateBlueprint,
      });
      setHighlightedStepId(templateBlueprint.steps[0]?.id ?? null);
      setRightExternalStepId(null);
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
            attachments: target.attachments,
            draftMessages: target.messages,
          }),
        },
        '确认发起正式流程失败'
      );
      setDraftSession(null);
      setDraftError(null);
      setSelectedWorkflowId(data.createdId);
      setHighlightedStepId(null);
      setRightExternalStepId(null);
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
    const userMessage: AgentMessage = {
      id: `u-draft-${Date.now()}`,
      role: 'user',
      ownerRole: 'executor',
      timestamp: nowStr,
      content:
        cleanText ||
        (attachments && attachments.length > 0
          ? `已上传 ${attachments.length} 份参考材料`
          : ''),
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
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

    setDraftSession(optimisticDraft);
    setSendingDraftChat(true);
    setDraftError(null);

    try {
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
          messages: [...base.messages, data.replyMessage],
        };
        nextDraftSnapshot = next;
        return next;
      });

      if (data.readyToLaunch) {
        await handleLaunchDraftWorkflow(nextDraftSnapshot);
      }
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '临时引导对话响应异常');
    } finally {
      setSendingDraftChat(false);
    }
  };

  const handleSendChat = async (
    workflowId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => {
    setSendingChat(true);
    setChatError(null);

    // 乐观回显：用户点发送后立即在对话里看到自己的消息和附件，不等接口返回。
    // 接口若失败，消息仍留在界面上，配合错误提示便于重试，而不是“点了发送却什么都没发生”。
    const cleanText = text.trim();
    const optimisticAttachments = attachments && attachments.length > 0 ? attachments : undefined;
    // 附件名称交给附件 chip 展示，正文不再重复文件名，避免一句话里同一份材料出现三次。
    const optimisticContent =
      cleanText ||
      (optimisticAttachments
        ? optimisticAttachments.every((a) => a.kind === 'image')
          ? `请结合当前流程分析这 ${optimisticAttachments.length} 张图片。`
          : `请核验这 ${optimisticAttachments.length} 份材料。`
        : '');
    const optimisticMessage: AgentMessage = {
      id: `u-pending-${Date.now()}`,
      role: 'user',
      ownerRole: role,
      content: optimisticContent,
      timestamp: new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      attachments: optimisticAttachments,
    };
    setSelectedDetail((prev) =>
      prev && prev.workflow.id === workflowId
        ? { ...prev, messages: [...prev.messages, optimisticMessage] }
        : prev
    );

    try {
      const data = await apiFetchJson<{
        overview: WorkbenchOverviewPayload;
        detail: WorkflowDetailResponse;
      }>(
        `/api/workflows/${encodeURIComponent(workflowId)}/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            role,
            attachments: attachments && attachments.length > 0 ? attachments : undefined,
          }),
        },
        'SuperAgent 对话请求失败'
      );
      await refreshAfterMutation(data.overview, data.detail);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'SuperAgent 响应异常');
    } finally {
      setSendingChat(false);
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
        setHighlightedStepId(focusStep.id);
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
      setHighlightedStepId(null);
      setRightExternalStepId(null);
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
      add({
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
      });
    }

    for (const agent of overview.agents) {
      for (const item of overview.pinnedByAgent[agent.agentId] || []) {
        add(item);
      }
    }
    for (const item of deferredQueryItems) {
      add(item);
    }
    return list;
  }, [overview, selectedDetail, deferredQueryItems]);

  // Windowed virtualization over priorityWorkflows so large datasets only mount viewport-visible cards
  const priorityVirtual = useVirtualWindow({
    totalCount: priorityWorkflows.length,
    itemSize: 184,
    overscan: 3,
    defaultViewportSize: 720,
    axis: 'horizontal',
  });

  const visiblePriorityWorkflows = useMemo(
    () => priorityWorkflows.slice(priorityVirtual.startIndex, priorityVirtual.endIndex),
    [priorityWorkflows, priorityVirtual.startIndex, priorityVirtual.endIndex]
  );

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
      window.localStorage.setItem('flowpulse_split_chat_pct', String(chatWidthPct));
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

  const handleOpenExternalStep = useCallback((step: WorkflowStep) => {
    if (!step.externalAction) return;
    setHighlightedStepId(step.id);
    setRightExternalStepId(step.id);
  }, []);

  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center gap-5 p-6">
        <BrandLockup size="lg" />
        <div className="flex items-center gap-2 text-[11px] text-[#8C8C8C]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0D99FF]" />
          <span>正在载入工作台...</span>
        </div>
      </div>
    );
  }

  if (loadError || !overview || !selectedDetail) {
    const isAuthIssue = loadError?.includes('Cookie');
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 bg-white border border-[#E6E6E6] rounded-lg space-y-4 text-center">
          <AlertTriangle className="w-7 h-7 text-[#F24822] mx-auto" />
          <div className="text-sm font-semibold text-[#1E1E1E]">工作台加载失败</div>
          <p className="text-xs text-[#6E6E6E] leading-relaxed">{loadError || '未知错误'}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => loadInitialWorkspace(selectedWorkflowId)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0D99FF] hover:bg-[#007BE5] rounded-md cursor-pointer"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium text-[#1E1E1E] bg-[#F5F5F5] hover:bg-[#EBEBEB] border border-[#DCDCDC] rounded-md cursor-pointer"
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
                className="px-4 py-2 text-xs font-medium text-[#007BE5] bg-[#EBF5FF] hover:bg-[#D8EEFF] border border-[#B8E0FF] rounded-md cursor-pointer"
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
      setHighlightedStepId(null);
      setGuidedAnchor(null);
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
    if (role !== suggestedRole) {
      void handleSwitchRole(suggestedRole);
    }
    setGuidedAnchor({
      stepId: step.id,
      stepTitle: `第 ${step.index} 站「${step.title}」`,
      nonce: Date.now(),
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
      data-user-id={overview.currentUser.id}
      data-workflow-id={selectedWorkflow.id}
      className="min-h-screen lg:h-screen bg-white text-[#1E1E1E] flex flex-col lg:flex-row lg:overflow-hidden"
    >
      {/* Left Sidebar: Navigation & Workflow Queue */}
      <aside
        aria-label="主导航与流程实例队列"
        className="w-full lg:w-[264px] shrink-0 bg-[#FAFAFA] border-b lg:border-b-0 lg:border-r border-[#E6E6E6] flex flex-col lg:h-full"
      >
        {/* Brand + User */}
        <div className="px-4 h-12 border-b border-[#E6E6E6] bg-white flex items-center shrink-0">
          <BrandLockup />
        </div>

        {/* Navigation Links */}
        <nav aria-label="视图切换" className="p-2 space-y-0.5 border-b border-[#E6E6E6]">
          <button
            type="button"
            data-nav="workspace"
            aria-current={activeView === 'workspace' ? 'page' : undefined}
            onClick={() => switchView('workspace')}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'workspace'
                ? 'bg-[#EBF5FF] text-[#007BE5]'
                : 'text-[#3C3C3C] hover:bg-[#EFEFEF]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>工作台</span>
          </button>
          <button
            type="button"
            data-nav="kanban"
            aria-current={activeView === 'kanban' ? 'page' : undefined}
            onClick={() => switchView('kanban')}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'kanban'
                ? 'bg-[#EBF5FF] text-[#007BE5]'
                : 'text-[#3C3C3C] hover:bg-[#EFEFEF]'
            }`}
          >
            <Kanban className="w-3.5 h-3.5 shrink-0" />
            <span>状态看板</span>
          </button>
          <button
            type="button"
            data-nav="legal"
            aria-current={activeView === 'legal' ? 'page' : undefined}
            onClick={() => switchView('legal')}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'legal'
                ? 'bg-[#EBF5FF] text-[#007BE5]'
                : 'text-[#3C3C3C] hover:bg-[#EFEFEF]'
            }`}
          >
            <Scale className="w-3.5 h-3.5 shrink-0" />
            <span>法务驾驶舱</span>
          </button>
          <button
            type="button"
            data-nav="h5"
            aria-current={activeView === 'h5' ? 'page' : undefined}
            onClick={() => switchView('h5')}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeView === 'h5'
                ? 'bg-[#EBF5FF] text-[#007BE5]'
                : 'text-[#3C3C3C] hover:bg-[#EFEFEF]'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span>微信群</span>
          </button>
        </nav>

        {/* Agent Instance Queue + Filter */}
        <div className="p-2.5 flex-1 overflow-y-auto space-y-3">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#8C8C8C] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="检索流程实例"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder="检索编号或名称..."
                className="w-full pl-7 pr-2 py-1 text-[11px] bg-white border border-[#DCDCDC] rounded-md focus:outline-none focus:border-[#0D99FF]"
              />
            </div>
            <button
              type="button"
              aria-pressed={sidebarOnlyBlocked}
              onClick={() => setSidebarOnlyBlocked((prev) => !prev)}
              className={`px-2 py-1 text-[10.5px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidebarOnlyBlocked
                  ? 'bg-[#FFF5F3] text-[#F24822] border-[#FFD3CA]'
                  : 'bg-white text-[#6E6E6E] border-[#DCDCDC] hover:bg-[#F5F5F5]'
              }`}
            >
              阻塞
            </button>
          </div>

          {overview.agents.map((agent) => {
            const baseItems = sidebarSearchItems
              ? sidebarSearchItems.filter((i) => i.agentId === agent.agentId).slice(0, 3)
              : overview.pinnedByAgent[agent.agentId] || [];

            return (
              <div key={agent.agentId} data-agent-id={agent.agentId} className="space-y-1">
                <div className="px-1.5 flex items-center justify-between gap-1 group">
                  <button
                    type="button"
                    onClick={() => handleInspectAgentQueue(agent.agentId)}
                    aria-label={`查看 ${agent.name} 看板队列`}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left text-xs font-semibold text-[#1E1E1E] hover:text-[#0D99FF] transition-colors cursor-pointer py-0.5"
                  >
                    <Bot className="w-3.5 h-3.5 text-[#0D99FF] shrink-0" />
                    <span className="truncate">{agent.name}</span>
                    <ArrowRight className="w-3 h-3 text-[#8C8C8C] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </button>
                  <button
                    type="button"
                    aria-label={`发起 ${agent.name} 临时流程对话`}
                    title={`发起 ${agent.name} 临时引导对话`}
                    disabled={creatingAgentId === agent.agentId}
                    onClick={() => handleStartDraftSession(agent)}
                    className={`p-1 rounded transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                      draftSession?.agentId === agent.agentId
                        ? 'text-[#007BE5] bg-[#EBF5FF]'
                        : 'text-[#8C8C8C] hover:text-[#0D99FF] hover:bg-[#EBF5FF]'
                    }`}
                  >
                    {creatingAgentId === agent.agentId ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="space-y-0.5 pl-2 pr-0.5">
                  {draftSession?.agentId === agent.agentId && (
                    <div
                      className={`group/draft relative flex items-start justify-between gap-1 px-2 py-1.5 rounded-md border transition-colors ${
                        activeView === 'workspace'
                          ? 'bg-[#EBF5FF] border-[#99D2FF] text-[#007BE5]'
                          : 'bg-[#F5FAFF] border-[#CFE8FF] text-[#007BE5] hover:bg-[#EBF5FF]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => switchView('workspace')}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-1.5 text-[10px]">
                          <span className="font-mono font-medium text-[#007BE5] truncate">
                            临时发起
                          </span>
                          <span className="font-medium text-[#0D99FF] shrink-0">
                            引导中
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs font-semibold text-[#1E1E1E] truncate">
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
                          setRightExternalStepId(null);
                        }}
                        className="p-0.5 text-[#8C8C8C] hover:text-[#F24822] rounded cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {baseItems.length === 0 ? (
                    <div className="px-2 py-1.5 text-[11px] text-[#9A9A9A]">
                      无匹配项
                    </div>
                  ) : (
                    baseItems.map((wf) => {
                      const isSelected = !draftSession && wf.id === selectedWorkflow.id;
                      return (
                        <button
                          key={wf.id}
                          type="button"
                          data-workflow-id={wf.id}
                          data-stage={wf.stage}
                          onClick={() => handleSelectInstance(wf.id)}
                          className={`w-full text-left px-2 py-1.5 rounded-md origin-center transition-[transform,background-color] duration-200 ease-out hover:scale-[1.015] active:scale-[0.985] cursor-pointer ${
                            isSelected
                              ? 'bg-[#EBF5FF] text-[#007BE5] hover:bg-[#DFEEFF]'
                              : 'bg-transparent text-[#3C3C3C] hover:bg-[#EAECEF]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5 text-[10px]">
                            <span className="font-mono text-[#8C8C8C] truncate">
                              {wf.code}
                            </span>
                            <span
                              className={`font-medium shrink-0 ${
                                wf.stage === 'blocked'
                                  ? 'text-[#F24822]'
                                  : wf.stage === 'pending_action'
                                  ? 'text-[#0D99FF]'
                                  : wf.stage === 'awaiting_approval'
                                  ? 'text-[#B56900]'
                                  : 'text-[#0E7A40]'
                              }`}
                            >
                              {wf.stage === 'blocked'
                                ? '阻塞'
                                : wf.stage === 'pending_action'
                                ? '待我'
                                : wf.stage === 'awaiting_approval'
                                ? '审批'
                                : '归档'}
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 text-xs truncate ${
                              isSelected ? 'font-semibold text-[#1E1E1E]' : 'font-medium'
                            }`}
                          >
                            {wf.title}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div
          aria-label="当前登录用户"
          className="p-2.5 border-t border-[#E6E6E6] flex items-center gap-2 shrink-0"
        >
          <AvatarWithFallback
            src={overview.currentUser.avatarUrl}
            name={overview.currentUser.name}
            sizeClass="w-7 h-7"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#1E1E1E] truncate">
              {overview.currentUser.name}
            </div>
            <div className="text-[10px] text-[#8C8C8C] truncate">
              {overview.currentUser.role}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Studio Viewport */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-full bg-white">
        {/* Top Toolbar (single-row 48px) */}
        <header className="px-5 h-12 bg-white border-b border-[#E6E6E6] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 text-xs text-[#6E6E6E] min-w-0">
            <span className="font-semibold text-[#1E1E1E] whitespace-nowrap">
              {viewBreadcrumb}
            </span>
            {activeView === 'workspace' && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-mono text-[#6E6E6E] truncate">
                  {draftSession
                    ? `临时发起 · ${draftSession.agentName}`
                    : selectedWorkflow.code}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDemo}
              disabled={resetting}
              title="重置演示数据"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#6E6E6E] hover:text-[#1E1E1E] hover:bg-[#F4F4F5] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">重置数据</span>
            </button>

            {activeView === 'workspace' ? (
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="左右栏宽度占比"
                  className="hidden lg:inline-flex items-center p-0.5 bg-[#F4F4F5] border border-[#E6E6E6] rounded-md"
                >
                  {(
                    [
                      { label: '6:4', pct: 58 },
                      { label: '5:5', pct: 50 },
                      { label: '4:6', pct: 40 },
                    ] as const
                  ).map((preset) => {
                    const active = Math.abs(chatWidthPct - preset.pct) < 1.5;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setChatWidthPct(preset.pct)}
                        className={`px-2 py-1 text-[11px] font-mono tabular-nums font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-white text-[#1E1E1E] shadow-2xs'
                            : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <span className="px-1.5 text-[10px] font-mono tabular-nums text-[#8C8C8C] border-l border-[#E2E2E2] ml-0.5">
                    {Math.round(chatWidthPct)}/{Math.round(100 - chatWidthPct)}
                  </span>
                </div>

                {!draftSession && (
                  <div
                    role="tablist"
                    aria-label="工作台使用视角"
                    className="inline-flex items-center p-0.5 bg-[#F4F4F5] border border-[#E6E6E6] rounded-md"
                  >
                    {(
                      [
                        { id: 'manager', label: '管理者', Icon: Eye },
                        { id: 'executor', label: '执行者', Icon: Upload },
                        { id: 'approver', label: '审批人', Icon: UserCheck },
                      ] as const
                    ).map(({ id, label, Icon }) => {
                      const active = role === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          data-role-tab={id}
                          aria-selected={active}
                          onClick={() => {
                            void handleSwitchRole(id);
                            setHighlightedStepId(null);
                            setGuidedAnchor(null);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-white text-[#1E1E1E] shadow-2xs'
                              : 'text-[#6E6E6E] hover:text-[#1E1E1E]'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#0D99FF]' : ''}`} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : activeView === 'h5' ? (
              <button
                type="button"
                onClick={() => switchView('workspace')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E1E1E] bg-white hover:bg-[#F5F5F5] border border-[#DCDCDC] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>返回工作台</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => switchView('h5')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#07C160] hover:bg-[#06AD56] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>微信群卡片</span>
              </button>
            )}
          </div>
        </header>

        {/* Seamless Content Area */}
        {activeView === 'workspace' ? (
          /* 三栏工作台核心视图：左2 与 右1 支持拖拽分隔条与比例预设调节 */
          <main
            ref={splitContainerRef}
            key="workspace"
            style={{ '--chat-pane-width': `${chatWidthPct}%` } as CSSProperties}
            className={`animate-panel-enter flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden ${
              isResizingSplit ? 'select-none' : ''
            }`}
          >
            {/* 左2：按视角动态聚焦的对话与执行/审批主画布 */}
            <section
              aria-label="SuperAgent 视角工作台"
              className={`w-full lg:w-[var(--chat-pane-width)] lg:shrink-0 min-h-[560px] lg:h-full min-w-0 ${
                isResizingSplit ? 'pointer-events-none' : ''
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
                    setDraftSession(null);
                    setDraftError(null);
                    setRightExternalStepId(null);
                  }}
                  onFocusStep={(stepId) => {
                    setHighlightedStepId(stepId);
                    setRightExternalStepId(null);
                  }}
                  onOpenExternalStep={handleOpenExternalStep}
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
                    setHighlightedStepId(stepId);
                    setRightExternalStepId(null);
                  }}
                  onOpenExternalStep={handleOpenExternalStep}
                  onJumpToRoleSample={handleJumpToRoleSample}
                  guidedAnchor={guidedAnchor}
                  onClearGuidedAnchor={() => setGuidedAnchor(null)}
                />
              )}
              </Suspense>
            </section>

            {/* 可拖拽分隔条 */}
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
              onDoubleClick={() => setChatWidthPct(58)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setChatWidthPct((p) => Math.max(30, Math.round((p - 2) * 10) / 10));
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  setChatWidthPct((p) => Math.min(75, Math.round((p + 2) * 10) / 10));
                } else if (e.key === '0') {
                  e.preventDefault();
                  setChatWidthPct(58);
                }
              }}
              title="拖拽调整左右宽度（双击恢复默认）"
              className="hidden lg:flex relative z-30 w-2 -mx-1 shrink-0 items-center justify-center cursor-col-resize group focus:outline-none"
            >
              <div
                className={`w-[1px] h-full transition-colors ${
                  isResizingSplit
                    ? 'bg-[#0D99FF]'
                    : 'bg-[#E6E6E6] group-hover:bg-[#0D99FF]'
                }`}
              />
              <div
                className={`absolute w-1 h-8 rounded-full transition-colors ${
                  isResizingSplit
                    ? 'bg-[#0D99FF]'
                    : 'bg-[#CBD5E1] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                }`}
              />
            </div>

            {/* 右1：竖向流程地铁推进图 / 外部系统操作区 */}
            <section
              aria-label={activeExternalStep ? '外部系统操作页面' : '竖向流程地铁推进图'}
              className={`w-full lg:flex-1 min-h-[560px] lg:h-full min-w-0 border-t lg:border-t-0 border-[#E6E6E6] ${
                isResizingSplit ? 'pointer-events-none' : ''
              }`}
            >
              {activeExternalStep && activeExternalStep.externalAction ? (
                <ExternalSystemPanel
                  step={activeExternalStep}
                  externalAction={activeExternalStep.externalAction}
                  isWidePane={chatWidthPct <= 45}
                  onToggleWidePane={() =>
                    setChatWidthPct((prev) => (prev <= 45 ? 58 : 40))
                  }
                  onBackToTimeline={() => setRightExternalStepId(null)}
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
            </section>
          </main>
        ) : activeView === 'kanban' ? (
          <main key="kanban" className="animate-panel-enter flex-1 overflow-y-auto">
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
          </main>
        ) : activeView === 'supervision' ? (
          <main key="supervision" className="animate-panel-enter flex-1 overflow-y-auto">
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
          <main key="legal" className="animate-panel-enter flex-1 overflow-hidden">
            <Suspense fallback={null}>
              <LegalCockpitView
                role={role}
                onOpenCase={(id) => void handleSelectInstance(id, 'workspace')}
                onSwitchRole={(next) => void handleSwitchRole(next, true)}
              />
            </Suspense>
          </main>
        ) : (
          <main key="h5" className="animate-panel-enter flex-1 overflow-y-auto bg-[#FAFAFA] p-5 space-y-4">
            <div className="max-w-3xl mx-auto flex items-center gap-2 bg-white border border-[#E6E6E6] rounded-lg p-1.5">
              <div
                ref={priorityVirtual.containerRef}
                onScroll={priorityVirtual.onScroll}
                className="flex-1 min-w-[240px] overflow-x-auto"
              >
                <div
                  className="flex items-center gap-1"
                  style={{
                    paddingLeft: priorityVirtual.offsetBefore,
                    paddingRight: priorityVirtual.offsetAfter,
                  }}
                >
                  {visiblePriorityWorkflows.map((wf) => (
                    <button
                      key={wf.id}
                      type="button"
                      onClick={() => handleSelectInstance(wf.id, 'h5')}
                      className={`w-[178px] shrink-0 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors truncate whitespace-nowrap cursor-pointer ${
                        wf.id === selectedWorkflow.id
                          ? 'bg-[#07C160] text-white'
                          : 'bg-transparent text-[#4A4A4A] hover:bg-[#F3F4F6]'
                      }`}
                    >
                      {wf.code} · {wf.agentName}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <Suspense fallback={null}>
            <H5TaskGuide
              workflow={selectedWorkflow}
              role={role}
              onCompleteStep={handleCompleteStepH5}
              onApproveNext={handleApproveNext}
              onBackToKanban={() => switchView('workspace')}
            />
            </Suspense>
          </main>
        )}
      </div>
    </div>
  );
}
