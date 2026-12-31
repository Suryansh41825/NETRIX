import { createApp } from './app.js';

const { app, monitor } = createApp();
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 25841);

const server = app.listen(PORT, HOST, () => {
  console.log(`[NETRIX] backend listening on http://${HOST}:${PORT}`);
  monitor.start();
});

const shutdown = () => { monitor.stop(); server.close(() => process.exit(0)); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
