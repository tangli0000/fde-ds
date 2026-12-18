// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { H5TaskGuide } from '../components/H5TaskGuide';
import type {
  SupervisionCardMessage,
  WorkflowItem,
  WorkflowSummaryItem,
} from '../types/workflow';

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

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeSampleWorkflow(myStepCompleted = false): WorkflowItem {
  return {
    id: 'wf-wechat-demo',
    code: 'CASE-2026-8801',
    title: '苏州高新精密设备有限公司超长欠款诉讼案件专项推进',
    category: '法务诉讼',
    superAgent: {
      agentId: 'agent-clock',
      name: '小律',
      title: '诉讼推进专员',
      processType: '诉讼主流程',
      persona: '协助推进案件',
      quickPrompts: [],
    },
    priority: '高优',
    stage: 'blocked',
    engineState: 'running',
    slaState: 'overdue',
    slaRemainingText: '已超期 12h',
    currentStageDwellHours: 36,
    avgExpectedStageHours: 24,
    instanceSummary: '当前卡点在 007 补件核验。',
    metrics: [
      { label: '欠款金额', value: '¥38,500', highlight: 'critical' },
      { label: '当前节点', value: '007 补件核验', highlight: 'warning' },
    ],
    h5Fields: [
      {
        key: 'remark',
        label: '办理回执说明',
        type: 'text',
        defaultValue: '已补齐身份证背面与退场单',
        required: true,
      },
    ],
    steps: [
      {
        id: 'st-1',
        index: 1,
        stageTag: '001',
        title: '发起诉讼申请',
        nodeType: 'HUMAN',
        assigneeName: '陈业务',
        assigneeRole: '业务经理',
        isMyStep: false,
        status: 'completed',
      },
      {
        id: 'st-2',
        index: 2,
        stageTag: '007',
        title: '立案前补件核验',
        nodeType: 'HUMAN',
        assigneeName: '王律师',
        assigneeRole: '外聘律所',
        isMyStep: true,
        status: myStepCompleted ? 'completed' : 'blocked',
        completedAt: myStepCompleted ? '今天 10:20' : undefined,
        outputSummary: myStepCompleted ? '全部补件已通过初核' : undefined,
      },
      {
        id: 'st-3',
        index: 3,
        stageTag: '010',
        title: '法院正式立案',
        nodeType: 'HUMAN',
        assigneeName: '李专员',
        assigneeRole: '总部法务',
        isMyStep: false,
        status: 'pending',
      },
    ],
    anomaly: {
      active: true,
      severity: 'critical',
      title: '缺少退场单客户签字页',
      detail: '需尽快补充',
      detectedAt: '今天 09:00',
      suggestedAction: '联系业务经理补件',
    },
    autoReminderLog: ['今天 09:30 · 系统已自动提醒 @王律师 核验补件材料。'],
    updatedAt: '今天 10:15',
  };
}

const sampleSummaries: WorkflowSummaryItem[] = [
  {
    id: 'wf-wechat-demo',
    code: 'CASE-2026-8801',
    title: '苏州高新精密设备有限公司超长欠款诉讼案件专项推进',
    category: '法务诉讼',
    stage: 'blocked',
    priority: '高优',
    slaRemainingText: '已超期 12h',
    slaState: 'overdue',
    currentStageDwellHours: 36,
    avgExpectedStageHours: 24,
    updatedAt: '今天 10:15',
    agentId: 'agent-clock',
    agentName: '小律',
    totalSteps: 3,
    completedSteps: 1,
    progressPercent: 33,
    currentStepIndex: 2,
    currentStepTitle: '立案前补件核验',
    currentStepOwner: '王律师',
    anomalyTitle: '缺少退场单客户签字页',
  },
];

const sampleGroupMessages: SupervisionCardMessage[] = [
  {
    id: 'gm-1',
    channel: 'wechat',
    groupName: '小律 · CASE-2026-8801 推进群',
    workflowId: 'wf-wechat-demo',
    workflowCode: 'CASE-2026-8801',
    workflowTitle: '苏州高新精密设备有限公司超长欠款诉讼案件专项推进',
    senderAgentName: '小律',
    cardType: 'supervision',
    headline: '补件超期催办提醒',
    summary: '请在今日 18:00 前于擎天智流系统上传补件凭证。',
    currentStepTitle: '立案前补件核验',
    assigneeMention: '@王律师',
    slaText: '已超期 12h',
    severity: 'critical',
    h5ActionLabel: '进入小程序办理页',
    timestamp: '今天 09:50',
  },
];

