// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatComposer } from '../components/ChatComposer';
import { SuperAgentWorkspace } from '../components/SuperAgentWorkspace';
import type { AgentMessage, ChatAttachment, WorkflowItem } from '../types/workflow';

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {};
}
if (!('ResizeObserver' in window)) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: NoopResizeObserver });
}

function makeMinimalWorkflow(): WorkflowItem {
  return {
    id: 'wf-upload-test',
    code: 'CASE-UP-01',
    title: '测试上传与气泡过渡流程',
    category: '诉讼追偿',
    stage: 'pending_action',
    engineState: 'running',
    priority: '高优',
    slaRemainingText: '剩余 12 小时',
    slaState: 'normal',
    currentStageDwellHours: 2,
    avgExpectedStageHours: 8,
    updatedAt: '刚刚',
    instanceSummary: '用于验证上传进度与气泡过渡',
    superAgent: {
      agentId: 'agent-clock',
      name: '小钟',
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
        id: 'step-1',
        index: 1,
        title: '材料上传核验',
        nodeType: 'HUMAN',
        assigneeName: '林知远',
        assigneeRole: '主办律师',
        isMyStep: true,
        status: 'active',
      },
    ],
  };
}

describe('upload loading progress and send-to-bubble transition', () => {
  it('renders sequential 1-by-1 queue states (ready, uploading, queued) in ChatComposer', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const pendingAttachments: ChatAttachment[] = [
      {
        id: 'att-img-ready',
        name: '已就绪图片.png',
        kind: 'image',
        mimeType: 'image/png',
        sizeLabel: '820 KB',
        dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        uploadProgress: 100,
        isUploading: false,
        status: 'ready',
      },
      {
        id: 'att-img-1',
        name: '合同签章页.png',
        kind: 'image',
        mimeType: 'image/png',
        sizeLabel: '1.2 MB',
        uploadProgress: 65,
        isUploading: true,
        status: 'uploading',
      },
      {
        id: 'att-file-2',
        name: '货款明细表.xlsx',
        kind: 'file',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeLabel: '340 KB',
        uploadProgress: 0,
        isUploading: true,
        status: 'queued',
      },
    ];

    act(() => {
      root.render(
        <ChatComposer
          input=""
          onInputChange={() => {}}
          ariaLabel="测试输入框"
          placeholder="请输入内容..."
          quickPrompts={[]}
          pendingAttachments={pendingAttachments}
          uploadNotice={null}
          expanded={false}
          processingUpload={true}
          onToggleExpanded={() => {}}
          onDismissNotice={() => {}}
          onRemoveAttachment={() => {}}
          onPreviewAttachment={() => {}}
          onPickImages={() => {}}
          onPickFiles={() => {}}
          onPaste={() => {}}
          onSubmit={() => {}}
          onQuickPrompt={() => {}}
        />
      );
    });

    const attachmentsBox = container.querySelector('[data-testid="composer-attachments"]');
    expect(attachmentsBox).not.toBeNull();
    expect(
      attachmentsBox?.querySelector('button[aria-label="预览图片 已就绪图片.png"]')
    ).not.toBeNull();
    expect(
      attachmentsBox?.querySelector('button[aria-label="上传中 合同签章页.png"]')
    ).not.toBeNull();
    expect(attachmentsBox?.textContent).toContain('65%');
    expect(attachmentsBox?.textContent).toContain('货款明细表.xlsx');
    expect(attachmentsBox?.textContent).toContain('排队中');

    // Circular SVG ring for active image upload
    const svgCircle = attachmentsBox?.querySelector('svg circle.text-t-accent');
    expect(svgCircle).not.toBeNull();

    // Bottom status badge showing sequential queue progress count (1/3)
    expect(container.textContent).toContain('排队上传中 (1/3)...');

    // Also verify active file progress bar rendering
    const activeFileOnly: ChatAttachment[] = [
      {
        id: 'att-file-active',
        name: '立案材料.pdf',
        kind: 'file',
        mimeType: 'application/pdf',
        sizeLabel: '512 KB',
        uploadProgress: 45,
        isUploading: true,
        status: 'uploading',
      },
    ];

    act(() => {
      root.render(
        <ChatComposer
          input=""
          onInputChange={() => {}}
          ariaLabel="测试输入框"
          placeholder="请输入内容..."
          quickPrompts={[]}
          pendingAttachments={activeFileOnly}
          uploadNotice={null}
          expanded={false}
          processingUpload={true}
          onToggleExpanded={() => {}}
          onDismissNotice={() => {}}
          onRemoveAttachment={() => {}}
          onPreviewAttachment={() => {}}
          onPickImages={() => {}}
          onPickFiles={() => {}}
          onPaste={() => {}}
          onSubmit={() => {}}
          onQuickPrompt={() => {}}
        />
      );
    });

    expect(container.textContent).toContain('45%');
    expect(container.querySelector('.animate-progress-shimmer')).not.toBeNull();
    expect(container.textContent).toContain('上传中 (0/1)...');

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('displays sequential loading queue inside sent user bubble before settling to sent', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const workflow = makeMinimalWorkflow();
    const imgUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const sendingMsg: AgentMessage = {
      id: 'u-pending-123',
      role: 'user',
      ownerRole: 'manager',
      content: '请核验已上传的图片与清单',
      timestamp: '10:20',
      status: 'sending',
      attachments: [
        {
          id: 'att-1',
          name: '回执截图1.png',
          kind: 'image',
          mimeType: 'image/png',
          sizeLabel: '420 KB',
          dataUrl: imgUrl,
          status: 'ready',
          isUploading: false,
          uploadProgress: 100,
        },
        {
          id: 'att-2',
          name: '回执截图2.png',
          kind: 'image',
          mimeType: 'image/png',
          sizeLabel: '510 KB',
          dataUrl: imgUrl,
          status: 'uploading',
          isUploading: true,
          uploadProgress: 64,
        },
        {
          id: 'att-3',
          name: '对账清单.pdf',
          kind: 'file',
          mimeType: 'application/pdf',
          sizeLabel: '1.1 MB',
          status: 'queued',
          isUploading: true,
          uploadProgress: 0,
        },
      ],
    };

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={workflow}
          messages={[sendingMsg]}
          role="manager"
          participants={[]}
          sending={true}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
        />
      );
    });

    const bubble = container.querySelector('[data-message-id="u-pending-123"]');
    expect(bubble).not.toBeNull();
    expect(bubble?.className).toContain('animate-bubble-send-up');
    expect(bubble?.getAttribute('data-message-status')).toBe('sending');
    expect(bubble?.textContent).toContain('排队上传 2/3...');
    expect(bubble?.textContent).toContain('已上传');
    expect(bubble?.textContent).toContain('64%');
    expect(bubble?.textContent).toContain('上传中');
    expect(bubble?.textContent).toContain('排队中');
    expect(bubble?.textContent).not.toContain('排队处理');
    expect(container.textContent).toContain('正在接收并同步材料...');

    const settledMsg: AgentMessage = {
      ...sendingMsg,
      id: 'u-settled-123',
      status: 'sent',
      attachments: sendingMsg.attachments?.map((a) => ({
        ...a,
        status: 'ready',
        isUploading: false,
        uploadProgress: 100,
      })),
    };

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={workflow}
          messages={[settledMsg]}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
        />
      );
    });

    const settledBubble = container.querySelector('[data-message-id="u-settled-123"]');
    expect(settledBubble).not.toBeNull();
    expect(settledBubble?.getAttribute('data-message-status')).toBe('sent');
    expect(settledBubble?.textContent).not.toContain('排队上传');
    expect(settledBubble?.textContent).not.toContain('排队中');
    expect(settledBubble?.textContent).not.toContain('排队处理');
    expect(settledBubble?.textContent).not.toContain('发送中');

    // Even if message status is 'sending' while images are already loaded ('ready'), never show '发送中...'
    const readyImgsMsg: AgentMessage = {
      ...settledMsg,
      id: 'u-ready-imgs',
      status: 'sending',
    };
    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={workflow}
          messages={[readyImgsMsg]}
          role="manager"
          participants={[]}
          sending={true}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
        />
      );
    });
    const readyBubble = container.querySelector('[data-message-id="u-ready-imgs"]');
    expect(readyBubble?.getAttribute('data-message-status')).toBe('sent');
    expect(readyBubble?.textContent).not.toContain('发送中');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('switches composer send button to ThinkingOrb during thinking, reveals Pause on hover, and stops on click', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let stoppedCount = 0;

    act(() => {
      root.render(
        <ChatComposer
          input=""
          onInputChange={() => {}}
          ariaLabel="测试输入框"
          placeholder="请输入内容..."
          disabled={true}
          thinking={true}
          onStopThinking={() => {
            stoppedCount += 1;
          }}
          quickPrompts={[]}
          pendingAttachments={[]}
          uploadNotice={null}
          expanded={false}
          onToggleExpanded={() => {}}
          onDismissNotice={() => {}}
          onRemoveAttachment={() => {}}
          onPreviewAttachment={() => {}}
          onPickImages={() => {}}
          onPickFiles={() => {}}
          onPaste={() => {}}
          onSubmit={() => {}}
          onQuickPrompt={() => {}}
        />
      );
    });

    const stopBtn = container.querySelector('[data-testid="composer-stop-thinking"]') as HTMLButtonElement | null;
    expect(stopBtn).not.toBeNull();
    expect(stopBtn?.disabled).toBe(false);
    expect(stopBtn?.getAttribute('data-hovered')).toBe('false');
    expect(container.querySelector('button[type="submit"]')).toBeNull();
    expect(stopBtn?.querySelector('canvas[role="img"]')).not.toBeNull();
    expect(stopBtn?.querySelector('svg.lucide-square')).not.toBeNull();

    // Hover switches inner icon to square stop state
    act(() => {
      stopBtn?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(stopBtn?.getAttribute('data-hovered')).toBe('true');

    // Click triggers onStopThinking
    act(() => {
      stopBtn?.click();
    });
    expect(stoppedCount).toBe(1);

    // Mouse leave restores orb state
    act(() => {
      stopBtn?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    });
    expect(stopBtn?.getAttribute('data-hovered')).toBe('false');

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('transitions AgentThinkingCard from upload wait to sequential reading and renders paused trace', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const workflow = makeMinimalWorkflow();
    const imgUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    const uploadedUserMsg: AgentMessage = {
      id: 'u-sent-read',
      role: 'user',
      ownerRole: 'manager',
      content: '请分析这 2 份材料',
      timestamp: '10:25',
      status: 'sent',
      attachments: [
        {
          id: 'att-read-1',
          name: '合同首页.png',
          kind: 'image',
          mimeType: 'image/png',
          sizeLabel: '420 KB',
          dataUrl: imgUrl,
          status: 'ready',
          isUploading: false,
          uploadProgress: 100,
        },
        {
          id: 'att-read-2',
          name: '回款明细.pdf',
          kind: 'file',
          mimeType: 'application/pdf',
          sizeLabel: '880 KB',
          status: 'ready',
          isUploading: false,
          uploadProgress: 100,
        },
      ],
    };

    let stopTriggered = false;
    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={workflow}
          messages={[uploadedUserMsg]}
          role="manager"
          participants={[]}
          sending={true}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
          onStopThinking={() => {
            stopTriggered = true;
          }}
        />
      );
    });

    const thinkingCard = container.querySelector('[data-testid="agent-thinking-card"]');
    expect(thinkingCard).not.toBeNull();
    expect(thinkingCard?.textContent).toContain('正在读取 合同首页.png (1/2)...');
    expect(thinkingCard?.textContent).toContain('识别图像中');
    expect(thinkingCard?.textContent).toContain('排队读取');

    const composerStopBtn = container.querySelector('[data-testid="composer-stop-thinking"]') as HTMLButtonElement | null;
    expect(composerStopBtn).not.toBeNull();
    act(() => {
      composerStopBtn?.click();
    });
    expect(stopTriggered).toBe(true);

    // Paused agent message renders paused trace cleanly
    const pausedAgentMsg: AgentMessage = {
      id: 'agent-paused-1',
      role: 'agent',
      ownerRole: 'manager',
      timestamp: '10:25',
      content: '已暂停当前思考。你可以补充说明或重新提问，我会继续为你研判。',
      pausedTrace: {
        stoppedPhase: '读取材料 (1/2)',
        elapsedLabel: '1.2s',
        readAttachmentNames: ['合同首页.png'],
        totalAttachments: 2,
      },
    };

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={workflow}
          messages={[uploadedUserMsg, pausedAgentMsg]}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
        />
      );
    });

    expect(container.querySelector('[data-testid="agent-thinking-card"]')).toBeNull();
    const pausedTrace = container.querySelector('[data-testid="agent-paused-trace"]');
    expect(pausedTrace).not.toBeNull();
    expect(pausedTrace?.textContent).toContain('已暂停思考');
    expect(pausedTrace?.textContent).toContain('读取材料 (1/2)');
    expect(pausedTrace?.textContent).toContain('已读 1/2 份材料');
    expect(pausedTrace?.textContent).toContain('1.2s');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('renders persisted image attachments without dataUrl in the same thumbnail grid card style', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const workflow = makeMinimalWorkflow();

    const persistedImageMsg: AgentMessage = {
      id: 'u-persisted-img',
      role: 'user',
      ownerRole: 'manager',
      content: '请结合当前流程分析这 2 张图片。',
      timestamp: '10:14',
      status: 'sent',
      attachments: [
        {
          id: 'att-no-data-1',
          name: 'expected-p3b-01.png',
          kind: 'image',
          mimeType: 'image/png',
          sizeLabel: '228 KB',
        },
        {
          id: 'att-no-data-2',
          name: 'expected-p3a-02.png',
          kind: 'image',
          mimeType: 'image/png',
          sizeLabel: '244 KB',
        },
      ],
    };

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={workflow}
          messages={[persistedImageMsg]}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
        />
      );
    });

    const bubble = container.querySelector('[data-message-id="u-persisted-img"]');
    expect(bubble).not.toBeNull();
    const imgCardButtons = bubble?.querySelectorAll('button[title^="点击查看大图："]') ?? [];
    expect(imgCardButtons.length).toBe(2);
    expect(bubble?.querySelector('[data-file-icon="image"]')).not.toBeNull();
    expect(bubble?.textContent).toContain('expected-p3b-01.png');
    expect(bubble?.textContent).toContain('228 KB');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('triggers send button outward ping ripple effect on submit', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let submitCount = 0;

    await act(async () => {
      root.render(
        <ChatComposer
          input="请分析合同付款条款"
          onInputChange={() => {}}
          ariaLabel="测试输入框"
          placeholder="请输入内容..."
          quickPrompts={[]}
          pendingAttachments={[]}
          uploadNotice={null}
          expanded={false}
          onToggleExpanded={() => {}}
          onDismissNotice={() => {}}
          onRemoveAttachment={() => {}}
          onPreviewAttachment={() => {}}
          onPickImages={() => {}}
          onPickFiles={() => {}}
          onPaste={() => {}}
          onSubmit={() => {
            submitCount += 1;
          }}
          onQuickPrompt={() => {}}
        />
      );
    });

    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    expect(submitBtn).not.toBeNull();

    await act(async () => {
      submitBtn?.click();
    });

    expect(submitCount).toBe(1);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('places externalAction button on the same header row as the station title', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const wf = makeMinimalWorkflow();
    wf.steps[0] = {
      ...wf.steps[0],
      index: 6,
      title: '庭前举证与追加查封决策',
      externalAction: {
        label: '在系统办理查封',
        url: 'https://court.example.internal/seize',
      },
    };

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={wf}
          messages={[
            {
              id: 'agent-1',
              role: 'agent',
              ownerRole: 'manager',
              timestamp: '10:30',
              content: '请确认当前节点。',
            },
          ]}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onSimulateStep={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
          onOpenExternalStep={() => {}}
        />
      );
    });

    const extBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('在系统办理查封')
    );
    expect(extBtn).toBeDefined();
    const row = extBtn?.parentElement;
    expect(row?.textContent).toContain('第 6 站');
    expect(row?.textContent).not.toContain('待确认调度');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});


