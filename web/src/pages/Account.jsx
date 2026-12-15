import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { TopBar } from '../components/Layout';
import { ErrorBox, Loading, PAY_STATE, StateBadge } from '../components/ui';
import { asOf, day, METHOD, pkr, rs } from '../format';

const STEPS = ['confirmed', 'packed', 'dispatched', 'delivered'];

// Retailer self-service: only this retailer's own orders, payments and receipts (ABAC on the server).
export default function Account() {
  const q = useQuery({ queryKey: ['account'], queryFn: () => getData('/account') });
  const d = q.data;
  return (
    <>
      <TopBar title={d?.retailer.name || 'My account'} sub={asOf()} />
      <ErrorBox error={q.error} />
      {!d ? <div className="card"><Loading rows={6} /></div> : (
        <>
          <section className="grid-kpi">
            <div className="kpi dark"><span style={{ color: '#D4D4D0' }}>Balance due</span><span className="big">{pkr(d.retailer.balance)}</span>
              <div className="progress" style={{ background: '#3D3D3A' }}><div style={{ width: `${Math.min(100, (d.retailer.balance / d.retailer.creditLimit) * 100)}%`, background: '#FF5A1F' }} /></div>
              <span className="small" style={{ color: '#BDBDB8' }}>Credit used {rs(d.retailer.balance)} · limit {rs(d.retailer.creditLimit)}</span></div>
            <div className="kpi white"><span>Next due</span><span className="big">{d.nextDue ? day(d.nextDue.date) : 'Nothing due'}</span><span className="small muted">{d.nextDue ? `${d.nextDue.number} · ${pkr(d.nextDue.amount)} · ` : ''}{d.retailer.creditTermsDays}-day terms</span></div>
          </section>
          <div className="row">
            <section className="card" style={{ flex: '2 1 480px' }}>
              <h2>My orders</h2>
              {d.orders.map((o) => {
                const step = STEPS.indexOf(o.dispatchStatus);
                return (
                  <div key={o._id} style={{ borderBottom: '1px solid #EEEEEB', paddingBottom: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{o.number} · {o.itemCount} pcs</b>{o.status === 'cancelled' ? <StateBadge map={PAY_STATE} value="refunded" /> : <StateBadge map={PAY_STATE} value={o.paymentStatus} />}</div>
                    {o.status === 'cancelled' ? <div className="small muted">Returned · credit note issued</div> : (
                      <ol style={{ display: 'flex', gap: 4, listStyle: 'none', padding: 0, margin: 0 }} aria-label="Order progress">
                        {STEPS.map((s, i) => <li key={s} style={{ flex: 1 }}><div style={{ height: 6, borderRadius: 3, background: i <= step ? '#141414' : '#DADAD6' }} /><span className="small" style={{ fontWeight: i === step ? 700 : 400 }}>{s[0].toUpperCase() + s.slice(1)}</span></li>)}
                      </ol>
                    )}
                    <div className="small muted">PKR {rs(o.total)} · paid {rs(o.amountPaid)} · {day(o.createdAt)}</div>
                  </div>
                );
              })}
            </section>
            <section className="card" style={{ flex: '1 1 320px' }}>
              <h2>Payments and receipts</h2>
              {d.payments.map((p) => <div key={p._id} className="list-row"><div style={{ flex: 1 }}><div className="strong small">{p.receiptNumber ? <Link to={`/verify/${p.receiptNumber}`}>{p.receiptNumber}</Link> : 'Pending'} · {METHOD[p.method]}</div><div className="small muted">{day(p.createdAt)} · {p.saleNumber} · {p.status === 'completed' ? 'verified' : p.status}</div></div><b>{rs(p.amount)}</b></div>)}
              <p className="small muted" style={{ margin: 0 }}>You see only your own orders and payments. Orders are placed through the brand's sales team.</p>
            </section>
          </div>
        </>
      )}
    </>
  );
}
