const router = require('express').Router();
const { z } = require('zod');
const { requirePermission } = require('../../middleware/auth');
const { validate } = require('../../middleware/validate');
const { ok } = require('../../utils/respond');
const svc = require('./chat.service');

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'must be an id');
// No `history` field: the conversation is loaded from chat_messages on the server.
const askSchema = z.object({ message: z.string().trim().min(1).max(500), sessionId: objectId.optional(), client: z.enum(['web', 'mobile']).optional() });
const logQuery = z.object({
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(200).default(50),
  template: z.string().max(40).optional(), grounded: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
});

router.post('/', requirePermission('chat:use'), validate(askSchema), async (req, res) => ok(res, await svc.ask(req.user, req.body)));
router.get('/sessions', requirePermission('chat:use'), async (req, res) => ok(res, await svc.listSessions(req.user)));
router.get('/sessions/:id/messages', requirePermission('chat:use'), validate(z.object({ id: objectId }), 'params'),
  async (req, res) => ok(res, await svc.messages(req.user, req.params.id)));
router.patch('/messages/:id/feedback', requirePermission('chat:use'), validate(z.object({ feedback: z.enum(['up', 'down']).nullable() })),
  async (req, res) => { await svc.setFeedback(req.user, req.params.id, req.body.feedback); ok(res, { done: true }); });
router.get('/logs', requirePermission('audit:read'), validate(logQuery, 'query'), async (req, res) => {
  const { rows, total, stats } = await svc.logs(req.validQuery);
  ok(res, rows, 200, { total, page: req.validQuery.page, limit: req.validQuery.limit, stats });
});

router.schemas = { ask: askSchema }; // used by the OpenAPI docs
module.exports = router;
