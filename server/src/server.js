const mongoose = require('mongoose');
const config = require('./config/env');
const createApp = require('./app');
const scheduler = require('./services/scheduler');
const Incident = require('./models/Incident');

async function main() {
  await mongoose.connect(config.mongoUri);
  console.log('[db] connected');

  // Make sure the unique partial index (one open incident per monitor) exists before serving.
  await Incident.init();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[api] listening on http://localhost:${config.port}`);
  });

  scheduler.start();

  const shutdown = async (signal) => {
    console.log(`\n[${signal}] shutting down`);
    await scheduler.stop(); // waits for checks that are already running
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
