import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Logo } from '../components/icons';
import { Loading } from '../components/ui';
import StockSenseSeal from '../components/StockSenseSeal';
import { dt, METHOD, rs } from '../format';

// Public page the receipt QR links to. Recomputes the HMAC on the server and says valid or not.
export default function Verify() {
  const { number } = useParams();
  const q = useQuery({ queryKey: ['verify', number], queryFn: () => axios.get(`/api/v1/receipts/verify/${encodeURIComponent(number)}`).then((r) => r.data.data), retry: false });
  const d = q.data;
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center', alignItems: 'center', animation: 'rise var(--t-enter) var(--ease) both' }}>
        <span style={{ color: 'var(--accent)' }}><Logo /></span>
        <div className="small muted">StockSense receipt check</div>
        <h1 className="mono" style={{ fontSize: 24, fontWeight: 500 }}>{number}</h1>
        {d?.seal && <StockSenseSeal seal={d.seal} size={208} className="seal-hero" />}
        {!d ? <div style={{ width: '100%' }}><Loading rows={3} /></div> : d.valid ? (
          <>
            <div className="banner ok" role="status" style={{ fontSize: 15, width: '100%' }}><span className="mono" aria-hidden="true">●</span> <b className="strong">Genuine.</b> This {d.type === 'credit_note' ? 'credit note' : 'receipt'} matches its StockSense digital seal.</div>
            <div className="tabular">{METHOD[d.method]} · PKR {rs(d.amount)} · {d.locationName}</div>
            <div className="small muted">Issued {dt(d.issuedAt)} for sale {d.saleNumber} · fingerprint <span className="mono">{d.code}</span></div>
          </>
        ) : (
          <div className="banner error" role="alert" style={{ fontSize: 15, width: '100%' }}><span className="mono" aria-hidden="true">■</span> <b className="strong">Not valid.</b> {d.reason}</div>
        )}
        <p className="small muted" style={{ margin: 0 }}>The check is recorded in the audit log. The StockSense seal shows whether the receipt has been changed since it was issued. It is not a government-registered stamp or an FBR e-invoice.</p>
      </div>
    </div>
  );
}
