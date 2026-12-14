// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { KanbanView, type KanbanQueryParams } from '../components/KanbanView';
import type { WorkbenchOverviewPayload, WorkflowQueryResponse } from '../types/workflow';

if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb: FrameRequestCallback) =>
    window.setTimeout(() => cb(Date.now()), 16);
  window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
}
if (!('ResizeObserver' in window)) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', {
    writable: true,
    value: NoopResizeObserver,
  });
}

const mockOverview: WorkbenchOverviewPayload = {
  currentUser: {
    id: 'user-manager',
    name: '顾明远',
    role: '法务总监',
    department: '企业风控中心',
    avatarUrl: '',
  },
  recommendedWorkflowId: 'wf-1',
  companyDailyTotal: 1280,
  myTotalCount: 24,
  pendingCount: 8,
  blockedCount: 4,
  agents: [
    {
      agentId: 'agent-clock',
      name: '小钟',
      title: '期限与提醒',
      processType: '诉讼时效与期限预警',
      totalCount: 6,
      blockedCount: 2,
      avgDwellHours: 28.4,
      avgExpectedHours: 14,
      templateWorkflowId: 'wf-1',
    },
    {
      agentId: 'agent-counsel',
      name: '小律',
      title: '律所筛选与派单',
      processType: '律所筛选与利益冲突核查',
      totalCount: 5,
      blockedCount: 1,
      avgDwellHours: 12.2,
      avgExpectedHours: 16,
      templateWorkflowId: 'wf-2',
    },
  ],
  pinnedByAgent: {},
  topBottlenecks: [
    {
      id: 'wf-1',
      code: 'CASE-2026-0918',
      title: '华东精密机械 386 万货款逾期追偿案',
      agentName: '小钟',
      currentStageTitle: '诉讼策略与代理预算审批',
      dwellHours: 38.4,
      expectedHours: 14,
      isSevere: true,
    },
    {
      id: 'wf-2',
      code: 'CASE-2026-1105',
      title: '华东重点诉讼案件律所筛选与利益冲突核查',
      agentName: '小律',
      currentStageTitle: '律所报价复核',
      dwellHours: 11.5,
      expectedHours: 14,
      isSevere: false,
    },
  ],
  groupMessages: [],
};

const mockQueryResult: WorkflowQueryResponse = {
  items: [
    {
      id: 'wf-1',
      code: 'CASE-2026-0918',
      title: '华东精密机械 386 万货款逾期追偿案',
      category: '诉讼追偿',
      stage: 'blocked',
      priority: '紧急',
      slaRemainingText: '超期 24.4h',
      slaState: 'overdue',
      currentStageDwellHours: 38.4,
      avgExpectedStageHours: 14,
      updatedAt: '2026-12-13 21:20',
      agentId: 'agent-clock',
      agentName: '小钟',
      totalSteps: 6,
      completedSteps: 2,
      progressPercent: 33,
      currentStepIndex: 3,
      currentStepTitle: '诉讼策略与代理预算审批',
      currentStepOwner: '顾明远',
      anomalyTitle: '财产线索金额超出预算阈值，等待补充保函。',
    },
    {
      id: 'wf-2',
      code: 'CASE-2026-1105',
      title: '华东重点诉讼案件律所筛选与利益冲突核查',
      category: '律所派单',
      stage: 'pending_action',
      priority: '高优',
      slaRemainingText: '余 4.5h',
      slaState: 'normal',
      currentStageDwellHours: 11.5,
      avgExpectedStageHours: 14,
      updatedAt: '2026-12-13 20:10',
      agentId: 'agent-counsel',
      agentName: '小律',
      totalSteps: 5,
      completedSteps: 3,
      progressPercent: 60,
      currentStepIndex: 4,
      currentStepTitle: '律所报价复核',
      currentStepOwner: '林知远',
      anomalyTitle: null,
    },
  ],
  total: 2,
  page: 1,
  pageSize: 20,
  totalPages: 1,
};

const defaultQueryParams: KanbanQueryParams = {
  stage: 'all',
  agentId: 'all',
  sortBy: 'urgency',
  q: '',
  page: 1,
  pageSize: 20,
};

