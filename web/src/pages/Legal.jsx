import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Logo } from '../components/icons';

// Privacy policy and Terms of use. Public pages (linked from sign-in and Settings), written from what the
// code actually stores. The retention periods come from the server, so this page always matches the TTLs.
const UPDATED = '20 December 2026';
const DEFAULTS = { auditDays: 2190, auditSecurityDays: 365, chatDays: 180, sessionDays: 7 };

const years = (d) => (d % 365 === 0 ? `${d / 365} year${d === 365 ? '' : 's'}` : `${d} days`);

export default function Legal({ page }) {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['legal-retention'], queryFn: () => axios.get('/api/v1/legal/retention').then((r) => r.data.data), staleTime: Infinity, retry: false });
  const r = { ...DEFAULTS, ...(q.data || {}) };
  const title = page === 'privacy' ? 'Privacy policy' : 'Terms of use';
  return (
    <main className="legal" id="main">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ color: 'var(--accent)' }}><Logo size={28} /></span>
        <span style={{ fontWeight: 600 }}>StockSense</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm ghost back" onClick={() => (window.history.length > 1 ? nav(-1) : nav('/'))}>Back</button>
      </div>
      <h1>{title}</h1>
      <p className="muted">Last updated {UPDATED}. <Link to={page === 'privacy' ? '/terms' : '/privacy'}>{page === 'privacy' ? 'Terms of use' : 'Privacy policy'}</Link></p>
      {page === 'privacy' ? <Privacy r={r} /> : <Terms />}
    </main>
  );
}

function Privacy({ r }) {
  return (
    <>
      <p>
        StockSense is the business system of a clothing brand ("the business"): its staff and the retailers it supplies
        sign in to manage stock, sales, credit, receipts and deliveries. It is for business use only and is not offered to
        the public. This page explains what personal data it keeps, why, who can see it and for how long.
      </p>
      <p><b>Demo copy.</b> This installation is a final-year project. Every name, phone number, retailer and sale in the demo data is made up.</p>

      <h2>What we store</h2>
      <table>
        <thead><tr><th scope="col">Whose data</th><th scope="col">What</th></tr></thead>
        <tbody>
          <tr><th scope="row">Staff and retailer accounts</th><td>Name, work email, phone (optional), role and shops, password (stored only as a bcrypt hash), failed sign-in count and lock time, last sign-in time, and the Android notification token if you use the app.</td></tr>
          <tr><th scope="row">Sign-in sessions</th><td>A hashed refresh token, whether you used web or mobile, your browser or device name, and when the session ends.</td></tr>
          <tr><th scope="row">Retailers</th><td>Business name, contact person, phone, email, city, address, credit limit and terms, balance, orders, payments, refunds and receipts.</td></tr>
          <tr><th scope="row">Suppliers</th><td>Contact person, phone, email, city and what they supply.</td></tr>
          <tr><th scope="row">Delivery drivers</th><td>Name, phone and vehicle plate on each delivery, with the route and times.</td></tr>
          <tr><th scope="row">Sales and payments</th><td>Items, prices, discounts, payment method and the bank or wallet reference staff type in, and which staff member recorded it. Shop sales do not record the walk-in customer's name or phone.</td></tr>
          <tr><th scope="row">Audit log</th><td>Who changed what and when (for example "sale created" or "stock adjusted"), with the values before and after the change.</td></tr>
          <tr><th scope="row">AI assistant</th><td>Your questions, its answers, the read-only query it ran, the figures it used and your thumbs up or down.</td></tr>
        </tbody>
      </table>
      <p>We do not collect anything we do not use: no location tracking, no contacts, no photos of people, no national ID (CNIC) numbers and no card numbers.</p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run the business: keep stock right, record sales, give credit to retailers and collect payments, issue signed receipts and deliver orders.</li>
        <li>To keep the system secure: sign-in, locking an account after 5 wrong passwords, and seeing who made each change.</li>
        <li>To meet legal duties, such as keeping sales and payment records for tax.</li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li>Access depends on your role. Shop staff see their own shop. A retailer sees only its own account. Admins see everything.</li>
        <li>We do not sell data, show adverts, or use analytics or tracking tools.</li>
        <li>The AI assistant runs on the business's own server, so questions are not sent to an outside AI company. It can only read data your role can already see.</li>
        <li>When online payments are switched on, the payment provider (for example JazzCash or Easypaisa) receives the amount and a reference. The demo uses a mock provider and sends nothing.</li>
        <li>Fonts and all other files are served by StockSense itself, so opening a page does not contact Google or any other third party.</li>
      </ul>

      <h2>Cookies and browser storage</h2>
      <p>
        StockSense sets one cookie: an httpOnly sign-in cookie that keeps you signed in for up to {r.sessionDays} days. It is strictly
        necessary, so no cookie banner is needed. The browser also remembers your day or night setting. There are no tracking or advertising cookies.
      </p>

      <h2>How long we keep it</h2>
      <table>
        <thead><tr><th scope="col">Record</th><th scope="col">Kept for</th></tr></thead>
        <tbody>
          <tr><th scope="row">Sales, payments, receipts, returns and the stock ledger</th><td>6 years, the period Pakistani tax law (Income Tax Ordinance 2001) asks businesses to keep records</td></tr>
          <tr><th scope="row">Audit log of changes to those records</th><td>{years(r.auditDays)}, then deleted automatically</td></tr>
          <tr><th scope="row">Sign-in entries in the audit log</th><td>{years(r.auditSecurityDays)}, then deleted automatically</td></tr>
          <tr><th scope="row">AI assistant chats and their log</th><td>{r.chatDays} days after the last message, then deleted automatically</td></tr>
          <tr><th scope="row">Sign-in sessions</th><td>{r.sessionDays} days, or until you sign out</td></tr>
          <tr><th scope="row">Accounts</th><td>While you work with the business. An admin deactivates the account when you leave. Your name stays on the records you made.</td></tr>
        </tbody>
      </table>

      <h2>How we protect it</h2>
      <ul>
        <li>Passwords are hashed with bcrypt, sign-in tokens last 15 minutes, and the connection is encrypted (HTTPS) in production.</li>
        <li>Receipts carry a signed stamp so anyone can check they are genuine. The stock ledger and audit log cannot be edited.</li>
        <li>Every screen and API call checks your role's permissions on the server.</li>
      </ul>

      <h2>Your choices</h2>
      <p>
        Ask the business's admin to show you the data held about you, correct it, or close your account. Some records,
        such as sales and payments, must be kept for the legal period even after an account is closed.
      </p>

      <h2>Law</h2>
      <p>
        StockSense is run in Pakistan. It follows the Prevention of Electronic Crimes Act 2016 (PECA), which makes unauthorised
        access to information systems and data an offence. Pakistan's Personal Data Protection Bill was not yet law when this page
        was written. The business will follow it once it is passed.
      </p>

      <h2>Changes and contact</h2>
      <p>If this policy changes, the date at the top changes too. Questions go to the business's admin.</p>
    </>
  );
}

