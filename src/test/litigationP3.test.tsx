// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { H5TaskGuide } from '../components/H5TaskGuide';
import { SuperAgentWorkspace } from '../components/SuperAgentWorkspace';
import { runSuperAgentTurn } from '../mock/agent';
import { mockApi } from '../mock/api';
import { resetLegalState } from '../mock/legal';
import { resetWorkbenchStore } from '../mock/store';
import type {
  LegalCaseRow,
  LegalLedgerRow,
  LegalOverviewPayload,
  LegalRetroPayload,
  WorkflowDetailResponse,
} from '../types/workflow';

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

async function postJson<T>(url: string, body: unknown): Promise<T> {
  return mockApi<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  resetLegalState();
  resetWorkbenchStore();
});

describe('P3 litigation rules: Human-vs-Agent UX, SuperAgent rule Q&A, WeChat boundary, and Legal Cockpit linkage', () => {
  it('emits dual user+agent messages on global exception submission and renders visible human-initiated banner in workspace', async () => {
    const res = await postJson<{
      ok: boolean;
      detail: WorkflowDetailResponse;
    }>('/api/workflows/wf-0918/litigation-action', {
      action: 'global_exception_trigger',
      kind: 'withdraw_suit',
      detail: '客户已承诺全额清偿，经律师同意发起撤诉',
      hearingStarted: true,
    });

    expect(res.ok).toBe(true);
    const msgs = res.detail.messages;
    const lastTwo = msgs.slice(-2);
    expect(lastTwo[0].role).toBe('user');
    expect(lastTwo[0].content).toContain('我提交了');
    expect(lastTwo[0].content).toContain('撤诉');
    expect(lastTwo[1].role).toBe('agent');
    expect(lastTwo[1].content).toContain('已收到');
    expect(lastTwo[1].content).toContain('本人发起');
    expect(lastTwo[1].actionReceipt?.summary).toContain('已受理');

    // Mount workspace and confirm header banner clearly attributes submission to human user
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SuperAgentWorkspace
          workflow={res.detail.workflow}
          messages={res.detail.messages}
          role="manager"
          participants={[]}
          sending={false}
          chatError={null}
          onSendMessage={async () => {}}
          onCompleteStep={async () => {}}
          onEngineTransition={async () => {}}
          onOpenH5={() => {}}
          onQuickSupervise={() => {}}
          onExecuteLitigationAction={async () => ({ ok: true })}
        />
      );
    });

    const banner = container.querySelector(
      '[data-testid="workspace-global-exception-banner"]'
    ) as HTMLButtonElement | null;
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('本人已提交');
    expect(banner?.textContent).toContain('Agent 已校验留痕');

    // Clicking banner opens drawer with clear human-vs-Agent wording
    await act(async () => {
      banner?.click();
    });
    const drawer = container.querySelector('[data-testid="global-exception-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain('由你发起');
    expect(drawer?.textContent).toContain('由我提交');
    expect(drawer?.textContent).toContain('提交人：');

    await act(async () => root.unmount());
    container.remove();
  });

  it('answers litigation rules accurately in SuperAgent and enforces WeChat group boundary in chat and H5 card', async () => {
    const detail = await mockApi<WorkflowDetailResponse>('/api/workflows/wf-0918', undefined);
    const wf = detail.workflow;

    // WeChat boundary rule Q&A
    const wechatRule = await runSuperAgentTurn(
      wf,
      [],
      '微信群能发资料吗？群里口头确认算不算事实？',
      '林知远'
    );
    expect(wechatRule.action).toBe('NONE');
    expect(wechatRule.reply).toContain('不存正式资料');
    expect(wechatRule.reply).toContain('不算正式事实');

    // Explicit supervision card send to WeChat still works AND appends boundary notice
    const wechatSend = await runSuperAgentTurn(wf, [], '请给微信群发送督办推进卡片', '林知远');
    expect(wechatSend.action).toBe('SEND_SUPERVISION_CARD');
    expect(wechatSend.targetChannel).toBe('wechat');
    expect(wechatSend.reply).toContain('不存正式资料');

    // 6000 / 910d / 002 rule Q&A
    const r6000 = await runSuperAgentTurn(wf, [], '6000 分诊和 910 天发律师函会重算吗？', '林知远');
    expect(r6000.action).toBe('NONE');
    expect(r6000.reply).toContain('910 自然日');
    expect(r6000.reply).toContain('严禁向店长展示 6000 阈值与 AI 评分');

    // 005 R7 rule Q&A
    const r005 = await runSuperAgentTurn(wf, [], '005 律所超时未回会自动改派吗？', '林知远');
    expect(r005.action).toBe('NONE');
    expect(r005.reply).toContain('绝不自动改派');

    // 014 judgment vs mediation Q&A
    const r014 = await runSuperAgentTurn(wf, [], '014 调解书和判决书的强执计时一样吗？', '林知远');
    expect(r014.action).toBe('NONE');
    expect(r014.reply).toContain('20 天');
    expect(r014.reply).toContain('3 天缓冲');

    // 025 negative arrears Q&A
    const r025 = await runSuperAgentTurn(wf, [], '025 营收调账什么时候触发，能回滚吗？', '林知远');
    expect(r025.action).toBe('NONE');
    expect(r025.reply).toContain('系统欠款 < 0');
    expect(r025.reply).toContain('按案回滚');

    // 8 pending config items Q&A
    const rPending = await runSuperAgentTurn(wf, [], '目前还有哪些待确认事项？', '林知远');
    expect(rPending.action).toBe('NONE');
    expect(rPending.reply).toContain('8 项待确认事项');
    expect(rPending.reply).toContain('T04');

    // H5TaskGuide renders explicit WeChat group boundary notice
    const h5Container = document.createElement('div');
    document.body.appendChild(h5Container);
    const h5Root = createRoot(h5Container);
    await act(async () => {
      h5Root.render(
        <H5TaskGuide
          workflow={wf}
          role="executor"
          onCompleteStep={async () => {}}
          onApproveNext={async () => {}}
          onBackToKanban={() => {}}
        />
      );
    });
    const notice = h5Container.querySelector('[data-testid="wechat-group-boundary-notice"]');
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('不存正式资料');
    expect(notice?.textContent).toContain('口头确认不算事实');

    await act(async () => h5Root.unmount());
    h5Container.remove();
  });

  it('links live workflow exceptions, 007 supplements, and 025 revenue adjustments into Legal Cockpit overview, retro, and ledger', async () => {
    // 1. Trigger a 007 supplement
    await postJson('/api/workflows/wf-0918/litigation-action', {
      action: 'supplement_007_request',
      missingType: 'exit_sheet_unsigned',
      detail: '缺 HT-2024-0318 退场单第 2 页客户签字，需补充物流签收凭证',
    });

    // 2. Trigger a post-hearing withdrawal global exception
    await postJson('/api/workflows/wf-0918/litigation-action', {
      action: 'global_exception_trigger',
      kind: 'withdraw_suit',
      detail: '开庭后达成全额和解拟撤诉',
      hearingStarted: true,
    });

    // 3. Trigger a 025 negative-arrears revenue adjustment
    await postJson('/api/workflows/wf-1042/litigation-action', {
      action: 'revenue_025_adjust',
      mode: 'execute',
      systemArrears: -2600,
    });

    const cockpit = await mockApi<{
      overview: LegalOverviewPayload;
      cases: LegalCaseRow[];
      retro: LegalRetroPayload;
      ledger: LegalLedgerRow[];
    }>('/api/legal/overview', undefined);

    // Caliber rules reflect WeChat boundary & strict <0 025 rule
    expect(cockpit.overview.caliberRules?.some((r) => r.id === 'cal-wechat')).toBe(true);
    expect(
      cockpit.overview.caliberRules?.find((r) => r.id === 'cal-revenue')?.detail
    ).toContain('<0');

    // Risks include live post-hearing withdrawal
    expect(cockpit.overview.risks.some((r) => r.id === 'rk-ex-withdraw-wf-0918')).toBe(true);

    // Case row reflects live global exception tag
    const case0918 = cockpit.cases.find((c) => c.workflowId === 'wf-0918');
    expect(case0918?.postJudgmentTag).toContain('撤诉');

    // Retro includes live 007-008 supplement count
    expect(
      cockpit.retro.failReasons.some((f) => f.label.includes('007-008 立案前补件往返'))
    ).toBe(true);

    // Ledger audits both human-initiated global exception and Agent 025 adjustment
    expect(cockpit.ledger.some((l) => l.kind === '全局例外' && l.by.includes('本人发起'))).toBe(
      true
    );
    expect(
      cockpit.ledger.some((l) => l.kind === '025 营收调账' && l.amount === 2600)
    ).toBe(true);
  });

  it('auto-expands the target agent group and scrolls Left-2 to the new draft when clicking 发起门店自诉', async () => {
    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<App />);
      });

      for (let i = 0; i < 40 && !container.querySelector('[data-testid="entry-001-store"]'); i += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
        });
      }

      const storeBtn = container.querySelector(
        '[data-testid="entry-001-store"]'
      ) as HTMLButtonElement | null;
      expect(storeBtn).not.toBeNull();

      // Collapse agent-store first to ensure auto-expand also works
      const storeGroupHeaderBtn = container.querySelector(
        '[data-agent-id="agent-store"] button[aria-expanded]'
      ) as HTMLButtonElement | null;
      if (storeGroupHeaderBtn?.getAttribute('aria-expanded') === 'true') {
        await act(async () => {
          storeGroupHeaderBtn.click();
        });
        expect(storeGroupHeaderBtn.getAttribute('aria-expanded')).toBe('false');
      }

      scrollIntoViewSpy.mockClear();
      await act(async () => {
        storeBtn?.click();
      });

      for (let i = 0; i < 40 && !container.querySelector('[data-draft-id]'); i += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
        });
      }
      // Wait one animation frame for scroll effect to run
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40));
      });

      const draftEl = container.querySelector('[data-draft-id]');
      expect(draftEl).not.toBeNull();
      expect(storeGroupHeaderBtn?.getAttribute('aria-expanded')).toBe('true');
      expect(scrollIntoViewSpy).toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
