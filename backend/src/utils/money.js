// All money is stored as integer paisa (1 PKR = 100 paisa). Never use floats for money.
const toPaisa = (rupees) => Math.round(Number(rupees) * 100);
const toRupees = (paisa) => paisa / 100;
const assertPaisa = (n, field = 'amount') => {
  if (!Number.isSafeInteger(n)) throw new Error(`${field} must be an integer number of paisa`);
  return n;
};
module.exports = { toPaisa, toRupees, assertPaisa };
