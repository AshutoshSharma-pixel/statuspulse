require('dotenv').config();

const nodeEnv = process.env.NODE_ENV || 'development';

const config = {
  nodeEnv,
  port: Number(process.env.PORT) || 5001,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/statuspulse',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  // Scheduler: how often we look for monitors that are due, and how many to run per tick.
  schedulerTickMs: Number(process.env.SCHEDULER_TICK_MS) || 5000,
  schedulerBatchSize: Number(process.env.SCHEDULER_BATCH_SIZE) || 50,
  // Monitoring limits
  maxMonitorsPerUser: Number(process.env.MAX_MONITORS_PER_USER) || 20,
  minIntervalSeconds: Number(process.env.MIN_INTERVAL_SECONDS) || 10,
  // SSRF protection: by default monitors cannot target localhost or private networks.
  allowPrivateTargets: process.env.ALLOW_PRIVATE_TARGETS === 'true',
  // Number of reverse proxies in front of the API (for example 1 behind nginx).
  // Needed so rate limiting sees each client's real IP instead of the proxy's.
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : false,
  // Raw check history is deleted automatically after this many days (TTL index).
  checkRetentionDays: Number(process.env.CHECK_RETENTION_DAYS) || 30,
};

if (nodeEnv === 'production' && config.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET must be set in production');
}

module.exports = config;
