const router = require('express').Router();
const { z } = require('zod');
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const aiGateway = require('../../integrations/aiGateway');

const schema = z.object({ message: z.string().trim().min(1).max(500), history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(2000) })).max(20).optional() });

router.post('/', requirePermission('chat:use'), validate(schema), async (req, res) => {
  const token = (req.headers.authorization || '').slice(7);
  ok(res, await aiGateway.chat({ message: req.body.message, history: req.body.history || [], accessToken: token, user: req.user }));
});
module.exports = router;
