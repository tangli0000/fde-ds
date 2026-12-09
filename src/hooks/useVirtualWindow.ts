import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface VirtualWindowOptions {
  totalCount: number;
  itemSize: number;
  overscan?: number;
  defaultViewportSize?: number;
  axis?: 'vertical' | 'horizontal';
}

export interface VirtualWindowResult {
  containerRef: (node: HTMLDivElement | null) => void;
  startIndex: number;
  endIndex: number;
  offsetBefore: number;
  offsetAfter: number;
  totalSize: number;
  onScroll: () => void;
}

export function useVirtualWindow({
  totalCount,
  itemSize,
  overscan = 3,
  defaultViewportSize = 560,
  axis = 'vertical',
}: VirtualWindowOptions): VirtualWindowResult {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const elRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [viewportSize, setViewportSize] = useState(defaultViewportSize);

  const containerRef = useCallback((node: HTMLDivElement | null) => {
    elRef.current = node;
    setContainerEl(node);
    if (!node) {
      setScrollOffset(0);
    }
  }, []);

  useEffect(() => {
    if (!containerEl) return;

    const measure = () => {
      const nextSize =
        axis === 'horizontal' ? containerEl.clientWidth : containerEl.clientHeight;
      if (nextSize > 0) {
        setViewportSize(nextSize);
      }
      const nextScroll =
        axis === 'horizontal' ? containerEl.scrollLeft : containerEl.scrollTop;
      setScrollOffset(nextScroll);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => measure());
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [containerEl, axis]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const onScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = elRef.current;
      if (!el) return;
      const next = axis === 'horizontal' ? el.scrollLeft : el.scrollTop;
      setScrollOffset(next);
    });
  }, [axis]);

  return useMemo(() => {
    const safeItemSize = Math.max(1, itemSize);
    const totalSize = totalCount * safeItemSize;
    if (totalCount === 0) {
      return {
        containerRef,
        startIndex: 0,
        endIndex: 0,
        offsetBefore: 0,
        offsetAfter: 0,
        totalSize: 0,
        onScroll,
      };
    }

    const visibleCount = Math.max(1, Math.ceil(viewportSize / safeItemSize));
    const maxStart = Math.max(0, totalCount - visibleCount);
    const rawStart = Math.floor(scrollOffset / safeItemSize) - overscan;
    const startIndex = Math.max(0, Math.min(maxStart, rawStart));
    const endIndex = Math.min(
      totalCount,
      Math.max(startIndex + visibleCount + overscan * 2, visibleCount)
    );

    const offsetBefore = startIndex * safeItemSize;
    const offsetAfter = Math.max(0, (totalCount - endIndex) * safeItemSize);

    return {
      containerRef,
      startIndex,
      endIndex,
      offsetBefore,
      offsetAfter,
      totalSize,
      onScroll,
    };
  }, [
    totalCount,
    itemSize,
    viewportSize,
    scrollOffset,
    overscan,
    containerRef,
    onScroll,
  ]);
}
