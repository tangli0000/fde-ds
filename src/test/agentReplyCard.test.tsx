// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AgentReplyCard } from '../components/AgentReplyCard';
import type { AgentMessage, WorkflowItem } from '../types/workflow';

function makeWorkflow(agentId: string, overrides?: Partial<WorkflowItem>): WorkflowItem {
  return {
    id: `wf-${agentId}`,
    code: 'CASE-2026-0918',
    title: '华东精密机械 386 万货款逾期诉讼追偿案',
    category: '诉讼追偿',
    stage: 'pending_action',
    priority: '紧急',
    slaRemainingText: '停滞预警 · 剩余 3.2 小时',
    slaState: 'warning',
    currentStageDwellHours: 36,
    avgExpectedStageHours: 24,
    updatedAt: '今天 21:55',
    instanceSummary: 'B 线财产线索穿透到工行尾款户，待追加查封并推陈岚审批。',
    superAgent: {
      agentId,
      name: '小钟',
      title: 'SuperAgent',
      processType: '诉讼追偿流程',
      persona: '',
      quickPrompts: [],
    },
    steps: [
      {
        id: 's1',
        index: 1,
        title: 'AI 财产线索穿透',
        nodeType: 'AI',
        assigneeName: '小钟',
        assigneeRole: 'SuperAgent',
        isMyStep: false,
        status: 'completed',
        completedAt: '今天 20:10',
        aiOutput: '识别工行尾款户 ****8831 余额 ¥210 万',
        attachments: [
          { name: '工行流水穿透清单.xlsx', sizeLabel: '42 KB', uploadedAt: '20:10' },
        ],
      },
      {
        id: 's2',
        index: 2,
        title: '庭前举证与追加查封',
        nodeType: 'HUMAN',
        assigneeName: '林知远',
        assigneeRole: '法务专员',
        isMyStep: true,
        status: 'active',
        dwellHours: 36,
        expectedHours: 24,
        externalAction: {
          label: '打开司法查封门户',
          url: 'https://court.example.internal/freeze',
        },
        attachments: [
          { name: '追加查封申请书.pdf', sizeLabel: '188 KB', uploadedAt: '20:55' },
        ],
      },
      {
        id: 's3',
        index: 3,
        title: '调解底线审批',
        nodeType: 'HUMAN',
        assigneeName: '陈岚',
        assigneeRole: '法务总监',
        isMyStep: false,
        status: 'pending',
      },
    ],
    metrics: [
      { label: '冻结覆盖率', value: '103%', highlight: 'normal' },
      { label: '+53.8%', value: '+53.8%', highlight: 'normal' },
      { label: '标的额', value: '¥386 万', highlight: 'normal' },
    ],
    anomaly: null,
    h5Fields: [],
    autoReminderLog: [],
    uploadedFiles: [
      { name: '18份举证目录.docx', sizeLabel: '120 KB', uploadedAt: '21:10' },
      { name: '补充保函.pdf', sizeLabel: '340 KB', uploadedAt: '21:12' },
    ],
    ...overrides,
  };
}

function renderCard(workflow: WorkflowItem, message: AgentMessage, callbacks?: {
  onFocusStep?: (stepId: string) => void;
  onQuickSupervise?: (workflowId: string) => void;
  onPreviewAttachment?: () => void;
}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <AgentReplyCard
        message={message}
        workflow={workflow}
        currentStation={workflow.steps[1]}
        role="manager"
        narrativeNode={<p>{message.content}</p>}
        onFocusStep={callbacks?.onFocusStep}
        onQuickSupervise={callbacks?.onQuickSupervise}
        onPreviewAttachment={callbacks?.onPreviewAttachment}
        isStepVisibleForRole={() => true}
      />
    );
  });
  return { container, root };
}

