/**
 * Database-level rules ($jsonSchema + $expr), applied by src/db/setup.js with collMod.
 * Mongoose validation is the first line of defence; these are the last line. They still hold if someone
 * writes to MongoDB directly (mongosh, Compass, a raw insert, or the Phase 2 AI service by mistake).
 * validationAction=error makes MongoDB reject the write.
 *
 * Mongoose stores whole numbers as int32 or double depending on size, so "integer" here means
 * bsonType number + multipleOf 1 rather than bsonType int.
 */
const int = { bsonType: 'number', multipleOf: 1 };
const nonNegInt = { ...int, minimum: 0 };
const posInt = { ...int, minimum: 1 };
const money = nonNegInt; // paisa
const oid = { bsonType: 'objectId' };
const ifNull0 = (f) => ({ $ifNull: [f, 0] });

const OUT_TYPES = ['sale', 'adjustment_out', 'transfer_out'];
const IN_TYPES = ['opening', 'receive', 'sale_return', 'cancel_restore', 'adjustment_in', 'transfer_in'];

module.exports = {
  stock_levels: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['variantId', 'locationId', 'quantity'],
      properties: { variantId: oid, locationId: oid, quantity: { ...nonNegInt, description: 'stock can never be negative' } },
    },
  },

  stock_movements: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['variantId', 'productId', 'locationId', 'type', 'quantity', 'balanceAfter'],
      properties: {
        type: { enum: [...IN_TYPES, ...OUT_TYPES] },
        quantity: { ...int, not: { enum: [0] } },
        balanceAfter: nonNegInt,
      },
    },
    // stock out rows must be negative, stock in rows positive
    $or: [{ type: { $in: OUT_TYPES }, quantity: { $lt: 0 } }, { type: { $in: IN_TYPES }, quantity: { $gt: 0 } }],
  },

  sales: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['number', 'channel', 'locationId', 'lineItems', 'total', 'balanceDue', 'status', 'createdBy'],
      properties: {
        channel: { enum: ['shop', 'retailer'] },
        status: { enum: ['completed', 'cancelled'] },
        lineItems: {
          bsonType: 'array', minItems: 1,
          items: {
            bsonType: 'object',
            required: ['variantId', 'quantity', 'unitPrice', 'lineTotal', 'returnedQty', 'returnableQty'],
            properties: { quantity: posInt, unitPrice: money, lineTotal: money, returnedQty: nonNegInt, returnableQty: nonNegInt },
          },
        },
        subtotal: money, discount: money, total: money, amountPaid: money, amountPending: money, amountRefunded: money, returnedAmount: money,
        balanceDue: { ...nonNegInt, description: 'no overpayment' },
      },
    },
    $expr: {
      $and: [
        { $lte: [ifNull0('$amountPending'), '$balanceDue'] },
        { $lte: [ifNull0('$returnedAmount'), '$total'] },
        // every line: returned + still returnable = sold
        { $allElementsTrue: [{ $map: { input: '$lineItems', as: 'l', in: { $eq: [{ $add: ['$$l.returnedQty', '$$l.returnableQty'] }, '$$l.quantity'] } } }] },
        // a retailer order must name its retailer
        { $or: [{ $ne: ['$channel', 'retailer'] }, { $eq: [{ $type: '$retailerId' }, 'objectId'] }] },
        // money adds up: what is still owed = total - returned - paid (cancelled sales are closed at 0)
        { $or: [{ $eq: ['$status', 'cancelled'] }, { $eq: ['$balanceDue', { $subtract: [{ $subtract: ['$total', ifNull0('$returnedAmount')] }, ifNull0('$amountPaid')] }] }] },
      ],
    },
  },

  payments: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['saleId', 'method', 'amount', 'status', 'idempotencyKey'],
      properties: {
        kind: { enum: ['payment', 'refund'] },
        amount: posInt,
        status: { enum: ['pending', 'completed', 'failed', 'refunded'] },
        method: { enum: ['cash', 'bank_transfer', 'digital', 'cod'] },
      },
    },
  },

  receipts: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['number', 'type', 'saleId', 'paymentId', 'amount', 'signature', 'issuedAt'],
      properties: {
        type: { enum: ['receipt', 'credit_note'] },
        amount: posInt,
        signature: { bsonType: 'string', pattern: '^[a-f0-9]{64}$' },
      },
    },
  },

  sale_returns: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['number', 'saleId', 'locationId', 'lines', 'totalValue', 'refundMode', 'idempotencyKey'],
      properties: {
        lines: {
          bsonType: 'array', minItems: 1,
          items: { bsonType: 'object', required: ['variantId', 'quantity', 'unitRefund', 'condition'], properties: { quantity: posInt, unitRefund: money, condition: { enum: ['restockable', 'damaged'] } } },
        },
        totalValue: money, refundAmount: money, balanceReduced: money,
        refundMode: { enum: ['reduce_balance', 'refund', 'mixed'] },
      },
    },
    $expr: { $eq: ['$totalValue', { $add: [ifNull0('$refundAmount'), ifNull0('$balanceReduced')] }] },
  },

  retailers: {
    $jsonSchema: { bsonType: 'object', required: ['name', 'creditLimit', 'balance'], properties: { creditLimit: money, balance: money } },
  },

  suppliers: {
    $jsonSchema: {
      bsonType: 'object', required: ['code', 'name', 'status'],
      properties: { code: { bsonType: 'string', pattern: '^SUP-[0-9]{3,6}$' }, paymentTermsDays: nonNegInt, status: { enum: ['active', 'inactive'] } },
    },
  },

  variants: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['productId', 'sku', 'size', 'sellingPrice', 'wholesalePrice', 'costPrice'],
      properties: { sellingPrice: money, wholesalePrice: money, costPrice: money, minStock: nonNegInt },
    },
  },

  // A truck can only be on the road with a driver, a vehicle and an ETA, and a delivered run has its times.
  dispatches: {
    $jsonSchema: {
      bsonType: 'object', required: ['number', 'saleId', 'retailerId', 'originLocationId', 'status'],
      properties: {
        number: { bsonType: 'string', pattern: '^DSP-[0-9]{4,}$' }, saleId: oid, retailerId: oid, originLocationId: oid,
        status: { enum: ['confirmed', 'packed', 'dispatched', 'delivered', 'returned'] }, deliveryMinutes: nonNegInt,
      },
    },
    $or: [
      { status: { $in: ['confirmed', 'packed', 'returned'] } },
      { status: 'dispatched', 'driver.name': { $type: 'string' }, 'vehicle.plate': { $type: 'string' }, dispatchedAt: { $type: 'date' }, eta: { $type: 'date' } },
      { status: 'delivered', dispatchedAt: { $type: 'date' }, deliveredAt: { $type: 'date' } },
    ],
  },

  audit_logs: { $jsonSchema: { bsonType: 'object', required: ['action', 'entity', 'createdAt'] } },
};
