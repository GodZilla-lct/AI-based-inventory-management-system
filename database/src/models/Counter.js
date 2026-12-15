'use strict';
const { Schema, model } = require('mongoose');

/**
 * counters: gap-free sequential numbers. _id is the sequence name:
 *   sale_shop (S-), retailer_order (RO-), receipt (R-), credit_note (CN-), payment (PAY-),
 *   transfer (TR-), return (RET-), dispatch (DSP-), retailer (RT-), purchase_order (PO-).
 * Incremented with findOneAndUpdate({_id}, {$inc:{seq:1}}, {upsert:true, new:true, session}) INSIDE
 * the business transaction, so an aborted sale does not burn a number and two concurrent
 * receipts can never get the same one (write conflict -> retry). The unique index on each
 * `number` field is the second line of defence.
 */
const CounterSchema = new Schema({
  _id: { type: String, required: true },
  seq: { type: Number, required: true, default: 0, min: 0 },
  prefix: { type: String, required: true },
  pad: { type: Number, default: 5 },
}, { collection: 'counters', versionKey: false, timestamps: { createdAt: false, updatedAt: true } });

CounterSchema.statics.next = async function next(name, { session } = {}) {
  const c = await this.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { returnDocument: 'after', session });
  if (!c) throw Object.assign(new Error(`counter ${name} is not initialised (run the seed)`), { code: 'COUNTER_MISSING' });
  return `${c.prefix}-${String(c.seq).padStart(c.pad, '0')}`;
};

module.exports = model('Counter', CounterSchema);
