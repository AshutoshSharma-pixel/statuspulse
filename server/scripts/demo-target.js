/**
 * A tiny fake service you can monitor during a demo.
 *
 *   node scripts/demo-target.js
 *   monitor  http://localhost:4001/health
 *   break it http://localhost:4001/toggle   (open in a browser; call again to fix it)
 *
 * Requires ALLOW_PRIVATE_TARGETS=true on the API so localhost URLs are accepted.
 */
const http = require('http');

let healthy = true;

http
  .createServer((req, res) => {
    if (req.url === '/toggle') {
      healthy = !healthy;
      res.end(`Service is now ${healthy ? 'HEALTHY' : 'DOWN'}\n`);
      return;
    }
    if (req.url === '/health') {
      res.statusCode = healthy ? 200 : 503;
      res.end(healthy ? 'ok\n' : 'unavailable\n');
      return;
    }
    res.statusCode = 404;
    res.end('not found\n');
  })
  .listen(4001, () => console.log('Demo target on http://localhost:4001  (/health, /toggle)'));
