const env = require('../../config/env');
const MockProvider = require('./mockProvider');

let instance;
function getProvider() {
  if (!instance) {
    if (env.paymentProvider !== 'mock') throw new Error(`Payment provider "${env.paymentProvider}" is not configured yet`);
    instance = new MockProvider();
  }
  return instance;
}
module.exports = { getProvider, setProvider: (p) => { instance = p; } };