it('renders the 4 generative UI card variants cleanly across agents and handles interactive footer controls', async () => {
  const onFocusStep = vi.fn();
  const onQuickSupervise = vi.fn();

  // 1. preview_link (图 1 风格)
  const r1 = renderCard(
    makeWorkflow('agent-counsel'),
    {
      id: 'm1',
      role: 'agent',
      timestamp: '21:00',
      content: '已排查利益冲突与代理费红线，可点击下方链接跳转复核。',
    },
    { onFocusStep, onQuickSupervise }
  );
  const c1 = r1.container.querySelector('[data-testid="agent-reply-card"]');
  expect(c1?.getAttribute('data-card-variant')).toBe('preview_link');
  expect(c1?.textContent).toContain('查看我的思考过程');

  // Toggle thinking drawer
  const thinkBtn = c1?.querySelector('[data-testid="agent-card-thinking-toggle"]') as HTMLButtonElement;
  await act(async () => {
    thinkBtn.click();
  });
  expect(r1.container.querySelector('[data-testid="agent-card-thinking-drawer"]')).not.toBeNull();

  // Bookmark button should be hidden; interactive feedback & share buttons show PC toast
  expect(c1?.querySelector('button[aria-label="收藏回复"]')).toBeNull();
  const upBtn = c1?.querySelector('button[aria-label="有帮助"]') as HTMLButtonElement;
  const downBtn = c1?.querySelector('button[aria-label="无帮助"]') as HTMLButtonElement;
  const shareBtn = c1?.querySelector('button[aria-label="推送至协同群"]') as HTMLButtonElement;

  await act(async () => {
    upBtn.click();
  });
  expect(upBtn.getAttribute('aria-pressed')).toBe('true');
  expect(upBtn.querySelector('.animate-action-ring')).not.toBeNull();
  expect(upBtn.querySelector('.animate-action-like')).not.toBeNull();

  await act(async () => {
    downBtn.click();
  });
  expect(downBtn.getAttribute('aria-pressed')).toBe('true');
  expect(downBtn.querySelector('.animate-action-dislike')).not.toBeNull();
  expect(document.body.textContent).toContain('请选择不满意的原因');
  const dislikePopover = document.body.querySelector('[data-testid="agent-dislike-popover"]') as HTMLElement | null;
  expect(dislikePopover).not.toBeNull();
  expect(dislikePopover?.parentElement).toBe(document.body);
  expect(r1.container.querySelector('[data-testid="agent-dislike-popover"]')).toBeNull();
  expect(dislikePopover?.className).toContain('fixed');
  expect(dislikePopover?.className).toContain('z-[9999]');

  // Close dislike modal
  const closeBtn = document.body.querySelector('.fixed button') as HTMLButtonElement;
  await act(async () => {
    closeBtn?.click();
  });

  await act(async () => {
    shareBtn.click();
  });
  expect(shareBtn.querySelector('.animate-action-ring')).not.toBeNull();
  expect(onQuickSupervise).toHaveBeenCalledWith('wf-agent-counsel');

  await act(async () => r1.root.unmount());
  r1.container.remove();

  // 2. metric_trend (图 2 风格)
  const r2 = renderCard(makeWorkflow('agent-ledger'), {
    id: 'm2',
    role: 'agent',
    timestamp: '21:05',
    content: '本笔回款实收与调解书一致，拆账差额已清零。',
  });
  expect(
    r2.container.querySelector('[data-testid="agent-reply-card"]')?.getAttribute('data-card-variant')
  ).toBe('metric_trend');
  expect(r2.container.querySelector('svg path')).not.toBeNull();
  await act(async () => r2.root.unmount());
  r2.container.remove();

  // 3. multi_cards (图 3 风格)
  const r3 = renderCard(makeWorkflow('agent-seal'), {
    id: 'm3',
    role: 'agent',
    timestamp: '21:10',
    content: '已汇总用印文书与档案借阅清单，可点击卡片直接预览。',
  });
  expect(
    r3.container.querySelector('[data-testid="agent-reply-card"]')?.getAttribute('data-card-variant')
  ).toBe('multi_cards');
  await act(async () => r3.root.unmount());
  r3.container.remove();

  // 4. timeline_list (图 4 风格)
  const r4 = renderCard(
    makeWorkflow('agent-progress'),
    {
      id: 'm4',
      role: 'agent',
      timestamp: '21:15',
      content: '推演推进至下一节点。',
      stepSimulation: {
        stepIndex: 2,
        totalSteps: 3,
        stepId: 's2',
        stepTitle: '庭前举证与追加查封',
        phase: 'running',
      },
    },
    { onFocusStep }
  );
  const c4 = r4.container.querySelector('[data-testid="agent-reply-card"]');
  expect(c4?.getAttribute('data-card-variant')).toBe('timeline_list');
  const locateBtn = c4?.querySelector('button[aria-label="定位至第 2 站"]') as HTMLButtonElement;
  await act(async () => {
    locateBtn.click();
  });
  expect(onFocusStep).toHaveBeenCalledWith('s2');
  await act(async () => r4.root.unmount());
  r4.container.remove();
});

