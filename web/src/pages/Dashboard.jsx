import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { ErrorBox, Loading } from '../components/ui';
import { asOf, greeting, pkr, pkrShort, rs } from '../format';

const LOC_COLORS = ['#141414', '#FFFFFF', '#FFD2BF', '#5C5C58'];

export default function Dashboard() {
  const { user, allLocations } = useAuth();
  const [locationId, setLocationId] = useState('');
  const [days, setDays] = useState(14);
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const summary = useQuery({ queryKey: ['dashboard', locationId], queryFn: () => getData('/dashboard/summary', { locationId: locationId || undefined }), refetchInterval: 60000 });
  const series = useQuery({ queryKey: ['series', days, locationId], queryFn: () => getData('/dashboard/sales-series', { days, locationId: locationId || undefined }) });
  const trends = useQuery({ queryKey: ['trends'], queryFn: () => getData('/dashboard/trends') });
  const s = summary.data;
  const max = Math.max(1, ...(series.data || []).map((d) => d.shop + d.retailer));
  const hourly = s?.salesToday.hourly || [];
  const hmax = Math.max(1, ...hourly.map((h) => h.total));

  return (
    <>
      <TopBar title={`${greeting()}, ${user.name.split(' ')[0]}`} sub={s ? asOf(s.asOf) : 'Loading…'}>
        {allLocations && (
          <label className="pill-box"><span className="sr-only">Location</span>
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)} style={{ border: 0, background: 'transparent', fontWeight: 600, height: 44 }}>
              <option value="">All locations</option>
              {(locs.data || []).map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}
            </select>
          </label>
        )}
      </TopBar>
      <ErrorBox error={summary.error} onRetry={summary.refetch} />
      {!s ? <div className="card"><Loading rows={5} /></div> : (
        <section aria-label="Key figures" className="grid-kpi">
          <div className="kpi dark">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#D4D4D0' }}>Sales today
              {s.salesToday.changePct !== null && <span style={{ color: s.salesToday.changePct >= 0 ? '#7BD88F' : '#FF9C8A', fontWeight: 600 }}>{s.salesToday.changePct >= 0 ? '▲' : '▼'} {Math.abs(s.salesToday.changePct)}%</span>}
            </div>
            <div className="big">{pkr(s.salesToday.total)}</div>
            <div style={{ fontSize: 12, color: '#BDBDB8' }}>vs {pkr(s.salesToday.yesterday)} by this time yesterday · {s.salesToday.count} sales</div>
            <svg viewBox="0 0 200 40" width="100%" height="40" role="img" aria-label="Sales by hour today">
              <polyline fill="none" stroke="#FF5A1F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                points={hourly.length > 1 ? hourly.map((h, i) => `${(i / (hourly.length - 1)) * 200},${38 - (h.total / hmax) * 34}`).join(' ') : '0,38 200,38'} />
            </svg>
          </div>
          <div className="kpi orange">
            <div className="strong" style={{ fontSize: 14 }}>Stock on hand</div>
            <div className="big">{s.stock.units.toLocaleString()} units</div>
            <div className="small">{s.stock.variants.toLocaleString()} variants · {s.stock.byLocation.length} location{s.stock.byLocation.length === 1 ? '' : 's'}</div>
            <div style={{ display: 'flex', gap: 2, marginTop: 10, height: 12, borderRadius: 6, overflow: 'hidden' }}>
              {s.stock.byLocation.map((l, i) => <div key={l._id} style={{ flex: l.units || 0.0001, background: LOC_COLORS[i % 4] }} title={`${l.name}: ${l.units}`} />)}
            </div>
            <div style={{ display: 'flex', gap: 12, fontSize: 12, fontWeight: 600, flexWrap: 'wrap' }}>
              {s.stock.byLocation.map((l, i) => <span key={l._id}><span aria-hidden="true">{['■', '□', '▪', '▫'][i % 4]}</span> {l.name} {s.stock.units ? Math.round((l.units / s.stock.units) * 100) : 0}%</span>)}
            </div>
          </div>
          <Link to="/stock?status=attention" className="kpi white">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 600 }}>Low-stock items {(s.lowStock.out + s.lowStock.low) > 0 && <span className="badge b-warn">▲ Action</span>}</div>
            <div className="big">{s.lowStock.out + s.lowStock.low}</div>
            <div className="small muted">{s.lowStock.out} out of stock · {s.lowStock.low} below minimum</div>
            <div className="strong" style={{ marginTop: 'auto', fontSize: 13, color: '#B83200' }}>Review and reorder →</div>
          </Link>
          <div className="kpi grey">
            <div className="strong" style={{ fontSize: 14 }}>Retailer receivables</div>
            <div className="big">{pkrShort(s.receivables.total)}</div>
            <div className="small" style={{ color: '#3D3D3A' }}>{s.receivables.onCredit} retailers on credit · {s.receivables.overLimit} over limit</div>
            <div style={{ marginTop: 'auto', fontSize: 13, fontWeight: 600 }}><Link to="/sales?tab=retailers" style={{ color: '#141414' }}>View balances →</Link></div>
          </div>
        </section>
      )}

      <div className="row">
        <section className="card" style={{ flex: '3 1 520px' }}>
          <div className="card-head">
            <h2>Sales, last {days} days</h2>
            <span className="small" style={{ display: 'flex', gap: 14 }}>
              <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: '#141414', marginRight: 6 }} />Shops</span>
              <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: '#FF5A1F', marginRight: 6 }} />Retailers</span>
            </span>
            <div className="seg" role="group" aria-label="Range">
              {[7, 14, 30].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}
            </div>
          </div>
          {!series.data ? <Loading /> : (
            <>
              <div className="bars" role="img" aria-label={`Daily sales for the last ${days} days`}>
                {series.data.map((d) => (
                  <div key={d.date} className="bar" title={`${d.date}: shops ${pkr(d.shop)} (${d.shopCount}), retailers ${pkr(d.retailer)} (${d.retailerCount})`}>
                    <div style={{ height: `${(d.retailer / max) * 210}px`, background: '#FF5A1F', borderRadius: '4px 4px 0 0' }} />
                    <div style={{ height: `${(d.shop / max) * 210}px`, background: '#141414' }} />
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, fontSize: 11, color: '#5C5C58' }}>
                {series.data.map((d, i) => <span key={d.date} style={{ flex: 1, textAlign: 'center' }}>{days <= 14 || i % 3 === 0 ? Number(d.date.slice(8)) : ''}</span>)}
              </div>
            </>
          )}
        </section>
        <section className="card" style={{ flex: '1 1 300px' }}>
          <div className="card-head"><h2>Alerts</h2><Link to="/stock?status=attention" className="small strong">See all</Link></div>
          {s && s.alerts.length === 0 && <div className="muted">No alerts. Stock is above minimum everywhere.</div>}
          {s?.alerts.map((a) => (
            <div key={a._id} className={`alert ${a.severity === 'critical' ? 'crit' : a.severity === 'warning' ? 'warn' : 'info'}`}>
              <span aria-hidden="true" style={{ fontWeight: 700, color: a.severity === 'critical' ? '#A3231A' : a.severity === 'warning' ? '#8A4B00' : '#1F4E9E' }}>{a.severity === 'critical' ? '■' : a.severity === 'warning' ? '▲' : '◆'}</span>
              <div style={{ flex: 1 }}><div className="strong">{a.title}</div><div className="small muted">{a.message}</div></div>
              {a.link && <Link className="btn sm ghost" to={a.link}>{a.type === 'credit' ? 'View' : 'Open'}</Link>}
            </div>
          ))}
        </section>
      </div>

      <div className="row">
        <section className="card" style={{ flex: '3 1 520px' }}>
          <div className="card-head"><h2>Trending products, 30 days</h2><span className="badge b-neutral">Estimate, not a guarantee</span></div>
          {!trends.data ? <Loading /> : (
            <div className="table-wrap">
              <table className="t" style={{ minWidth: 560 }}>
                <thead><tr><th scope="col">Product</th><th scope="col" className="num">Units, 30 d</th><th scope="col" className="num">Prev. 30 d</th><th scope="col" className="num">Growth</th><th scope="col" className="num">In stock</th></tr></thead>
                <tbody>
                  {trends.data.items.slice(0, 6).map((t) => (
                    <tr key={t._id}>
                      <th scope="row" className="strong">{t.name}</th><td className="num">{t.recent}</td><td className="num">{t.previous}</td>
                      <td className="num strong" style={{ color: t.growthPct >= 0 ? '#1B6B35' : '#A3231A' }}>{t.growthPct >= 0 ? '▲' : '▼'} {Math.abs(t.growthPct)}%</td>
                      <td className="num">{t.inStock.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small muted" style={{ margin: '8px 0 0' }}>{trends.data.basis}</p>
            </div>
          )}
        </section>
        <section className="card" style={{ flex: '1 1 300px' }}>
          <h2>Sales by location, this month</h2>
          {s?.salesByLocationThisMonth.map((r) => (
            <div key={r.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}><span>{r.label}</span><b>{pkrShort(r.total)}</b></div>
              <div className="progress"><div style={{ width: `${(r.total / s.salesByLocationThisMonth[0].total) * 100}%`, background: r.channel === 'retailer' ? '#FF5A1F' : '#141414' }} /></div>
            </div>
          ))}
          <Link to="/insights" className="btn" style={{ marginTop: 'auto' }}>Open reports</Link>
          {s && <p className="small muted" style={{ margin: 0 }}>Month to date: PKR {rs(s.salesByLocationThisMonth.reduce((a, b) => a + b.total, 0))}</p>}
        </section>
      </div>
    </>
  );
}
