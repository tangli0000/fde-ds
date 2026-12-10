import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type PaletteId = 'stone' | 'indigo' | 'teal' | 'swiss' | 'plum';

export interface PaletteOption {
  id: PaletteId;
  shortLabel: string;
  name: string;
  subtitle: string;
  swatches: {
    light: { shell: string; surface: string; cta: string; accent: string };
    dark: { shell: string; surface: string; cta: string; accent: string };
  };
  tokens: {
    light: {
      linePrimary: string;
      lineBranch: string;
      extraBranches: string[];
      softBg: string;
      accent: string;
      cta: string;
      danger: string;
      warn: string;
      ok: string;
      muted: string;
      border: string;
      surface: string;
      elevated: string;
    };
    dark: {
      linePrimary: string;
      lineBranch: string;
      extraBranches: string[];
      softBg: string;
      accent: string;
      cta: string;
      danger: string;
      warn: string;
      ok: string;
      muted: string;
      border: string;
      surface: string;
      elevated: string;
    };
  };
}

export const PALETTE_OPTIONS: PaletteOption[] = [
  {
    id: 'stone',
    shortLabel: '方案一',
    name: '暖石纸墨',
    subtitle: '温润米石灰与碳墨赤陶，律所卷宗质感',
    swatches: {
      light: { shell: '#F5F4F0', surface: '#FFFFFF', cta: '#1C1917', accent: '#B85322' },
      dark: { shell: '#121110', surface: '#1B1917', cta: '#C86432', accent: '#E88B5A' },
    },
    tokens: {
      light: {
        linePrimary: '#B85322',
        lineBranch: '#1C1917',
        extraBranches: ['#B85322', '#1C1917', '#15803D', '#B45309'],
        softBg: '#FDF2EC',
        accent: '#B85322',
        cta: '#1C1917',
        danger: '#C83232',
        warn: '#B45309',
        ok: '#15803D',
        muted: '#6B6860',
        border: '#E6E4DD',
        surface: '#FFFFFF',
        elevated: '#EFECE6',
      },
      dark: {
        linePrimary: '#E88B5A',
        lineBranch: '#38BDF8',
        extraBranches: ['#E88B5A', '#38BDF8', '#34D399', '#FBBF24'],
        softBg: '#2F2018',
        accent: '#E88B5A',
        cta: '#C86432',
        danger: '#F87171',
        warn: '#FBBF24',
        ok: '#34D399',
        muted: '#A8A29E',
        border: '#2E2A26',
        surface: '#1B1917',
        elevated: '#292521',
      },
    },
  },
  {
    id: 'indigo',
    shortLabel: '方案二',
    name: '极简曜靛',
    subtitle: '中性冷灰与深曜靛紫，精密 AI 控制台',
    swatches: {
      light: { shell: '#F6F7FA', surface: '#FFFFFF', cta: '#1E1B4B', accent: '#4F46E5' },
      dark: { shell: '#090A0F', surface: '#11131B', cta: '#4F46E5', accent: '#818CF8' },
    },
    tokens: {
      light: {
        linePrimary: '#4F46E5',
        lineBranch: '#0D9488',
        extraBranches: ['#4F46E5', '#0D9488', '#1E1B4B', '#D97706'],
        softBg: '#EEF2FF',
        accent: '#4F46E5',
        cta: '#1E1B4B',
        danger: '#DC2626',
        warn: '#D97706',
        ok: '#059669',
        muted: '#64687A',
        border: '#EAEDF5',
        surface: '#FFFFFF',
        elevated: '#F1F3F8',
      },
      dark: {
        linePrimary: '#818CF8',
        lineBranch: '#2DD4BF',
        extraBranches: ['#818CF8', '#2DD4BF', '#60A5FA', '#FBBF24'],
        softBg: '#1D2040',
        accent: '#818CF8',
        cta: '#4F46E5',
        danger: '#F87171',
        warn: '#FBBF24',
        ok: '#34D399',
        muted: '#9CA3AF',
        border: '#232738',
        surface: '#11131B',
        elevated: '#1C2030',
      },
    },
  },
  {
    id: 'teal',
    shortLabel: '方案三',
    name: '松烟青黛',
    subtitle: '冷松烟灰与深墨松青，理性风控氛围',
    swatches: {
      light: { shell: '#F2F5F4', surface: '#FFFFFF', cta: '#0F3D3E', accent: '#0D9488' },
      dark: { shell: '#0A1110', surface: '#111B1A', cta: '#0D9488', accent: '#2DD4BF' },
    },
    tokens: {
      light: {
        linePrimary: '#0D9488',
        lineBranch: '#0F3D3E',
        extraBranches: ['#0D9488', '#0F3D3E', '#2563EB', '#C27803'],
        softBg: '#ECFAF7',
        accent: '#0D9488',
        cta: '#0F3D3E',
        danger: '#DC2626',
        warn: '#C27803',
        ok: '#059669',
        muted: '#5B6B67',
        border: '#E1E8E6',
        surface: '#FFFFFF',
        elevated: '#E8EFED',
      },
      dark: {
        linePrimary: '#2DD4BF',
        lineBranch: '#38BDF8',
        extraBranches: ['#2DD4BF', '#38BDF8', '#34D399', '#FBBF24'],
        softBg: '#122D2A',
        accent: '#2DD4BF',
        cta: '#0D9488',
        danger: '#F87171',
        warn: '#FBBF24',
        ok: '#34D399',
        muted: '#94B3AE',
        border: '#243533',
        surface: '#111B1A',
        elevated: '#1B2B29',
      },
    },
  },
  {
    id: 'swiss',
    shortLabel: '方案四',
    name: '瑞士银灰',
    subtitle: '极致黑白灰骨架配朱砂信号红，反俗套',
    swatches: {
      light: { shell: '#F4F4F5', surface: '#FFFFFF', cta: '#09090B', accent: '#D93829' },
      dark: { shell: '#09090B', surface: '#121215', cta: '#D93829', accent: '#F87171' },
    },
    tokens: {
      light: {
        linePrimary: '#18181B',
        lineBranch: '#D93829',
        extraBranches: ['#18181B', '#D93829', '#16A34A', '#B45309'],
        softBg: '#FDF2F1',
        accent: '#D93829',
        cta: '#09090B',
        danger: '#D93829',
        warn: '#B45309',
        ok: '#16A34A',
        muted: '#686870',
        border: '#E4E4E7',
        surface: '#FFFFFF',
        elevated: '#ECECEE',
      },
      dark: {
        linePrimary: '#E4E4E7',
        lineBranch: '#F87171',
        extraBranches: ['#E4E4E7', '#F87171', '#34D399', '#FBBF24'],
        softBg: '#2B1717',
        accent: '#F87171',
        cta: '#D93829',
        danger: '#F87171',
        warn: '#FBBF24',
        ok: '#34D399',
        muted: '#A1A1AA',
        border: '#27272E',
        surface: '#121215',
        elevated: '#202026',
      },
    },
  },
  {
    id: 'plum',
    shortLabel: '方案五',
    name: '暮紫沉香',
    subtitle: '深暮紫与沉香绛红，高定投行与法务智库感',
    swatches: {
      light: { shell: '#F6F3F7', surface: '#FFFFFF', cta: '#4A154B', accent: '#7E22CE' },
      dark: { shell: '#110D16', surface: '#1A1422', cta: '#7E22CE', accent: '#D8B4FE' },
    },
    tokens: {
      light: {
        linePrimary: '#7E22CE',
        lineBranch: '#4A154B',
        extraBranches: ['#7E22CE', '#4A154B', '#059669', '#C27803'],
        softBg: '#F5F0FF',
        accent: '#7E22CE',
        cta: '#4A154B',
        danger: '#DC2626',
        warn: '#C27803',
        ok: '#059669',
        muted: '#70687E',
        border: '#E8E3EE',
        surface: '#FFFFFF',
        elevated: '#EFEAEB',
      },
      dark: {
        linePrimary: '#D8B4FE',
        lineBranch: '#E879F9',
        extraBranches: ['#D8B4FE', '#E879F9', '#34D399', '#FBBF24'],
        softBg: '#2D1B36',
        accent: '#D8B4FE',
        cta: '#7E22CE',
        danger: '#F87171',
        warn: '#FBBF24',
        ok: '#34D399',
        muted: '#B8A8C8',
        border: '#352542',
        surface: '#1A1422',
        elevated: '#241B2E',
      },
    },
  },
];

