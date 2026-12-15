const { z } = require('zod');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be an id');
const paisa = z.coerce.number().int('must be whole paisa').min(0).max(1e11);
const item = z.object({ variantId: objectId, quantity: z.coerce.number().int().min(1).max(10000), discount: paisa.optional(), unitPrice: paisa.optional() });
const key = z.string().trim().min(8).max(100).optional();

module.exports = {
  shopSale: z.object({
    locationId: objectId, items: z.array(item).min(1).max(100), discount: paisa.optional(), idempotencyKey: key,
    payment: z.object({ method: z.enum(['cash', 'digital']), tendered: paisa.optional(), wallet: z.enum(['jazzcash', 'easypaisa']).optional(), reference: z.string().trim().max(60).optional() }),
  }),
  retailerOrder: z.object({
    retailerId: objectId, locationId: objectId.optional(), items: z.array(item).min(1).max(200), discount: paisa.optional(),
    dueDays: z.coerce.number().int().min(0).max(180).optional(), note: z.string().trim().max(300).optional(), idempotencyKey: key,
    payment: z.object({ method: z.enum(['cash', 'bank_transfer', 'digital', 'cod']), amount: paisa.refine((n) => n > 0, 'must be more than 0'), wallet: z.enum(['jazzcash', 'easypaisa']).optional(), reference: z.string().trim().max(60).optional() }).optional(),
  }),
  cancel: z.object({ reason: z.string().trim().min(3, 'give a reason').max(200) }),
  dispatch: z.object({ status: z.enum(['confirmed', 'packed', 'dispatched', 'delivered', 'returned']) }),
  payment: z.object({
    method: z.enum(['cash', 'bank_transfer', 'digital', 'cod']), amount: paisa.refine((n) => n > 0, 'must be more than 0'),
    tendered: paisa.optional(), wallet: z.enum(['jazzcash', 'easypaisa']).optional(), reference: z.string().trim().max(60).optional(), idempotencyKey: key,
  }),
  confirm: z.object({ outcome: z.enum(['completed', 'failed']), providerRef: z.string().trim().max(80).optional(), note: z.string().trim().max(200).optional() }),
  saleReturn: z.object({
    lines: z.array(z.object({
      lineIndex: z.coerce.number().int().min(0).max(199), quantity: z.coerce.number().int().min(1).max(10000),
      condition: z.enum(['restockable', 'damaged']), reason: z.string().trim().max(200).optional(),
    })).min(1).max(200),
    refundMethod: z.enum(['cash', 'bank_transfer', 'digital']).optional(), idempotencyKey: key,
  }),
  refund: z.object({ reason: z.string().trim().min(3, 'give a reason').max(200) }),
};
