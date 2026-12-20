# The StockSense digital seal, and what would make it legally recognised

_Report note, December 2026. This is a student project's technical write-up, not legal advice._

## What the seal is

Every StockSense receipt and credit note carries a round, tilted **StockSense digital seal**. It prints:

* the receipt number (for example `R-00921`),
* the issue date in Pakistan time (`20 DEC 2026`),
* a short **fingerprint**: the first 8 hex characters of the receipt's HMAC-SHA256 signature (`#BFEC-FAB5`),
* a status band that reads **VERIFIED** (indigo ink) or **VOID** (red ink).

The seal is drawn the same way on the web receipt (`web/src/components/StockSenseSeal.jsx`), the printed or "Save as PDF"
receipt (same component, print styles in `web/src/styles.css`), the Android app (`mobile/src/components/StockSenseSeal.js`)
and the public QR check page (`/verify/:number`).

## How it is tied to the signature

1. When a payment completes, the server signs the receipt's content (number, type, sale, line items, totals, method, issue
   time, shop, customer, original receipt for a credit note) with HMAC-SHA256 and a server-only secret
   (`RECEIPT_HMAC_SECRET`). The receipt is append-only: the app has no update path, and MongoDB validators guard the
   collection as well.
2. Every time a receipt is shown (`GET /api/v1/receipts/:id`) or checked (`GET /api/v1/receipts/verify/:number`), the server
   **recomputes** the HMAC from the stored data and compares it in constant time. The response carries a `seal` object:
   `{ status: 'verified' | 'void', number, fingerprint, issuedAt }`.
3. The seal reads VERIFIED only when the stored data still matches its signature. If anyone edits a receipt directly in
   the database, or the number does not exist, the seal reads VOID and shows no fingerprint or date.
4. The QR code on the receipt opens the public check page, which shows the same seal. A customer can compare the
   fingerprint printed on their paper with the one on the page. Each check is written to the audit log.

`backend/tests/receipts.test.js` covers this: a genuine receipt's seal is VERIFIED on both endpoints with the same
fingerprint, a tampered receipt's seal turns VOID, and an unknown number gets a VOID seal.

## What it is not

The seal is **tamper-evident**: it shows whether a receipt has changed since StockSense issued it. It is **not**:

* a government-registered or court-recognised stamp,
* an FBR (Federal Board of Revenue) sales tax invoice or e-invoice, and it carries no FBR invoice number,
* a certificate-based digital signature from an accredited certification service provider.

The receipt, the check page and the app all say this in plain words under the seal.

Two technical limits matter for the report:

* **HMAC is a shared-secret scheme.** Only the StockSense server can check the seal, and anyone holding the secret could
  also create a valid one. A customer has to trust the StockSense server; they cannot verify the seal offline.
* **The fingerprint is short.** 8 hex characters help a person compare a paper receipt with the check page. They are not
  the security; the full 64-character signature stays on the server.

## What would make it legally recognised in Pakistan

### 1. For tax purposes: FBR POS integration / e-invoicing

For sales tax, a receipt is recognised when it is an **FBR-integrated invoice**. The Sales Tax Rules, 2006, Chapter XIV, as
amended by **S.R.O. 69(I)/2025** (29 January 2025), require notified registered persons (including Tier-1 retailers) to
integrate their point-of-sale or invoicing systems with FBR. Each invoice is reported in real time, gets a unique invoice
number from the Board, and must carry a digital signature and a QR code based on that number. Integration is done
through **PRAL** (Pakistan Revenue Automation, free) or another FBR-licensed integrator, and invoices are kept for six years.

To get there, StockSense would need to:

* register the business for sales tax and obtain POS/e-invoicing credentials from FBR,
* send each sale to FBR's API before printing, and store the FBR invoice number it returns,
* print the FBR invoice number and FBR's QR code on the receipt, next to the
  StockSense seal, which would stay as the shop's own tamper check,
* handle the offline rules (report outages within 24 hours, upload offline invoices within 24 hours).

### 2. For evidence and signatures: the Electronic Transactions Ordinance, 2002

The ETO 2002 already gives electronic records legal recognition: a record cannot be refused validity or admissibility only
because it is electronic (s.3), and an electronic signature can meet a legal requirement for a signature (s.7). An
**advanced electronic signature** (s.2(1)(e)) gets a presumption of authenticity and integrity in proceedings (s.9). That
needs either a signature unique to and under the sole control of the signer that makes later changes detectable, or one
from a certification service provider accredited by the **Electronic Certification Accreditation Council** (the
Certification Council set up under s.18; accreditation under ss.17 and 24).

To move from today's HMAC seal to an advanced electronic signature, StockSense would:

1. switch from HMAC to a **public-key signature** (for example ECDSA P-256 or Ed25519), so anyone can verify a receipt with
   the published public key and only the server's private key, ideally held in an HSM or cloud KMS, can sign,
2. obtain a **signing certificate from an ECAC-accredited certification service provider** for the business, so the key is
   bound to a verified legal identity,
3. embed the signature and certificate chain in the receipt PDF (PAdES) or in the QR payload, so the check works offline,
4. add a trusted timestamp from the provider, so the issue time is proven independently of the shop's clock.

### 3. What this means for the FYP

For the project, the honest claim is: _StockSense issues tamper-evident receipts with a visible digital seal, recomputed on
every view, with a public QR check._ Legal recognition as a tax invoice needs FBR integration, and stronger standing as a
signature under ETO 2002 needs public-key signing with a certificate from an ECAC-accredited provider. Both are listed as
future work.

## Sources

* Electronic Transactions Ordinance, 2002 (State Bank of Pakistan copy): https://www.sbp.org.pk/about/act/ETC202.pdf
* FBR, POS legal provisions (Sales Tax Rules Chapter XIV, S.R.O. 69(I)/2025, Tier-1 retailer orders): https://www.fbr.gov.pk/pos-legal-provisions/163085/163086
* EY tax alert, "Pakistan amends sales tax rules for implementation of electronic invoicing": https://www.ey.com/en_gl/technical/tax-alerts/pakistan-amends-sales-tax-rules-for-implementation-of-electronic-invoicing
* KPMG Pakistan, "A Brief on Integration Rules" (2025): https://assets.kpmg.com/content/dam/kpmg/pk/pdf/2025/02/A-Brief-on-Integration-Rules.pdf
