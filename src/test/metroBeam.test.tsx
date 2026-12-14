// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { VerticalMetroTimeline } from '../components/VerticalMetroTimeline';
import type { WorkflowItem } from '../types/workflow';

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

function makeWorkflow(): WorkflowItem {
  return {
    id: 'wf-beam-test',
    code: 'CASE-BEAM-01',
    title: '诉追案件状态光束校验',
    category: '诉讼追偿',
    stage: 'pending_action',
    engineState: 'stalled',
    priority: '高优',
    slaRemainingText: '剩余 4h',
    slaState: 'warning',
    currentStageDwellHours: 36,
    avgExpectedStageHours: 24,
    updatedAt: '今天 10:00',
    instanceSummary: '测试各状态节点的 BorderBeam 效果',
    superAgent: {
      agentId: 'agent-famai',
      name: '法脉',
      title: '诉讼与追偿协同',
      processType: '诉讼追偿',
      persona: '严谨法务协理',
      quickPrompts: [],
    },
    metrics: [],
    anomaly: null,
    h5Fields: [],
    autoReminderLog: [],
    steps: [
      {
        id: 'step-done',
        index: 1,
        title: '发起诉讼立项',
        nodeType: 'HUMAN',
        assigneeName: '孙悦',
        assigneeRole: '法务经理',
        isMyStep: false,
        status: 'completed',
        completedAt: '11-08 10:20',
      },
      {
        id: 'step-active',
        index: 2,
        title: '材料自动核验',
        nodeType: 'AI',
        assigneeName: '法脉 AI',
        assigneeRole: 'AI 引擎',
        isMyStep: true,
        status: 'active',
        aiOutput: '已完成第一轮材料核验，等待推进。',
      },
      {
        id: 'step-stalled',
        index: 3,
        title: '庭前举证与追加查封决策',
        nodeType: 'AI_HUMAN',
        assigneeName: '林知远',
        assigneeRole: '主办律师',
        isMyStep: true,
        status: 'stalled',
        dwellHours: 36,
        expectedHours: 24,
        aiOutput: '已合并 A/B 双线成果，封装追加保全申请附件包。',
      },
      {
        id: 'step-blocked',
        index: 4,
        title: '保全担保函审批',
        nodeType: 'HUMAN',
        assigneeName: '陈岚',
        assigneeRole: '审批人',
        isMyStep: false,
        status: 'blocked',
        humanTask: '缺少银行担保授信文件。',
      },
      {
        id: 'step-paused',
        index: 5,
        title: '临停协谈窗口',
        nodeType: 'HUMAN',
        assigneeName: '周律师',
        assigneeRole: '协办律师',
        isMyStep: false,
        status: 'paused',
        pauseReason: '等待对方付款确认函。',
      },
      {
        id: 'step-pending',
        index: 6,
        title: '开庭答辩与调解底线审批',
        nodeType: 'HUMAN',
        assigneeName: '陈岚',
        assigneeRole: '审批人',
        isMyStep: false,
        status: 'pending',
      },
    ],
  };
}

