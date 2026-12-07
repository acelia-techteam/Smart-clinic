const express = require('express');

/**
 * Creates an Express Router that automatically catches async promise rejections
 * on HTTP methods and delegates cleanly to Express error middleware.
 */
function createAsyncRouter() {
  const router = express.Router();
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'all'];
  for (const method of methods) {
    const orig = router[method].bind(router);
    router[method] = (path, ...handlers) => {
      const wrapped = handlers.map((fn) => {
        if (typeof fn !== 'function') return fn;
        return function asyncRouteWrapper(req, res, next) {
          Promise.resolve(fn(req, res, next)).catch(next);
        };
      });
      return orig(path, ...wrapped);
    };
  }
  return router;
}

module.exports = { createAsyncRouter };
