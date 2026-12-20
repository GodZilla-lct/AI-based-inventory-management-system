import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getData } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useTilt } from '../theme';
import { TopBar } from '../components/Layout';
import Shelf from '../components/Shelf';
import { IconArrow } from '../components/icons';
import { Badge, ErrorBox, Loading, severity } from '../components/ui';
import { asOf, pkr, pkrShort, rs, today } from '../format';

// Round a chart maximum up to 1, 2 or 5 times a power of ten so the scale reads cleanly.
const niceMax = (v) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= v);
};
const short = (paisa) => pkrShort(paisa).replace('PKR ', '');

export default function Dashboard() {
  const { allLocations } = useAuth();
  const tilt = useTilt(3);
  const [locationId, setLocationId] = useState('');
  const [days, setDays] = useState(14);
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => getData('/locations') });
  const summary = useQuery({ queryKey: ['dashboard', locationId], queryFn: () => getData('/dashboard/summary', { locationId: locationId || undefined }), refetchInterval: 60000 });
  const series = useQuery({ queryKey: ['series', days, locationId], queryFn: () => getData('/dashboard/sales-series', { days, locationId: locationId || undefined }) });
  const trends = useQuery({ queryKey: ['trends'], queryFn: () => getData('/dashboard/trends') });
  const s = summary.data;
  const top = niceMax(Math.max(0, ...(series.data || []).map((d) => d.shop + d.retailer)));
  const attention = s ? s.lowStock.out + s.lowStock.low : 0;
  const change = s?.salesToday.changePct;

  return (
    <>
      <TopBar title={today()} sub={s ? asOf(s.asOf) : 'Loading'}>
        {allLocations && (
          <label className="pill-box"><span className="sr-only">Location</span>
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)} style={{ border: 0, fontWeight: 500, height: 40 }}>
              <option value="">All locations</option>
              {(locs.data || []).map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}
            </select>
          </label>
        )}
      </TopBar>
      <ErrorBox error={summary.error} onRetry={summary.refetch} />
      {!s ? <div className="card"><Loading rows={5} /></div> : (
        <section aria-label="Key figures" className="kpi-row">
          <div className="kpi tilt" {...tilt}>
            <div className="label-row">Sales today
              {change !== null && <span className={change >= 0 ? 'pos' : 'neg'} style={{ fontWeight: 500 }}><span className="mono" aria-hidden="true">{change >= 0 ? '▲' : '▼'}</span> {Math.abs(change)}%</span>}
            </div>
            <div className="big">{pkr(s.salesToday.total)}</div>
            <div className="small muted">vs {pkr(s.salesToday.yesterday)} by this time yesterday</div>
            <div className="foot ink2 tabular">{s.salesToday.count} sales</div>
          </div>

          <div className="kpi" style={{ gap: 8 }}>
            <div className="label-row">Stock on hand<span className="small muted tabular">{s.stock.variants.toLocaleString()} variants</span></div>
            <div className="big">{s.stock.units.toLocaleString()} <span className="ink2" style={{ fontSize: 15 }}>units</span></div>
            <Shelf stacks={s.stock.byLocation.map((l) => ({ key: l._id, label: l.name.replace(' shop', ''), units: l.units }))} />
          </div>

          <Link to="/stock?status=attention" className="kpi tilt" {...tilt}>
            <div className="label-row">Low-stock items {attention > 0 && <Badge tone="warn" icon="▲">Action</Badge>}</div>
            <div className="big">{attention}</div>
            <div className="small muted tabular">{s.lowStock.out} out of stock · {s.lowStock.low} below minimum</div>
            <div className="foot" style={{ color: 'var(--accent-ink)', display: 'flex', alignItems: 'center', gap: 8 }}>Review and reorder <IconArrow /></div>
          </Link>

          {s.receivables ? (
            <div className="kpi tilt" {...tilt}>
              <div className="label-row">Retailer receivables</div>
              <div className="big">{pkr(s.receivables.total)}</div>
              <div className="small muted tabular">{s.receivables.onCredit} retailers on credit · {s.receivables.overLimit} over limit</div>
              <div className="foot"><Link to="/sales?tab=retailers" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>View balances <IconArrow /></Link></div>
            </div>
          ) : (
            // Same card, same place, but nothing about retailer balances: this role may not read retailers.
            <div className="kpi tilt" {...tilt}>
              <div className="label-row">Retailer receivables</div>
              <div className="big muted" aria-hidden="true">—</div>
              <div className="small muted">Retailer accounts are handled by head office.</div>
              <div className="foot small muted">Not part of your role</div>
            </div>
          )}
        </section>
      )}

      <div className="row">
        <section className="card" style={{ flex: '3 1 560px' }}>
          <div className="card-head">
            <h2>Sales, last {days} days</h2>
            <span className="legend"><span><i style={{ background: 'var(--ink)' }} />{allLocations ? 'Shops' : 'Your shop'}</span>{allLocations && <span><i style={{ background: 'var(--accent)' }} />Retailers</span>}</span>
            <div className="seg" role="group" aria-label="Range">
              {[7, 14, 30].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}
            </div>
          </div>
          {!series.data ? <Loading /> : (
            <div className="chart" role="img" aria-label={`Daily sales for the last ${days} days, ${allLocations ? 'shops and retailers' : 'your shop'}`}>
              <div className="y" aria-hidden="true">{[1, 0.75, 0.5, 0.25, 0].map((f) => <span key={f}>{f ? short(top * f) : '0'}</span>)}</div>
              <div className="plot">
                <div className="grid" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} />)}</div>
                <div className="bars">
                  {series.data.map((d, i) => (
                    <div key={`${days}-${d.date}`} className="bar" style={{ animationDelay: `${i * 18}ms` }} title={allLocations ? `${d.date}: shops ${pkr(d.shop)} (${d.shopCount}), retailers ${pkr(d.retailer)} (${d.retailerCount})` : `${d.date}: ${pkr(d.shop)} (${d.shopCount} sales)`}>
                      <div style={{ height: `${(d.retailer / top) * 100}%`, background: 'var(--accent)', borderRadius: '3px 3px 0 0' }} />
                      <div style={{ height: `${(d.shop / top) * 100}%`, background: 'var(--ink)', borderRadius: d.retailer ? 0 : '3px 3px 0 0' }} />
                    </div>
                  ))}
                </div>
                <div className="x" aria-hidden="true">
                  {series.data.map((d, i) => <span key={d.date}>{days <= 14 || i % 3 === 0 ? Number(d.date.slice(8)) : ''}</span>)}
                </div>
              </div>
            </div>
          )}
        </section>
        <section className="card" style={{ flex: '1 1 300px' }}>
          <div className="card-head"><h2>Alerts</h2><Link to="/stock?status=attention" className="small strong">See all</Link></div>
          {s && s.alerts.length === 0 && (attention > 0
            ? <div className="muted">No alerts for your role. {attention} {attention === 1 ? 'variant is' : 'variants are'} low or out of stock{allLocations ? '' : ' at your shop'}: <Link to="/stock?status=attention">review stock</Link>.</div>
            : <div className="muted">No alerts. Stock is above minimum {allLocations ? 'everywhere' : 'at your shop'}.</div>)}
          {s?.alerts.map((a) => {
            const sv = severity(a.severity);
            return (
              <div key={a._id} className={`alert ${sv.cls}`}>
                <span className="mark" aria-hidden="true">{sv.mark}</span>
                <div style={{ flex: 1 }}><div className="strong">{a.title}</div><div className="small muted">{a.message}</div></div>
                {a.link && <Link className="btn sm ghost" to={a.link}>{a.type === 'credit' ? 'View' : 'Open'}</Link>}
              </div>
            );
          })}
        </section>
      </div>

      <div className="row">
        <section className="card" style={{ flex: '3 1 560px' }}>
          <div className="card-head"><h2>Trending products, 30 days</h2><Badge tone="neutral">Estimate, not a guarantee</Badge></div>
          {!trends.data ? <Loading /> : (
            <div className="table-wrap">
              <table className="t" style={{ minWidth: 560 }}>
                <thead><tr><th scope="col">Product</th><th scope="col" className="num">Units, 30 d</th><th scope="col" className="num">Prev. 30 d</th><th scope="col" className="num">Growth</th><th scope="col" className="num">In stock</th></tr></thead>
                <tbody>
                  {trends.data.items.slice(0, 6).map((t) => (
                    <tr key={t._id}>
                      <th scope="row" className="strong">{t.name}</th><td className="num">{t.recent}</td><td className="num muted">{t.previous}</td>
                      <td className={`num strong ${t.growthPct >= 0 ? 'pos' : 'neg'}`}><span className="mono" aria-hidden="true">{t.growthPct >= 0 ? '▲' : '▼'}</span> {Math.abs(t.growthPct)}%</td>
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
            <div key={r.label} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}><span>{r.label}</span><span className="strong tabular">{pkr(r.total)}</span></div>
              <div className="progress"><div style={{ width: `${(r.total / Math.max(1, s.salesByLocationThisMonth[0].total)) * 100}%`, background: r.channel === 'retailer' ? 'var(--accent)' : 'var(--ink)' }} /></div>
            </div>
          ))}
          {s && <p className="small muted tabular" style={{ margin: 0 }}>Month to date: PKR {rs(s.salesByLocationThisMonth.reduce((a, b) => a + b.total, 0))}</p>}
          <Link to="/insights" className="btn ghost" style={{ marginTop: 'auto' }}>Open reports</Link>
        </section>
      </div>
    </>
  );
}
