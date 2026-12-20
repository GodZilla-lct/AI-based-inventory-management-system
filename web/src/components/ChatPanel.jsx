import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { getData, patch, post, errorMessage } from '../api/client';
import { time } from '../format';

const KEY = 'stocksense.chatSession';
const EXAMPLES = ['How many Fleece Hoodies in M are at Gulberg shop?', 'What is running low?', 'Forecast Denim Jacket for the next 4 weeks', 'What should I reorder?'];
const SOURCE_LABEL = { stock_level: 'Stock levels', low_stock: 'Stock levels', sales_summary: 'Sales', top_products: 'Sales', product_info: 'Catalogue', retailer_balances: 'Retailer balances', sales_forecast: 'Random forest forecast', reorder_suggestions: 'Stock and forecast' };

/** Floating assistant. The conversation lives on the server; this keeps only the chat id. */
export default function ChatPanel() {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState(() => sessionStorage.getItem(KEY));
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const list = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    if (!open || loaded) return;
    setLoaded(true);
    if (sessionId) {
      getData(`/chat/sessions/${sessionId}/messages`)
        .then((rows) => setMsgs(rows.map((m) => ({ id: m._id, role: m.role, text: m.content, template: m.template, grounded: m.grounded, answeredBy: m.answeredBy, offline: m.available === false, feedback: m.feedback, at: m.createdAt }))))
        .catch(() => { sessionStorage.removeItem(KEY); setSessionId(null); });
    }
  }, [open, loaded, sessionId]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs, open]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);

  const ask = useMutation({
    mutationFn: (message) => post('/chat', { message, sessionId: sessionId || undefined, client: 'web' }),
    onSuccess: (r) => {
      if (r.sessionId !== sessionId) { setSessionId(r.sessionId); sessionStorage.setItem(KEY, r.sessionId); }
      setMsgs((x) => [...x, { id: r.messageId, role: 'assistant', text: r.reply, template: r.template, grounded: r.grounded, answeredBy: r.answeredBy, offline: !r.available, query: r.query, data: r.data, at: new Date() }]);
    },
    onError: (e) => setMsgs((x) => [...x, { role: 'assistant', text: errorMessage(e), offline: true, at: new Date() }]),
  });
  const send = (message) => {
    const m = message.trim();
    if (!m || ask.isPending) return;
    setMsgs((x) => [...x, { role: 'user', text: m, at: new Date() }]);
    ask.mutate(m);
    setText('');
  };
  const reset = () => { sessionStorage.removeItem(KEY); setSessionId(null); setMsgs([]); };
  const rate = (i, feedback) => {
    const m = msgs[i];
    if (!m.id) return;
    const next = m.feedback === feedback ? null : feedback;
    setMsgs((x) => x.map((y, j) => (j === i ? { ...y, feedback: next } : y)));
    patch(`/chat/messages/${m.id}/feedback`, { feedback: next }).catch(() => {});
  };

  return (
    <>
      <button type="button" className="chat-fab" aria-expanded={open} aria-controls="chat-panel" onClick={() => setOpen(!open)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4.5 5.5h15v10h-8l-4.5 4v-4h-2.5z" strokeLinejoin="round" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" strokeWidth="2.4" strokeLinecap="round" /></svg>
        {open ? 'Close' : 'Ask'}
      </button>
      {open && (
        <section id="chat-panel" className="card chat-panel" role="dialog" aria-label="Assistant">
          <div className="card-head">
            <h2 style={{ fontSize: 15 }}>Assistant</h2>
            <span className="small muted" style={{ flex: 1 }}>Qwen 2.5 · reads live data, never changes it</span>
            <button type="button" className="btn sm ghost" onClick={reset} disabled={!msgs.length}>New chat</button>
          </div>
          <div className="chat-list" ref={list} aria-live="polite">
            {msgs.length === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p className="small muted" style={{ margin: 0 }}>Ask about stock, sales, prices, balances or forecasts. It answers only from data your role can see.</p>
                {EXAMPLES.map((q) => <button key={q} type="button" className="chat-example" onClick={() => send(q)}>{q}</button>)}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={m.id || i} className={`bubble ${m.role === 'user' ? 'me' : 'them'}`}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
                {m.role === 'assistant' && !m.offline && m.template && m.template !== 'help' && (
                  <div className="chat-meta">
                    <span>{SOURCE_LABEL[m.template] || m.template} · {time(m.at)}</span>
                    {m.grounded === false && <span className="chat-flag" title="The model's wording used a number that is not in the data, so the plain answer from the data is shown">Plain answer</span>}
                    <span style={{ flex: 1 }} />
                    <button type="button" className={`chat-rate ${m.feedback === 'up' ? 'on' : ''}`} aria-pressed={m.feedback === 'up'} aria-label="Helpful" onClick={() => rate(i, 'up')}>▲</button>
                    <button type="button" className={`chat-rate ${m.feedback === 'down' ? 'on' : ''}`} aria-pressed={m.feedback === 'down'} aria-label="Not helpful" onClick={() => rate(i, 'down')}>▼</button>
                  </div>
                )}
                {m.query && (
                  <details className="chat-trace">
                    <summary>How I got this</summary>
                    <div className="small muted">Template <code>{m.template}</code>, answered by {m.answeredBy === 'template' ? 'the template (model offline or not grounded)' : m.answeredBy}</div>
                    <pre>{JSON.stringify(m.query, null, 1)}</pre>
                  </details>
                )}
              </div>
            ))}
            {ask.isPending && <div className="muted small">Checking the data…</div>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(text); }} style={{ display: 'flex', gap: 8 }}>
            <label htmlFor="chat-input" className="sr-only">Message</label>
            <input id="chat-input" ref={input} className="input" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Ask a question" />
            <button className="btn accent" type="submit" disabled={ask.isPending || !text.trim()}>Send</button>
          </form>
        </section>
      )}
    </>
  );
}
