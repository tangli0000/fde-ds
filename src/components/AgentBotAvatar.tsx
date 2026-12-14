import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useIsDark } from '../hooks/useTheme';
import clockPortrait from '../assets/images/bot-clock-portrait.png';
import counselPortrait from '../assets/images/bot-counsel-portrait.png';
import sealPortrait from '../assets/images/bot-seal-portrait.png';
import expensePortrait from '../assets/images/bot-expense-portrait.png';
import progressPortrait from '../assets/images/bot-progress-portrait.png';
import ledgerPortrait from '../assets/images/bot-ledger-portrait.png';
import storePortrait from '../assets/images/bot-store-portrait.png';

export type AgentBotId =
  | 'agent-clock'
  | 'agent-counsel'
  | 'agent-seal'
  | 'agent-expense'
  | 'agent-progress'
  | 'agent-ledger'
  | 'agent-store';

export type AgentBotState = 'default' | 'working' | 'sleeping';

export interface AgentBotSpec {
  id: AgentBotId;
  label: string;
  roleTitle: string;
  src: string;
  width: number;
  height: number;
  glowRgba: string;
  motionKey: 'clock' | 'counsel' | 'seal' | 'expense' | 'progress' | 'ledger' | 'store';
}

export const AGENT_BOT_SPECS: Record<AgentBotId, AgentBotSpec> = {
  'agent-clock': {
    id: 'agent-clock',
    label: '小钟',
    roleTitle: '期限与提醒',
    src: clockPortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(13, 148, 136, 0.42)',
    motionKey: 'clock',
  },
  'agent-counsel': {
    id: 'agent-counsel',
    label: '小律',
    roleTitle: '律所筛选与派单',
    src: counselPortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(37, 99, 235, 0.42)',
    motionKey: 'counsel',
  },
  'agent-seal': {
    id: 'agent-seal',
    label: '小印',
    roleTitle: '用印与档案借阅',
    src: sealPortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(124, 58, 237, 0.42)',
    motionKey: 'seal',
  },
  'agent-expense': {
    id: 'agent-expense',
    label: '小财',
    roleTitle: '缴费与报销',
    src: expensePortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(234, 88, 12, 0.42)',
    motionKey: 'expense',
  },
  'agent-progress': {
    id: 'agent-progress',
    label: '小程',
    roleTitle: '阶段核验与更新',
    src: progressPortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(101, 163, 13, 0.42)',
    motionKey: 'progress',
  },
  'agent-ledger': {
    id: 'agent-ledger',
    label: '小账',
    roleTitle: '营收调整依据',
    src: ledgerPortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(21, 128, 61, 0.42)',
    motionKey: 'ledger',
  },
  'agent-store': {
    id: 'agent-store',
    label: '小铺',
    roleTitle: '门店诉讼助手',
    src: storePortrait,
    width: 256,
    height: 256,
    glowRgba: 'rgba(225, 29, 72, 0.42)',
    motionKey: 'store',
  },
};

export function resolveAgentBotSpec(agentId?: string, agentName?: string): AgentBotSpec {
  if (agentId && agentId in AGENT_BOT_SPECS) {
    return AGENT_BOT_SPECS[agentId as AgentBotId];
  }
  const name = (agentName || '').trim();
  if (name.includes('小律') || name.includes('律所') || name.includes('派单')) {
    return AGENT_BOT_SPECS['agent-counsel'];
  }
  if (name.includes('小印') || name.includes('用印') || name.includes('档案')) {
    return AGENT_BOT_SPECS['agent-seal'];
  }
  if (name.includes('小财') || name.includes('缴费') || name.includes('报销')) {
    return AGENT_BOT_SPECS['agent-expense'];
  }
  if (name.includes('小程') || name.includes('阶段') || name.includes('核验')) {
    return AGENT_BOT_SPECS['agent-progress'];
  }
  if (name.includes('小账') || name.includes('营收') || name.includes('账')) {
    return AGENT_BOT_SPECS['agent-ledger'];
  }
  if (name.includes('小铺') || name.includes('门店')) {
    return AGENT_BOT_SPECS['agent-store'];
  }
  return AGENT_BOT_SPECS['agent-clock'];
}

