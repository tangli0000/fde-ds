import { useState } from 'react';
import type { CSSProperties } from 'react';
import { BotAvatar } from 'bot-avatars';
import type { BotAvatarState, BotAvatarType } from 'bot-avatars';
import { useIsDark } from '../hooks/useTheme';

export interface AgentBotSpec {
  type: BotAvatarType;
  label: string;
  color?: string;
  seed: number;
}

const AGENT_BOT_SPECS: Record<string, AgentBotSpec> = {
  'agent-famai': {
    type: 'clover',
    label: '法脉',
    seed: 0.14,
  },
  'agent-panshi': {
    type: 'flower',
    label: '磐石',
    seed: 0.39,
  },
  'agent-hengzhun': {
    type: 'ghost',
    label: '衡准',
    seed: 0.64,
  },
  'agent-sinan': {
    type: 'square',
    label: '司南',
    color: '#D8349C',
    seed: 0.87,
  },
};

export function resolveAgentBotSpec(agentId?: string, agentName?: string): AgentBotSpec {
  if (agentId && AGENT_BOT_SPECS[agentId]) {
    return AGENT_BOT_SPECS[agentId];
  }
  const name = (agentName || '').trim();
  if (name.includes('磐石') || name.includes('采购')) {
    return AGENT_BOT_SPECS['agent-panshi'];
  }
  if (name.includes('衡准') || name.includes('商机') || name.includes('合同')) {
    return AGENT_BOT_SPECS['agent-hengzhun'];
  }
  if (name.includes('司南') || name.includes('预算') || name.includes('财')) {
    return AGENT_BOT_SPECS['agent-sinan'];
  }
  return AGENT_BOT_SPECS['agent-famai'];
}

const DEFAULT_BACKDROP_TONE = {
  lightTop: '#E4EEFF',
  lightBottom: '#C7DCFF',
  lightBorder: 'rgba(59, 130, 246, 0.24)',
  darkTop: '#243B63',
  darkBottom: '#162542',
  darkBorder: 'rgba(96, 165, 250, 0.30)',
};

const AGENT_BACKDROP_TONES: Partial<Record<BotAvatarType, typeof DEFAULT_BACKDROP_TONE>> = {
  clover: DEFAULT_BACKDROP_TONE,
  flower: {
    lightTop: '#DFFAE9',
    lightBottom: '#BAEED1',
    lightBorder: 'rgba(16, 185, 129, 0.25)',
    darkTop: '#1A4233',
    darkBottom: '#102B20',
    darkBorder: 'rgba(52, 211, 153, 0.28)',
  },
  ghost: {
    lightTop: '#EAE7FA',
    lightBottom: '#D3CDF2',
    lightBorder: 'rgba(109, 98, 198, 0.24)',
    darkTop: '#312B50',
    darkBottom: '#1F1B35',
    darkBorder: 'rgba(167, 139, 250, 0.28)',
  },
  square: {
    lightTop: '#FCE4F2',
    lightBottom: '#F6C6E3',
    lightBorder: 'rgba(216, 52, 156, 0.24)',
    darkTop: '#4A1F3D',
    darkBottom: '#2F1326',
    darkBorder: 'rgba(244, 114, 182, 0.28)',
  },
};

export function resolveAgentBackdropStyle(
  agentId?: string,
  agentName?: string,
  isDark = false
): CSSProperties {
  const spec = resolveAgentBotSpec(agentId, agentName);
  const tone = AGENT_BACKDROP_TONES[spec.type] ?? DEFAULT_BACKDROP_TONE;
  return {
    backgroundImage: isDark
      ? `radial-gradient(circle at 30% 25%, ${tone.darkTop}, ${tone.darkBottom})`
      : `radial-gradient(circle at 30% 25%, ${tone.lightTop}, ${tone.lightBottom})`,
    borderColor: isDark ? tone.darkBorder : tone.lightBorder,
    boxShadow: isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.14)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.72)',
  };
}

export interface AgentBotAvatarProps {
  agentId?: string;
  agentName?: string;
  size?: number;
  thinking?: boolean;
  hovered?: boolean;
  activeOnHover?: boolean;
  state?: BotAvatarState;
  interactive?: boolean;
  forceTheme?: 'dark' | 'light';
  className?: string;
  slotClassName?: string;
  ariaLabel?: string;
}

const IDLE_REST_POSE = { yaw: 0, pitch: 0, roll: 0 } as const;

export function AgentBotAvatar({
  agentId,
  agentName,
  size = 32,
  thinking = false,
  hovered = false,
  activeOnHover = true,
  state = 'default',
  interactive = true,
  forceTheme,
  className = '',
  slotClassName = '',
  ariaLabel,
}: AgentBotAvatarProps) {
  const isDark = useIsDark();
  const [selfHovered, setSelfHovered] = useState(false);
  const resolvedTheme = forceTheme ?? (isDark ? 'dark' : 'light');
  const spec = resolveAgentBotSpec(agentId, agentName);

  const isHovered = Boolean(hovered || (activeOnHover && selfHovered));
  const isMoving = thinking || isHovered || state !== 'default';
  const resolvedState: BotAvatarState = thinking ? 'working' : state;

  // Ghost is soft white (#F4F2FA); give it slightly richer shade & contact shadow on light surfaces
  // so its plush silhouette stays crisp against white/pale backgrounds without boxing it in.
  const isLightGhost = spec.type === 'ghost' && resolvedTheme === 'light';

  return (
    <span
      data-avatar-motion={isMoving ? (thinking ? 'thinking' : 'hover') : 'idle'}
      onMouseEnter={activeOnHover ? () => setSelfHovered(true) : undefined}
      onMouseLeave={activeOnHover ? () => setSelfHovered(false) : undefined}
      className={`relative inline-flex items-center justify-center shrink-0 select-none transition-transform duration-200 ${
        isHovered ? 'scale-[1.08]' : ''
      } ${slotClassName}`}
      style={{ width: size, height: size }}
    >
      <BotAvatar
        type={spec.type}
        size={size}
        color={spec.color}
        state={resolvedState}
        paused={!isMoving}
        pose={isMoving ? undefined : IDLE_REST_POSE}
        face="eyes"
        shading="fabric"
        seed={spec.seed}
        theme={resolvedTheme}
        interactive={interactive && isMoving}
        whirl={0.85}
        brightness={isLightGhost ? 0.96 : undefined}
        saturation={isLightGhost ? 1.75 : undefined}
        shadow={isLightGhost ? 1.35 : undefined}
        aria-label={ariaLabel ?? `${agentName || spec.label} SuperAgent`}
        className={`${
          isLightGhost
            ? 'drop-shadow-[0_1.5px_3px_rgba(30,26,51,0.28)]'
            : resolvedTheme === 'light'
            ? 'drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)]'
            : ''
        } ${className}`}
      />
    </span>
  );
}