it('renders horizontal deviation chart, modern non-flashing cards, and custom filter dropdowns', async () => {
  const onUpdateQuery = vi.fn();
  const onSelectWorkflow = vi.fn();
  const onOpenH5 = vi.fn();
  const onQuickSupervise = vi.fn();
  const onBatchAction = vi.fn(async () => 1);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <KanbanView
        overview={mockOverview}
        queryResult={mockQueryResult}
        queryParams={defaultQueryParams}
        loadingQuery={false}
        selectedWorkflowId="wf-2"
        onUpdateQuery={onUpdateQuery}
        onSelectWorkflow={onSelectWorkflow}
        onOpenH5={onOpenH5}
        onQuickSupervise={onQuickSupervise}
        onBatchAction={onBatchAction}
      />
    );
  });

  // 1. Unified Module 1 KPI + SVG dumbbell chart renders top8 rows with expected/actual readouts and click navigation
  const chartSection = container.querySelector('[aria-label="瓶颈停留分析"]');
  expect(chartSection).not.toBeNull();
  expect(chartSection?.textContent).toContain('今日全司流转');
  expect(chartSection?.textContent).toContain('1,280');
  const topRow = container.querySelector('[data-testid="deviation-row-wf-1"]') as HTMLButtonElement | null;
  expect(topRow).not.toBeNull();
  expect(topRow?.querySelector('svg line')).not.toBeNull();
  expect(topRow?.textContent).toContain('CASE-2026-0918');
  expect(topRow?.textContent).toContain('38.4h');
  expect(topRow?.textContent).toContain('+24.4h');

  await act(async () => {
    topRow?.click();
  });
  expect(onSelectWorkflow).toHaveBeenCalledWith('wf-1');

  // Switch to Agent average mode and filter by agent on click
  const agentAvgBtn = Array.from(chartSection?.querySelectorAll('button') ?? []).find((b) =>
    b.textContent?.includes('Agent 均值')
  );
  expect(agentAvgBtn).toBeTruthy();
  await act(async () => {
    agentAvgBtn?.click();
  });

  const clockAvgRow = container.querySelector(
    '[data-testid="deviation-row-agent-clock"]'
  ) as HTMLButtonElement | null;
  expect(clockAvgRow).not.toBeNull();
  await act(async () => {
    clockAvgRow?.click();
  });
  expect(onUpdateQuery).toHaveBeenCalledWith({ agentId: 'agent-clock', page: 1 });

  // 2. Cards do not use flashing red border animation and show linear progress + 32px avatar
  const blockedCard = container.querySelector('[data-workflow-id="wf-1"]') as HTMLElement | null;
  expect(blockedCard).not.toBeNull();
  expect(blockedCard?.className).not.toContain('blocked-card-flash');
  expect(blockedCard?.querySelector('[aria-label="流程完成进度 33%"]')).not.toBeNull();

  // Quick action buttons inside card work without triggering card selection
  onSelectWorkflow.mockClear();
  const h5Btn = Array.from(blockedCard?.querySelectorAll('button') ?? []).find((b) =>
    b.textContent?.includes('微信群')
  );
  await act(async () => {
    h5Btn?.click();
  });
  expect(onOpenH5).toHaveBeenCalledWith('wf-1');
  expect(onSelectWorkflow).not.toHaveBeenCalled();

  // 3. Custom dropdowns replace native <select> and update query state
  expect(container.querySelectorAll('select')).toHaveLength(0);
  const agentFilterBtn = container.querySelector(
    '[data-testid="kanban-agent-filter"]'
  ) as HTMLButtonElement | null;
  expect(agentFilterBtn).not.toBeNull();
  await act(async () => {
    agentFilterBtn?.click();
  });
  const counselOption = Array.from(
    container.querySelectorAll('[role="listbox"] [role="option"]')
  ).find((opt) => opt.textContent?.includes('小律')) as HTMLButtonElement | undefined;
  expect(counselOption).toBeDefined();
  await act(async () => {
    counselOption?.click();
  });
  expect(onUpdateQuery).toHaveBeenCalledWith({ agentId: 'agent-counsel', page: 1 });

  const sortFilterBtn = container.querySelector(
    '[data-testid="kanban-sort-filter"]'
  ) as HTMLButtonElement | null;
  await act(async () => {
    sortFilterBtn?.click();
  });
  const dwellOption = Array.from(
    container.querySelectorAll('[role="listbox"] [role="option"]')
  ).find((opt) => opt.textContent?.includes('停留最久')) as HTMLButtonElement | undefined;
  expect(dwellOption).toBeDefined();
  await act(async () => {
    dwellOption?.click();
  });
  expect(onUpdateQuery).toHaveBeenCalledWith({ sortBy: 'dwell', page: 1 });

  // 4. Table view switch works cleanly
  const tableBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.trim() === '列表'
  );
  await act(async () => {
    tableBtn?.click();
  });
  expect(container.querySelector('table')).not.toBeNull();

  await act(async () => root.unmount());
  container.remove();
});
