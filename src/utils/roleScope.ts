import type { WorkbenchRole, WorkflowItem, WorkflowStep } from '../types/workflow';

export function isLitigationLine(
  workflow?: Pick<WorkflowItem, 'category' | 'superAgent'> | null
): boolean {
  if (!workflow) return false;
  return (
    workflow.superAgent?.agentId === 'agent-famai' ||
    (workflow.category || '').includes('诉讼')
  );
}

export function isApproverStation(step: WorkflowStep): boolean {
  return (
    step.status === 'awaiting_approval' ||
    Boolean(step.isAddedSign) ||
    /审批|复核|核销|会签|终审|定标/.test(step.title) ||
    /总监|财务|评审|合规/.test(step.assigneeRole)
  );
}

export function isStepVisibleForRole(
  step: WorkflowStep,
  role: WorkbenchRole,
  workflow?: Pick<WorkflowItem, 'category' | 'superAgent'> | null
): boolean {
  if (role === 'manager') return true;
  if (role === 'executor') return step.isMyStep;
  // 审批人：自己的节点、已提交待审批的执行节点、以及审批站点都可见。
  if (step.isMyStep || step.status === 'awaiting_approval') return true;
  return isApproverStation(step);
}

