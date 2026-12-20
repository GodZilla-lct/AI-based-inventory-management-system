import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { getData } from '../api/client';
import { IconPrint } from '../components/icons';
import StockSenseSeal from '../components/StockSenseSeal';
import { ErrorBox, Loading } from '../components/ui';
import { dt, METHOD, rs } from '../format';

const Line = ({ label, value, big }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: big ? 18 : 14 }}><span>{label}</span><span className="strong">{value}</span></div>
);

export function ReceiptPaper({ r }) {
  const verifyUrl = `${window.location.origin}/verify/${r.number}`;
  const credit = r.type === 'credit_note';
  return (
    <div className="receipt-stage">
      <article className="receipt-paper" aria-label={`${credit ? 'Credit note' : 'Receipt'} ${r.number}`}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 600 }}>StockSense</div>
          <div className="small muted">{r.locationName} · {credit ? 'Credit note' : 'Sales receipt'}</div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><span className="mono" style={{ fontSize: 16, fontWeight: 500 }}>{r.number}</span><span className="small muted">{dt(r.issuedAt)}</span></div>
        <div className="small muted">Sale {r.saleNumber} · {r.customerName} · served by {r.issuedByName}</div>
        {credit && <div className="banner info">Refund against receipt {r.originalReceiptNumber}. The original receipt is unchanged.</div>}
        <div className="dashed" />
        {r.items.map((i) => <div key={i.sku} style={{ display: 'flex', gap: 8, fontSize: 14 }}><span style={{ flex: 1 }}>{i.name} <span className="muted">× {i.quantity}</span></span><span>{rs(i.lineTotal)}</span></div>)}
        <div className="dashed" />
        <Line label="Sale total (PKR)" value={rs(r.saleTotal)} />
        <Line big label={`${credit ? 'Refunded' : 'Paid now'} · ${METHOD[r.method]}`} value={`${credit ? '−' : ''}${rs(r.amount)}`} />
        {r.tendered ? <div className="small muted">Cash {rs(r.tendered)} · change {rs(r.change)}</div> : null}
        {!credit && r.balanceAfter > 0 && <div className="small">Balance still due: PKR {rs(r.balanceAfter)}</div>}
        <div className="dashed" />
        <div className="receipt-seal">
          <div className="qr"><QRCodeSVG value={verifyUrl} size={96} aria-label="QR code to verify this receipt" /></div>
          <div className="seal-copy">
            <span className="small ink2">Scan to check this receipt is genuine and unchanged. The page shows this same seal.</span>
            <span className="small">Fingerprint <span className="mono" style={{ whiteSpace: 'nowrap' }}>{r.verifyCode}</span></span>
          </div>
          <StockSenseSeal seal={r.seal} size={132} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>Receipts cannot be edited. Refunds create a separate credit note. The StockSense seal is a tamper-evident digital seal (HMAC-SHA256), not a government-registered stamp or an FBR e-invoice.</p>
      </article>
    </div>
  );
}

export default function ReceiptPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['receipt', id], queryFn: () => getData(`/receipts/${id}`) });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div className="no-print" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <h1 style={{ flex: 1 }}>{q.data?.type === 'receipt' ? <span><span className="pos mono" aria-hidden="true" style={{ fontSize: 20, marginRight: 8 }}>●</span>Payment received</span> : 'Receipt'}</h1>
        <button type="button" className="btn ghost" onClick={() => window.print()}><IconPrint />Print</button>
        {q.data && <Link className="btn ghost" to={`/verify/${q.data.number}`} target="_blank">Check seal</Link>}
        <Link className="btn" to="/sales">Back to sales</Link>
      </div>
      <ErrorBox error={q.error} />
      {!q.data ? <div className="card" style={{ maxWidth: 460, width: '100%', margin: '0 auto' }}><Loading rows={8} /></div> : <ReceiptPaper r={q.data} />}
    </div>
  );
}
