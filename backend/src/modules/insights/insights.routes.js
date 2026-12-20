const router = require('express').Router();
const { z } = require('zod');
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const ApiError = require('../../utils/ApiError');
const aiGateway = require('../../integrations/aiGateway');

// Forecasts and reorder suggestions from the random forest, through the AI service.
const query = z.object({
  product: z.string().trim().max(20).optional(),
  location: z.enum(['GLB', 'GRT']).optional(),
  days: z.coerce.number().int().min(7).max(90).default(28),
});

const relay = (fn) => async (req, res) => {
  try {
    ok(res, { available: true, ...(await fn(req.user, req.validQuery)) });
  } catch (err) {
    if (!(err instanceof aiGateway.AiUnavailable)) throw err;
    if (err.status === 403) throw ApiError.forbidden(err.message);
    ok(res, { available: false, summary: 'Forecasts are offline. Start the AI service (see ai-service/README.md).', reason: err.message });
  }
};

router.get('/forecast', requirePermission('dashboard:read'), validate(query, 'query'), relay(aiGateway.forecast));
router.get('/reorder', requirePermission('stock:read'), validate(query.omit({ product: true }), 'query'), relay(aiGateway.reorder));

module.exports = router;
