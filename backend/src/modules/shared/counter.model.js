const mongoose = require('mongoose');

// Sequential numbers (sale S-, retailer order RO-, receipt R-, credit note CN-, transfer TR-, return RET-, supplier SUP-, dispatch DSP-).
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
const Counter = mongoose.model('Counter', counterSchema, 'counters');

const FORMATS = {
  sale: { prefix: 'S-', pad: 5, start: 10000 },
  retailer_order: { prefix: 'RO-', pad: 4, start: 2000 },
  receipt: { prefix: 'R-', pad: 5, start: 0 },
  credit_note: { prefix: 'CN-', pad: 5, start: 0 },
  transfer: { prefix: 'TR-', pad: 4, start: 0 },
  return: { prefix: 'RET-', pad: 5, start: 0 },
  supplier: { prefix: 'SUP-', pad: 3, start: 0 },
  dispatch: { prefix: 'DSP-', pad: 4, start: 0 },
};

// Must be called with the surrounding transaction's session so a rolled-back sale does not burn a number.
async function nextNumber(name, session) {
  const f = FORMATS[name];
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  return `${f.prefix}${String(f.start + doc.seq).padStart(f.pad, '0')}`;
}
module.exports = { Counter, nextNumber, FORMATS };
