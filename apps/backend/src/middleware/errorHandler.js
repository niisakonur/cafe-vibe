function errorHandler(err, req, res, _next) {
  const status = err.status || 500;
  if (status >= 500) {
    console.error("[error]", err);
  }
  res.status(status).json({
    error: err.message || "Internal Server Error",
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = errorHandler;
