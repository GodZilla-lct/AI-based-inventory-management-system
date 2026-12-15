'use strict';
/** Business errors with a machine-readable code, mapped to { success:false, error:{ code, message } } by the API. */
class AppError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
const isDuplicateKey = (err, field) => err && err.code === 11000 && (!field || JSON.stringify(err.keyPattern || {}).includes(field));
module.exports = { AppError, isDuplicateKey };
