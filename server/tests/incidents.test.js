const request = require('supertest');
const Monitor = require('../src/models/Monitor');
const Incident = require('../src/models/Incident');
const Check = require('../src/models/Check');
const { recordResult } = require('../src/services/monitorService');
const scheduler = require('../src/services/scheduler');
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

const FAIL = { ok: false, statusCode: 503, responseMs: 40, error: 'Expected status 200 but got 503' };
const PASS = { ok: true, statusCode: 200, responseMs: 25 };

async function makeMonitor(overrides = {}) {
  const { user, token } = await registerUser(application);
  const monitor = await Monitor.create({
    user: user._id,
    name: 'API',
    url: target.url,
    failureThreshold: 2,
    ...overrides,
  });
  return { user, token, monitor };
}

describe('incident lifecycle (recordResult)', () => {
  it('does not open an incident until the failure threshold is reached', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 2 });

    await recordResult(monitor._id, FAIL);
    expect(await Incident.countDocuments()).toBe(0);
    expect((await Monitor.findById(monitor._id)).status).toBe('unknown');

    await recordResult(monitor._id, FAIL);
    expect(await Incident.countDocuments()).toBe(1);
    expect((await Monitor.findById(monitor._id)).status).toBe('down');
  });

  it('opens an incident immediately when the threshold is 1', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 1 });
    await recordResult(monitor._id, FAIL);
    const incident = await Incident.findOne();
    expect(incident).toMatchObject({ status: 'open', cause: FAIL.error });
  });

  it('keeps a single open incident across repeated failures', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 1 });
    for (let i = 0; i < 5; i += 1) await recordResult(monitor._id, FAIL);
    expect(await Incident.countDocuments({ status: 'open' })).toBe(1);
  });

  it('never creates duplicate open incidents even under concurrency', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 1 });
    await Promise.all(Array.from({ length: 8 }, () => recordResult(monitor._id, FAIL)));
    expect(await Incident.countDocuments({ monitor: monitor._id, status: 'open' })).toBe(1);
  });

  it('resolves the incident and records its duration on recovery', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 1 });
    const t0 = new Date('2026-01-01T10:00:00Z');
    const t1 = new Date('2026-01-01T10:05:00Z'); // 5 minutes later

    await recordResult(monitor._id, FAIL, t0);
    await recordResult(monitor._id, PASS, t1);

    const incident = await Incident.findOne();
    expect(incident.status).toBe('resolved');
    expect(incident.durationMs).toBe(5 * 60 * 1000);
    const updated = await Monitor.findById(monitor._id);
    expect(updated).toMatchObject({ status: 'up', consecutiveFailures: 0 });
  });

  it('a success before the threshold resets the failure streak', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 3 });
    await recordResult(monitor._id, FAIL);
    await recordResult(monitor._id, FAIL);
    await recordResult(monitor._id, PASS);
    await recordResult(monitor._id, FAIL);
    await recordResult(monitor._id, FAIL);
    expect(await Incident.countDocuments()).toBe(0);
  });

  it('opens a new incident if the monitor fails again after recovering', async () => {
    const { monitor } = await makeMonitor({ failureThreshold: 1 });
    await recordResult(monitor._id, FAIL);
    await recordResult(monitor._id, PASS);
    await recordResult(monitor._id, FAIL);
    expect(await Incident.countDocuments()).toBe(2);
    expect(await Incident.countDocuments({ status: 'open' })).toBe(1);
  });

  it('ignores results for a monitor deleted mid-check', async () => {
    const { monitor } = await makeMonitor();
    await Monitor.deleteOne({ _id: monitor._id });
    expect(await recordResult(monitor._id, FAIL)).toBeNull();
    expect(await Check.countDocuments()).toBe(0);
  });
});

