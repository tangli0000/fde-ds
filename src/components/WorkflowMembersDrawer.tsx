import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  PersonProfile,
  WorkflowItem,
  WorkflowMember,
} from '../types/workflow';
import { AvatarWithFallback } from './AvatarWithFallback';
import { AgentBotAvatar, resolveAgentBackdropStyle } from './AgentBotAvatar';
import { useIsDark } from '../hooks/useTheme';

interface WorkflowMembersDrawerProps {
  open: boolean;
  onClose: () => void;
  workflow: WorkflowItem;
  members: WorkflowMember[];
  availableMembers: PersonProfile[];
  currentUserName: string;
  onAddMember: (payload: {
    memberId?: string;
    name?: string;
    role?: string;
    department?: string;
  }) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onFocusStep?: (stepId: string) => void;
}

const STEP_STATUS_DOT: Record<string, string> = {
  completed: 'bg-t-ok',
  active: 'bg-t-accent',
  awaiting_approval: 'bg-t-warn',
  blocked: 'bg-t-danger',
  stalled: 'bg-t-danger',
};

export function WorkflowMembersDrawer({
  open,
  onClose,
  workflow,
  members,
  availableMembers,
  currentUserName,
  onAddMember,
  onRemoveMember,
  onFocusStep,
}: WorkflowMembersDrawerProps) {
  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [customRole, setCustomRole] = useState('法务协同');
  const [customDepartment, setCustomDepartment] = useState('法务与风控中心');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const isDark = useIsDark();
  const [hoveredAgentMemberId, setHoveredAgentMemberId] = useState<string | null>(null);

  useEffect(() => {
    setActionError(null);
    setActionNotice(null);
  }, [workflow.id, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const agentMembers = useMemo(
    () => members.filter((m) => m.kind === 'agent'),
    [members]
  );
  const humanStepMembers = useMemo(
    () => members.filter((m) => m.kind !== 'agent' && m.source === 'step'),
    [members]
  );
  const addedMembers = useMemo(
    () => members.filter((m) => m.kind !== 'agent' && m.source === 'added'),
    [members]
  );
  const humanTotalCount = humanStepMembers.length + addedMembers.length;

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return availableMembers;
    return availableMembers.filter((p) =>
      `${p.name} ${p.role} ${p.department}`.toLowerCase().includes(q)
    );
  }, [availableMembers, searchQuery]);

  const trimmedQuery = searchQuery.trim();
  const canCustomAdd =
    trimmedQuery.length > 0 &&
    !members.some((m) => m.name === trimmedQuery) &&
    !availableMembers.some((p) => p.name === trimmedQuery);

  if (!open) return null;

  const handleAddDirectoryMember = async (person: PersonProfile) => {
    if (busyKey) return;
    setBusyKey(person.id);
    setActionError(null);
    setActionNotice(null);
    try {
      await onAddMember({ memberId: person.id });
      setActionNotice(`已将 ${person.name} 加入当前流程`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '添加成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddCustomMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCustomAdd || busyKey) return;
    setBusyKey('custom');
    setActionError(null);
    setActionNotice(null);
    try {
      await onAddMember({
        name: trimmedQuery,
        role: customRole.trim() || '协同成员',
        department: customDepartment.trim() || '协作团队',
      });
      setSearchQuery('');
      setActionNotice(`已将 ${trimmedQuery} 加入当前流程`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '添加成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemove = async (member: WorkflowMember) => {
    if (busyKey) return;
    setBusyKey(`remove-${member.id}`);
    setActionError(null);
    setActionNotice(null);
    try {
      await onRemoveMember(member.id);
      setActionNotice(`已移除协作成员 ${member.name}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '移除成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/20 dark:bg-black/50 backdrop-blur-[1px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="合同流程成员侧边栏"
        className="relative z-10 w-full max-w-[392px] h-full bg-t-surface border-l border-t-border shadow-[-12px_0_32px_rgba(15,23,42,0.12)] dark:shadow-[-14px_0_36px_rgba(0,0,0,0.55)] flex flex-col animate-panel-enter"
      >
        {/* Clean Editorial Header */}
        <div className="px-6 pt-5 pb-4 border-b border-t-border/80 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-t-text tracking-tight whitespace-nowrap truncate">
              流程群组成员
            </h2>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="toggle-add-member-panel"
                onClick={() => {
                  setAddPanelOpen((v) => !v);
                  setActionError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  addPanelOpen
                    ? 'bg-t-accent-soft text-t-accent'
                    : 'bg-t-cta text-white hover:bg-t-cta-hover'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{addPanelOpen ? '收起' : '添加人员'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭成员侧边栏"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-t-muted hover:text-t-text hover:bg-black/[0.04] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2.5 text-xs text-t-muted">
            <p
              className="min-w-0 truncate"
              title={`${workflow.code} · ${workflow.title}`}
            >
              <span className="font-mono">{workflow.code}</span> · {workflow.title}
            </p>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-t-text-2 bg-t-subtle border border-t-border/75 px-1.5 py-0.5 rounded-md">
              {humanTotalCount} 真人{agentMembers.length > 0 ? ` · ${agentMembers.length} Agent` : ''}
            </span>
          </div>
        </div>

        {/* Inline Feedback (borderless subtle tint) */}
        {actionError && (
          <div className="px-6 py-2 bg-t-danger-soft text-xs text-t-danger shrink-0">
            {actionError}
          </div>
        )}
        {actionNotice && (
          <div className="px-6 py-2 bg-t-ok-soft text-xs text-t-ok flex items-center gap-1.5 shrink-0">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}

        {/* Lightweight Inline Member Picker (flat surface, zero nested cards) */}
        {addPanelOpen && (
          <div className="px-6 py-4 bg-t-subtle border-b border-t-border/80 space-y-3 shrink-0 animate-panel-enter">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-t-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="检索或输入待添加人员姓名"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索通讯录人员，或输入新姓名..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-t-surface text-t-text border border-t-border rounded-lg placeholder:text-t-muted/80 focus:outline-none focus:border-t-accent transition-colors"
              />
            </div>

            {filteredCandidates.length > 0 ? (
              <div className="max-h-48 overflow-y-auto divide-y divide-t-border/50">
                {filteredCandidates.map((person) => {
                  const isAdding = busyKey === person.id;
                  return (
                    <div
                      key={person.id}
                      className="flex items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-1"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AvatarWithFallback
                          src={person.avatarUrl}
                          name={person.name}
                          shape="circle"
                          sizeClass="w-8 h-8"
                          textSizeClass="text-xs"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-t-text truncate">
                            {person.name}
                          </div>
                          <div className="text-[11px] text-t-muted truncate">
                            {person.role} · {person.department}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        data-add-member-id={person.id}
                        onClick={() => void handleAddDirectoryMember(person)}
                        className="px-2.5 py-1 text-xs font-medium rounded-md text-t-accent hover:bg-t-accent-soft transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                      >
                        {isAdding ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          '添加'
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : !canCustomAdd ? (
              <div className="py-2 text-center text-xs text-t-muted">
                {availableMembers.length === 0
                  ? '通讯录成员均已加入，可直接输入新姓名添加'
                  : '未匹配到通讯录成员，可直接输入新姓名添加'}
              </div>
            ) : null}

            {canCustomAdd && (
              <form
                onSubmit={handleAddCustomMember}
                className="pt-3 border-t border-t-border/70 space-y-2.5"
              >
                <div className="text-xs font-medium text-t-text">
                  新增外部/临时成员「{trimmedQuery}」
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    aria-label="职责角色"
                    value={customRole}
                    onChange={(e) => setCustomRole(e.target.value)}
                    placeholder="职责角色"
                    className="px-2.5 py-1.5 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                  />
                  <input
                    type="text"
                    aria-label="所属部门或团队"
                    value={customDepartment}
                    onChange={(e) => setCustomDepartment(e.target.value)}
                    placeholder="部门 / 律所"
                    className="px-2.5 py-1.5 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyKey !== null}
                  className="w-full py-1.5 text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover rounded-lg transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  {busyKey === 'custom' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="w-3.5 h-3.5" />
                  )}
                  <span>确认添加「{trimmedQuery}」</span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* Airy Member Lists (Agent + Humans with whitespace + subtle hairlines) */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
          {/* Concrete AI Agents */}
          {agentMembers.length > 0 && (
            <section aria-label="群组 Agent 成员">
              <div className="flex items-center justify-between pb-2 text-xs font-medium text-t-muted">
                <span>AI Agent 智能体</span>
                <span className="font-mono tabular-nums">{agentMembers.length}</span>
              </div>
              <div className="divide-y divide-t-border/55">
                {agentMembers.map((member) => (
                  <div
                    key={member.id}
                    data-member-id={member.id}
                    data-member-kind="agent"
                    onMouseEnter={() => setHoveredAgentMemberId(member.id)}
                    onMouseLeave={() => setHoveredAgentMemberId(null)}
                    className="py-3.5 first:pt-2 last:pb-1 space-y-2"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        style={resolveAgentBackdropStyle(
                          member.agentId || member.id,
                          member.name,
                          isDark
                        )}
                        className="w-9 h-9 rounded-full border inline-flex items-center justify-center shrink-0 overflow-hidden"
                      >
                        <AgentBotAvatar
                          agentId={member.agentId || member.id}
                          agentName={member.name}
                          size={28}
                          hovered={hoveredAgentMemberId === member.id}
                          activeOnHover={false}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-t-text truncate">
                            {member.name}
                          </span>
                          <span className="inline-flex items-center px-1.5 py-[1px] rounded border border-t-accent-border bg-t-accent-soft text-[10px] font-semibold leading-[14px] text-t-accent shrink-0">
                            Agent
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-t-muted truncate">
                          {member.role}
                          {member.department ? ` · ${member.department}` : ''}
                        </div>
                      </div>
                    </div>

                    {member.steps && member.steps.length > 0 && (
                      <div className="pl-12 flex flex-wrap gap-x-3 gap-y-1">
                        {member.steps.map((stepRef) => (
                          <button
                            key={stepRef.stepId}
                            type="button"
                            onClick={() => {
                              onFocusStep?.(stepRef.stepId);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] text-t-text-2 hover:text-t-accent transition-colors cursor-pointer text-left max-w-full"
                            title={`定位到第 ${stepRef.index} 站：${stepRef.title}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                STEP_STATUS_DOT[stepRef.status] || 'bg-t-muted/50'
                              }`}
                            />
                            <span className="truncate">
                              第 {stepRef.index} 站 · {stepRef.title}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Step-assigned Human members */}
          <section aria-label="群组真人成员">
            <div className="flex items-center justify-between pb-2 text-xs font-medium text-t-muted">
              <span>真人成员 · 流程节点</span>
              <span className="font-mono tabular-nums">{humanStepMembers.length}</span>
            </div>
            <div className="divide-y divide-t-border/55">
              {humanStepMembers.map((member) => (
                <div
                  key={member.id}
                  data-member-id={member.id}
                  data-member-kind="human"
                  className="py-3.5 first:pt-2 last:pb-1 space-y-2"
                >
                  <div className="flex items-center gap-3">
                    <AvatarWithFallback
                      src={member.avatarUrl}
                      name={member.name}
                      shape="circle"
                      sizeClass="w-9 h-9"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-t-text truncate">
                          {member.name}
                        </span>
                        <span className="inline-flex items-center px-1.5 py-[1px] rounded bg-t-elevated text-[10px] font-medium leading-[14px] text-t-text-3 shrink-0">
                          真人
                        </span>
                        {member.name === currentUserName && (
                          <span className="text-[11px] font-medium text-t-accent shrink-0">
                            · 我
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-t-muted truncate">
                        {member.role}
                        {member.department ? ` · ${member.department}` : ''}
                      </div>
                    </div>
                  </div>

                  {member.steps && member.steps.length > 0 && (
                    <div className="pl-12 flex flex-wrap gap-x-3 gap-y-1">
                      {member.steps.map((stepRef) => (
                        <button
                          key={stepRef.stepId}
                          type="button"
                          onClick={() => {
                            onFocusStep?.(stepRef.stepId);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 text-[11px] text-t-text-2 hover:text-t-accent transition-colors cursor-pointer text-left max-w-full"
                          title={`定位到第 ${stepRef.index} 站：${stepRef.title}`}
                        >
                          <span
                            aria-hidden="true"
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              STEP_STATUS_DOT[stepRef.status] || 'bg-t-muted/50'
                            }`}
                          />
                          <span className="truncate">
                            第 {stepRef.index} 站 · {stepRef.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Collaborators added manually */}
          <section>
            <div className="flex items-center justify-between pb-2 text-xs font-medium text-t-muted">
              <span>真人成员 · 协作加入</span>
              <span className="font-mono tabular-nums">{addedMembers.length}</span>
            </div>
            {addedMembers.length === 0 ? (
              <p className="py-3 text-xs text-t-muted">
                暂无额外协作真人成员，点击右上角「添加人员」可邀请加入。
              </p>
            ) : (
              <div className="divide-y divide-t-border/55">
                {addedMembers.map((member) => (
                  <div
                    key={member.id}
                    data-member-id={member.id}
                    data-member-kind="human"
                    className="group py-3.5 first:pt-2 last:pb-1 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarWithFallback
                        src={member.avatarUrl}
                        name={member.name}
                        shape="circle"
                        sizeClass="w-9 h-9"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-t-text truncate">
                            {member.name}
                          </span>
                          <span className="inline-flex items-center px-1.5 py-[1px] rounded bg-t-elevated text-[10px] font-medium leading-[14px] text-t-text-3 shrink-0">
                            真人
                          </span>
                          <span className="text-[11px] font-medium text-t-accent shrink-0">
                            · 协作
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-t-muted truncate">
                          {member.role}
                          {member.department ? ` · ${member.department}` : ''}
                        </div>
                        {member.addedAt && (
                          <div className="mt-0.5 text-[11px] text-t-muted">
                            {member.addedBy ? `${member.addedBy} 添加` : '已加入'} · {member.addedAt}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      aria-label={`移除 ${member.name}`}
                      title={`移除 ${member.name}`}
                      onClick={() => void handleRemove(member)}
                      className="p-1.5 rounded-lg text-t-muted hover:text-t-danger hover:bg-t-danger-soft transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {busyKey === `remove-${member.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