it('surfaces actionReceipt, pausedTrace, and embedded actionCardNode prominently inside the card', async () => {
  const wf = makeWorkflow('agent-clock');
  const rReceipt = renderCard(wf, {
    id: 'm-receipt',
    role: 'agent',
    timestamp: '21:20',
    content: '已标记流程异常预警。',
    actionReceipt: {
      action: 'FLAG_ANOMALY',
      summary: '已标记第 2 站异常预警并同步至看板',
      timestamp: '21:20',
      notifiedTarget: '@林知远',
    },
  });
  const receiptEl = rReceipt.container.querySelector('[data-testid="agent-action-receipt"]');
  expect(receiptEl).not.toBeNull();
  expect(receiptEl?.textContent).toContain('动作回执');
  expect(receiptEl?.textContent).toContain('已通知 @林知远');
  await act(async () => rReceipt.root.unmount());
  rReceipt.container.remove();

  const rPaused = renderCard(wf, {
    id: 'm-paused',
    role: 'agent',
    timestamp: '21:25',
    content: '已暂停当前思考。',
    pausedTrace: {
      stoppedPhase: '读取材料 (1/2)',
      readAttachmentNames: ['举证目录.pdf'],
      totalAttachments: 2,
      elapsedLabel: '1.4s',
    },
  });
  const cardText = rPaused.container.querySelector('[data-testid="agent-reply-card"]')?.textContent;
  expect(cardText).toContain('思考已暂停');
  expect(cardText).toContain('已暂停');
  const pausedEl = rPaused.container.querySelector('[data-testid="agent-paused-trace"]');
  expect(pausedEl?.textContent).toContain('已读 1/2 份材料');
  expect(pausedEl?.textContent).toContain('举证目录.pdf');
  await act(async () => rPaused.root.unmount());
  rPaused.container.remove();

  // actionCardNode appears at the tail end AFTER the generative chart/preview block
  const cTailContainer = document.createElement('div');
  document.body.appendChild(cTailContainer);
  const tailRoot = createRoot(cTailContainer);
  act(() => {
    tailRoot.render(
      <AgentReplyCard
        message={{
          id: 'm-tail',
          role: 'agent',
          timestamp: '21:30',
          content: '覆盖率与执行态势分析完成，请核验并确认推进。',
        }}
        workflow={makeWorkflow('agent-ledger')}
        currentStation={wf.steps[1]}
        role="manager"
        narrativeNode={<p>覆盖率与执行态势分析完成，请核验并确认推进。</p>}
        actionCardNode={<div data-testid="tail-action-slot">推进节点</div>}
        isStepVisibleForRole={() => true}
      />
    );
  });
  const tailCard = cTailContainer.querySelector('[data-testid="agent-reply-card"]');
  const sparkEl = tailCard?.querySelector('svg');
  const actionSlotEl = tailCard?.querySelector('[data-testid="tail-action-slot"]');
  expect(sparkEl).not.toBeNull();
  expect(actionSlotEl).not.toBeNull();
  expect(
    sparkEl!.compareDocumentPosition(actionSlotEl!) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  await act(async () => tailRoot.unmount());
  cTailContainer.remove();
});

it('renders white bg-t-surface card for Agent while distinguishing me (cta) and colleague (elevated) bubbles in Left-3', async () => {
  const wf = makeWorkflow('agent-ledger');
  const rWhiteCard = renderCard(wf, {
    id: 'm-white-card',
    role: 'agent',
    timestamp: '21:35',
    content: '回款拆账核验无误。',
  });
  const card = rWhiteCard.container.querySelector('[data-testid="agent-reply-card"]') as HTMLElement;
  expect(card.className).toContain('bg-t-surface');
  expect(card.className).toContain('rounded-2xl');
  // Inner generative metric block sits on bg-t-subtle inside the white Agent card
  const metricSurface = card.querySelector('.bg-t-subtle\\/85');
  expect(metricSurface).not.toBeNull();
  await act(async () => rWhiteCard.root.unmount());
  rWhiteCard.container.remove();

  // Mount App to verify 3-way speaker differentiation in Left-3 (me vs colleague vs agent)
  const { default: App } = await import('../App');
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = (cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(Date.now()), 16);
    window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {};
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

  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  const appContainer = document.createElement('div');
  document.body.appendChild(appContainer);
  const appRoot = createRoot(appContainer);

  await act(async () => {
    appRoot.render(<App />);
  });

  for (
    let i = 0;
    i < 50 &&
    !appContainer.querySelector('[aria-label="SuperAgent 视角工作台"] [data-message-id]');
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }

  const chatPane = appContainer.querySelector('[aria-label="SuperAgent 视角工作台"]') as HTMLElement;
  const colleagueTurn = chatPane.querySelector('[data-speaker-kind="colleague"]') as HTMLElement | null;
  const agentTurn = chatPane.querySelector('[data-speaker-kind="agent"]') as HTMLElement | null;
  expect(colleagueTurn).not.toBeNull();
  expect(agentTurn).not.toBeNull();

  const colleagueBubble = colleagueTurn?.querySelector(
    '[data-testid="colleague-message-bubble"]'
  ) as HTMLElement | null;
  expect(colleagueBubble).not.toBeNull();
  expect(colleagueBubble?.className).toContain('bg-t-elevated');
  expect(colleagueBubble?.className).toContain('rounded-2xl');
  expect(
    colleagueTurn?.querySelector('[data-testid="message-header-timestamp"]')
  ).not.toBeNull();
  expect(
    colleagueBubble?.querySelector('[data-testid="message-bubble-timestamp"]')
  ).toBeNull();

  const agentCard = agentTurn?.querySelector('[data-testid="agent-reply-card"]') as HTMLElement | null;
  expect(agentCard).not.toBeNull();
  expect(agentCard?.className).toContain('bg-t-surface');
  expect(agentCard?.className).toContain('rounded-2xl');
  expect(agentTurn?.textContent).toContain('SuperAgent');

  // Switch to executor so "me" (executor) turns are also present in the thread
  const executorTab = appContainer.querySelector('[data-role-tab="executor"]') as HTMLElement | null;
  await act(async () => {
    executorTab?.click();
  });
  for (
    let i = 0;
    i < 50 && !chatPane.querySelector('[data-speaker-kind="me"]');
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  const meTurn = chatPane.querySelector('[data-speaker-kind="me"]') as HTMLElement | null;
  expect(meTurn).not.toBeNull();
  expect(meTurn?.className).toContain('items-end');
  expect(meTurn?.querySelector('.bg-t-cta')).not.toBeNull();
  expect(meTurn?.querySelector('[data-testid="message-header-timestamp"]')).not.toBeNull();
  expect(meTurn?.querySelector('[data-testid="message-bubble-timestamp"]')).toBeNull();
  const meId = meTurn?.getAttribute('data-message-id');

  // Switch back to manager (same wf-0918 workflow): previous "me" message flips to left-aligned colleague neutral bubble
  const managerTab = appContainer.querySelector('[data-role-tab="manager"]') as HTMLElement | null;
  await act(async () => {
    managerTab?.click();
  });
  for (
    let i = 0;
    i < 50 &&
    appContainer
      .querySelector(`[data-message-id="${meId}"]`)
      ?.getAttribute('data-speaker-kind') !== 'colleague';
    i += 1
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
  }
  const flippedTurn = chatPane.querySelector(`[data-message-id="${meId}"]`) as HTMLElement | null;
  expect(flippedTurn?.getAttribute('data-speaker-kind')).toBe('colleague');
  expect(flippedTurn?.querySelector('[data-testid="colleague-message-bubble"]')).not.toBeNull();

  await act(async () => appRoot.unmount());
  appContainer.remove();
});

it('highlights clickable @person mentions and 第 X 站 anchors and focuses target station on click', async () => {
  const { FormattedText } = await import('../components/FormattedText');
  const onFocusStep = vi.fn();

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(
      <FormattedText
        text="请 @陈岚 在第 3 站完成审批，抄送 ops@example.com。"
        onFocusStep={onFocusStep}
        resolveStationAnchor={(idx) =>
          idx === 3 ? { stepId: 's3', label: '定位第 3 站' } : undefined
        }
        resolveMentionAnchor={(name) =>
          name === '陈岚' ? { stepId: 's3', label: '定位 @陈岚' } : undefined
        }
      />
    );
  });

  const mentionBtn = container.querySelector(
    'button[data-anchor-type="mention"]'
  ) as HTMLButtonElement | null;
  const stationBtn = container.querySelector(
    'button[data-anchor-type="station"]'
  ) as HTMLButtonElement | null;

  expect(mentionBtn?.textContent).toBe('@陈岚');
  expect(stationBtn?.textContent).toBe('第 3 站');
  // Email address should NOT be parsed as a @mention anchor
  expect(container.querySelectorAll('[data-anchor-type="mention"]')).toHaveLength(1);

  await act(async () => {
    mentionBtn?.click();
    stationBtn?.click();
  });

  expect(onFocusStep).toHaveBeenCalledTimes(2);
  expect(onFocusStep).toHaveBeenNthCalledWith(1, 's3');
  expect(onFocusStep).toHaveBeenNthCalledWith(2, 's3');

  await act(async () => root.unmount());
  container.remove();
});


