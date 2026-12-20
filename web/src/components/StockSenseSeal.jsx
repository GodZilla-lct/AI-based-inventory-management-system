import { useId } from 'react';

// The StockSense digital seal: a round, tilted ink stamp that prints the receipt number, the issue date
// and a short fingerprint of the receipt's HMAC signature. It reads VERIFIED only when the server has
// re-checked that signature, and VOID when the receipt data no longer matches it (or doesn't exist).
// It is a tamper-evident seal issued by this system. It is not a government-registered stamp or an FBR e-invoice.

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Pakistan Standard Time is UTC+5 all year (no daylight saving)
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "20 DEC 2026", in Pakistan time, so the web, the phone and a printout all show the same date. */
export function sealDate(value) {
  if (!value) return '';
  const d = new Date(new Date(value).getTime() + PKT_OFFSET_MS);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function sealLabel(seal) {
  if (!seal) return 'StockSense digital seal';
  return seal.status === 'verified'
    ? `StockSense digital seal: verified. Receipt ${seal.number}, issued ${sealDate(seal.issuedAt)}, fingerprint ${seal.fingerprint}.`
    : `StockSense digital seal: void. ${seal.number ? `Receipt ${seal.number} ` : 'This receipt '}does not match its signature.`;
}

/** The three-garment StockSense mark, drawn at (x, y) with the given width. */
const Mark = ({ x, y, w }) => {
  const k = w / 21;
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <rect x="2" y="13" width="18" height="5" rx="1.5" />
      <rect x="0" y="6.5" width="18" height="5" rx="1.5" opacity=".72" />
      <rect x="3" y="0" width="18" height="5" rx="1.5" opacity=".46" />
    </g>
  );
};

export default function StockSenseSeal({ seal, size = 168, tilt = -9, animate = true, className = '' }) {
  const uid = useId().replace(/:/g, '');
  const verified = seal?.status === 'verified';
  const word = verified ? 'VERIFIED' : 'VOID';
  const top = `${uid}-top`; const bottom = `${uid}-bottom`; const rough = `${uid}-ink`;
  return (
    <svg
      viewBox="0 0 200 200" width={size} height={size} role="img" aria-label={sealLabel(seal)}
      className={`seal ${verified ? 'seal-verified' : 'seal-void'} ${animate ? 'seal-animate' : ''} ${className}`}
      style={{ '--seal-tilt': `${tilt}deg` }}
    >
      <defs>
        {/* Top arc runs clockwise over the top; the bottom arc runs the other way so its text reads left to right. */}
        <path id={top} d="M 24 100 A 76 76 0 0 1 176 100" />
        <path id={bottom} d="M 15 100 A 85 85 0 0 0 185 100" />
        {/* A little roughness so it reads as ink on paper rather than a flat icon. */}
        <filter id={rough} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.1" result="moved" />
          <feComponentTransfer in="noise" result="speckle"><feFuncA type="discrete" tableValues="0 1 1 1 1 1 1 1 1 1 1 1" /></feComponentTransfer>
          <feComposite in="moved" in2="speckle" operator="in" />
        </filter>
      </defs>
      <g fill="currentColor" stroke="currentColor" filter={`url(#${rough})`}>
        <circle cx="100" cy="100" r="96" fill="none" strokeWidth="3.5" />
        <circle cx="100" cy="100" r="90" fill="none" strokeWidth="1" />
        {/* Inner ring stops at the band, so the band reads as laid across it. */}
        <path d="M 36.5 92 A 64 64 0 0 1 163.5 92 M 160.1 122 A 64 64 0 0 1 39.9 122" fill="none" strokeWidth="1.5" />

        <text className="seal-arc" stroke="none" fontSize="14.5" fontWeight="700" letterSpacing="2.4">
          <textPath href={`#${top}`} startOffset="50%" textAnchor="middle">STOCKSENSE</textPath>
        </text>
        <text className="seal-arc" stroke="none" fontSize="9.5" fontWeight="600" letterSpacing="1.8">
          <textPath href={`#${bottom}`} startOffset="50%" textAnchor="middle">TAMPER-EVIDENT SEAL</textPath>
        </text>

        <g stroke="none"><Mark x={89} y={41} w={22} /></g>
        <text className="seal-mono" x="100" y="83" textAnchor="middle" stroke="none" fontSize="12" fontWeight="600" letterSpacing=".5">{seal?.number || '—'}</text>

        {/* Solid band across the middle with the status knocked out of it, like a rubber stamp. */}
        <rect x="3" y="92" width="194" height="30" rx="2" stroke="none" />
        <text className="seal-word" x="100" y="114.5" textAnchor="middle" stroke="none" fontSize={verified ? 20 : 22} fontWeight="800" letterSpacing={verified ? 3.2 : 8}>{word}</text>

        {verified ? (
          <>
            <text className="seal-mono" x="100" y="138" textAnchor="middle" stroke="none" fontSize="10.5" fontWeight="600" letterSpacing="1">{sealDate(seal.issuedAt)}</text>
            <text className="seal-mono" x="100" y="152" textAnchor="middle" stroke="none" fontSize="10" letterSpacing="1">#{seal.fingerprint}</text>
          </>
        ) : (
          <text className="seal-mono" x="100" y="144" textAnchor="middle" stroke="none" fontSize="9.5" fontWeight="600" letterSpacing=".6">NOT GENUINE</text>
        )}
      </g>
    </svg>
  );
}
