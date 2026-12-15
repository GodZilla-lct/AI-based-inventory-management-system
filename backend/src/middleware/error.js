const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');

function notFound(req, _res, next) { next(new ApiError(404, 'ROUTE_NOT_FOUND', `No route ${req.method} ${req.path}`)); }

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ success: false, data: null, error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err?.name === 'CastError') {
    return res.status(400).json({ success: false, data: null, error: { code: 'INVALID_ID', message: 'Invalid id.' } });
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({ success: false, data: null, error: { code: 'DUPLICATE', message: `That ${field} is already in use.` } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, data: null, error: { code: 'BAD_JSON', message: 'Malformed JSON body.' } });
  }
  logger.error('Unhandled error', { path: req.path, err: err?.message, stack: err?.stack });
  return res.status(500).json({ success: false, data: null, error: { code: 'INTERNAL', message: 'Something went wrong on the server. Please try again.' } });
}
module.exports = { notFound, errorHandler };
