import { useState } from 'react';

interface AvatarWithFallbackProps {
  src?: string;
  name: string;
  sizeClass?: string;
}

export function AvatarWithFallback({
  src,
  name,
  sizeClass = 'w-9 h-9',
}: AvatarWithFallbackProps) {
  const [failed, setFailed] = useState(false);
  const initial = name.trim().slice(0, 1) || '员';

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} rounded-lg bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center shrink-0 select-none border border-slate-300`}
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
      className={`${sizeClass} rounded-lg object-cover shrink-0 border border-slate-200 bg-slate-100`}
    />
  );
}
