const { z } = require('zod');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be an id');
const paisa = z.coerce.number().int('must be whole paisa').min(0).max(1e10);

const variant = z.object({
  size: z.string().trim().min(1).max(10), color: z.string().trim().min(1).max(30), sku: z.string().trim().max(30).optional(),
  sellingPrice: paisa, wholesalePrice: paisa, costPrice: paisa, minStock: z.coerce.number().int().min(0).max(100000).default(10),
  status: z.enum(['active', 'inactive']).optional(),
});
const productBase = {
  name: z.string().trim().min(2).max(80), code: z.string().trim().min(2).max(10).regex(/^[A-Za-z0-9-]+$/, 'letters, numbers and dashes only'),
  description: z.string().trim().max(1000).optional(), categoryId: objectId.optional(), gender: z.enum(['men', 'women', 'kids', 'unisex']),
  season: z.string().trim().max(30).optional(), attributes: z.object({ fabric: z.string().max(40).optional(), fit: z.string().max(40).optional() }).optional(),
  launchedAt: z.coerce.date().optional(), imageUrl: z.string().url().optional().or(z.literal('')), status: z.enum(['draft', 'active', 'archived']).optional(),
};

module.exports = {
  createProduct: z.object({
    ...productBase,
    variants: z.array(variant).max(200).optional(),
    sizes: z.array(z.string().trim().min(1).max(10)).max(12).optional(), colors: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
    sellingPrice: paisa.optional(), wholesalePrice: paisa.optional(), costPrice: paisa.optional(), minStock: z.coerce.number().int().min(0).optional(),
  }),
  updateProduct: z.object(productBase).partial().omit({ code: true }),
  variant,
  updateVariant: variant.partial().omit({ size: true, color: true }),
};
