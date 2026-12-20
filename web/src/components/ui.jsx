import { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api/client';
import { IconLeft, IconRight, IconX } from './icons';

/** Status tag: a shape and a word, never colour alone. */
export function Badge({ tone = 'neutral', icon, children }) {
  return <span className={`badge b-${tone}`}>{icon && <span className="mark" aria-hidden="true">{icon}</span>}{children}</span>;
}

/** The shape alone, for rows that already carry the word. */
export const SEVERITY = {
  critical: { cls: 'crit', mark: '■' },
  warning: { cls: 'warn', mark: '▲' },
  info: { cls: 'info', mark: '◆' },
};
export const severity = (s) => SEVERITY[s] || SEVERITY.info;

export const STOCK_STATE = {
  out: { tone: 'crit', icon: '■', word: 'Out' },
  low: { tone: 'warn', icon: '▲', word: 'Low' },
  ok: { tone: 'ok', icon: '●', word: 'In stock' },
};
export const PAY_STATE = {
  paid: { tone: 'ok', icon: '●', word: 'Paid' },
  partial: { tone: 'accent', icon: '◐', word: 'Partly paid' },
  unpaid: { tone: 'info', icon: '◆', word: 'On credit' },
  refunded: { tone: 'neutral', icon: '↺', word: 'Refunded' },
  partially_refunded: { tone: 'neutral', icon: '↺', word: 'Part refunded' },
};
export const PAYMENT_STATUS = {
  completed: { tone: 'ok', icon: '●', word: 'Completed' }, pending: { tone: 'warn', icon: '◆', word: 'Pending' },
  failed: { tone: 'crit', icon: '■', word: 'Failed' }, refunded: { tone: 'neutral', icon: '↺', word: 'Refunded' },
};
export const StateBadge = ({ map, value, children }) => {
  const s = map[value] || { tone: 'neutral', word: value };
  return <Badge tone={s.tone} icon={s.icon}>{children || s.word}</Badge>;
};

export function Loading({ rows = 4 }) {
  return <div aria-busy="true" aria-label="Loading" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ width: `${92 - i * 8}%` }} />)}</div>;
}
export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return <div className="banner error" role="alert">{errorMessage(error)} {onRetry && <button type="button" className="btn sm ghost" style={{ marginLeft: 8 }} onClick={onRetry}>Try again</button>}</div>;
}
export const Empty = ({ children }) => <div className="empty">{children}</div>;

export function Pager({ meta, page, setPage }) {
  if (!meta || meta.pages <= 1) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.total, meta.page * meta.limit);
  return (
    <div className="pager">
      <span>{from}–{to} of {meta.total.toLocaleString()}</span>
      <button type="button" className="btn sm ghost icon" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><IconLeft /></button>
      <button type="button" className="btn sm ghost icon" disabled={page >= meta.pages} onClick={() => setPage(page + 1)} aria-label="Next page"><IconRight /></button>
    </div>
  );
}

/** Tabs with the keyboard pattern screen-reader users expect: Tab reaches the selected tab, arrows (and Home/End) move. */
export function Tabs({ tabs, value, onChange, label }) {
  const onKeyDown = (e) => {
    const i = tabs.findIndex((t) => t.value === value);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    onChange(next.value);
    e.currentTarget.querySelector(`[data-tab="${next.value}"]`)?.focus();
  };
  return (
    <div className="seg" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" data-tab={t.value} aria-selected={value === t.value} tabIndex={value === t.value ? 0 : -1} onClick={() => onChange(t.value)}>
          {t.label}{t.count ? <span className="badge b-accent mono" style={{ padding: '0 8px' }}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, error, children, id }) {
  // The hint or error is linked to the input (aria-describedby), so a screen reader reads it with the label.
  const noteId = id && (error || hint) ? `${id}-note` : undefined;
  const child = noteId && isValidElement(children) && !children.props['aria-describedby']
    ? cloneElement(children, { 'aria-describedby': noteId, ...(error ? { 'aria-invalid': true } : {}) })
    : children;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {child}
      {error ? <div className="err" role="alert" id={noteId}>{error}</div> : hint ? <div className="hint" id={noteId}>{hint}</div> : null}
    </div>
  );
}

/** Right-side drawer that swings in. Esc closes; focus moves into it. */
export function Drawer({ title, onClose, children, width }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input,select,textarea,button:not([aria-label="Close"])')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      // Keep Tab inside the open drawer, so keyboard users cannot end up behind it.
      const els = [...ref.current.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];
      if (!els.length) return;
      const first = els[0]; const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } else if (!ref.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} style={width ? { width } : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h2 style={{ flex: 1 }}>{title}</h2>
          <button type="button" className="btn sm ghost icon" onClick={onClose} aria-label="Close"><IconX /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState(null);
  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t); }, [msg]);
  const node = msg ? <div className="toast" role="status">{msg}</div> : null;
  return [node, setMsg];
}

export function MoneyInput({ value, onChange, id, ...rest }) {
  return <input id={id} className="input tabular" inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ''))} {...rest} />;
}

/** Small "remove" button with a line icon. */
export const RemoveButton = ({ label, onClick }) => (
  <button type="button" className="btn sm ghost icon" aria-label={label} onClick={onClick}><IconX /></button>
);
