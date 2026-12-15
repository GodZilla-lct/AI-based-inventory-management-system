// Interface every payment provider implements. Real JazzCash/Easypaisa sandboxes plug in here later;
// nothing else in the app changes. The provider is NEVER called inside a database transaction.
class PaymentProvider {
  // -> { status: 'completed' | 'pending' | 'failed', providerRef, message }
  // eslint-disable-next-line no-unused-vars
  async charge({ amount, wallet, reference, idempotencyKey }) { throw new Error('not implemented'); }
  // -> { status: 'refunded' | 'failed', providerRef }
  // eslint-disable-next-line no-unused-vars
  async refund({ providerRef, amount }) { throw new Error('not implemented'); }
}
module.exports = PaymentProvider;
