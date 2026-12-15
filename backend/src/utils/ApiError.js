class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
  static badRequest(code, msg, details) { return new ApiError(400, code, msg, details); }
  static unauthorized(msg = 'Please sign in again.') { return new ApiError(401, 'UNAUTHORIZED', msg); }
  static forbidden(msg = 'Your role does not allow this.') { return new ApiError(403, 'FORBIDDEN', msg); }
  static notFound(what = 'Record') { return new ApiError(404, 'NOT_FOUND', `${what} not found.`); }
  static conflict(code, msg, details) { return new ApiError(409, code, msg, details); }
}
module.exports = ApiError;
