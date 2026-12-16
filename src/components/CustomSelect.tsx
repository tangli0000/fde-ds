import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

export interface CustomSelectOption {
  value: string;
  label: string;
}

export interface CustomSelectProps {
  id?: string;
  value: string;
  options: readonly (string | CustomSelectOption)[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  size?: 'sm' | 'md';
  variant?: 'default' | 'h5';
}

interface MenuGeometry {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  placement: 'bottom' | 'top';
}

function normalizeOptions(
  options: readonly (string | CustomSelectOption)[]
): CustomSelectOption[] {
  return options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt
  );
}

export function CustomSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = '请选择...',
  className = '',
  size = 'md',
  variant = 'default',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const menuPopover = usePopoverPresence(open);
  const [menuGeo, setMenuGeo] = useState<MenuGeometry | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const selectedOption =
    normalized.find((opt) => opt.value === value) ?? normalized[0];

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn || typeof window === 'undefined') return;
      const rect = btn.getBoundingClientRect();
      const viewportW = window.innerWidth || 1280;
      const viewportH = window.innerHeight || 800;
      const margin = 8;
      const desiredWidth = Math.min(Math.max(rect.width, 200), viewportW - margin * 2);
      const left = Math.min(
        Math.max(margin, rect.left),
        Math.max(margin, viewportW - desiredWidth - margin)
      );
      const spaceBelow = viewportH - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      const estimatedMenuH = Math.min(248, normalized.length * 36 + 12);
      const openAbove = spaceBelow < estimatedMenuH && spaceAbove > spaceBelow;

      if (openAbove) {
        setMenuGeo({
          left,
          width: desiredWidth,
          bottom: Math.max(margin, viewportH - rect.top + 6),
          maxHeight: Math.max(120, Math.min(248, spaceAbove - 6)),
          placement: 'top',
        });
      } else {
        setMenuGeo({
          left,
          width: desiredWidth,
          top: Math.max(margin, rect.bottom + 6),
          maxHeight: Math.max(120, Math.min(248, spaceBelow - 6)),
          placement: 'bottom',
        });
      }
    };

    updatePosition();

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (normalized.length === 0) return;
        e.preventDefault();
        const curIdx = Math.max(
          0,
          normalized.findIndex((o) => o.value === value)
        );
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % normalized.length
            : (curIdx - 1 + normalized.length) % normalized.length;
        onChange(normalized[nextIdx].value);
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, normalized, value, onChange]);

  const isH5 = variant === 'h5';
  const heightCls = size === 'sm' ? 'h-8 px-2.5 text-[11.5px]' : 'h-9 px-3 text-xs';

  const triggerCls = isH5
    ? `w-full min-h-[36px] px-2.5 py-1.5 text-xs bg-white text-[#1E1E1E] border rounded-md inline-flex items-center justify-between gap-2 transition-colors cursor-pointer text-left focus:outline-none ${
        open ? 'border-[#07C160] ring-2 ring-[#07C160]/15' : 'border-[#DCDCDC]'
      }`
    : `w-full ${heightCls} bg-t-surface text-t-text border rounded-lg inline-flex items-center justify-between gap-2 transition-all cursor-pointer text-left focus:outline-none ${
        open
          ? 'border-t-accent ring-2 ring-t-accent/12'
          : 'border-t-border hover:border-t-border-strong/80'
      }`;

  const menuEl =
    menuPopover.shouldRender && menuGeo ? (
      <div
        ref={menuRef}
        role="listbox"
        aria-label={ariaLabel}
        data-popover-state={menuPopover.stateAttr}
        style={{
          position: 'fixed',
          left: menuGeo.left,
          width: menuGeo.width,
          top: menuGeo.top,
          bottom: menuGeo.bottom,
          maxHeight: menuGeo.maxHeight,
          zIndex: 9999,
        }}
        className={`overflow-y-auto scrollbar-light p-1 space-y-0.5 rounded-xl ${
          menuPopover.animClass
        } ${menuGeo.placement === 'top' ? 'origin-bottom' : 'origin-top'} ${
          isH5
            ? 'bg-white/96 backdrop-blur-xl border border-[#E5E5E5] shadow-[0_14px_36px_rgba(15,23,42,0.16)]'
            : 'bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)]'
        }`}
      >
        {normalized.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`w-full px-2.5 py-2 rounded-lg text-xs text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                isH5
                  ? selected
                    ? 'bg-[#E7F8EE] text-[#07C160] font-semibold'
                    : 'text-[#1E1E1E] hover:bg-[#F5F5F5]'
                  : selected
                  ? 'bg-t-elevated/90 text-t-text font-semibold'
                  : 'text-t-text-2 hover:bg-t-subtle hover:text-t-text'
              }`}
            >
              <span className="flex-1 leading-snug break-words">{opt.label}</span>
              {selected && (
                <Check
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isH5 ? 'text-[#07C160]' : 'text-t-accent'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((prev) => !prev)}
        className={`${triggerCls} ${className}`}
      >
        <span className="truncate flex-1">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isH5 ? 'text-[#8C8C8C]' : 'text-t-muted'
          } ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {menuEl && typeof document !== 'undefined'
        ? createPortal(menuEl, document.body)
        : null}
    </>
  );
}
