import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

// Day and night mood. "auto" follows the shop's clock: night from 7 pm to 6 am.
const MODES = ['auto', 'day', 'night'];
const resolve = (mode) => {
  if (mode !== 'auto') return mode;
  const h = new Date().getHours();
  return h >= 19 || h < 6 ? 'night' : 'day';
};

const MoodCtx = createContext(null);

export function MoodProvider({ children }) {
  const [mode, setMode] = useState(() => localStorage.getItem('ss-mood') || 'auto');
  const [theme, setTheme] = useState(() => resolve(mode));

  useEffect(() => {
    localStorage.setItem('ss-mood', mode);
    const apply = () => setTheme(resolve(mode));
    apply();
    if (mode !== 'auto') return undefined;
    const t = setInterval(apply, 60_000);
    return () => clearInterval(t);
  }, [mode]);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const cycle = useCallback(() => setMode((m) => MODES[(MODES.indexOf(m) + 1) % MODES.length]), []);
  const value = useMemo(() => ({ mode, theme, setMode, cycle }), [mode, theme, cycle]);
  return <MoodCtx.Provider value={value}>{children}</MoodCtx.Provider>;
}

export const useMood = () => useContext(MoodCtx);

/** Pointer-driven 3D tilt. Spread the returned props on any element with the .tilt class. */
export function useTilt(max = 4) {
  const onPointerMove = useCallback((e) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ty', `${(x * max * 2).toFixed(2)}deg`);
    el.style.setProperty('--tx', `${(-y * max * 2).toFixed(2)}deg`);
  }, [max]);
  const onPointerLeave = useCallback((e) => {
    e.currentTarget.style.setProperty('--tx', '0deg');
    e.currentTarget.style.setProperty('--ty', '0deg');
  }, []);
  return { onPointerMove, onPointerLeave };
}
