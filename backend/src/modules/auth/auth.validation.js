const { z } = require('zod');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be an id');
const password = z.string().min(8, 'at least 8 characters').max(100);

module.exports = {
  login: z.object({ email: z.string().trim().email('enter a valid email'), password: z.string().min(1, 'enter your password'), client: z.enum(['web', 'mobile']).default('web') }),
  refresh: z.object({ refreshToken: z.string().optional() }).optional(),
  createUser: z.object({
    name: z.string().trim().min(2).max(80), email: z.string().trim().email(), password, roleKey: z.string().min(2),
    phone: z.string().trim().max(20).optional(), locationIds: z.array(objectId).optional(), retailerId: objectId.optional(),
  }),
  updateUser: z.object({
    name: z.string().trim().min(2).max(80).optional(), roleKey: z.string().min(2).optional(), phone: z.string().trim().max(20).optional(),
    locationIds: z.array(objectId).optional(), retailerId: objectId.nullable().optional(), status: z.enum(['active', 'inactive']).optional(), password: password.optional(),
  }),
  updateRole: z.object({ permissions: z.array(z.string()).optional(), name: z.string().trim().min(2).max(40).optional() }),
};