describe('VerticalMetroTimeline BorderBeam integration', () => {
  it('applies status-aware BorderBeam to actionable steps, pauses paused steps, and syncs interactions', async () => {
    const onHighlightStep = vi.fn();
    const onGuideToChat = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <VerticalMetroTimeline
          workflow={makeWorkflow()}
          role="manager"
          onHighlightStep={onHighlightStep}
          onGuideToChat={onGuideToChat}
        />
      );
    });

    const doneCard = container.querySelector('[data-step-id="step-done"]') as HTMLElement;
    const activeCard = container.querySelector('[data-step-id="step-active"]') as HTMLElement;
    const stalledCard = container.querySelector('[data-step-id="step-stalled"]') as HTMLElement;
    const blockedCard = container.querySelector('[data-step-id="step-blocked"]') as HTMLElement;
    const pausedCard = container.querySelector('[data-step-id="step-paused"]') as HTMLElement;
    const pendingCard = container.querySelector('[data-step-id="step-pending"]') as HTMLElement;

    expect(doneCard.closest('[data-beam]')).toBeNull();
    expect(pendingCard.closest('[data-beam]')).toBeNull();

    const activeBeam = activeCard.closest('[data-beam]') as HTMLElement;
    const stalledBeam = stalledCard.closest('[data-beam]') as HTMLElement;
    const blockedBeam = blockedCard.closest('[data-beam]') as HTMLElement;
    const pausedBeam = pausedCard.closest('[data-beam]') as HTMLElement;

    expect(activeBeam).not.toBeNull();
    expect(stalledBeam).not.toBeNull();
    expect(blockedBeam).not.toBeNull();
    expect(pausedBeam).not.toBeNull();

    expect(activeBeam.getAttribute('data-beam-status')).toBe('active');
    expect(activeBeam.getAttribute('data-beam-active')).toBe('true');
    expect(activeBeam.hasAttribute('data-active')).toBe(true);
    expect(activeBeam.querySelector('[data-beam-bloom]')).not.toBeNull();

    expect(stalledBeam.getAttribute('data-beam-status')).toBe('stalled');
    expect(stalledBeam.getAttribute('data-beam-active')).toBe('true');

    expect(blockedBeam.getAttribute('data-beam-status')).toBe('blocked');
    expect(blockedBeam.getAttribute('data-beam-active')).toBe('true');

    expect(pausedBeam.getAttribute('data-beam-status')).toBe('paused');
    expect(pausedBeam.getAttribute('data-beam-active')).toBe('false');
    expect(pausedBeam.hasAttribute('data-active')).toBe(false);

    // Native BorderBeam multi-layer gradients and hue-shift keyframes remain intact without boxing [data-beam] in a border
    expect(activeBeam.className).not.toContain('border');
    const stylesText = Array.from(container.querySelectorAll('style'))
      .map((s) => s.textContent ?? '')
      .join('\n');
    expect(stylesText).toContain('radial-gradient(');
    expect(stylesText).toContain('conic-gradient(');
    expect(stylesText).toContain('beam-hue-shift-');

    // Status-specific native hue-base & opacity tuning
    expect(activeBeam.style.getPropertyValue('--beam-hue-base')).toBe('0deg');
    expect(stalledBeam.style.getPropertyValue('--beam-hue-base')).toBe('14deg');
    expect(blockedBeam.style.getPropertyValue('--beam-hue-base')).toBe('-24deg');
    expect(Number(stalledBeam.style.getPropertyValue('--beam-stroke-opacity'))).toBeGreaterThan(1);

    // Hovering an in-progress card intensifies the beam strength and stroke opacity
    const initialStrength = Number(stalledBeam.style.getPropertyValue('--beam-strength'));
    const initialStrokeOpacity = Number(stalledBeam.style.getPropertyValue('--beam-stroke-opacity'));
    await act(async () => {
      stalledCard.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    const hoveredStrength = Number(stalledBeam.style.getPropertyValue('--beam-strength'));
    const hoveredStrokeOpacity = Number(stalledBeam.style.getPropertyValue('--beam-stroke-opacity'));
    expect(hoveredStrength).toBeGreaterThan(initialStrength);
    expect(hoveredStrokeOpacity).toBeGreaterThan(initialStrokeOpacity);

    // Quick-action button on the stalled card guides directly to chat without toggling details
    const quickGuideBtn = Array.from(stalledBeam.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('去提交')
    );
    expect(quickGuideBtn).toBeDefined();
    await act(async () => {
      quickGuideBtn?.click();
    });
    expect(onGuideToChat).toHaveBeenCalledTimes(1);
    expect(onGuideToChat.mock.calls[0][0].id).toBe('step-stalled');

    // Clicking the station roundel expands the detail panel
    const stalledRoundel = container.querySelector('[title*="区段缓行"]') as HTMLElement;
    expect(stalledRoundel).not.toBeNull();
    await act(async () => {
      stalledRoundel.click();
    });
    expect(onHighlightStep).toHaveBeenCalledWith('step-stalled');
    const detailSection = container.querySelector('[aria-label="节点详情"]') as HTMLElement | null;
    expect(detailSection).not.toBeNull();
    expect(stalledCard.parentElement?.contains(detailSection)).toBe(true);

    // Inline detail layout should avoid clipped inner scrollboxes and nested rounded-lg bordered sub-cards
    expect(detailSection?.querySelector('.max-h-\\[320px\\]')).toBeNull();
    expect(detailSection?.querySelector('.rounded-lg.border')).toBeNull();
    expect(detailSection?.textContent).toContain('节拍与耗时');
    expect(detailSection?.textContent).toContain('36h / 24h');
    expect(detailSection?.textContent).toContain('+12h 超时');

    const collapseBtn = detailSection?.querySelector('[aria-label="关闭节点详情"]') as HTMLButtonElement | null;
    expect(collapseBtn).not.toBeNull();
    await act(async () => {
      collapseBtn?.click();
    });
    expect(container.querySelector('[aria-label="节点详情"]')).toBeNull();

    await act(async () => root.unmount());
    container.remove();
  });

  it('auto-folds consecutive completed lead-in steps and keeps remaining steps readable', async () => {
    const wf = makeWorkflow();
    wf.steps = [
      {
        id: 'hist-1',
        index: 1,
        title: '发起诉讼立项',
        nodeType: 'HUMAN',
        assigneeName: '孙悦',
        assigneeRole: '法务经理',
        isMyStep: false,
        status: 'completed',
        completedAt: '11-08 10:20',
      },
      {
        id: 'hist-2',
        index: 2,
        title: '账龄违约金测算',
        nodeType: 'AI',
        assigneeName: '法脉 AI',
        assigneeRole: 'AI 引擎',
        isMyStep: false,
        status: 'completed',
        completedAt: '11-08 10:22',
      },
      {
        id: 'hist-3',
        index: 3,
        title: '诉讼策略审批',
        nodeType: 'HUMAN',
        assigneeName: '陈岚',
        assigneeRole: '风控总监',
        isMyStep: false,
        status: 'completed',
        completedAt: '11-11 17:45',
      },
      {
        ...wf.steps[2],
        id: 'curr-4',
        index: 4,
      },
      {
        ...wf.steps[5],
        id: 'next-5',
        index: 5,
      },
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<VerticalMetroTimeline workflow={wf} role="manager" />);
    });

    // 01-03 are auto-folded into a compact history summary while 04 and 05 render normally
    expect(container.querySelector('[data-step-id="hist-1"]')).toBeNull();
    expect(container.querySelector('[data-step-id="hist-2"]')).toBeNull();
    expect(container.querySelector('[data-step-id="hist-3"]')).toBeNull();
    expect(container.querySelector('[data-step-id="curr-4"]')).not.toBeNull();
    expect(container.querySelector('[data-step-id="next-5"]')).not.toBeNull();
    expect(container.textContent).toContain('已过站 01–03');
    expect(container.textContent).toContain('滞站 36h');

    // Expanding history reveals 01-03, and folding hides them again
    const expandTrigger = Array.from(container.querySelectorAll('[role="button"]')).find((el) =>
      (el.textContent ?? '').includes('展开历史')
    ) as HTMLElement | undefined;
    expect(expandTrigger).toBeDefined();
    await act(async () => {
      expandTrigger?.click();
    });
    expect(container.querySelector('[data-step-id="hist-1"]')).not.toBeNull();
    expect(container.querySelector('[data-step-id="hist-2"]')).not.toBeNull();
    expect(container.querySelector('[data-step-id="hist-3"]')).not.toBeNull();

    const collapseTrigger = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('收起历史')
    );
    expect(collapseTrigger).toBeDefined();
    await act(async () => {
      collapseTrigger?.click();
    });
    expect(container.querySelector('[data-step-id="hist-1"]')).toBeNull();

    await act(async () => root.unmount());
    container.remove();
  });
});
