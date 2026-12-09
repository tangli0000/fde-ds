import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { AgentMessage, ChatAttachment, WorkflowItem } from '../types/workflow';
import { mockApi } from './api';

import { DEMO_STATE_VERSION, getCurrentRole, getCurrentUser, getWorkbenchOverview } from './store';

const post = <T,>(url: string, body: unknown) =>
  mockApi<T>(url, { method: 'POST', body: JSON.stringify(body) });

const switchRole = (role: 'manager' | 'executor' | 'approver') =>
  post<{ role: string; currentUser: { name: string } }>('/api/session/switch-role', { role });

describe('demo role session', () => {
  beforeEach(async () => {
    await switchRole('manager');
  });

  it('switches the active user and persists the role', async () => {
    const res = await switchRole('executor');
    expect(res.role).toBe('executor');
    expect(res.currentUser.name).toBe('林知远');
    expect(getCurrentRole()).toBe('executor');
    expect(getCurrentUser().id).toBe('emp-lin');
  });

  it('projects overview counts by role without exceeding the manager scope', async () => {
    const managerTotal = getWorkbenchOverview().myTotalCount;
    await switchRole('executor');
    const executorTotal = getWorkbenchOverview().myTotalCount;
    await switchRole('approver');
    const approverTotal = getWorkbenchOverview().myTotalCount;
    expect(executorTotal).toBeGreaterThan(0);
    expect(executorTotal).toBeLessThanOrEqual(managerTotal);
    expect(approverTotal).toBeGreaterThan(0);
    expect(approverTotal).toBeLessThanOrEqual(managerTotal);
  });

  it('rejects executor-only completion when acting as manager', async () => {
    await expect(
      post('/api/workflows/wf-0918/complete-step', { formData: {}, attachments: [] })
    ).rejects.toThrow('请切换为执行者');
  });

  it('rejects approval actions from non-approver roles', async () => {
    await switchRole('executor');
    await expect(
      post('/api/workflows/wf-0918/engine-transition', { action: 'approve' })
    ).rejects.toThrow('无权执行');
  });

  it('ignores forged role in request body', async () => {
    await expect(
      post('/api/workflows/wf-0918/complete-step', { role: 'executor', formData: {}, attachments: [] })
    ).rejects.toThrow('请切换为执行者');
  });

  it('lets the approver see and approve a workflow waiting on an executor submission', async () => {
    await switchRole('approver');
    const detail = await mockApi<{ workflow: { steps: { status: string; title: string }[] } }>(
      '/api/workflows/wf-0945',
      undefined
    );
    expect(detail.workflow.steps.some((s) => s.status === 'awaiting_approval')).toBe(true);
    const res = await post<{ overview: unknown }>('/api/workflows/wf-0945/approve-next', {
      decision: 'approve',
    });
    expect(res.overview).toBeTruthy();
  });

  it('lets the approver pre-review a station that has not reached her yet', async () => {
    await switchRole('approver');
    const res = await post<{ detail: { workflow: { steps: Array<{ id: string; status: string; preReview?: { note: string } }> }; messages: Array<{ content: string; ownerRole?: string }> } }>(
      '/api/workflows/wf-0918/pre-review',
      { stepId: 'lit-s7', note: '调解底线不低于回款的 70%，分期不超过 3 期。' }
    );
    const station = res.detail.workflow.steps.find((step) => step.id === 'lit-s7');
    expect(station?.preReview?.note).toContain('70%');
    // Pre-review is a record, not an approval: the station keeps waiting for the executor.
    expect(station?.status).toBe('pending');
    const last = res.detail.messages[res.detail.messages.length - 1];
    expect(last.ownerRole).toBe('approver');
    expect(last.content).toContain('预审意见');
  });

  it('rejects pre-review from a non-approver identity', async () => {
    await expect(
      post('/api/workflows/wf-0918/pre-review', { stepId: 'lit-s7', note: '先看看' })
    ).rejects.toThrow('只有审批人');
  });

  it('rejects a second delivery submit for the same station', async () => {
    await post('/api/workflows/reset', {});
    await switchRole('executor');
    await post('/api/workflows/wf-0918/complete-step', { formData: {}, attachments: [] });
    await expect(
      post('/api/workflows/wf-0918/complete-step', { formData: {}, attachments: [] })
    ).rejects.toThrow('当前没有待你交付的节点');
  });

  it('opens the next execution station for its owner after an approval', async () => {
    await post('/api/workflows/reset', {});
    await switchRole('executor');
    await post('/api/workflows/wf-0918/complete-step', { formData: {}, attachments: [] });
    await switchRole('approver');
    await post('/api/workflows/wf-0918/approve-next', { comment: '同意' });

    const detail = await mockApi<{
      workflow: { stage: string; steps: Array<{ index: number; status: string; isMyStep: boolean }> };
    }>('/api/workflows/wf-0918', undefined);
    const nextStation = detail.workflow.steps.find((step) => step.index === 8);
    expect(nextStation?.status).toBe('active');
    expect(nextStation?.isMyStep).toBe(false);
    expect(detail.workflow.stage).toBe('pending_action');
  });

  it('persists demo state after mutations and clears it on reset', async () => {
    await switchRole('executor');
    const stored = window.localStorage.getItem('flowpulse_demo_state');
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored as string).version).toBe(DEMO_STATE_VERSION);

    await post('/api/workflows/reset', {});
    expect(window.localStorage.getItem('flowpulse_demo_state')).toBeNull();
  });
});

