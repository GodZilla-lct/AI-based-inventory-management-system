'use strict';
/**
 * Database-level rules ($jsonSchema + $expr), applied with collMod.
 * These hold even if someone bypasses Mongoose (mongosh, Compass, a buggy pipeline update,
 * or a future service written in another language). Mongoose validation is the first line,
 * these are the last line. validationAction=error rejects the write.
 */
const int = { bsonType: ['int', 'long'] };
const nonNegInt = { bsonType: ['int', 'long'], minimum: 0 };
const posInt = { bsonType: ['int', 'long'], minimum: 1 };
const money = nonNegInt;

module.exports = {
  stock_levels: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['variantId', 'locationId', 'quantity'],
      properties: {
        variantId: { bsonType: 'objectId' },
        locationId: { bsonType: 'objectId' },
        quantity: { ...nonNegInt, description: 'stock can never be negative' },
        reserved: nonNegInt,
      },
    },
    $expr: { $lte: [{ $ifNull: ['$reserved', 0] }, '$quantity'] },
  },

  stock_movements: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['variantId', 'locationId', 'type', 'quantity', 'balanceAfter', 'ref'],
      properties: {
        type: { enum: ['opening', 'receive', 'sale', 'sale_return', 'cancel_restore', 'adjustment_in', 'adjustment_out', 'transfer_out', 'transfer_in', 'reconcile'] },
        quantity: { ...int, not: { enum: [0] } },
        balanceAfter: nonNegInt,
      },
    },
    $or: [
      { type: { $in: ['sale', 'adjustment_out', 'transfer_out'] }, quantity: { $lt: 0 } },
      { type: { $in: ['opening', 'receive', 'sale_return', 'cancel_restore', 'adjustment_in', 'transfer_in'] }, quantity: { $gt: 0 } },
      { type: 'reconcile' },
    ],
  },

  sales: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['number', 'channel', 'locationId', 'lines', 'total', 'balanceDue', 'status', 'idempotencyKey'],
      properties: {
        channel: { enum: ['shop', 'retailer'] },
        status: { enum: ['pending_approval', 'confirmed', 'completed', 'cancelled'] },
        lines: {
          bsonType: 'array', minItems: 1,
          items: { bsonType: 'object', required: ['variantId', 'quantity', 'unitPrice', 'lineTotal', 'returnedQty', 'returnableQty'],
            properties: { quantity: posInt, unitPrice: money, lineTotal: money, returnedQty: nonNegInt, returnableQty: nonNegInt } },
        },
        subtotal: money, total: money, amountPaid: money, amountPending: money, amountRefunded: money, returnedAmount: money,
        balanceDue: { ...nonNegInt, description: 'no overpayment' },
      },
    },
    $expr: { $and: [
      { $eq: ['$balanceDue', { $subtract: [{ $add: [{ $subtract: ['$total', '$returnedAmount'] }, '$amountRefunded'] }, '$amountPaid'] }] },
      { $lte: ['$amountPending', '$balanceDue'] },
      { $lte: ['$amountRefunded', '$amountPaid'] },
      { $allElementsTrue: [{ $map: { input: '$lines', as: 'l', in: { $eq: [{ $add: ['$$l.returnedQty', '$$l.returnableQty'] }, '$$l.quantity'] } } }] },
      { $or: [{ $ne: ['$channel', 'retailer'] }, { $eq: [{ $type: '$retailerId' }, 'objectId'] }] },
    ] },
  },

  payments: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['number', 'kind', 'saleId', 'method', 'amount', 'status', 'idempotencyKey'],
      properties: {
        kind: { enum: ['payment', 'refund'] },
        amount: posInt,
        refundedAmount: nonNegInt,
        status: { enum: ['pending', 'completed', 'failed', 'cancelled', 'refunded', 'partially_refunded'] },
        method: { enum: ['cash', 'cod', 'bank_transfer', 'jazzcash', 'easypaisa', 'card', 'credit_note'] },
      },
    },
    $expr: { $lte: [{ $ifNull: ['$refundedAmount', 0] }, '$amount'] },
  },

  receipts: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['number', 'type', 'saleId', 'paymentId', 'signature', 'signedPayload', 'issuedAt'],
      properties: {
        type: { enum: ['receipt', 'credit_note'] },
        signature: { bsonType: 'string', pattern: '^[a-f0-9]{64}$' },
      },
    },
  },

  retailers: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['code', 'businessName', 'creditLimit', 'balance'],
      properties: { creditLimit: money, balance: money, storeCredit: money },
    },
  },

  variants: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['productId', 'sku', 'size', 'sellingPrice', 'wholesalePrice', 'costPrice'],
      properties: { sellingPrice: money, wholesalePrice: money, costPrice: money, minStock: nonNegInt },
    },
  },

  audit_logs: {
    $jsonSchema: { bsonType: 'object', required: ['at', 'actor', 'action', 'entity'] },
  },
};
