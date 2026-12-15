// Same tokens as the web app and the approved design.
export const C = {
  ink: '#141414', ink2: '#3D3D3A', muted: '#5C5C58', line: '#EEEEEB', line2: '#DADAD6', bg: '#EDEDEB', card: '#FFFFFF', soft: '#F2F2F0', grey: '#DCDCD8',
  accent: '#FF5A1F', accentInk: '#B83200', ok: '#1B6B35', okDot: '#1B8A43', okBg: '#E7F4EA', warn: '#8A4B00', warnBg: '#FFF0D6', crit: '#A3231A', critBg: '#FDF1EF', info: '#1F4E9E', infoBg: '#EEF3FC',
};
export const R = { lg: 22, md: 14, sm: 10 };
export const rs = (paisa) => Math.round((paisa || 0) / 100).toLocaleString('en-PK');
export const pkr = (paisa) => `PKR ${rs(paisa)}`;
export const time = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
export const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const METHOD = { cash: 'Cash', bank_transfer: 'Bank transfer', digital: 'JazzCash / Easypaisa', cod: 'COD' };
