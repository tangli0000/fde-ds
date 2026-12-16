import { useEffect, useState } from 'react';

export interface PopoverPresence {
  shouldRender: boolean;
  animClass: string;
  stateAttr: 'open' | 'closing';
}

/**
 * Keeps a popover / dropdown mounted long enough to play its exit animation
 * before unmounting from the DOM, while mounting synchronously on open.
 */
export function usePopoverPresence(
  open: boolean,
  exitDurationMs = 155
): PopoverPresence {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, exitDurationMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitDurationMs]);

  return {
    shouldRender: open || mounted,
    animClass: open
      ? 'animate-rail-card-enter'
      : 'animate-rail-card-exit pointer-events-none',
    stateAttr: open ? 'open' : 'closing',
  };
}
