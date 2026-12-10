interface BrandLockupProps {
  /** `sm` fits the 48px app chrome; `lg` is the loading-screen lockup. */
  size?: 'sm' | 'lg';
}

const BRAND_MARK_SRC = '/src/assets/brand/logo-mark.svg';

/**
 * 擎天智流 brand lockup: the QTProcess orbit mark plus the bilingual wordmark.
 * The mark is decorative because the product name sits next to it.
 */
export function BrandLockup({ size = 'sm' }: BrandLockupProps) {
  const large = size === 'lg';
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap select-none">
      <img
        src={BRAND_MARK_SRC}
        alt=""
        aria-hidden="true"
        className={`${large ? 'h-9' : 'h-6'} w-auto shrink-0`}
      />
      <span className="flex flex-col justify-center">
        <span
          className={`font-display font-bold leading-none tracking-tight text-t-text ${
            large ? 'text-lg' : 'text-[15px]'
          }`}
        >
          擎天智流
        </span>
        <span
          className={`font-semibold leading-none text-t-muted text-[11px] ${
            large ? 'mt-1.5 tracking-[0.16em]' : 'mt-1 tracking-[0.1em]'
          }`}
        >
          QTPROCESS
        </span>
      </span>
    </span>
  );
}
