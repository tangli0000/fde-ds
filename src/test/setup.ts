// The mock layer is written for the browser. Node-env tests get a minimal
// window/localStorage stand-in; jsdom tests keep their real DOM globals.
const storage = new Map<string, string>();

const stubLocalStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
  clear: () => storage.clear(),
};

const globals = globalThis as unknown as Record<string, unknown>;

if (typeof globals.window === 'undefined') {
  globals.window = {
    location: { origin: 'http://localhost' },
    localStorage: stubLocalStorage,
  };
} else {
  (globals.window as { localStorage: unknown }).localStorage = stubLocalStorage;
  const win = globals.window as Window & typeof globalThis;
  if (typeof win.matchMedia !== 'function') {
    win.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
}

// React only silences/enables act() when this flag is present.
(globals as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
