import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  PersonProfile,
  WorkflowItem,
  WorkflowMember,
} from '../types/workflow';
import { AvatarWithFallback } from './AvatarWithFallback';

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

const STEP_STATUS_STYLE: Record<string, string> = {
  completed:
    'bg-t-ok-soft text-t-ok border-t-ok-border',
  active:
    'bg-t-accent-soft text-t-accent border-t-accent-border',
  awaiting_approval:
    'bg-t-warn-soft text-t-warn border-t-warn-border',
  blocked:
    'bg-t-danger-soft text-t-danger border-t-danger-border',
  stalled:
    'bg-t-danger-soft text-t-danger border-t-danger-border',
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

  const stepMembers = useMemo(
    () => members.filter((m) => m.source === 'step'),
    [members]
  );
  const addedMembers = useMemo(
    () => members.filter((m) => m.source === 'added'),
    [members]
  );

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
      setActionNotice(`已将 ${person.name} 加入当前合同流程`);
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
      setActionNotice(`已将 ${trimmedQuery} 加入当前合同流程`);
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
        className="relative z-10 w-full max-w-[390px] h-full bg-t-surface border-l border-t-border shadow-[-12px_0_32px_rgba(15,23,42,0.12)] dark:shadow-[-14px_0_36px_rgba(0,0,0,0.55)] flex flex-col animate-panel-enter"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-t-subtle border-b border-t-border flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-t-accent shrink-0" />
              <h2 className="text-sm font-semibold text-t-text">
                合同流程成员
              </h2>
              <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums rounded bg-t-surface text-t-text-2 border border-t-border">
                {members.length} 人
              </span>
            </div>
            <p
              className="mt-1 text-[11px] text-t-muted truncate"
              title={`${workflow.code} · ${workflow.title}`}
            >
              <span className="font-mono">{workflow.code}</span> · {workflow.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭成员侧边栏"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-t-muted hover:text-t-text hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Add Personnel Toolbar & Expandable Picker */}
        <div className="px-5 py-3 border-b border-t-border space-y-3 shrink-0 bg-t-surface">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-t-muted">
              含流程各站负责人与协作加入人员
            </span>
            <button
              type="button"
              data-testid="toggle-add-member-panel"
              onClick={() => {
                setAddPanelOpen((v) => !v);
                setActionError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                addPanelOpen
                  ? 'bg-t-accent-soft text-t-accent border-t-accent-border'
                  : 'bg-t-cta text-white border-t-cta hover:bg-t-cta-hover'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{addPanelOpen ? '收起添加' : '添加人员'}</span>
            </button>
          </div>

          {actionError && (
            <div className="px-3 py-1.5 rounded-lg bg-t-danger-soft border border-t-danger-border text-[11px] text-t-danger">
              {actionError}
            </div>
          )}

          {actionNotice && (
            <div className="px-3 py-1.5 rounded-lg bg-t-ok-soft border border-t-ok-border text-[11px] text-t-ok flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{actionNotice}</span>
            </div>
          )}

          {addPanelOpen && (
            <div className="p-3 rounded-xl bg-t-subtle border border-t-border space-y-2.5 animate-panel-enter">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="检索或输入待添加人员姓名"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索通讯录人员，或直接输入新姓名..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-t-surface text-t-text border border-t-border-strong rounded-lg placeholder:text-t-muted/80 focus:outline-none focus:border-t-accent"
                />
              </div>

              {filteredCandidates.length > 0 ? (
                <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                  {filteredCandidates.map((person) => {
                    const isAdding = busyKey === person.id;
                    return (
                      <div
                        key={person.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-t-surface border border-t-border"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AvatarWithFallback
                            src={person.avatarUrl}
                            name={person.name}
                            shape="circle"
                            sizeClass="w-7 h-7"
                            textSizeClass="text-[11px]"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-t-text truncate">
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
                          className="px-2 py-1 text-[11px] font-medium rounded-md text-t-accent bg-t-accent-soft hover:bg-t-accent-soft border border-t-accent-border transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                        >
                          {isAdding ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            '+ 添加'
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : !canCustomAdd ? (
                <div className="py-3 text-center text-[11px] text-t-muted">
                  {availableMembers.length === 0
                    ? '通讯录成员均已加入，可直接输入新人员姓名添加'
                    : '未匹配到通讯录成员，可直接输入新姓名添加'}
                </div>
              ) : null}

              {canCustomAdd && (
                <form
                  onSubmit={handleAddCustomMember}
                  className="pt-2 border-t border-t-border space-y-2"
                >
                  <div className="text-[11px] font-medium text-t-text">
                    新增外部/临时成员「{trimmedQuery}」
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      aria-label="职责角色"
                      value={customRole}
                      onChange={(e) => setCustomRole(e.target.value)}
                      placeholder="职责角色"
                      className="px-2 py-1 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border-strong rounded-md focus:outline-none focus:border-t-accent"
                    />
                    <input
                      type="text"
                      aria-label="所属部门或团队"
                      value={customDepartment}
                      onChange={(e) => setCustomDepartment(e.target.value)}
                      placeholder="部门 / 律所"
                      className="px-2 py-1 text-xs bg-t-surface text-t-text placeholder:text-t-muted/80 border border-t-border-strong rounded-md focus:outline-none focus:border-t-accent"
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
        </div>

        {/* All Members List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Step-assigned members */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-t-muted">
              <span>流程节点成员</span>
              <span className="font-mono tabular-nums">{stepMembers.length}</span>
            </div>
            <div className="space-y-2">
              {stepMembers.map((member) => (
                <div
                  key={member.id}
                  data-member-id={member.id}
                  className="p-3 rounded-xl bg-t-subtle border border-t-border space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    <AvatarWithFallback
                      src={member.avatarUrl}
                      name={member.name}
                      shape="circle"
                      sizeClass="w-9 h-9"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-t-text truncate">
                          {member.name}
                        </span>
                        {member.name === currentUserName && (
                          <span className="px-1.5 py-0.5 text-[11px] font-medium rounded bg-t-accent-soft text-t-accent border border-t-accent-border">
                            我
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-t-muted truncate">
                        {member.role}
                        {member.department ? ` · ${member.department}` : ''}
                      </div>
                    </div>
                  </div>

                  {member.steps && member.steps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-t-border/80">
                      {member.steps.map((stepRef) => (
                        <button
                          key={stepRef.stepId}
                          type="button"
                          onClick={() => {
                            onFocusStep?.(stepRef.stepId);
                            onClose();
                          }}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-normal transition-opacity hover:opacity-85 cursor-pointer text-left max-w-full truncate ${
                            STEP_STATUS_STYLE[stepRef.status] ||
                            'bg-t-surface text-t-text-2 border-t-border'
                          }`}
                          title={`定位到第 ${stepRef.index} 站：${stepRef.title}`}
                        >
                          第 {stepRef.index} 站 · {stepRef.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Collaborators added manually */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-t-muted">
              <span>协作加入成员</span>
              <span className="font-mono tabular-nums">{addedMembers.length}</span>
            </div>
            {addedMembers.length === 0 ? (
              <div className="px-3 py-4 rounded-xl border border-dashed border-t-border-strong text-center text-[11px] text-t-muted">
                暂无额外添加的协作成员，点击上方「添加人员」可随时邀请加入
              </div>
            ) : (
              <div className="space-y-2">
                {addedMembers.map((member) => (
                  <div
                    key={member.id}
                    data-member-id={member.id}
                    className="p-3 rounded-xl bg-t-surface border border-t-border flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarWithFallback
                        src={member.avatarUrl}
                        name={member.name}
                        shape="circle"
                        sizeClass="w-9 h-9"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-t-text truncate">
                            {member.name}
                          </span>
                          <span className="px-1.5 py-0.5 text-[11px] font-medium rounded bg-t-elevated text-t-text-2">
                            协作
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-t-muted truncate">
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
