import type { WorkbenchRole, WorkflowItem, WorkflowStep } from '../types/workflow';

const LEGAL_WORKFLOW_AGENT_IDS = new Set([
  'agent-clock',
  'agent-counsel',
  'agent-seal',
  'agent-expense',
  'agent-progress',
  'agent-ledger',
  'agent-store',
]);

export function isLitigationLine(
  workflow?: Pick<WorkflowItem, 'category' | 'superAgent'> | null
): boolean {
  if (!workflow) return false;
  return (
    LEGAL_WORKFLOW_AGENT_IDS.has(workflow.superAgent?.agentId || '') ||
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

export interface WorkbenchRoleOption {
  id: WorkbenchRole;
  label: string;
  desc: string;
  personaName: string;
}

export const WORKBENCH_ROLE_OPTIONS: readonly WorkbenchRoleOption[] = [
  { id: 'manager', label: '管理者', desc: '全局督办与调度', personaName: '顾明远' },
  { id: 'executor', label: '执行者', desc: '提交办理材料', personaName: '林知远' },
  { id: 'approver', label: '审批人', desc: '风险研判与审批', personaName: '陈岚' },
];

export function getWorkbenchRoleMeta(role: WorkbenchRole): WorkbenchRoleOption {
  return WORKBENCH_ROLE_OPTIONS.find((item) => item.id === role) ?? WORKBENCH_ROLE_OPTIONS[0];
}