describe('demo state restore after reload', () => {
  it('restores a manager engine change after the module is reloaded', async () => {
    await switchRole('manager');
    const before = JSON.stringify(
      (await mockApi<{ workflow: unknown }>('/api/workflows/wf-0918', undefined)).workflow
    );
    await post('/api/workflows/wf-0918/engine-transition', { action: 'pause', reason: '测试暂停' });
    const after = JSON.stringify(
      (await mockApi<{ workflow: unknown }>('/api/workflows/wf-0918', undefined)).workflow
    );
    expect(after).not.toBe(before);

    // Simulate a page reload: re-evaluate store/api modules, which reads localStorage again.
    vi.resetModules();
    const reloaded = await import('./api');
    const restored = await reloaded.mockApi<{ workflow: unknown }>('/api/workflows/wf-0918', undefined);
    expect(JSON.stringify(restored.workflow)).toBe(after);
  });

  it('migrates legacy attachment bubbles once without replacing saved demo data', async () => {
    const key = 'flowpulse_demo_state';
    const workflowId = 'wf-0918';
    const { workflow } = await mockApi<{ workflow: WorkflowItem }>(`/api/workflows/${workflowId}`, undefined);
    const file: ChatAttachment = {
      id: 'file-1', name: '证据材料.pdf', kind: 'file', mimeType: 'application/pdf', sizeLabel: '6 MB',
    };
    const image: ChatAttachment = {
      id: 'image-1', name: '签收.png', kind: 'image', mimeType: 'image/png', sizeLabel: '1 MB',
    };
    const stamp = { ownerRole: 'approver', timestamp: '17:25' } as const;
    const oldText = `已上传 1 个附件（${file.name}），请帮我核验分析。`;
    const manualText = `请核对 ${file.name} 第 2 页。`;
    const nodeReply = '当前节点为「诉讼策略与预算审批」，可回复“确认完成/暂停/恢复/回退/催办”执行操作。';
    const chats: AgentMessage[] = [
      { ...stamp, id: 'u-1', role: 'user', content: oldText, attachments: [file] },
      { ...stamp, id: 'a-1', role: 'agent', interactiveCard: 'approver_decision',
        content: `已收到附件：${file.name}。旧版助手 已收到你的消息：已上传 1 个附件（${file.name}），请帮我核验分析！${nodeReply}` },
      { ...stamp, id: 'u-2', role: 'user', content: manualText, attachments: [file] },
      { ...stamp, id: 'a-2', role: 'agent', content: `已收到附件：${file.name}。已生成审批催办卡片。` },
      { ...stamp, id: 'u-3', role: 'user', content: '已上传 1 张图片，请结合当前流程帮我识别并分析。', attachments: [image] },
      { ...stamp, id: 'a-3', role: 'agent', content: '已将签收凭证归档。' },
      { ...stamp, id: 'u-4', role: 'user', content: `已上传 1 份附件（${file.name}），请帮我识别并预填发起流程字段。`, attachments: [file] },
      { ...stamp, id: 'a-4', role: 'agent', content: '已预填发起流程 3 个字段。' },
    ];
    const { groups } = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    expect(groups.length).toBeGreaterThan(0);
    const legacy = { version: 2, workflows: [workflow], chats: { [workflowId]: chats }, groups };
    const expected = [
      { ...chats[0], content: '请核验这 1 份材料。' },
      { ...chats[1], content: `已收到 1 个附件。${nodeReply}` },
      chats[2],
      { ...chats[3], content: '已收到 1 个附件。已生成审批催办卡片。' },
      { ...chats[4], content: '请结合当前流程分析这 1 张图片。' },
      chats[5],
      { ...chats[6], content: '请识别这 1 份附件并预填发起流程字段。' },
      chats[7],
    ];
    window.localStorage.setItem(key, JSON.stringify(legacy));

    vi.resetModules();
    const migrated = await import('./store');
    expect(migrated.getChatHistory(workflowId)).toEqual(expected);
    expect(JSON.parse(window.localStorage.getItem(key) ?? '{}')).toEqual({
      ...legacy, version: 3, chats: { [workflowId]: expected },
    });

    const write = vi.spyOn(window.localStorage, 'setItem');
    try {
      vi.resetModules();
      const reloaded = await import('./store');
      expect(reloaded.getChatHistory(workflowId)).toEqual(expected);
      expect(write).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
    }
  });
});
