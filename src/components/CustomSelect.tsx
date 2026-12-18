import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { usePopoverPresence } from '../hooks/usePopoverPresence';

export interface CustomSelectOption {
  value: string;
  label: string;
  keywords?: string;
}

export interface CustomSelectProps {
  id?: string;
  value: string;
  options: readonly (string | CustomSelectOption)[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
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

function renderHighlightedLabel(label: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return label;
  const lowerLabel = label.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const idx = lowerLabel.indexOf(lowerQuery);
  if (idx < 0) return label;
  return (
    <>
      {label.slice(0, idx)}
      <mark className="bg-transparent text-t-accent font-semibold">
        {label.slice(idx, idx + trimmed.length)}
      </mark>
      {label.slice(idx + trimmed.length)}
    </>
  );
}

export function CustomSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = '请选择...',
  searchable = false,
  searchPlaceholder = '搜索选项…',
  emptyText = '未找到匹配项',
  className = '',
  size = 'md',
  variant = 'default',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const menuPopover = usePopoverPresence(open);
  const [menuGeo, setMenuGeo] = useState<MenuGeometry | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const selectedOption =
    normalized.find((opt) => opt.value === value) ?? normalized[0];

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return normalized;
    return normalized.filter((opt) => {
      const haystack = `${opt.label} ${opt.keywords ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [normalized, query, searchable]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const idx = Math.max(
      0,
      filteredOptions.findIndex((o) => o.value === value)
    );
    setHighlightedIdx(idx);
    if (searchable) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [open, searchable]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query]);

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
      const searchHeaderH = searchable ? 44 : 0;
      const maxMenuH = searchable ? 304 : 248;
      const estimatedMenuH = Math.min(
        maxMenuH,
        normalized.length * 36 + 12 + searchHeaderH
      );
      const openAbove = spaceBelow < estimatedMenuH && spaceAbove > spaceBelow;

      if (openAbove) {
        setMenuGeo({
          left,
          width: desiredWidth,
          bottom: Math.max(margin, viewportH - rect.top + 6),
          maxHeight: Math.max(140, Math.min(maxMenuH, spaceAbove - 6)),
          placement: 'top',
        });
      } else {
        setMenuGeo({
          left,
          width: desiredWidth,
          top: Math.max(margin, rect.bottom + 6),
          maxHeight: Math.max(140, Math.min(maxMenuH, spaceBelow - 6)),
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
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (filteredOptions.length === 0) return;
        e.preventDefault();
        if (searchable) {
          setHighlightedIdx((prev) =>
            e.key === 'ArrowDown'
              ? (prev + 1) % filteredOptions.length
              : (prev - 1 + filteredOptions.length) % filteredOptions.length
          );
        } else {
          const curIdx = Math.max(
            0,
            filteredOptions.findIndex((o) => o.value === value)
          );
          const nextIdx =
            e.key === 'ArrowDown'
              ? (curIdx + 1) % filteredOptions.length
              : (curIdx - 1 + filteredOptions.length) % filteredOptions.length;
          onChange(filteredOptions[nextIdx].value);
        }
      } else if (searchable && e.key === 'Enter' && filteredOptions.length > 0) {
        e.preventDefault();
        const picked = filteredOptions[highlightedIdx] ?? filteredOptions[0];
        if (picked) {
          onChange(picked.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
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
  }, [open, normalized.length, filteredOptions, highlightedIdx, value, onChange, searchable]);

  const isH5 = variant === 'h5';
  const heightCls = size === 'sm' ? 'h-8 px-2.5 text-[11.5px]' : 'h-9 px-3 text-xs';

  const triggerCls = isH5
    ? `w-full min-h-[38px] px-3 py-1.5 text-xs bg-t-surface text-t-text border rounded-lg inline-flex items-center justify-between gap-2 transition-colors cursor-pointer text-left focus:outline-none ${
        open ? 'border-[#07C160] ring-2 ring-[#07C160]/15' : 'border-t-border-strong/75'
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
        className={`flex flex-col overflow-hidden rounded-xl ${
          menuPopover.animClass
        } ${menuGeo.placement === 'top' ? 'origin-bottom' : 'origin-top'} ${
          isH5
            ? 'bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_14px_36px_rgba(15,23,42,0.16)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68)]'
            : 'bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75 dark:border-white/[0.1] shadow-[0_18px_44px_-10px_rgba(15,23,42,0.18),0_4px_14px_-2px_rgba(15,23,42,0.06)] dark:shadow-[0_22px_54px_-10px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.06)]'
        }`}
      >
        {searchable && (
          <div className="p-1.5 border-b border-t-border shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-t-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                data-testid={id ? `${id}-search` : 'custom-select-search'}
                aria-label={searchPlaceholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-8 pl-8 pr-7 text-xs bg-t-input text-t-text placeholder:text-t-muted border border-t-border rounded-lg focus:outline-none focus:border-t-accent"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="p-0.5 text-t-muted hover:text-t-text absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-light p-1 space-y-0.5">
          {filteredOptions.length === 0 ? (
            <div className="px-3 py-5 text-center text-xs text-t-muted">
              {emptyText}
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const selected = opt.value === value;
              const isHighlighted = searchable && idx === highlightedIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => {
                    if (searchable) setHighlightedIdx(idx);
                  }}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-xs text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                    isH5
                      ? selected
                        ? 'bg-[#E7F8EE] dark:bg-[#10291D] text-[#07C160] dark:text-[#34D399] font-semibold'
                        : 'text-t-text-2 hover:bg-t-subtle hover:text-t-text'
                      : selected
                      ? 'bg-t-elevated/90 text-t-text font-semibold'
                      : isHighlighted
                      ? 'bg-t-subtle text-t-text'
                      : 'text-t-text-2 hover:bg-t-subtle hover:text-t-text'
                  }`}
                >
                  <span className="flex-1 leading-snug break-words">
                    {searchable ? renderHighlightedLabel(opt.label, query) : opt.label}
                  </span>
                  {selected && (
                    <Check
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isH5 ? 'text-[#07C160] dark:text-[#34D399]' : 'text-t-accent'
                      }`}
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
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