function Terms() {
  return (
    <>
      <p>These terms apply to everyone who signs in to StockSense: the business's staff and the retailers it supplies. By signing in you agree to them.</p>
      <p><b>Demo copy.</b> This installation is a final-year project with made-up data. Nothing in it is a real order, payment or debt.</p>

      <h2>1. Who may use it</h2>
      <p>Only people with an account that an admin created. StockSense is for the business's own work. It is not a public shop.</p>

      <h2>2. Your account</h2>
      <ul>
        <li>Keep your password to yourself and do not share your account. Sign out on shared computers.</li>
        <li>After 5 wrong passwords the account locks for 15 minutes. Ask an admin to reset a forgotten password.</li>
        <li>You are responsible for what is done with your account. Every change is logged with your name.</li>
      </ul>

      <h2>3. Using it properly</h2>
      <ul>
        <li>Use only the data your role gives you, and only for your work.</li>
        <li>Do not try to reach other people's data, get around permissions, or copy data out in bulk. Unauthorised access is an offence under PECA 2016.</li>
        <li>Record sales, payments and stock counts truthfully. Fix mistakes with a return, cancellation or adjustment, so both the mistake and the fix stay on record. Sales and payments cannot be edited away.</li>
      </ul>

      <h2>4. Retailer accounts</h2>
      <p>
        Credit limits, payment terms and prices are agreed with the business separately. The balance in StockSense is the business's
        record of what is owed. If you think it is wrong, contact the business, who will check it against the receipts.
      </p>

      <h2>5. Forecasts and the AI assistant</h2>
      <p>
        Forecasts, trends and reorder suggestions are estimates from past sales, not promises. The assistant only reads data and can be
        wrong. Check the figures before you act on them.
      </p>

      <h2>6. Availability</h2>
      <p>The business tries to keep StockSense running but cannot promise it will always be available or free of errors.</p>

      <h2>7. Ending access</h2>
      <p>An admin can deactivate an account at any time, for example when someone leaves or breaks these terms.</p>

      <h2>8. Law</h2>
      <p>These terms follow the laws of Pakistan. How personal data is handled is explained in the <Link to="/privacy">Privacy policy</Link>.</p>

      <h2>9. Changes</h2>
      <p>If these terms change, the date at the top changes too.</p>
    </>
  );
}
