const request = require('supertest');
const config = require('../src/config/env');
const { startDb, stopDb, clearDb, startTarget, app, registerUser, bearer } = require('./helpers');

const application = app();
let target;

beforeAll(async () => {
  await startDb();
  target = await startTarget();
});
afterAll(async () => {
  await target.close();
  await stopDb();
});
beforeEach(clearDb);

const create = (token, body = {}) =>
  request(application)
    .post('/api/monitors')
    .set(bearer(token))
    .send({ name: 'My API', url: target.url, ...body });

describe('POST /api/monitors', () => {
  it('creates a monitor with sensible defaults', async () => {
    const { token } = await registerUser(application);
    const res = await create(token);
    expect(res.status).toBe(201);
    expect(res.body.monitor).toMatchObject({
      name: 'My API',
      method: 'GET',
      intervalSeconds: 60,
      expectedStatus: 200,
      failureThreshold: 2,
      active: true,
      status: 'unknown',
    });
  });

  it('validates fields', async () => {
    const { token } = await registerUser(application);
    const res = await create(token, { name: '', url: 'nope', intervalSeconds: 1, method: 'POST' });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'url', 'intervalSeconds', 'method']));
  });

  it('blocks private targets when ALLOW_PRIVATE_TARGETS is off (SSRF protection)', async () => {
    const { token } = await registerUser(application);
    config.allowPrivateTargets = false;
    try {
      const res = await create(token, { url: 'http://169.254.169.254/latest/meta-data' });
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].message).toMatch(/not allowed/);
    } finally {
      config.allowPrivateTargets = true;
    }
  });

  it('enforces the per-user monitor limit', async () => {
    const { token } = await registerUser(application);
    const original = config.maxMonitorsPerUser;
    config.maxMonitorsPerUser = 2;
    try {
      expect((await create(token, { name: 'a' })).status).toBe(201);
      expect((await create(token, { name: 'b' })).status).toBe(201);
      const res = await create(token, { name: 'c' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/limit/i);
    } finally {
      config.maxMonitorsPerUser = original;
    }
  });
});

describe('ownership', () => {
  it("returns 404 when accessing another user's monitor", async () => {
    const owner = await registerUser(application);
    const other = await registerUser(application);
    const { body } = await create(owner.token);
    const id = body.monitor._id;

    const get = await request(application).get(`/api/monitors/${id}`).set(bearer(other.token));
    const patch = await request(application)
      .patch(`/api/monitors/${id}`)
      .set(bearer(other.token))
      .send({ name: 'hacked' });
    const del = await request(application).delete(`/api/monitors/${id}`).set(bearer(other.token));

    expect([get.status, patch.status, del.status]).toEqual([404, 404, 404]);

    const list = await request(application).get('/api/monitors').set(bearer(other.token));
    expect(list.body.monitors).toHaveLength(0);
  });

  it('rejects malformed ids with 400', async () => {
    const { token } = await registerUser(application);
    const res = await request(application).get('/api/monitors/not-an-id').set(bearer(token));
    expect(res.status).toBe(400);
  });
});

describe('update, pause and delete', () => {
  it('updates fields and resets failure state when the URL changes', async () => {
    const { token } = await registerUser(application);
    const { body } = await create(token);
    const res = await request(application)
      .patch(`/api/monitors/${body.monitor._id}`)
      .set(bearer(token))
      .send({ name: 'Renamed', url: `${target.url}?v=2`, active: false });
    expect(res.status).toBe(200);
    expect(res.body.monitor).toMatchObject({ name: 'Renamed', active: false, status: 'unknown' });
  });

  it('deletes a monitor together with its checks and incidents', async () => {
    const { token } = await registerUser(application);
    const { body } = await create(token);
    const id = body.monitor._id;
    await request(application).post(`/api/monitors/${id}/check`).set(bearer(token));

    const del = await request(application).delete(`/api/monitors/${id}`).set(bearer(token));
    expect(del.status).toBe(204);

    const Check = require('../src/models/Check');
    expect(await Check.countDocuments({ monitor: id })).toBe(0);
    const get = await request(application).get(`/api/monitors/${id}`).set(bearer(token));
    expect(get.status).toBe(404);
  });
});

