import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import DispatchTracker from '../components/DispatchTracker';
import { DeliveryHistory, DispatchBadge, DispatchControls, duration, etaText } from '../components/dispatchUi';
import { Empty, ErrorBox, Loading, useToast } from '../components/ui';
import { asOf, day } from '../format';

const COLS = [['confirmed', 'To pack'], ['packed', 'Packed, waiting for a truck'], ['dispatched', 'On the road']];

/** Dispatch board: every open delivery by step, the selected one with its crew, controls and history. */
export default function Dispatch() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [toast, setToast] = useToast();
  const active = useQuery({ queryKey: ['dispatches', 'active'], queryFn: () => getData('/dispatches', { active: 1, limit: 200 }), refetchInterval: 30000 });
  const recent = useQuery({ queryKey: ['dispatches', 'recent'], queryFn: () => getData('/dispatches', { status: 'delivered,returned', limit: 12 }) });
  const all = [...(active.data || []), ...(recent.data || [])];
  const selId = params.get('d') || active.data?.find((d) => d.status === 'dispatched')?._id || active.data?.[0]?._id;
  const sel = all.find((d) => d._id === selId);
  const select = (id) => setParams((p) => { p.set('d', id); return p; });
  const late = (active.data || []).filter((d) => d.late).length;
  const onRoad = (active.data || []).filter((d) => d.status === 'dispatched').length;
  const recentDelivered = (recent.data || []).filter((d) => d.status === 'delivered');
  const onTime = recentDelivered.length ? Math.round((recentDelivered.filter((d) => d.onTime).length / recentDelivered.length) * 100) : null;

  return (
    <>
      <TopBar title="Dispatch" sub={`${onRoad} on the road${late ? ` · ${late} running late` : ''}${onTime != null ? ` · ${onTime}% of recent deliveries on time` : ''} · ${asOf()}`} />
      <ErrorBox error={active.error || recent.error} />
      <div className="row">
        <section className="card" style={{ flex: '3 1 560px' }}>
          <div className="card-head"><h2>Open deliveries</h2><Link className="btn sm ghost" to="/map">See them on the map</Link></div>
          {!active.data ? <Loading rows={6} /> : (
            <div className="board">
              {COLS.map(([status, label]) => {
                const rows = active.data.filter((d) => d.status === status);
                return (
                  <div key={status} className="board-col" aria-label={label}>
                    <h3><span>{label}</span><span className="muted tabular">{rows.length}</span></h3>
                    {rows.length === 0 && <div className="small muted">Nothing here</div>}
                    {rows.map((d) => <BoardCard key={d._id} d={d} on={d._id === selId} onClick={() => select(d._id)} />)}
                  </div>
                );
              })}
            </div>
          )}
          <h2>Recently closed</h2>
          {!recent.data ? <Loading rows={4} /> : recent.data.length === 0 ? <Empty>No deliveries yet</Empty> : (
            <div className="table-wrap"><table className="t">
              <thead><tr><th scope="col">Delivery</th><th scope="col">Retailer</th><th scope="col">Driver</th><th scope="col" className="num">On the road</th><th scope="col">Status</th></tr></thead>
              <tbody>{recent.data.map((d) => (
                <tr key={d._id} className={`clickable ${d._id === selId ? 'selected' : ''}`} onClick={() => select(d._id)}>
                  <th scope="row"><button type="button" style={{ all: 'unset', cursor: 'pointer' }} onClick={() => select(d._id)}><span className="mono">{d.number}</span> <span className="small muted">{d.saleNumber}</span></button></th>
                  <td>{d.retailerName} <span className="small muted">{d.route?.to?.city}</span></td>
                  <td className="small">{d.driver?.name || '—'}</td>
                  <td className="num small">{d.deliveryMinutes != null ? duration(d.deliveryMinutes) : '—'}</td>
                  <td><DispatchBadge d={d} />{d.status === 'delivered' && <span className="small muted"> {d.onTime ? 'on time' : 'late'} · {day(d.deliveredAt)}</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
        {sel ? (
          <section className="card panel" aria-label={`${sel.number} details`}>
            <div>
              <h2>{sel.number} · {sel.retailerName}</h2>
              <div className="small muted">{sel.saleNumber} · {sel.itemCount} pcs from {sel.originName}{can('sale:read') ? <> · <Link to={`/sales?tab=retailer&sale=${sel.saleId}`}>open order</Link></> : null}</div>
            </div>
            <DispatchTracker dispatch={sel} to={sel.retailerName} height={200} />
            {can('dispatch:manage') && <DispatchControls key={`${sel._id}-${sel.status}`} d={sel} onToast={setToast} />}
            <h3>History</h3>
            <DeliveryHistory history={sel.history} />
          </section>
        ) : <section className="card panel"><Empty>Select a delivery</Empty></section>}
      </div>
      {toast}
    </>
  );
}

function BoardCard({ d, on, onClick }) {
  return (
    <button type="button" className={`board-card${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="strong small">{d.retailerName}</span><DispatchBadge d={d} /></span>
      <span className="small muted"><span className="mono">{d.number}</span> · {d.route?.to?.city} · {d.route?.distanceKm} km · {d.itemCount} pcs</span>
      {d.status === 'dispatched'
        ? <span className="small ink2">{d.driver?.name} · ETA {etaText(d.eta)} · {Math.round(d.progress * 100)}%</span>
        : <span className="small muted">{d.driver?.name ? `${d.driver.name} · ${d.vehicle?.plate}` : 'No crew yet'}</span>}
    </button>
  );
}
