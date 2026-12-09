import { describe, expect, it } from 'vitest';
import { mockApi } from './api';

interface DetailShape {
  workflow: {
    code: string;
    steps: Array<{
      index: number;
      title: string;
      stageTag: string;
      routeKind: string;
      lane?: number;
      ownerUserId?: string;
      status: string;
    }>;
  };
}

const detail = (id: string) => mockApi<DetailShape>(`/api/workflows/${id}`, undefined);

describe('To-Be litigation fixtures', () => {
  it('keeps the blueprint station number in stageTag, not in the title', async () => {
    const { workflow } = await detail('wf-1201');
    expect(workflow.steps).toHaveLength(22);
    expect(workflow.steps[0].title).toBe('发起诉讼申请');
    expect(workflow.steps[0].stageTag.startsWith('001')).toBe(true);
    expect(workflow.steps.some((step) => /^\d{3}\s/.test(step.title))).toBe(false);
  });

  it('splits the fork into two lanes and stacks each lane', async () => {
    const { workflow } = await detail('wf-1201');
    const branches = workflow.steps.filter((step) => step.routeKind === 'parallel_branch');
    expect(branches.filter((step) => step.lane === 0)).toHaveLength(4);
    expect(branches.filter((step) => step.lane === 1)).toHaveLength(3);
  });

  it('leaves the store branch to the store persona instead of a demo identity', async () => {
    const { workflow } = await detail('wf-1203');
    expect(workflow.code).toBe('CASE-2026-1203');
    expect(workflow.steps.every((step) => !step.ownerUserId)).toBe(true);
    expect(workflow.steps.every((step) => step.status === 'pending' || step.status === 'active' || step.status === 'completed')).toBe(true);
  });
});
