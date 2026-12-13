const http = require('http');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const createApp = require('../src/app');
const Incident = require('../src/models/Incident');
const Check = require('../src/models/Check');

let mongod;

async function startDb() {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  // Build indexes up front, in particular the one-open-incident-per-monitor unique index.
  await Promise.all([Incident.init(), Check.init()]);
}

async function stopDb() {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
}

async function clearDb() {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
}

/** A local HTTP server whose health can be flipped, standing in for a monitored service. */
async function startTarget() {
  const state = { healthy: true, hits: 0 };
  const server = http.createServer((req, res) => {
    state.hits += 1;
    if (req.url === '/slow') return; // never responds, to test timeouts
    res.statusCode = state.healthy ? 200 : 503;
    res.end(state.healthy ? 'ok' : 'down');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    state,
    url: `http://127.0.0.1:${port}/health`,
    slowUrl: `http://127.0.0.1:${port}/slow`,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

const app = () => createApp();

async function registerUser(application, overrides = {}) {
  const body = {
    name: 'Test User',
    email: `user${Math.random().toString(36).slice(2, 8)}@example.com`,
    password: 'password123',
    ...overrides,
  };
  const res = await request(application).post('/api/auth/register').send(body);
  return { token: res.body.token, user: res.body.user, credentials: body, res };
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

module.exports = { startDb, stopDb, clearDb, startTarget, app, registerUser, bearer };