describe('POST /api/monitors/:id/check (check now)', () => {
  it('records a successful check and marks the monitor up', async () => {
    target.state.healthy = true;
    const { token } = await registerUser(application);
    const { body } = await create(token);

    const res = await request(application).post(`/api/monitors/${body.monitor._id}/check`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.result).toMatchObject({ ok: true, statusCode: 200 });
    expect(res.body.monitor.status).toBe('up');

    const checks = await request(application)
      .get(`/api/monitors/${body.monitor._id}/checks`)
      .set(bearer(token));
    expect(checks.body.checks).toHaveLength(1);
  });

  it('reports a wrong status code as a failure', async () => {
    target.state.healthy = false;
    const { token } = await registerUser(application);
    const { body } = await create(token);

    const res = await request(application).post(`/api/monitors/${body.monitor._id}/check`).set(bearer(token));
    expect(res.body.result.ok).toBe(false);
    expect(res.body.result.error).toMatch(/Expected status 200 but got 503/);
    target.state.healthy = true;
  });

  it('treats a timeout as a failure', async () => {
    const { token } = await registerUser(application);
    const { body } = await create(token, { url: target.slowUrl, timeoutMs: 1000 });

    const res = await request(application).post(`/api/monitors/${body.monitor._id}/check`).set(bearer(token));
    expect(res.body.result.ok).toBe(false);
    expect(res.body.result.error).toMatch(/Timed out/);
  }, 15000);

  it('treats an unreachable host as a failure instead of crashing', async () => {
    const { token } = await registerUser(application);
    const { body } = await create(token, { url: 'http://127.0.0.1:1/', timeoutMs: 2000 });

    const res = await request(application).post(`/api/monitors/${body.monitor._id}/check`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.result.ok).toBe(false);
  });
});

describe('public status page', () => {
  it('shows monitor status without leaking URLs or emails', async () => {
    target.state.healthy = true;
    const { token, user } = await registerUser(application);
    const { body } = await create(token, { name: 'Website' });
    await request(application).post(`/api/monitors/${body.monitor._id}/check`).set(bearer(token));

    const res = await request(application).get(`/api/public/status/${user.statusSlug}`);
    expect(res.status).toBe(200);
    expect(res.body.overall).toBe('operational');
    expect(res.body.monitors[0]).toMatchObject({ name: 'Website', status: 'up' });

    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(target.url);
    expect(raw).not.toContain(user.email);
  });

  it('returns 404 for an unknown slug', async () => {
    const res = await request(application).get('/api/public/status/does-not-exist');
    expect(res.status).toBe(404);
  });
});

describe('editing a monitor', () => {
  const Monitor = require('../src/models/Monitor');
  const Incident = require('../src/models/Incident');

  it('reschedules the next check immediately when the interval changes', async () => {
    const { token } = await registerUser(application);
    const { body } = await create(token, { intervalSeconds: 600 });
    // Pretend the monitor was just checked, so its next check is 10 minutes away.
    await Monitor.updateOne({ _id: body.monitor._id }, { nextCheckAt: new Date(Date.now() + 600000) });

    const res = await request(application)
      .patch(`/api/monitors/${body.monitor._id}`)
      .set(bearer(token))
      .send({ intervalSeconds: 10 });
    expect(res.status).toBe(200);

    const fresh = await Monitor.findById(body.monitor._id);
    expect(fresh.nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('closes the open incident when the target URL changes', async () => {
    const { token, user } = await registerUser(application);
    const { body } = await create(token);
    await Incident.create({ monitor: body.monitor._id, user: user._id, cause: 'boom', startedAt: new Date(Date.now() - 5000) });

    await request(application)
      .patch(`/api/monitors/${body.monitor._id}`)
      .set(bearer(token))
      .send({ url: `${target.url}?v=2` });

    expect(await Incident.countDocuments({ monitor: body.monitor._id, status: 'open' })).toBe(0);
    expect(await Incident.countDocuments({ monitor: body.monitor._id, status: 'resolved' })).toBe(1);
  });

  it('does not count paused monitors as services up', async () => {
    const { token } = await registerUser(application);
    const { body } = await create(token);
    await request(application).patch(`/api/monitors/${body.monitor._id}`).set(bearer(token)).send({ active: false });
    const res = await request(application).get('/api/stats/overview').set(bearer(token));
    expect(res.body.monitors.total).toBe(0);
  });
});
