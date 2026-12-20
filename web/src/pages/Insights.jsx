import { useState } from 'react';
import { useMutation, useQuery, keepPreviousData } from '@tanstack/react-query';
import { get, getData, post, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../components/Layout';
import { Badge, Empty, Loading, Pager } from '../components/ui';
import { dt, pkr, rs } from '../format';

const iso = (d) => d.toISOString().slice(0, 10);

export default function Insights() {
  const { can } = useAuth();
  return (
    <>
      <TopBar title="Insights" sub="Reports from live data · assistant and audit log" />
      <div className="row">
        <SalesReport />
        {can('chat:use') && <Assistant />}
      </div>
      {can('audit:read') && <Audit />}
      <section className="card" style={{ gap: 12 }}>
        <div className="card-head"><h2 style={{ fontSize: 15 }}>Planned for phase 2</h2></div>
        <ul className="planned">
          {['Dispatch board with status history', 'Payments report', 'PDF and CSV export', 'Assistant on FastAPI and Ollama', 'Nightly trend job', 'Push notifications (FCM)'].map((x) => <li key={x}>{x}</li>)}
        </ul>
      </section>
    </>
  );
}

function SalesReport() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 864e5)));
  const [to, setTo] = useState(iso(new Date()));
  const [channel, setChannel] = useState('');
  const q = useQuery({ queryKey: ['report', from, to, channel], queryFn: () => getData('/dashboard/reports/sales', { from, to: `${to}T23:59:59`, channel: channel || undefined }), placeholderData: keepPreviousData });
  const d = q.data;
  const showCost = d?.byProduct?.[0]?.grossProfit !== undefined;
  const totals = (d?.byChannel || []).reduce((a, c) => ({ revenue: a.revenue + c.revenue, orders: a.orders + c.orders, units: a.units + c.units }), { revenue: 0, orders: 0, units: 0 });
  const gp = showCost ? d.byProduct.reduce((s, r) => s + r.grossProfit, 0) : 0;
  return (
    <section className="card" style={{ flex: '3 1 560px' }}>
      <div className="card-head" style={{ gap: 8 }}>
        <h2>Sales and profit report</h2>
        <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>From <input type="date" className="input" style={{ width: 160, height: 36 }} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>To <input type="date" className="input" style={{ width: 160, height: 36 }} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <select aria-label="Channel" className="input" style={{ width: 'auto', height: 36 }} value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">Both channels</option><option value="shop">Shops</option><option value="retailer">Retailers</option></select>
      </div>
      {!d ? <Loading rows={6} /> : (
        <>
          <div className="grid-kpi">
            <div className="stat-mini"><span className="small ink2">Revenue</span><b style={{ fontSize: 22 }}>{pkr(totals.revenue)}</b></div>
            <div className="stat-mini"><span className="small ink2">Sales and orders</span><b style={{ fontSize: 22 }}>{totals.orders.toLocaleString()}</b></div>
            <div className="stat-mini"><span className="small ink2">Units</span><b style={{ fontSize: 22 }}>{totals.units.toLocaleString()}</b></div>
            {showCost && <div className="stat-mini" style={{ boxShadow: 'inset 2px 0 0 var(--accent)' }}><span className="small ink2">Gross profit, estimated</span><b style={{ fontSize: 22, color: 'var(--accent-ink)' }}>{pkr(gp)}</b><span className="small muted">{totals.revenue ? Math.round((gp / totals.revenue) * 100) : 0}% margin</span></div>}
          </div>
          <div className="table-wrap" style={{ maxHeight: 420 }}>
            <table className="t">
              <thead><tr><th scope="col">Product</th><th scope="col" className="num">Units</th><th scope="col" className="num">Revenue (PKR)</th>{showCost && <th scope="col" className="num">Gross profit</th>}{showCost && <th scope="col" className="num">Margin</th>}</tr></thead>
              <tbody>{d.byProduct.map((r) => <tr key={r._id}><th scope="row">{r.name} <span className="sku">{r.code}</span></th><td className="num">{r.units.toLocaleString()}</td><td className="num">{rs(r.revenue)}</td>{showCost && <td className="num">{rs(r.grossProfit)}</td>}{showCost && <td className="num">{r.revenue ? Math.round((r.grossProfit / r.revenue) * 100) : 0}%</td>}</tr>)}</tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: 0 }}>Live data, {from} to {to}. {d.basis}</p>
        </>
      )}
    </section>
  );
}

function Assistant() {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const m = useMutation({
    mutationFn: (message) => post('/chat', { message, history: msgs.slice(-10) }),
    onSuccess: (r) => setMsgs((x) => [...x, { role: 'assistant', text: r.reply, offline: !r.available }]),
    onError: (e) => setMsgs((x) => [...x, { role: 'assistant', text: errorMessage(e), offline: true }]),
  });
  const send = (e) => { e.preventDefault(); if (!text.trim()) return; setMsgs((x) => [...x, { role: 'user', text }]); m.mutate(text); setText(''); };
  return (
    <section className="card" style={{ flex: '1 1 320px' }}>
      <div className="card-head"><h2>Assistant</h2><span className="small muted">Preview · phase 2</span></div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 200 }} aria-live="polite">
        {msgs.length === 0 && <div className="muted small">Ask about stock, products or an order, e.g. “How many Lawn Kurtas in M are at Gujrat shop?”. It answers only from data your role can see.</div>}
        {msgs.map((x, i) => <div key={i} className={`bubble ${x.role === 'user' ? 'me' : 'them'}`}>{x.text}</div>)}
        {m.isPending && <div className="muted small">Checking the data…</div>}
      </div>
      <form onSubmit={send} style={{ display: 'flex', gap: 8 }}><label htmlFor="chat" className="sr-only">Message</label><input id="chat" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask a question" /><button className="btn" type="submit" disabled={m.isPending}>Send</button></form>
      <p className="small muted" style={{ margin: 0 }}>Answers only from data your role can see. If it can't verify, it says so.</p>
    </section>
  );
}

function Audit() {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['audit', action, from, page], queryFn: () => get('/audit', { action: action || undefined, from: from || undefined, page, limit: 15 }), placeholderData: keepPreviousData });
  return (
    <section className="card">
      <div className="card-head" style={{ gap: 8 }}>
        <h2>Audit log</h2><Badge tone="neutral">Append-only</Badge>
        <select aria-label="Action" className="input" style={{ width: 'auto', height: 36 }} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          <option value="">All actions</option>{['sale', 'order', 'payment', 'receipt', 'stock', 'transfer', 'product', 'variant', 'retailer', 'user', 'role', 'auth'].map((a) => <option key={a} value={a}>{a}.*</option>)}
        </select>
        <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Since <input type="date" className="input" style={{ width: 160, height: 36 }} value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
      </div>
      {!q.data ? <Loading rows={6} /> : q.data.data.length === 0 ? <Empty>No entries</Empty> : (
        <div className="table-wrap"><table className="t" style={{ minWidth: 720 }}>
          <thead><tr><th scope="col">Time</th><th scope="col">User</th><th scope="col">Action</th><th scope="col">Record</th></tr></thead>
          <tbody>{q.data.data.map((a) => <tr key={a._id}><td className="small" style={{ whiteSpace: 'nowrap' }}>{dt(a.createdAt)}</td><td className="small">{a.userName} <span className="muted">({a.roleKey})</span></td><td><code>{a.action}</code></td><td className="small">{a.recordRef}{a.summary ? ` · ${a.summary}` : ''}</td></tr>)}</tbody>
        </table></div>
      )}
      <Pager meta={q.data?.meta} page={page} setPage={setPage} />
    </section>
  );
}
