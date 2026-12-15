'use strict';
/**
 * Update-pipeline stages that recompute a sale's derived money fields from its components,
 * so balanceDue / paymentStatus / returnStatus can never drift from amountPaid etc.
 */
const recomputeSale = [
  { $set: { balanceDue: { $subtract: [{ $add: [{ $subtract: ['$total', '$returnedAmount'] }, '$amountRefunded'] }, '$amountPaid'] } } },
  { $set: {
    paymentStatus: { $switch: { branches: [
      { case: { $and: [{ $gt: ['$amountRefunded', 0] }, { $gte: ['$amountRefunded', '$amountPaid'] }] }, then: 'refunded' },
      { case: { $gt: ['$amountRefunded', 0] }, then: 'partially_refunded' },
      { case: { $eq: ['$balanceDue', 0] }, then: 'paid' },
      { case: { $gt: ['$amountPaid', 0] }, then: 'partial' },
    ], default: 'unpaid' } },
    returnStatus: { $switch: { branches: [
      { case: { $eq: [{ $sum: '$lines.returnedQty' }, 0] }, then: 'none' },
      { case: { $eq: [{ $sum: '$lines.returnableQty' }, 0] }, then: 'full' },
    ], default: 'partial' } },
    updatedAt: '$$NOW',
  } },
];

const inc = (fields) => ({ $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { $add: [`$${k}`, v] }])) });

module.exports = { recomputeSale, inc };
