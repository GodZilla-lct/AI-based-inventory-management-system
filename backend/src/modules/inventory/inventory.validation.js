const { z } = require('zod');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be an id');
const qty = z.coerce.number().int().min(1).max(100000);

module.exports = {
  objectId,
  adjust: z.object({
    variantId: objectId, locationId: objectId, direction: z.enum(['add', 'remove']), quantity: qty,
    reason: z.enum(['Stock count correction', 'Damaged', 'Returned by customer', 'Lost or stolen', 'Found in count', 'Other']),
    note: z.string().trim().max(200).optional(),
  }),
  receive: z.object({
    locationId: objectId, reference: z.string().trim().max(60).optional(), supplierId: objectId.optional(),
    items: z.array(z.object({ variantId: objectId, quantity: qty })).min(1).max(200),
  }),
  transfer: z.object({
    variantId: objectId, fromLocationId: objectId, toLocationId: objectId, quantity: qty,
    note: z.string().trim().max(200).optional(), complete: z.boolean().optional(),
  }),
  location: z.object({
    name: z.string().trim().min(2).max(60), code: z.string().trim().min(2).max(10), type: z.enum(['warehouse', 'shop']),
    city: z.string().trim().max(60).optional(), address: z.string().trim().max(200).optional(), status: z.enum(['active', 'inactive']).optional(),
  }),
};
