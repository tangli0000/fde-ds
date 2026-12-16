import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  Search,
  UserPlus,
} from 'lucide-react';
import type {
  GroupBrowserScope,
  PersonProfile,
  WorkflowItem,
  WorkflowMember,
} from '../types/workflow';
import { AvatarWithFallback } from './AvatarWithFallback';
import { AgentBotAvatar } from './AgentBotAvatar';
import { OverlayScrollArea } from './OverlayScrollArea';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

interface GroupSettingsPanelProps {
  workflow: WorkflowItem;
  members: WorkflowMember[];
  availableMembers: PersonProfile[];
  currentUserName: string;
  onUpdateSettings: (payload: {
    title?: string;
    tagline?: string;
    instruction?: string;
    browserScope?: GroupBrowserScope;
  }) => Promise<void>;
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

const BROWSER_SCOPE_OPTIONS: Array<{ value: GroupBrowserScope; label: string }> = [
  { value: 'all', label: '所有成员' },
  { value: 'human', label: '真人' },
  { value: 'agent', label: 'Agent' },
];

export function GroupSettingsPanel({
  workflow,
  members,
  availableMembers,
  currentUserName,
  onUpdateSettings,
  onAddMember,
  onRemoveMember,
  onFocusStep,
}: GroupSettingsPanelProps) {
  const [nameDraft, setNameDraft] = useState(workflow.title);
  const [taglineDraft, setTaglineDraft] = useState(workflow.groupSettings?.tagline ?? '');
  const [instructionDraft, setInstructionDraft] = useState(workflow.groupSettings?.instruction ?? '');
  const [browserScope, setBrowserScope] = useState<GroupBrowserScope>(
    workflow.groupSettings?.browserScope ?? 'all'
  );
  const [browserMenuOpen, setBrowserMenuOpen] = useState(false);
  const browserMenuPopover = usePopoverPresence(browserMenuOpen);

  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [customRole, setCustomRole] = useState('法务协同');
  const [customDepartment, setCustomDepartment] = useState('法务与风控中心');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [hoveredAgentMemberId, setHoveredAgentMemberId] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const browserMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(workflow.title);
    setTaglineDraft(workflow.groupSettings?.tagline ?? '');
    setInstructionDraft(workflow.groupSettings?.instruction ?? '');
    setBrowserScope(workflow.groupSettings?.browserScope ?? 'all');
  }, [
    workflow.id,
    workflow.title,
    workflow.groupSettings?.tagline,
    workflow.groupSettings?.instruction,
    workflow.groupSettings?.browserScope,
  ]);

  useEffect(() => {
    setActionError(null);
    setActionNotice(null);
    setAddPanelOpen(false);
    setSearchQuery('');
    setBrowserMenuOpen(false);
    setConfirmRemoveId(null);
  }, [workflow.id]);

  // Auto-dismiss transient status notice after a fixed short duration
  useEffect(() => {
    if (!actionNotice) return;
    const timer = window.setTimeout(() => {
      setActionNotice(null);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [actionNotice]);

  // Close custom dropdown & cancel pending removal confirmation on Escape / outside click
  useEffect(() => {
    if (!browserMenuOpen && !confirmRemoveId) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        browserMenuOpen &&
        browserMenuRef.current &&
        !browserMenuRef.current.contains(e.target as Node)
      ) {
        setBrowserMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBrowserMenuOpen(false);
        setConfirmRemoveId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [browserMenuOpen, confirmRemoveId]);

  const agentMembers = useMemo(
    () => members.filter((m) => m.kind === 'agent'),
    [members]
  );
  const humanMembers = useMemo(
    () => members.filter((m) => m.kind !== 'agent'),
    [members]
  );

  const canRestoreDefaultAgent = useMemo(
    () => !agentMembers.some((m) => m.id === workflow.superAgent.agentId),
    [agentMembers, workflow.superAgent.agentId]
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

  const currentBrowserLabel =
    BROWSER_SCOPE_OPTIONS.find((opt) => opt.value === browserScope)?.label ?? '所有成员';

  const commitSettings = async (patch: {
    title?: string;
    tagline?: string;
    instruction?: string;
    browserScope?: GroupBrowserScope;
  }) => {
    setActionError(null);
    try {
      await onUpdateSettings(patch);
      setActionNotice('群组设置已更新');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '保存群组设置失败');
    }
  };

  const handleNameCommit = () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameDraft(workflow.title);
      return;
    }
    if (trimmed !== workflow.title) {
      void commitSettings({ title: trimmed });
    }
  };

  const handleTaglineCommit = () => {
    if (taglineDraft !== (workflow.groupSettings?.tagline ?? '')) {
      void commitSettings({ tagline: taglineDraft });
    }
  };

  const handleInstructionCommit = () => {
    if (instructionDraft !== (workflow.groupSettings?.instruction ?? '')) {
      void commitSettings({ instruction: instructionDraft });
    }
  };

  const handleBrowserSelect = (next: GroupBrowserScope) => {
    setBrowserScope(next);
    setBrowserMenuOpen(false);
    void commitSettings({ browserScope: next });
  };

  const handleAddDirectoryMember = async (person: PersonProfile) => {
    if (busyKey) return;
    setBusyKey(person.id);
    setActionError(null);
    setActionNotice(null);
    try {
      await onAddMember({ memberId: person.id });
      setActionNotice(`已将 ${person.name} 加入群组`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '添加成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreDefaultAgent = async () => {
    if (busyKey) return;
    setBusyKey(workflow.superAgent.agentId);
    setActionError(null);
    setActionNotice(null);
    try {
      await onAddMember({ memberId: workflow.superAgent.agentId });
      setActionNotice(`已将 ${workflow.superAgent.name} 加回群组`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '恢复 Agent 成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddCustomMember = async (e: FormEvent) => {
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
      setActionNotice(`已将 ${trimmedQuery} 加入群组`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '添加成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRemove = async (member: WorkflowMember) => {
    if (busyKey) return;
    setBusyKey(`remove-${member.id}`);
    setActionError(null);
    setActionNotice(null);
    try {
      await onRemoveMember(member.id);
      setConfirmRemoveId(null);
      setActionNotice(`已移除成员 ${member.name}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '移除成员失败');
    } finally {
      setBusyKey(null);
    }
  };

  const renderMemberAction = (member: WorkflowMember) => {
    const isConfirming = confirmRemoveId === member.id;
    const isRemoving = busyKey === `remove-${member.id}`;

    if (isConfirming) {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={busyKey !== null}
            aria-label={`确认移除 ${member.name}`}
            onClick={() => void handleConfirmRemove(member)}
            className="px-2.5 py-1 rounded-lg text-xs font-medium bg-t-danger text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isRemoving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '确认移除'}
          </button>
          <button
            type="button"
            disabled={busyKey !== null}
            aria-label={`取消移除 ${member.name}`}
            onClick={() => setConfirmRemoveId(null)}
            className="px-2 py-1 rounded-lg text-xs font-medium text-t-text-2 bg-t-elevated hover:text-t-text transition-colors cursor-pointer whitespace-nowrap"
          >
            取消
          </button>
        </div>
      );
    }

    return (
      <button
        type="button"
        disabled={busyKey !== null}
        aria-label={`移除 ${member.name}`}
        onClick={() => setConfirmRemoveId(member.id)}
        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-t-danger-soft text-t-danger hover:bg-t-danger hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer shrink-0 disabled:opacity-50 whitespace-nowrap"
      >
        移除
      </button>
    );
  };

  return (
    <section
      aria-label="群组设置面板"
      data-testid="group-settings-panel"
      className="h-full flex flex-col bg-t-subtle overflow-hidden animate-panel-enter"
    >
      <OverlayScrollArea className="flex-1">
        <div className="w-full max-w-[520px] mx-auto px-6 py-5 space-y-6">
        {/* Centered Header + Avatar (matches Reference Fig 2) */}
        <div className="flex flex-col items-center text-center space-y-3">
          <h2 className="text-[14px] font-semibold text-t-text tracking-tight">
            群组设置
          </h2>
          <button
            type="button"
            onClick={() => nameInputRef.current?.focus()}
            title="编辑群组名称"
            aria-label="编辑群组名称"
            className="relative inline-flex items-center justify-center cursor-pointer group/avatar"
          >
            <AgentBotAvatar
              agentId={workflow.superAgent.agentId}
              agentName={workflow.superAgent.name}
              size={64}
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-t-surface border border-t-border shadow-2xs flex items-center justify-center text-t-text-3 group-hover/avatar:text-t-accent transition-colors">
              <Pencil className="w-2.5 h-2.5" />
            </span>
          </button>
        </div>

        {/* Inline Feedback (auto-dismissed after 2.5s) */}
        {actionError && (
          <div
            role="alert"
            className="px-3 py-2 rounded-lg bg-t-danger-soft text-xs text-t-danger"
          >
            {actionError}
          </div>
        )}
        {actionNotice && (
          <div
            role="status"
            data-testid="group-settings-notice"
            className="px-3 py-2 rounded-lg bg-t-ok-soft text-xs text-t-ok flex items-center gap-1.5 animate-panel-enter"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}

        {/* Group Metadata Form (名称、称号、指令、浏览器) */}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`group-name-${workflow.id}`}
              className="block text-xs font-medium text-t-text-2"
            >
              名称
            </label>
            <input
              ref={nameInputRef}
              id={`group-name-${workflow.id}`}
              type="text"
              aria-label="名称"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={handleNameCommit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleNameCommit();
                }
              }}
              placeholder="输入群组名称"
              className="w-full px-3 py-2 text-[13px] text-t-text bg-t-surface border border-t-border rounded-lg placeholder:text-t-muted/75 focus:outline-none focus:border-t-accent transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`group-tagline-${workflow.id}`}
              className="block text-xs font-medium text-t-text-2"
            >
              称号
            </label>
            <input
              id={`group-tagline-${workflow.id}`}
              type="text"
              aria-label="称号"
              value={taglineDraft}
              onChange={(e) => setTaglineDraft(e.target.value)}
              onBlur={handleTaglineCommit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleTaglineCommit();
                }
              }}
              placeholder="描述这个群组做什么"
              className="w-full px-3 py-2 text-[13px] text-t-text bg-t-surface border border-t-border rounded-lg placeholder:text-t-muted/75 focus:outline-none focus:border-t-accent transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`group-instruction-${workflow.id}`}
              className="block text-xs font-medium text-t-text-2"
            >
              指令
            </label>
            <textarea
              id={`group-instruction-${workflow.id}`}
              rows={3}
              aria-label="指令"
              value={instructionDraft}
              onChange={(e) => setInstructionDraft(e.target.value)}
              onBlur={handleInstructionCommit}
              placeholder="这个群组负责什么工作？"
              className="w-full px-3 py-2 text-[13px] text-t-text bg-t-surface border border-t-border rounded-lg placeholder:text-t-muted/75 focus:outline-none focus:border-t-accent transition-colors resize-y min-h-[84px]"
            />
          </div>

          {/* Custom Styled Dropdown for 浏览器 */}
          <div className="space-y-1.5" ref={browserMenuRef}>
            <span
              id={`group-browser-label-${workflow.id}`}
              className="block text-xs font-medium text-t-text-2"
            >
              浏览器
            </span>
            <div className="relative">
              <button
                type="button"
                role="combobox"
                aria-labelledby={`group-browser-label-${workflow.id}`}
                aria-label="浏览器"
                aria-expanded={browserMenuOpen}
                aria-haspopup="listbox"
                data-browser-value={browserScope}
                onClick={() => setBrowserMenuOpen((v) => !v)}
                className={`w-full px-3 py-2 text-[13px] text-t-text bg-t-surface border rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  browserMenuOpen
                    ? 'border-t-accent ring-2 ring-t-accent/15'
                    : 'border-t-border hover:border-t-border-strong'
                }`}
              >
                <span className="truncate">{currentBrowserLabel}</span>
                <ChevronDown
                  className={`w-4 h-4 text-t-muted shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    browserMenuOpen ? 'rotate-180 text-t-accent' : ''
                  }`}
                />
              </button>

              {browserMenuPopover.shouldRender && (
                <div
                  role="listbox"
                  aria-label="浏览器筛选选项"
                  data-popover-state={browserMenuPopover.stateAttr}
                  className={`origin-top absolute left-0 right-0 top-full mt-1.5 z-30 p-1 bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] rounded-xl shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)] ${browserMenuPopover.animClass}`}
                >
                  {BROWSER_SCOPE_OPTIONS.map((opt) => {
                    const selected = browserScope === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-browser-option={opt.value}
                        onClick={() => handleBrowserSelect(opt.value)}
                        className={`w-full px-2.5 py-2 rounded-lg text-[13px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-t-accent-soft text-t-accent font-medium'
                            : 'text-t-text hover:bg-t-elevated'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-t-accent shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Hairline Divider & Members Management */}
        <div className="pt-5 border-t border-t-border/80 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-t-text">群组成员</span>
              <span className="font-mono text-[11px] tabular-nums text-t-muted">
                {members.length}
              </span>
            </div>
            <button
              type="button"
              data-testid="toggle-add-member-panel"
              onClick={() => {
                setAddPanelOpen((v) => !v);
                setActionError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                addPanelOpen
                  ? 'bg-t-accent-soft text-t-accent'
                  : 'text-t-text-2 hover:text-t-text bg-t-surface border border-t-border hover:bg-t-elevated'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{addPanelOpen ? '收起' : '添加成员'}</span>
            </button>
          </div>

          {/* Inline Member Picker */}
          {addPanelOpen && (
            <div className="p-3.5 bg-t-surface border border-t-border rounded-xl space-y-3 animate-panel-enter">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-t-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="检索或输入待添加人员姓名"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索通讯录人员，或输入新姓名..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-t-subtle text-t-text border border-t-border rounded-lg placeholder:text-t-muted/80 focus:outline-none focus:border-t-accent transition-colors"
                />
              </div>

              {canRestoreDefaultAgent && (
                <div className="flex items-center justify-between gap-2.5 py-1.5 border-b border-t-border/60">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AgentBotAvatar
                      agentId={workflow.superAgent.agentId}
                      agentName={workflow.superAgent.name}
                      size={32}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-t-text truncate">
                          {workflow.superAgent.name}
                        </span>
                        <span className="inline-flex items-center px-1.5 py-[1px] rounded border border-t-accent-border bg-t-accent-soft text-[10px] font-semibold leading-[14px] text-t-accent shrink-0">
                          Agent
                        </span>
                      </div>
                      <div className="text-[11px] text-t-muted truncate">
                        {workflow.superAgent.title}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    data-add-member-id={workflow.superAgent.agentId}
                    onClick={() => void handleRestoreDefaultAgent()}
                    className="px-2.5 py-1 text-xs font-medium rounded-md text-t-accent hover:bg-t-accent-soft transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                  >
                    {busyKey === workflow.superAgent.agentId ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      '添加'
                    )}
                  </button>
                </div>
              )}

              {filteredCandidates.length > 0 ? (
                <OverlayScrollArea autoHeight viewportClassName="max-h-48 divide-y divide-t-border/50">
                  {filteredCandidates.map((person) => {
                    const isAdding = busyKey === person.id;
                    return (
                      <div
                        key={person.id}
                        className="flex items-center justify-between gap-2.5 py-2 first:pt-1 last:pb-1"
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
                </OverlayScrollArea>
              ) : !canCustomAdd && !canRestoreDefaultAgent ? (
                <div className="py-2 text-center text-xs text-t-muted">
                  {availableMembers.length === 0
                    ? '通讯录成员均已加入，可直接输入新姓名添加'
                    : '未匹配到通讯录成员，可直接输入新姓名添加'}
                </div>
              ) : null}

              {canCustomAdd && (
                <form
                  onSubmit={handleAddCustomMember}
                  className="pt-2.5 border-t border-t-border/70 space-y-2.5"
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
                      className="px-2.5 py-1.5 text-xs bg-t-subtle text-t-text placeholder:text-t-muted/80 border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
                    />
                    <input
                      type="text"
                      aria-label="所属部门或团队"
                      value={customDepartment}
                      onChange={(e) => setCustomDepartment(e.target.value)}
                      placeholder="部门 / 律所"
                      className="px-2.5 py-1.5 text-xs bg-t-subtle text-t-text placeholder:text-t-muted/80 border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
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

          {/* Agent Members */}
          {agentMembers.length > 0 && (
            <section aria-label="群组 Agent 成员" className="space-y-1">
              <div className="flex items-center justify-between pb-1 text-[11px] font-medium text-t-muted">
                <span>Agent 成员</span>
                <span className="font-mono tabular-nums">{agentMembers.length}</span>
              </div>
              <div className="space-y-1">
                {agentMembers.map((member) => (
                  <div
                    key={member.id}
                    data-member-id={member.id}
                    data-member-kind="agent"
                    onMouseEnter={() => setHoveredAgentMemberId(member.id)}
                    onMouseLeave={() => setHoveredAgentMemberId(null)}
                    className="group px-2.5 py-2 -mx-2.5 rounded-xl hover:bg-black/[0.035] dark:hover:bg-white/[0.04] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AgentBotAvatar
                          agentId={member.agentId || member.id}
                          agentName={member.name}
                          size={40}
                          hovered={hoveredAgentMemberId === member.id}
                          activeOnHover={false}
                        />
                        <div className="min-w-0">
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

                      {renderMemberAction(member)}
                    </div>

                    {member.steps && member.steps.length > 0 && (
                      <div className="pl-[50px] flex flex-wrap gap-x-3 gap-y-1">
                        {member.steps.map((stepRef) => (
                          <button
                            key={stepRef.stepId}
                            type="button"
                            onClick={() => onFocusStep?.(stepRef.stepId)}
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

          {/* Human Members (NO "真人" badge; prominent hover-remove + secondary confirm) */}
          <section aria-label="群组协作人员" className="space-y-1">
            <div className="flex items-center justify-between pb-1 text-[11px] font-medium text-t-muted">
              <span>协作成员</span>
              <span className="font-mono tabular-nums">{humanMembers.length}</span>
            </div>
            {humanMembers.length === 0 ? (
              <p className="py-2 text-xs text-t-muted">
                暂无协作成员，点击右上角「添加成员」可邀请加入。
              </p>
            ) : (
              <div className="space-y-1">
                {humanMembers.map((member) => (
                  <div
                    key={member.id}
                    data-member-id={member.id}
                    data-member-kind="human"
                    className="group px-2.5 py-2 -mx-2.5 rounded-xl hover:bg-black/[0.035] dark:hover:bg-white/[0.04] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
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
                          {member.addedAt && (
                            <div className="mt-0.5 text-[11px] text-t-muted">
                              {member.addedBy ? `${member.addedBy} 添加` : '已加入'} · {member.addedAt}
                            </div>
                          )}
                        </div>
                      </div>

                      {renderMemberAction(member)}
                    </div>

                    {member.steps && member.steps.length > 0 && (
                      <div className="pl-[46px] flex flex-wrap gap-x-3 gap-y-1">
                        {member.steps.map((stepRef) => (
                          <button
                            key={stepRef.stepId}
                            type="button"
                            onClick={() => onFocusStep?.(stepRef.stepId)}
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
            )}
          </section>
        </div>
        </div>
      </OverlayScrollArea>
    </section>
  );
}
