const { ZodError } = require('zod');
const AppError = require('../utils/AppError');

/**
 * Validates req.body, req.query, and/or req.params using Zod schemas.
 */
function validate(schemas = {}) {
  return (req, res, next) => {
    try {
      if (schemas.params) {
        req.params = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        req.query = schemas.query.parse(req.query);
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.errors.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }));
        return next(
          new AppError(
            details[0]?.message || 'Validation failed',
            400,
            'VALIDATION_ERROR',
            details
          )
        );
      }
      return next(err);
    }
  };
}

module.exports = validate;