describe('WeChat Mobile Preview module (P0-P2)', () => {
  it('renders mobile WeChat device shell with in-phone transitions between chat, group info, oral guard, and Mini-Program manager desk', async () => {
    const wf = makeSampleWorkflow(false);
    const onSendReminder = vi.fn(async () => {});
    const onSwitchRole = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <H5TaskGuide
          workflow={wf}
          role="manager"
          workflows={sampleSummaries}
          groupMessages={sampleGroupMessages}
          onSelectWorkflow={() => {}}
          onSwitchRole={onSwitchRole}
          onSendReminder={onSendReminder}
          onCompleteStep={async () => {}}
          onApproveNext={async () => {}}
          onBackToKanban={() => {}}
        />
      );
    });

    // Slim left preview picker + centered mobile phone shell starting on 'chat'
    expect(container.querySelector('[data-testid="wechat-session-list"]')).not.toBeNull();
    const phone = container.querySelector('[data-testid="wechat-mobile-device"]');
    expect(phone?.getAttribute('data-phone-screen')).toBe('chat');
    expect(container.querySelector('[data-testid="wechat-group-title"]')?.textContent).toContain(
      '(4)'
    );

    // Lightweight reminder card in WeChat chat (no embedded <form> in chat bubble)
    const reminderCard = container.querySelector('[data-testid="wechat-reminder-card"]');
    expect(reminderCard).not.toBeNull();
    expect(reminderCard?.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('补件超期催办提醒');

    // Oral confirmation boundary guard works inside mobile chat input
    const oralInput = container.querySelector(
      '[data-testid="wechat-oral-input"]'
    ) as HTMLInputElement;
    const oralSend = container.querySelector(
      '[data-testid="wechat-oral-send"]'
    ) as HTMLButtonElement;
    await act(async () => {
      setInputValue(oralInput, '好的我同意，材料发群里了');
    });
    await act(async () => {
      oralSend.click();
    });
    const guardNotice = container.querySelector('[data-testid="wechat-oral-guard-notice"]');
    expect(guardNotice).not.toBeNull();
    expect(guardNotice?.textContent).toContain('不计入正式审批或交付事实');

    // Click ··· opens in-phone Group Info screen
    const infoBtn = container.querySelector(
      '[data-testid="wechat-group-info-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      infoBtn.click();
    });
    expect(phone?.getAttribute('data-phone-screen')).toBe('group_info');
    const infoScreen = container.querySelector('[data-testid="wechat-group-info-drawer"]');
    expect(infoScreen?.textContent).toContain('王律师');
    expect(infoScreen?.textContent).toContain('群公告');

    // Return to chat and open Mini-Program official screen via reminder card CTA
    const backFromInfo = infoScreen?.querySelector('button') as HTMLButtonElement;
    await act(async () => {
      backFromInfo.click();
    });
    expect(phone?.getAttribute('data-phone-screen')).toBe('chat');

    const openMpBtn = container.querySelector(
      '[data-testid="wechat-open-h5-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      openMpBtn.click();
    });
    expect(phone?.getAttribute('data-phone-screen')).toBe('miniprogram');

    // Manager supervision desk inside Mini-Program screen pushes reminder and returns to chat
    expect(container.querySelector('[data-testid="h5-manager-supervision"]')).not.toBeNull();
    const remindInput = container.querySelector(
      '[data-testid="h5-manager-remind-input"]'
    ) as HTMLTextAreaElement;
    const remindBtn = container.querySelector(
      '[data-testid="h5-manager-remind-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      setInputValue(remindInput, '请今天下午前上传签字页');
    });
    await act(async () => {
      remindBtn.click();
    });
    expect(onSendReminder).toHaveBeenCalledWith('wf-wechat-demo', '请今天下午前上传签字页');
    expect(phone?.getAttribute('data-phone-screen')).toBe('chat');

    // Perspective switcher works
    const approverSwitch = container.querySelector(
      '[data-testid="wechat-role-switch-approver"]'
    ) as HTMLButtonElement;
    await act(async () => {
      approverSwitch.click();
    });
    expect(onSwitchRole).toHaveBeenCalledWith('approver');

    await act(async () => root.unmount());
    container.remove();
  });

  it('converges completed executor step into a read-only receipt inside the Mini-Program screen', async () => {
    const wfDone = makeSampleWorkflow(true);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <H5TaskGuide
          workflow={wfDone}
          role="executor"
          onCompleteStep={async () => {}}
          onApproveNext={async () => {}}
          onBackToKanban={() => {}}
        />
      );
    });

    // Click card CTA to enter Mini-Program screen
    const openBtn = container.querySelector(
      '[data-testid="wechat-open-h5-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      openBtn.click();
    });

    const receipt = container.querySelector('[data-testid="h5-executor-completed-receipt"]');
    expect(receipt).not.toBeNull();
    expect(receipt?.textContent).toContain('当前办理站已完成并留痕');
    expect(receipt?.querySelector('input, textarea')).toBeNull();

    await act(async () => root.unmount());
    container.remove();
  });
});
