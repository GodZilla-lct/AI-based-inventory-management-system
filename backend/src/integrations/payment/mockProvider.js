const crypto = require('crypto');
const PaymentProvider = require('./PaymentProvider');

// Deterministic mock: the same idempotency key always returns the same provider reference.
// A wallet reference of "FAIL" (or an amount ending in 13 paisa) simulates a declined payment, for demos and tests.
class MockProvider extends PaymentProvider {
  async charge({ amount, wallet, reference, idempotencyKey }) {
    await new Promise((r) => setTimeout(r, 150));
    const providerRef = `MOCK-${(wallet || 'WAL').toUpperCase().slice(0, 4)}-${crypto.createHash('sha1').update(idempotencyKey).digest('hex').slice(0, 10).toUpperCase()}`;
    if (String(reference).toUpperCase() === 'FAIL' || amount % 100 === 13) {
      return { status: 'failed', providerRef, message: 'The wallet declined this payment.' };
    }
    return { status: 'completed', providerRef, message: 'Approved' };
  }

  async refund({ providerRef }) {
    return { status: 'refunded', providerRef: `${providerRef}-RF` };
  }
}
module.exports = MockProvider;
