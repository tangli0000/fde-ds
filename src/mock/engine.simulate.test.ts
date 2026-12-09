import { describe, expect, it, beforeEach } from 'vitest';
import { mockApi } from './api';
import { simulateWorkflowStep } from './engine';
import type { WorkflowItem } from '../types/workflow';

const post = <T,>(url: string, body: unknown) =>
  mockApi<T>(url, { method: 'POST', body: JSON.stringify(body) });

type Detail = {
  workflow: { steps: Array<{ index: number; status: string; nodeType: string }> };
  messages: unknown[];
};

const detail = () => mockApi<Detail>('/api/workflows/wf-0918', undefined);

const simulate = (mode: 'reset_zero' | 'next' | 'jump', targetStep?: number) =>
  post<{ stepIndex: number; parkedAtHuman: boolean }>('/api/workflows/wf-0918/simulate-step', {
    mode,
    targetStep,
  });

function buildWorkflow(): WorkflowItem {
  return {
    id: 'wf-sim-probe',
    steps: [
      { id: 's1', index: 1, title: 'AI 校验', nodeType: 'AI', status: 'pending', assigneeName: '法脉 AI' },
      { id: 's2', index: 2, title: '人工交付', nodeType: 'HUMAN', status: 'pending', assigneeName: '林知远' },
      { id: 's3', index: 3, title: 'AI 归档', nodeType: 'AI', status: 'pending', assigneeName: '法脉 AI' },
    ],
    autoReminderLog: [],
  } as unknown as WorkflowItem;
}

describe('simulation stops at human stations', () => {
  beforeEach(async () => {
    await post('/api/session/switch-role', { role: 'manager' });
  });

  it('parks at the first human station instead of completing it', async () => {
    await simulate('reset_zero');
    const before = await detail();
    const result = await simulate('next');

    expect(result.parkedAtHuman).toBe(true);
    expect(result.stepIndex).toBe(0);

    const after = await detail();
    expect(after.workflow.steps[0].status).not.toBe('completed');
    expect(after.workflow.steps.every((s) => s.status !== 'completed')).toBe(true);
    expect(after.messages.length).toBe(before.messages.length);
  });

  it('clamps a jump that would run past a human station', async () => {
    await simulate('reset_zero');
    const result = await simulate('jump', 8);

    expect(result.parkedAtHuman).toBe(true);
    expect(result.stepIndex).toBe(0);
    const after = await detail();
    expect(after.workflow.steps[6].status).toBe('pending');
  });

  it('advances AI stations and stops before the next human delivery', () => {
    const workflow = buildWorkflow();

    const first = simulateWorkflowStep(workflow, 'next', undefined, '顾明远', '10:00');
    expect(first.parkedAtHuman).toBeFalsy();
    expect(workflow.steps[0].status).toBe('completed');

    const second = simulateWorkflowStep(workflow, 'next', undefined, '顾明远', '10:01');
    expect(second.parkedAtHuman).toBe(true);
    expect(second.stepIndex).toBe(1);
    expect(workflow.steps[1].status).not.toBe('completed');

    const third = simulateWorkflowStep(workflow, 'jump', 3, '顾明远', '10:02');
    expect(third.parkedAtHuman).toBe(true);
    expect(third.stepIndex).toBe(1);
    expect(workflow.steps[2].status).toBe('pending');
  });
});
