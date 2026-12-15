// Money is stored in paisa; the UI shows whole rupees.
export const rs = (paisa) => Math.round((paisa || 0) / 100).toLocaleString('en-PK');
export const pkr = (paisa) => `PKR ${rs(paisa)}`;
export const pkrShort = (paisa) => {
  const r = (paisa || 0) / 100;
  if (r >= 1e6) return `PKR ${(r / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (r >= 1e5) return `PKR ${(r / 1e3).toFixed(0)}k`;
  return `PKR ${Math.round(r).toLocaleString('en-PK')}`;
};
export const toPaisa = (rupees) => Math.round(Number(String(rupees).replace(/,/g, '')) * 100);
export const dt = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const time = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
export const asOf = (d = new Date()) => `Data as of ${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time(d)}`;
export const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
export const initials = (name = '') => name.split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
export const METHOD = { cash: 'Cash', bank_transfer: 'Bank transfer', digital: 'JazzCash / Easypaisa', cod: 'COD' };
export const MOVE = { opening: 'Opening', receive: 'Received', sale: 'Sale', sale_return: 'Return', cancel_restore: 'Cancelled sale', adjustment_in: 'Adjustment', adjustment_out: 'Adjustment', transfer_out: 'Transfer out', transfer_in: 'Transfer in' };