export const DEFAULT_PALETTE: PaletteId = 'indigo';

const THEME_STORAGE_KEY = 'flowpulse_theme';
const THEME_CHANGE_EVENT = 'flowpulse:theme-change';
const PALETTE_STORAGE_KEY = 'flowpulse_palette';
const PALETTE_CHANGE_EVENT = 'flowpulse:palette-change';

function isPaletteId(val: unknown): val is PaletteId {
  return (
    val === 'stone' ||
    val === 'indigo' ||
    val === 'teal' ||
    val === 'swiss' ||
    val === 'plum'
  );
}

export function getPaletteOption(id: PaletteId): PaletteOption {
  return PALETTE_OPTIONS.find((item) => item.id === id) ?? PALETTE_OPTIONS[0];
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage restrictions
  }
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function readInitialPalette(): PaletteId {
  if (typeof window === 'undefined') return DEFAULT_PALETTE;
  try {
    const saved = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isPaletteId(saved)) return saved;
  } catch {
    // Ignore storage restrictions
  }
  const attr = document.documentElement.dataset.palette;
  return isPaletteId(attr) ? attr : DEFAULT_PALETTE;
}

export function applyThemeToDom(theme: ThemeMode, palette?: PaletteId): void {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  const activePalette =
    palette ??
    (isPaletteId(document.documentElement.dataset.palette)
      ? document.documentElement.dataset.palette
      : DEFAULT_PALETTE);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const opt = getPaletteOption(activePalette);
    metaTheme.setAttribute(
      'content',
      isDark ? opt.swatches.dark.shell : opt.swatches.light.shell
    );
  }
}

