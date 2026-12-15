import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Loading } from '../components/ui';
import { dt, METHOD, rs } from '../format';

// Public page the receipt QR links to. Recomputes the HMAC on the server and says valid or not.
export default function Verify() {
  const { number } = useParams();
  const q = useQuery({ queryKey: ['verify', number], queryFn: () => axios.get(`/api/v1/receipts/verify/${encodeURIComponent(number)}`).then((r) => r.data.data), retry: false });
  const d = q.data;
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
        <div className="small muted">StockSense receipt check</div>
        <h1 style={{ fontSize: 26 }}>{number}</h1>
        {!d ? <Loading rows={3} /> : d.valid ? (
          <>
            <div className="banner ok" role="status" style={{ fontSize: 16 }}><b>● Genuine.</b> This {d.type === 'credit_note' ? 'credit note' : 'receipt'} matches its digital stamp.</div>
            <div>{METHOD[d.method]} · PKR {rs(d.amount)} · {d.locationName}</div>
            <div className="small muted">Issued {dt(d.issuedAt)} for sale {d.saleNumber} · code {d.code}</div>
          </>
        ) : (
          <div className="banner error" role="alert" style={{ fontSize: 16 }}><b>■ Not valid.</b> {d.reason}</div>
        )}
        <p className="small muted" style={{ margin: 0 }}>The check is recorded in the audit log. This stamp is not a tax-authority invoice.</p>
      </div>
    </div>
  );
}
