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

  // 1. Unified Module 1 Arc Gauge + Layered Bullet Variance Chart renders top8 rows with tooltip & click navigation
  const chartSection = container.querySelector('[aria-label="瓶颈停留分析"]');
  expect(chartSection).not.toBeNull();
  expect(chartSection?.textContent).toContain('队列顺畅率');
  expect(chartSection?.textContent).toContain('今日全司流转');
  expect(chartSection?.textContent).toContain('1,280');
  expect(chartSection?.textContent).toContain('智能体阻塞压力');
  const leftOverview = container.querySelector('[data-testid="kanban-overview-left"]') as HTMLElement | null;
  expect(leftOverview).not.toBeNull();
  expect(leftOverview?.querySelectorAll('button.border-t-border\\/75')).toHaveLength(0);
  const heroOverview = container.querySelector('[data-testid="kanban-overview-hero"]') as HTMLElement | null;
  expect(heroOverview).not.toBeNull();
  expect(heroOverview?.className).not.toContain('bg-t-subtle');

  const toolbar = container.querySelector('[data-testid="kanban-toolbar"]') as HTMLElement | null;
  expect(toolbar).not.toBeNull();
  expect(toolbar?.className).not.toContain('bg-t-surface');
  expect(toolbar?.className).not.toContain('border-b');

  const blockedColumn = container.querySelector('[data-testid="kanban-column-blocked"]') as HTMLElement | null;
  expect(blockedColumn).not.toBeNull();
  expect(blockedColumn?.className).not.toContain('border ');

  const topRow = container.querySelector('[data-testid="deviation-row-wf-1"]') as HTMLButtonElement | null;
  expect(topRow).not.toBeNull();
  expect(topRow?.querySelector('svg rect')).not.toBeNull();
  expect(topRow?.querySelector('svg line')).not.toBeNull();
  expect(topRow?.textContent).toContain('CASE-2026-0918');
  expect(topRow?.textContent).toContain('38.4h');
  expect(topRow?.textContent).toContain('+24.4h');

  await act(async () => {
    topRow?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    topRow?.focus();
  });
  expect(container.querySelector('[data-testid="kanban-chart-tooltip"]')).not.toBeNull();

  await act(async () => {
    topRow?.click();
  });
  expect(onSelectWorkflow).toHaveBeenCalledWith('wf-1');

  // Switch to Agent average mode (4D SLA Quadrant Bubble Chart) and filter by agent on click
  const agentAvgBtn = Array.from(chartSection?.querySelectorAll('button') ?? []).find((b) =>
    b.textContent?.includes('Agent 均值')
  );
  expect(agentAvgBtn).toBeTruthy();
  await act(async () => {
    agentAvgBtn?.click();
  });

  expect(chartSection?.textContent).toContain('智能体 SLA 效能四象限');
  expect(chartSection?.textContent).toContain('超时滞留区');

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

  // 4. Capsule badge styling on "全选本页" button + count badge interaction
  const selectAllBtn = container.querySelector(
    '[data-testid="kanban-select-all-btn"]'
  ) as HTMLButtonElement | null;
  const selectAllBadge = container.querySelector(
    '[data-testid="kanban-select-all-badge"]'
  ) as HTMLElement | null;
  expect(selectAllBtn).not.toBeNull();
  expect(selectAllBtn?.className).toContain('rounded-full');
  expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('false');
  expect(selectAllBadge?.className).toContain('rounded-full');
  expect(selectAllBadge?.textContent?.trim()).toBe('2');

  await act(async () => {
    selectAllBtn?.click();
  });
  expect(selectAllBtn?.getAttribute('aria-pressed')).toBe('true');
  expect(selectAllBadge?.className).toContain('bg-t-accent');

  // Floating batch action bar appears at the bottom with refined light glass surface (no dark bg-t-cta block)
  const floatingBar = container.querySelector(
    '[data-testid="kanban-floating-batch-bar"]'
  ) as HTMLElement | null;
  expect(floatingBar).not.toBeNull();
  expect(floatingBar?.parentElement?.className).toContain('sticky bottom-4');
  expect(floatingBar?.className).not.toContain('bg-t-cta');

  // Clear selection via second click on "全选本页"
  await act(async () => {
    selectAllBtn?.click();
  });
  expect(container.querySelector('[data-testid="kanban-floating-batch-bar"]')).toBeNull();

  // "勾选阻塞" supports toggle select & unselect on second click
  const selectBlockedBtn = container.querySelector(
    '[data-testid="kanban-select-blocked-btn"]'
  ) as HTMLButtonElement | null;
  expect(selectBlockedBtn).not.toBeNull();
  expect(selectBlockedBtn?.getAttribute('aria-pressed')).toBe('false');

  await act(async () => {
    selectBlockedBtn?.click();
  });
  expect(selectBlockedBtn?.getAttribute('aria-pressed')).toBe('true');
  expect(container.querySelector('[data-testid="kanban-floating-batch-bar"]')).not.toBeNull();

  await act(async () => {
    selectBlockedBtn?.click();
  });
  expect(selectBlockedBtn?.getAttribute('aria-pressed')).toBe('false');
  expect(container.querySelector('[data-testid="kanban-floating-batch-bar"]')).toBeNull();

  // 5. Table view switch works cleanly and blocked rows do not flood the row with red background
  const tableBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.trim() === '列表'
  );
  await act(async () => {
    tableBtn?.click();
  });
  expect(container.querySelector('table')).not.toBeNull();
  const blockedTableRow = container.querySelector(
    'tr[data-workflow-id="wf-1"][data-stage="blocked"]'
  ) as HTMLTableRowElement | null;
  expect(blockedTableRow).not.toBeNull();
  expect(blockedTableRow?.className).not.toContain('bg-t-danger-soft');

  // Switch back to kanban and verify single-stage layout fills full width with responsive grid
  const kanbanBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.trim() === '看板'
  );
  await act(async () => {
    kanbanBtn?.click();
  });

  await act(async () => {
    root.render(
      <KanbanView
        overview={mockOverview}
        queryResult={{
          ...mockQueryResult,
          items: [mockQueryResult.items[1]],
          total: 1,
        }}
        queryParams={{ ...defaultQueryParams, stage: 'pending_action' }}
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

  const boardGrid = container.querySelector('[data-testid="kanban-board-grid"]') as HTMLElement | null;
  expect(boardGrid).not.toBeNull();
  expect(boardGrid?.className).toContain('w-full');
  expect(boardGrid?.className).not.toContain('max-w-2xl');

  const singleStageGrid = container.querySelector(
    '[data-testid="single-stage-card-grid"]'
  ) as HTMLElement | null;
  expect(singleStageGrid).not.toBeNull();
  expect(singleStageGrid?.className).toContain('md:grid-cols-2');
  expect(singleStageGrid?.className).toContain('xl:grid-cols-4');
  expect(container.querySelector('[data-testid="kanban-lane-meter-pending_action"]')).toBeNull();

  await act(async () => root.unmount());
  container.remove();
});

it('renders minimalist empty states with interactive isometric elevator floor control', async () => {
  const onUpdateQuery = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  // 1. Paginated multi-page board where awaiting_approval and completed are empty on page 1
  await act(async () => {
    root.render(
      <KanbanView
        overview={mockOverview}
        queryResult={{ ...mockQueryResult, total: 587, totalPages: 30 }}
        queryParams={defaultQueryParams}
        loadingQuery={false}
        selectedWorkflowId="wf-2"
        onUpdateQuery={onUpdateQuery}
        onSelectWorkflow={vi.fn()}
        onOpenH5={vi.fn()}
        onQuickSupervise={vi.fn()}
        onBatchAction={vi.fn(async () => 0)}
      />
    );
  });

  const approvalEmpty = container.querySelector(
    '[data-testid="kanban-empty-awaiting_approval"]'
  ) as HTMLElement | null;
  expect(approvalEmpty).not.toBeNull();
  expect(approvalEmpty?.textContent).toContain('本页暂无待下游审批');
  expect(approvalEmpty?.textContent).not.toContain('本页暂无该阶段实例');
  expect(approvalEmpty?.textContent).not.toContain('查看待下游审批');
  expect(approvalEmpty?.textContent).not.toContain('第 1/30 页');

  // Isometric elevator SVG responds to hovering/moving pointer across floors
  const elevatorSvg = approvalEmpty?.querySelector(
    '[data-testid="isometric-elevator-svg"]'
  ) as SVGSVGElement | null;
  expect(elevatorSvg).not.toBeNull();
  expect(elevatorSvg?.getAttribute('data-active-floor')).toBe('1');

  const floor3 = approvalEmpty?.querySelector('[data-testid="elevator-floor-3"]');
  expect(floor3).not.toBeNull();
  await act(async () => {
    floor3?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
  expect(elevatorSvg?.getAttribute('data-active-floor')).toBe('3');
  const cab = approvalEmpty?.querySelector('[data-testid="elevator-cab"]') as SVGGElement | null;
  expect(cab?.style.transform).toContain('translateY(-84px)');

  await act(async () => {
    elevatorSvg?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  });
  expect(elevatorSvg?.getAttribute('data-active-floor')).toBe('1');

  const completedEmpty = container.querySelector(
    '[data-testid="kanban-empty-completed"]'
  ) as HTMLElement | null;
  expect(completedEmpty?.textContent).toContain('本页暂无已归档');
  expect(completedEmpty?.textContent).not.toContain('查看已归档');

  // 2. True empty single-page board shows concise SLA healthy blocked empty state
  onUpdateQuery.mockClear();
  await act(async () => {
    root.render(
      <KanbanView
        overview={{ ...mockOverview, topBottlenecks: [] }}
        queryResult={{ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 }}
        queryParams={defaultQueryParams}
        loadingQuery={false}
        selectedWorkflowId=""
        onUpdateQuery={onUpdateQuery}
        onSelectWorkflow={vi.fn()}
        onOpenH5={vi.fn()}
        onQuickSupervise={vi.fn()}
        onBatchAction={vi.fn(async () => 0)}
      />
    );
  });

  const chartEmpty = container.querySelector('[data-testid="kanban-empty-chart"]');
  expect(chartEmpty?.textContent).toContain('暂无停留偏差数据');
  expect(chartEmpty?.textContent).toContain('均在标准 SLA 工期内');

  const blockedEmpty = container.querySelector('[data-testid="kanban-empty-blocked"]');
  expect(blockedEmpty?.textContent).toContain('暂无异常阻塞');

  // 3. Filtered empty state in both board and table mode triggers filter reset
  await act(async () => {
    root.render(
      <KanbanView
        overview={mockOverview}
        queryResult={{ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 }}
        queryParams={{ ...defaultQueryParams, q: '不存在案件' }}
        loadingQuery={false}
        selectedWorkflowId=""
        onUpdateQuery={onUpdateQuery}
        onSelectWorkflow={vi.fn()}
        onOpenH5={vi.fn()}
        onQuickSupervise={vi.fn()}
        onBatchAction={vi.fn(async () => 0)}
      />
    );
  });

  const filteredBlocked = container.querySelector('[data-testid="kanban-empty-blocked"]');
  expect(filteredBlocked?.textContent).toContain('无匹配异常阻塞');
  const clearFilterBtn = Array.from(filteredBlocked?.querySelectorAll('button') ?? []).find((b) =>
    b.textContent?.includes('清空筛选')
  );
  await act(async () => {
    clearFilterBtn?.click();
  });
  expect(onUpdateQuery).toHaveBeenCalledWith({ q: '', agentId: 'all', page: 1 });

  // Switch to table view and verify table empty state
  onUpdateQuery.mockClear();
  const tableBtn = Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === '列表'
  );
  await act(async () => {
    tableBtn?.click();
  });

  const tableEmpty = container.querySelector('[data-testid="kanban-empty-table"]');
  expect(tableEmpty).not.toBeNull();
  expect(tableEmpty?.textContent).toContain('无匹配流程实例');
  const tableResetBtn = Array.from(tableEmpty?.querySelectorAll('button') ?? []).find((b) =>
    b.textContent?.includes('清空筛选')
  );
  await act(async () => {
    tableResetBtn?.click();
  });
  expect(onUpdateQuery).toHaveBeenCalledWith({ q: '', agentId: 'all', page: 1 });

  await act(async () => root.unmount());
  container.remove();
});

