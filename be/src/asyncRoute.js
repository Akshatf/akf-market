// RECONSTRUCTED: forwards rejected promises from async handlers to Express' error handler.
export const wrapAsync = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