/** 保持透明原画呈现，不添加头像底板 */
export function resolveAgentBackdropStyle(
  _agentId?: string,
  _agentName?: string,
  _isDark = false
): CSSProperties {
  return {
    backgroundColor: 'transparent',
    backgroundImage: 'none',
    borderColor: 'transparent',
    boxShadow: 'none',
  };
}

export interface AgentBotAvatarProps {
  agentId?: string;
  agentName?: string;
  size?: number;
  thinking?: boolean;
  hovered?: boolean;
  activeOnHover?: boolean;
  state?: AgentBotState;
  paused?: boolean;
  interactive?: boolean;
  forceTheme?: 'dark' | 'light';
  className?: string;
  slotClassName?: string;
  ariaLabel?: string;
}

export function AgentBotAvatar({
  agentId,
  agentName,
  size = 44,
  thinking = false,
  hovered = false,
  activeOnHover = true,
  state = 'default',
  paused = false,
  forceTheme,
  className = '',
  slotClassName = '',
  ariaLabel,
}: AgentBotAvatarProps) {
  const isDark = useIsDark();
  const [selfHovered, setSelfHovered] = useState(false);
  void (forceTheme ?? (isDark ? 'dark' : 'light'));
  const spec = resolveAgentBotSpec(agentId, agentName);

  const resolvedState: AgentBotState = thinking ? 'working' : state;
  const isHovered = Boolean(hovered || (activeOnHover && selfHovered));
  const isMoving = resolvedState !== 'default' || isHovered;
  const isAwakeMotion = isMoving && resolvedState !== 'sleeping';

  const motionAttr =
    resolvedState === 'working'
      ? 'thinking'
      : resolvedState === 'sleeping'
      ? 'sleeping'
      : isHovered
      ? 'hover'
      : 'idle';

  const frameWidth = Math.round(size * (spec.width / spec.height) * 100) / 100;
  const activeShadow = `drop-shadow(0 3px 7px ${spec.glowRgba})`;

  return (
    <span
      role="img"
      aria-label={ariaLabel ?? `${agentName || spec.label}（${spec.roleTitle}）`}
      data-agent-bot={spec.id}
      data-avatar-motion={motionAttr}
      data-state={resolvedState}
      data-paused={paused ? 'true' : 'false'}
      onMouseEnter={activeOnHover ? () => setSelfHovered(true) : undefined}
      onMouseLeave={activeOnHover ? () => setSelfHovered(false) : undefined}
      className={`agent-bot-root relative inline-flex items-center justify-center shrink-0 select-none transition-transform duration-200 ease-out ${
        isHovered && !paused && resolvedState !== 'sleeping' ? 'scale-[1.08]' : ''
      } ${resolvedState === 'sleeping' ? 'opacity-75 saturate-75' : ''} ${slotClassName}`}
      style={{ width: size, height: size }}
    >
      {/* Soft feathered character-toned halo only while hovered/working (no card or backdrop plate) */}
      <span
        aria-hidden="true"
        className={`agent-bot-aura pointer-events-none absolute inset-[-10%] rounded-full transition-opacity duration-200 ${
          isAwakeMotion ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background: `radial-gradient(circle, ${spec.glowRgba} 0%, transparent 68%)`,
        }}
      />

      <span
        data-bot-character={spec.motionKey}
        data-bot-active={isMoving ? 'true' : 'false'}
        data-bot-state={resolvedState}
        className={`agent-bot-body relative inline-block w-full h-full ${className}`}
        style={{
          width: frameWidth,
          height: size,
          transformOrigin: '50% 84%',
          filter: isAwakeMotion ? activeShadow : undefined,
        }}
      >
        <img
          src={spec.src}
          width={spec.width}
          height={spec.height}
          alt=""
          aria-hidden="true"
          loading="eager"
          decoding="async"
          draggable={false}
          className="block w-full h-full object-contain select-none pointer-events-none"
        />
      </span>
    </span>
  );
}