export function applyPaletteToDom(palette: PaletteId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.palette = palette;
  const isDark = document.documentElement.classList.contains('dark');
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const opt = getPaletteOption(palette);
    metaTheme.setAttribute(
      'content',
      isDark ? opt.swatches.dark.shell : opt.swatches.light.shell
    );
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  useEffect(() => {
    applyThemeToDom(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage restrictions
    }
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: theme }));
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}

export function usePalette() {
  const [palette, setPaletteState] = useState<PaletteId>(readInitialPalette);

  useEffect(() => {
    applyPaletteToDom(palette);
    try {
      window.localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      // Ignore storage restrictions
    }
    window.dispatchEvent(
      new CustomEvent<PaletteId>(PALETTE_CHANGE_EVENT, { detail: palette })
    );
  }, [palette]);

  const setPalette = useCallback((next: PaletteId) => {
    setPaletteState(next);
  }, []);

  return {
    palette,
    paletteOption: getPaletteOption(palette),
    setPalette,
  };
}

export function useIsDark(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  useEffect(() => {
    const sync = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };
    sync();

    const handleCustom = (e: Event) => {
      const detail = (e as CustomEvent<ThemeMode>).detail;
      if (detail === 'dark' || detail === 'light') {
        setIsDark(detail === 'dark');
      } else {
        sync();
      }
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    window.addEventListener(THEME_CHANGE_EVENT, handleCustom);
    return () => {
      observer.disconnect();
      window.removeEventListener(THEME_CHANGE_EVENT, handleCustom);
    };
  }, []);

  return isDark;
}

export function useActivePalette(): PaletteOption {
  const [paletteId, setPaletteId] = useState<PaletteId>(readInitialPalette);

  useEffect(() => {
    const sync = () => {
      const attr = document.documentElement.dataset.palette;
      if (isPaletteId(attr)) setPaletteId(attr);
    };
    sync();

    const handleCustom = (e: Event) => {
      const detail = (e as CustomEvent<PaletteId>).detail;
      if (isPaletteId(detail)) {
        setPaletteId(detail);
      } else {
        sync();
      }
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-palette'],
    });
    window.addEventListener(PALETTE_CHANGE_EVENT, handleCustom);
    return () => {
      observer.disconnect();
      window.removeEventListener(PALETTE_CHANGE_EVENT, handleCustom);
    };
  }, []);

  return getPaletteOption(paletteId);
}
