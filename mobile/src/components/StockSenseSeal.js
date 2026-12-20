import { useId } from 'react';
import Svg, { Circle, Defs, G, Path, Rect, Text, TextPath } from 'react-native-svg';
import { C } from '../theme';

// The StockSense digital seal, drawn the same way as web/src/components/StockSenseSeal.jsx.
// VERIFIED only when the server has re-checked the receipt's HMAC signature; VOID when it no longer matches.
// A tamper-evident seal from this system, not a government-registered stamp or an FBR e-invoice.

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Pakistan Standard Time, UTC+5, no daylight saving
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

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

export default function StockSenseSeal({ seal, size = 132, paper = C.card }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const verified = seal?.status === 'verified';
  const ink = verified ? C.indigo : C.crit; // indigo ink when genuine, red when void
  const top = `seal-top-${uid}`; const bottom = `seal-bottom-${uid}`;
  return (
    <Svg viewBox="0 0 200 200" width={size} height={size} accessible accessibilityRole="image" accessibilityLabel={sealLabel(seal)} style={{ opacity: 0.92 }}>
      <Defs>
        <Path id={top} d="M 24 100 A 76 76 0 0 1 176 100" />
        <Path id={bottom} d="M 15 100 A 85 85 0 0 0 185 100" />
      </Defs>
      <G>
        <Circle cx="100" cy="100" r="96" fill="none" stroke={ink} strokeWidth="3.5" />
        <Circle cx="100" cy="100" r="90" fill="none" stroke={ink} strokeWidth="1" />
        <Path d="M 36.5 92 A 64 64 0 0 1 163.5 92 M 160.1 122 A 64 64 0 0 1 39.9 122" fill="none" stroke={ink} strokeWidth="1.5" />

        <Text fill={ink} fontSize="14.5" fontWeight="700" letterSpacing="2.4" textAnchor="middle">
          <TextPath href={`#${top}`} startOffset="50%">STOCKSENSE</TextPath>
        </Text>
        <Text fill={ink} fontSize="9.5" fontWeight="600" letterSpacing="1.8" textAnchor="middle">
          <TextPath href={`#${bottom}`} startOffset="50%">TAMPER-EVIDENT SEAL</TextPath>
        </Text>

        {/* The three-garment StockSense mark */}
        <G transform="translate(89 41) scale(1.0476)" fill={ink}>
          <Rect x="2" y="13" width="18" height="5" rx="1.5" />
          <Rect x="0" y="6.5" width="18" height="5" rx="1.5" opacity={0.72} />
          <Rect x="3" y="0" width="18" height="5" rx="1.5" opacity={0.46} />
        </G>
        <Text x="100" y="83" fill={ink} fontSize="12" fontWeight="600" letterSpacing="0.5" textAnchor="middle" fontFamily="monospace">{seal?.number || '—'}</Text>

        <Rect x="3" y="92" width="194" height="30" rx="2" fill={ink} />
        <Text x="100" y="114.5" fill={paper} fontSize={verified ? 20 : 22} fontWeight="800" letterSpacing={verified ? 3.2 : 8} textAnchor="middle">{verified ? 'VERIFIED' : 'VOID'}</Text>

        {verified ? (
          <>
            <Text x="100" y="138" fill={ink} fontSize="10.5" fontWeight="600" letterSpacing="1" textAnchor="middle" fontFamily="monospace">{sealDate(seal.issuedAt)}</Text>
            <Text x="100" y="152" fill={ink} fontSize="10" letterSpacing="1" textAnchor="middle" fontFamily="monospace">#{seal.fingerprint}</Text>
          </>
        ) : (
          <Text x="100" y="144" fill={ink} fontSize="9.5" fontWeight="600" letterSpacing="0.6" textAnchor="middle" fontFamily="monospace">NOT GENUINE</Text>
        )}
      </G>
    </Svg>
  );
}
