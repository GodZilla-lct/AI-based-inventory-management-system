import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { SecureStore } from './api/client';

// Same tokens as the web app. Day is unbleached cotton, night is the stockroom after closing.
// Text colours meet 4.5:1 on every surface in both moods (checked December 2026), input edges 3:1.
// One accent (madder red), indigo as the second data colour, fabric colours for the 3D shelf only.
const DAY = {
  bg: '#F4F1EB', card: '#FFFDF9', raised: '#EFEBE3', sunk: '#E9E4DA',
  ink: '#1F1B16', ink2: '#5E554A', muted: '#6A6155', line: 'rgba(31,27,22,0.09)', line2: 'rgba(31,27,22,0.17)',
  lineCtl: 'rgba(31,27,22,0.48)', // input edges: 3:1 against the card
  fill: '#1F1B16', onFill: '#FBF8F3',
  accent: '#B23A26', onAccent: '#FFF8F2', accentInk: '#9A2F1D', accentSoft: 'rgba(178,58,38,0.09)',
  indigo: '#2C4C86',
  ok: '#276B3B', okBg: 'rgba(47,122,69,0.10)', warn: '#8A5A00', warnBg: 'rgba(199,150,46,0.16)',
  crit: '#B3261E', critBg: 'rgba(179,38,30,0.08)', info: '#2C4C86', infoBg: 'rgba(44,76,134,0.08)',
  fabrics: ['#A63A24', '#E6DCC8', '#2D4A80', '#C7962E', '#2E2A26', '#7E8C6A'],
  foldTop: 'rgba(255,255,255,0.22)', foldSide: 'rgba(0,0,0,0.20)', floor: 'rgba(31,27,22,0.10)',
  status: 'dark',
};
const NIGHT = {
  bg: '#161513', card: '#1C1A18', raised: '#262421', sunk: '#12110F',
  ink: '#EFE9DE', ink2: '#AAA398', muted: '#9A9388', line: 'rgba(239,233,222,0.08)', line2: 'rgba(239,233,222,0.15)',
  lineCtl: 'rgba(239,233,222,0.38)',
  fill: '#EFE9DE', onFill: '#1A1815',
  accent: '#E2725B', onAccent: '#1A1210', accentInk: '#EE8C76', accentSoft: 'rgba(226,114,91,0.12)',
  indigo: '#8EA7DD',
  ok: '#6CC28A', okBg: 'rgba(108,194,138,0.12)', warn: '#E0B15C', warnBg: 'rgba(224,177,92,0.13)',
  crit: '#F07A6E', critBg: 'rgba(240,122,110,0.12)', info: '#8EA7DD', infoBg: 'rgba(142,167,221,0.12)',
  fabrics: ['#93331F', '#CFC5B1', '#2A4372', '#B08428', '#3A3530', '#6C7859'],
  foldTop: 'rgba(255,240,210,0.10)', foldSide: 'rgba(0,0,0,0.38)', floor: 'rgba(0,0,0,0.35)',
  status: 'light',
};

/** Live colour tokens. Mutated in place when the mood changes; the app then remounts its tree. */
export const C = { ...DAY };
export const R = { lg: 16, md: 12, sm: 8, tag: 4 };
export const EASE = [0.22, 1, 0.36, 1];

const listeners = new Set();
const resolve = (mode) => {
  if (mode !== 'auto') return mode;
  const h = new Date().getHours();
  return h >= 19 || h < 6 ? 'night' : 'day';
};
const apply = (theme) => { Object.assign(C, theme === 'night' ? NIGHT : DAY); listeners.forEach((fn) => fn()); };
/** Screens with styles made outside render register here to rebuild them on a mood change. */
export const onPalette = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const MoodCtx = createContext({ mode: 'auto', theme: 'day', cycle: () => {} });
const MODES = ['auto', 'day', 'night'];

export function MoodProvider({ children }) {
  const [mode, setMode] = useState('auto');
  const [theme, setTheme] = useState(() => { const t = resolve('auto'); apply(t); return t; });
  useEffect(() => { SecureStore.getItemAsync('ss-mood').then((m) => { if (MODES.includes(m)) setMode(m); }).catch(() => {}); }, []);
  useEffect(() => {
    const update = () => setTheme((prev) => { const t = resolve(mode); if (t !== prev) apply(t); return t; });
    update();
    if (mode !== 'auto') return undefined;
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [mode]);
  const cycle = useCallback(() => setMode((m) => {
    const next = MODES[(MODES.indexOf(m) + 1) % MODES.length];
    SecureStore.setItemAsync('ss-mood', next).catch(() => {});
    return next;
  }), []);
  const value = useMemo(() => ({ mode, theme, cycle }), [mode, theme, cycle]);
  return <MoodCtx.Provider value={value}>{children}</MoodCtx.Provider>;
}
export const useMood = () => useContext(MoodCtx);

export const rs = (paisa) => Math.round((paisa || 0) / 100).toLocaleString('en-PK');
export const pkr = (paisa) => `PKR ${rs(paisa)}`;
export const time = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
export const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL || 'http://localhost:5173';
export const METHOD = { cash: 'Cash', bank_transfer: 'Bank transfer', digital: 'JazzCash / Easypaisa', cod: 'COD' };
