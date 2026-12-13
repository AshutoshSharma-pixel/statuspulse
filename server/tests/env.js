// Loaded by Jest before any test file, so config/env.js sees these values.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.ALLOW_PRIVATE_TARGETS = 'true'; // tests monitor a local fake service
process.env.MIN_INTERVAL_SECONDS = '10';
