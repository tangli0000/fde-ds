import { useEffect, useState } from 'react';

interface AvatarWithFallbackProps {
  src?: string;
  name: string;
  sizeClass?: string;
  shape?: 'square' | 'circle';
  textSizeClass?: string;
  className?: string;
}

const MONOGRAM_TONES = [
  'bg-[#E0E7FF] text-[#3730A3] border-[#C7D2FE] dark:bg-[#312E81]/50 dark:text-[#C7D2FE] dark:border-[#4338CA]/60',
  'bg-[#DBEAFE] text-[#1E40AF] border-[#BFDBFE] dark:bg-[#1E3A8A]/50 dark:text-[#BFDBFE] dark:border-[#2563EB]/50',
  'bg-[#CCFBF1] text-[#115E59] border-[#99F6E4] dark:bg-[#134E4A]/50 dark:text-[#99F6E4] dark:border-[#0D9488]/50',
  'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-[#78350F]/45 dark:text-[#FDE68A] dark:border-[#D97706]/50',
  'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1] dark:bg-[#1E293B] dark:text-[#E2E8F0] dark:border-[#33415C]',
];

function toneForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length];
}

export function AvatarWithFallback({
  src,
  name,
  sizeClass = 'w-9 h-9',
  shape = 'square',
  textSizeClass = 'text-xs',
  className = '',
}: AvatarWithFallbackProps) {
  const [failed, setFailed] = useState(false);
  const initial = name.trim().slice(0, 1) || '员';
  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-lg';

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} ${radiusClass} ${toneForName(name)} font-semibold ${textSizeClass} flex items-center justify-center shrink-0 select-none border ${className}`}
        aria-label={name}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} ${radiusClass} object-cover shrink-0 border border-slate-200 dark:border-[#242E42] bg-slate-100 dark:bg-[#192132] ${className}`}
    />
  );
}
