import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { TopBar } from '../components/Layout';
import DispatchTracker from '../components/DispatchTracker';
import { DispatchBadge, duration } from '../components/dispatchUi';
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
            <div className="kpi" style={{ gap: 8 }}><div className="label-row">Balance due</div><span className="big">{pkr(d.retailer.balance)}</span>
              <div className="progress"><div style={{ width: `${Math.min(100, (d.retailer.balance / d.retailer.creditLimit) * 100)}%`, background: 'var(--accent)' }} /></div>
              <span className="small muted tabular">Credit used {rs(d.retailer.balance)} of {rs(d.retailer.creditLimit)} limit</span></div>
            <div className="kpi"><div className="label-row">Next due</div><span className="big">{d.nextDue ? day(d.nextDue.date) : 'Nothing due'}</span><span className="small muted tabular">{d.nextDue ? `${d.nextDue.number} · ${pkr(d.nextDue.amount)} · ` : ''}{d.retailer.creditTermsDays}-day terms</span></div>
          </section>
          <div className="row">
            <section className="card" style={{ flex: '2 1 480px' }}>
              <h2>My orders</h2>
              {(() => {
                // Live tracking for the newest order that is still on its way
                const live = d.orders.find((o) => o.status === 'completed' && ['confirmed', 'packed', 'dispatched'].includes(o.dispatchStatus));
                const delivery = live && (d.deliveries || []).find((x) => String(x.saleId) === String(live._id));
                return live && <div><div className="small ink2" style={{ marginBottom: 8 }}>Tracking <span className="mono">{live.number}</span></div><DispatchTracker status={live.dispatchStatus} dispatch={delivery} items={live.itemCount} to="your shop" height={200} showPhone={false} /></div>;
              })()}
              {d.orders.map((o) => {
                const step = STEPS.indexOf(o.dispatchStatus);
                return (
                  <div key={o._id} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="strong"><span className="mono">{o.number}</span> · {o.itemCount} pcs</span>{o.status === 'cancelled' ? <StateBadge map={PAY_STATE} value="refunded" /> : <StateBadge map={PAY_STATE} value={o.paymentStatus} />}</div>
                    {o.status === 'cancelled' ? <div className="small muted">Returned · credit note issued</div> : (
                      <ol className="steps" aria-label="Order progress">
                        {STEPS.map((s, i) => <li key={s} className={i <= step ? 'done' : ''}><div className="bar" /><span className={`small ${i === step ? 'now' : 'muted'}`}>{s[0].toUpperCase() + s.slice(1)}</span></li>)}
                      </ol>
                    )}
                    <div className="small muted tabular">PKR {rs(o.total)} · paid {rs(o.amountPaid)} · {day(o.createdAt)}</div>
                  </div>
                );
              })}
            </section>
            <section className="card" style={{ flex: '1 1 320px' }}>
              <h2>Payments and receipts</h2>
              {d.payments.map((p) => {
                const refund = p.kind === 'refund';
                const doc = refund ? p.creditNoteNumber : p.receiptNumber;
                return <div key={p._id} className="list-row"><div style={{ flex: 1 }}><div className="strong small">{refund ? 'Refund ' : ''}{doc ? <Link className="mono" to={`/verify/${doc}`}>{doc}</Link> : p.status === 'pending' ? 'Pending' : '—'} · {METHOD[p.method]}</div><div className="small muted">{day(p.createdAt)} · {p.saleNumber} · {refund ? 'paid back to you' : p.status === 'completed' ? 'verified' : p.status}</div></div><span className="strong tabular">{refund ? '−' : ''}{rs(p.amount)}</span></div>;
              })}
              <p className="small muted" style={{ margin: 0 }}>You see only your own orders and payments. Orders are placed through the brand's sales team.</p>
              <h2>Delivery history</h2>
              {(d.deliveries || []).length === 0 ? <div className="small muted">No deliveries yet</div> : (() => {
                const done = d.deliveries.filter((x) => x.status === 'delivered');
                const onTime = done.length ? Math.round((done.filter((x) => x.onTime).length / done.length) * 100) : null;
                return <>
                  {onTime != null && <div className="small ink2">{done.length} delivered · {onTime}% on time</div>}
                  {d.deliveries.slice(0, 12).map((x) => (
                    <div key={x._id} className="list-row">
                      <div style={{ flex: 1 }}>
                        <div className="strong small"><span className="mono">{x.saleNumber}</span> · {x.itemCount} pcs</div>
                        <div className="small muted">{x.driver?.name ? `${x.driver.name} · ${x.vehicle?.plate || ''}` : 'Crew not assigned yet'}{x.deliveredAt ? ` · ${day(x.deliveredAt)} · ${duration(x.deliveryMinutes)}${x.onTime ? '' : ' · late'}` : x.eta ? ` · arriving ${day(x.eta)}` : ''}</div>
                      </div>
                      <DispatchBadge d={x} />
                    </div>
                  ))}
                </>;
              })()}
            </section>
          </div>
        </>
      )}
    </>
  );
}
