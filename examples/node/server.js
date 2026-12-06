const http = require('node:http');
const server = http.createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ status: 'ok', configured: typeof process.env.DEMO_VALUE === 'string' }));
});
server.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
process.on('SIGTERM', () => server.close());
process.on('SIGINT', () => server.close());
