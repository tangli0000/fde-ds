import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  HTMLAttributes,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  Ref,
  UIEventHandler,
} from 'react';

export interface OverlayScrollAreaProps {
  children: ReactNode;
  className?: string;
  viewportClassName?: string;
  viewportStyle?: CSSProperties;
  viewportAriaLabel?: string;
  viewportRef?: Ref<HTMLDivElement>;
  onViewportScroll?: UIEventHandler<HTMLDivElement>;
  /** Set true for max-height containers without a fixed/flex-1 outer height */
  autoHeight?: boolean;
  /** Optional trigger value to re-measure scroll metrics when child dimensions change */
  refreshKey?: unknown;
  /** Optional extra attributes (e.g. data-* flags) applied to the scrollable viewport */
  viewportProps?: Omit<
    HTMLAttributes<HTMLDivElement>,
    'className' | 'style' | 'onScroll' | 'children' | 'aria-label'
  > & Record<`data-${string}`, string | undefined>;
}

interface ThumbMetrics {
  visible: boolean;
  height: number;
  top: number;
}

const MIN_THUMB_HEIGHT = 28;
const TRACK_INSET_Y = 12; // matches top-1.5 (6px) + bottom-1.5 (6px)

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
  } else {
    (ref as { current: T | null }).current = value;
  }
}

export function OverlayScrollArea({
  children,
  className = '',
  viewportClassName = '',
  viewportStyle,
  viewportAriaLabel,
  viewportRef,
  onViewportScroll,
  autoHeight = false,
  refreshKey,
  viewportProps,
}: OverlayScrollAreaProps) {
  const internalViewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const [thumb, setThumb] = useState<ThumbMetrics>({
    visible: false,
    height: MIN_THUMB_HEIGHT,
    top: 0,
  });
  const [isScrolling, setIsScrolling] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const setMergedViewportRef = useCallback(
    (node: HTMLDivElement | null) => {
      internalViewportRef.current = node;
      assignRef(viewportRef, node);
    },
    [viewportRef]
  );

  const measure = useCallback(() => {
    const viewport = internalViewportRef.current;
    if (!viewport) return;

    const { scrollTop, scrollHeight, clientHeight } = viewport;
    const overflow = scrollHeight - clientHeight;

    if (overflow <= 1 || clientHeight <= 0) {
      setThumb((prev) =>
        prev.visible ? { visible: false, height: MIN_THUMB_HEIGHT, top: 0 } : prev
      );
      return;
    }

    const trackHeight =
      trackRef.current?.clientHeight || Math.max(0, clientHeight - TRACK_INSET_Y);
    if (trackHeight <= 0) return;

    const rawHeight = (clientHeight / scrollHeight) * trackHeight;
    const height = Math.max(MIN_THUMB_HEIGHT, Math.min(trackHeight, Math.round(rawHeight)));
    const maxTop = Math.max(0, trackHeight - height);
    const ratio = Math.min(1, Math.max(0, scrollTop / overflow));
    const top = Math.round(ratio * maxTop * 10) / 10;

    setThumb((prev) =>
      prev.visible && prev.height === height && prev.top === top
        ? prev
        : { visible: true, height, top }
    );
  }, []);

  const scheduleMeasure = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      measure();
    });
  }, [measure]);

  useEffect(() => {
    const viewport = internalViewportRef.current;
    if (!viewport) return;

    measure();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => scheduleMeasure())
        : null;
    resizeObserver?.observe(viewport);
    Array.from(viewport.children).forEach((child) => {
      resizeObserver?.observe(child);
    });

    const mutationObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            Array.from(viewport.children).forEach((child) => {
              resizeObserver?.observe(child);
            });
            scheduleMeasure();
          })
        : null;
    mutationObserver?.observe(viewport, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, [measure, scheduleMeasure]);

  useEffect(() => {
    measure();
  }, [refreshKey, measure]);

  const handleScroll: UIEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      measure();
      setIsScrolling(true);
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        setIsScrolling(false);
      }, 650);
      onViewportScroll?.(e);
    },
    [measure, onViewportScroll]
  );

  const handleTrackPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const viewport = internalViewportRef.current;
      const track = trackRef.current;
      if (!viewport || !track) return;

      const rect = track.getBoundingClientRect();
      const clickY = e.clientY - rect.top;
      const trackHeight = rect.height || Math.max(1, viewport.clientHeight - TRACK_INSET_Y);
      const maxTop = Math.max(1, trackHeight - thumb.height);
      const targetTop = Math.min(maxTop, Math.max(0, clickY - thumb.height / 2));
      const overflow = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      viewport.scrollTop = (targetTop / maxTop) * overflow;
    },
    [thumb.height]
  );

  const handleThumbPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const viewport = internalViewportRef.current;
      const track = trackRef.current;
      if (!viewport || !track) return;

      dragCleanupRef.current?.();

      const startY = e.clientY;
      const startScrollTop = viewport.scrollTop;
      const trackHeight = track.clientHeight || Math.max(1, viewport.clientHeight - TRACK_INSET_Y);
      const scrollableTrack = Math.max(1, trackHeight - thumb.height);
      const overflow = Math.max(0, viewport.scrollHeight - viewport.clientHeight);

      setIsDragging(true);

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const deltaY = moveEvent.clientY - startY;
        viewport.scrollTop = startScrollTop + (deltaY / scrollableTrack) * overflow;
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        dragCleanupRef.current = null;
        setIsDragging(false);
      };

      dragCleanupRef.current = cleanup;
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    [thumb.height]
  );

  return (
    <div className={`group/scroll relative flex flex-col min-h-0 ${className}`}>
      <div
        ref={setMergedViewportRef}
        aria-label={viewportAriaLabel}
        style={viewportStyle}
        onScroll={handleScroll}
        className={`${
          autoHeight ? '' : 'flex-1 '
        }min-h-0 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${viewportClassName}`}
        {...viewportProps}
      >
        {children}
      </div>

      {thumb.visible && (
        <div
          ref={trackRef}
          aria-hidden="true"
          data-slot="overlay-scrollbar"
          onPointerDown={handleTrackPointerDown}
          className="absolute top-1.5 bottom-1.5 right-[2px] w-2.5 z-10 select-none cursor-pointer"
        >
          <div
            data-slot="overlay-scrollbar-thumb"
            onPointerDown={handleThumbPointerDown}
            style={{
              height: `${thumb.height}px`,
              transform: `translateY(${thumb.top}px)`,
            }}
            className={`ml-auto mr-[1px] rounded-full transition-[width,background-color,opacity] duration-150 ${
              isDragging
                ? 'w-[5px] bg-t-text/40 opacity-100'
                : isScrolling
                ? 'w-[4px] bg-t-text/30 opacity-100'
                : 'w-[4px] bg-t-text/15 group-hover/scroll:bg-t-text/25 hover:!w-[5px] hover:!bg-t-text/35 opacity-85 group-hover/scroll:opacity-100'
            }`}
          />
        </div>
      )}
    </div>
  );
}
