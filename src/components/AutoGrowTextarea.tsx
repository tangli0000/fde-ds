import { useLayoutEffect, useRef, useState } from 'react';
import type { TextareaHTMLAttributes } from 'react';

interface AutoGrowTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number;
  maxHeight?: number;
}

/**
 * Multi-line input for workflow action cards: starts compact (1 or 2 rows),
 * expands automatically up to `maxHeight` as text wraps, then scrolls cleanly.
 */
export function AutoGrowTextarea({
  minRows = 1,
  maxHeight = 120,
  className = '',
  value,
  ...rest
}: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      const nextHeight = Math.min(el.scrollHeight, maxHeight);
      el.style.height = `${nextHeight}px`;
      setOverflowing(el.scrollHeight > maxHeight);
    } else {
      setOverflowing(false);
    }
  }, [value, maxHeight]);

  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      style={{ maxHeight }}
      className={`resize-none scrollbar-light ${overflowing ? 'overflow-y-auto' : 'overflow-hidden'} ${className}`}
      {...rest}
    />
  );
}
