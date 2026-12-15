import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { getData } from '../api/client';
import { ErrorBox, Loading } from '../components/ui';
import { dt, METHOD, rs } from '../format';

export function ReceiptPaper({ r }) {
  const verifyUrl = `${window.location.origin}/verify/${r.number}`;
  const credit = r.type === 'credit_note';
  return (
    <article className="receipt-paper" aria-label={`${credit ? 'Credit note' : 'Receipt'} ${r.number}`}>
      <div style={{ textAlign: 'center' }}>
        <div className="strong" style={{ fontFamily: 'Space Grotesk', fontSize: 22 }}>StockSense</div>
        <div className="small muted">{r.locationName} · {credit ? 'Credit note' : 'Sales receipt'}</div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b style={{ fontSize: 18 }}>{r.number}</b><span className="small">{dt(r.issuedAt)}</span></div>
      <div className="small muted">Sale {r.saleNumber} · {r.customerName} · served by {r.issuedByName}</div>
      {credit && <div className="banner info">Refund against receipt {r.originalReceiptNumber}. The original receipt is unchanged.</div>}
      <div className="dashed" />
      {r.items.map((i) => <div key={i.sku} style={{ display: 'flex', gap: 8, fontSize: 14 }}><span style={{ flex: 1 }}>{i.name} × {i.quantity}</span><span>{rs(i.lineTotal)}</span></div>)}
      <div className="dashed" />
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Sale total (PKR)</span><b>{rs(r.saleTotal)}</b></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 18 }}><span>{credit ? 'Refunded' : 'Paid now'} · {METHOD[r.method]}</span><b>{credit ? '−' : ''}{rs(r.amount)}</b></div>
      {r.tendered ? <div className="small muted">Cash {rs(r.tendered)} · change {rs(r.change)}</div> : null}
      {!credit && r.balanceAfter > 0 && <div className="small">Balance still due: PKR {rs(r.balanceAfter)}</div>}
      <div className="dashed" />
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        <QRCodeSVG value={verifyUrl} size={104} aria-label="QR code to verify this receipt" />
        <div className="small"><b>Digitally stamped</b><br />Scan to check this receipt is genuine and unchanged.<br />Code: <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{r.verifyCode}</span></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Receipts cannot be edited. Refunds create a separate credit note. HMAC stamp, not a tax-authority (FBR) invoice.</p>
    </article>
  );
}

export default function ReceiptPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['receipt', id], queryFn: () => getData(`/receipts/${id}`) });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="no-print" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <h1 style={{ flex: 1 }}>{q.data?.type === 'receipt' ? <span><span style={{ color: '#1B8A43' }}>●</span> Payment received</span> : 'Receipt'}</h1>
        <button type="button" className="btn ghost" onClick={() => window.print()}>Print</button>
        {q.data && <Link className="btn ghost" to={`/verify/${q.data.number}`} target="_blank">Check stamp</Link>}
        <Link className="btn accent" to="/sales">Back to sales</Link>
      </div>
      <ErrorBox error={q.error} />
      {!q.data ? <Loading rows={8} /> : <ReceiptPaper r={q.data} />}
    </div>
  );
}