describe('scheduler.tick', () => {
  it('checks due monitors and reschedules them', async () => {
    target.state.healthy = true;
    const { monitor } = await makeMonitor({ intervalSeconds: 30 });
    const now = new Date();

    const ran = await scheduler.tick(now);
    expect(ran).toBe(1);

    const updated = await Monitor.findById(monitor._id);
    expect(updated.status).toBe('up');
    expect(updated.nextCheckAt.getTime()).toBe(now.getTime() + 30 * 1000);
    expect(await Check.countDocuments({ monitor: monitor._id })).toBe(1);
  });

  it('does not run monitors that are not due yet', async () => {
    await makeMonitor({ nextCheckAt: new Date(Date.now() + 60_000) });
    expect(await scheduler.tick()).toBe(0);
  });

  it('skips paused monitors', async () => {
    await makeMonitor({ active: false });
    expect(await scheduler.tick()).toBe(0);
  });

  it('does not check the same due monitor twice when two ticks race', async () => {
    target.state.healthy = true;
    const { monitor } = await makeMonitor();
    const now = new Date();
    await Promise.all([scheduler.tick(now), scheduler.tick(now)]);
    expect(await Check.countDocuments({ monitor: monitor._id })).toBe(1);
  });

  it('detects an outage end to end: down -> incident -> recovery -> resolved', async () => {
    const { monitor } = await makeMonitor({ intervalSeconds: 10, failureThreshold: 2 });
    let now = new Date();

    target.state.healthy = false;
    await scheduler.tick(now); // failure 1
    now = new Date(now.getTime() + 11_000);
    await scheduler.tick(now); // failure 2 -> incident
    expect(await Incident.countDocuments({ status: 'open' })).toBe(1);
    expect((await Monitor.findById(monitor._id)).status).toBe('down');

    target.state.healthy = true;
    now = new Date(now.getTime() + 11_000);
    await scheduler.tick(now); // recovery
    expect(await Incident.countDocuments({ status: 'resolved' })).toBe(1);
    expect((await Monitor.findById(monitor._id)).status).toBe('up');
  });
});

describe('incidents and stats API', () => {
  it('lists incidents with filters and only for the owner', async () => {
    const { monitor, token } = await makeMonitor({ failureThreshold: 1 });
    await recordResult(monitor._id, FAIL);

    const all = await request(application).get('/api/incidents').set(bearer(token));
    expect(all.body.incidents).toHaveLength(1);
    expect(all.body.incidents[0].monitor.name).toBe('API');

    const resolved = await request(application).get('/api/incidents?status=resolved').set(bearer(token));
    expect(resolved.body.incidents).toHaveLength(0);

    const other = await registerUser(application);
    const theirs = await request(application).get('/api/incidents').set(bearer(other.token));
    expect(theirs.body.incidents).toHaveLength(0);

    const bad = await request(application).get('/api/incidents?status=banana').set(bearer(token));
    expect(bad.status).toBe(400);
  });

  it('computes uptime, open incidents and MTTR in the overview', async () => {
    const { monitor, token } = await makeMonitor({ failureThreshold: 1 });
    const base = Date.now() - 60 * 60 * 1000; // fixed once, so timestamps don't drift
    const t = (min) => new Date(base + min * 60 * 1000);

    // 11 checks: 8 pass, 3 fail -> 72.73% uptime
    await recordResult(monitor._id, PASS, t(0));
    await recordResult(monitor._id, PASS, t(1));
    await recordResult(monitor._id, FAIL, t(2)); // incident #1 opens
    await recordResult(monitor._id, PASS, t(6)); // resolved after 4 min
    for (let i = 7; i < 11; i += 1) await recordResult(monitor._id, PASS, t(i));
    await recordResult(monitor._id, FAIL, t(11)); // incident #2 opens and stays open
    await recordResult(monitor._id, PASS, t(12)); // resolved after 1 min
    await recordResult(monitor._id, FAIL, t(13)); // incident #3 open

    const res = await request(application).get('/api/stats/overview').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.openIncidents).toBe(1);
    expect(res.body.incidents30d).toBe(3);
    // resolved: 4 min and 1 min -> MTTR 2.5 min = 150000 ms
    expect(res.body.mttrMs).toBe(150000);
    expect(res.body.uptime24h).toBe(72.73); // 8 ok of 11
    expect(res.body.monitors).toMatchObject({ total: 1, down: 1 });
  });

  it('returns null stats for a user with no data', async () => {
    const { token } = await registerUser(application);
    const res = await request(application).get('/api/stats/overview').set(bearer(token));
    expect(res.body).toMatchObject({ uptime24h: null, mttrMs: null, openIncidents: 0 });
  });
});
