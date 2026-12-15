const ApiError = require('../utils/ApiError');

// Validates req[part] with a Zod schema and replaces it with the parsed (coerced) value.
const validate = (schema, part = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[part]);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return next(ApiError.badRequest('VALIDATION_ERROR', details[0] ? `${details[0].field || 'input'}: ${details[0].message}` : 'Invalid input', details));
  }
  if (part === 'query') req.validQuery = result.data; // req.query is read-only in Express 5
  else req[part] = result.data;
  return next();
};
module.exports = { validate };
