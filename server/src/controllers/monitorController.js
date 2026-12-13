const Monitor = require('../models/Monitor');
const Check = require('../models/Check');
const Incident = require('../models/Incident');
const config = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { uptimeByMonitor, DAY_MS } = require('../services/statsService');
const { runCheck, resolveOpenIncident } = require('../services/monitorService');

const EDITABLE = [
  'name',
  'url',
  'method',
  'intervalSeconds',
  'timeoutMs',
  'expectedStatus',
  'failureThreshold',
  'active',
];

const pick = (obj, keys) =>
  keys.reduce((acc, k) => (obj[k] !== undefined ? { ...acc, [k]: obj[k] } : acc), {});

/** Loads a monitor and enforces ownership. Returns 404 (not 403) so IDs can't be probed. */
async function findOwned(req) {
  const monitor = await Monitor.findOne({ _id: req.params.id, user: req.user._id });
  if (!monitor) throw ApiError.notFound('Monitor not found');
  return monitor;
}

exports.create = asyncHandler(async (req, res) => {
  const count = await Monitor.countDocuments({ user: req.user._id });
  if (count >= config.maxMonitorsPerUser) {
    throw ApiError.badRequest(`Monitor limit reached (${config.maxMonitorsPerUser})`);
  }
  const monitor = await Monitor.create({ ...pick(req.body, EDITABLE), user: req.user._id });
  res.status(201).json({ monitor });
});

exports.list = asyncHandler(async (req, res) => {
  const monitors = await Monitor.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  const stats = await uptimeByMonitor(
    monitors.map((m) => m._id),
    new Date(Date.now() - DAY_MS)
  );

  res.json({
    monitors: monitors.map((m) => ({
      ...m,
      uptime24h: stats.get(String(m._id))?.uptime ?? null,
      avgResponseMs24h: stats.get(String(m._id))?.avgResponseMs ?? null,
    })),
  });
});

exports.get = asyncHandler(async (req, res) => {
  const monitor = await findOwned(req);
  const [stats24h, stats7d] = await Promise.all([
    uptimeByMonitor([monitor._id], new Date(Date.now() - DAY_MS)),
    uptimeByMonitor([monitor._id], new Date(Date.now() - 7 * DAY_MS)),
  ]);
  res.json({
    monitor,
    stats: {
      last24h: stats24h.get(String(monitor._id)) || null,
      last7d: stats7d.get(String(monitor._id)) || null,
    },
  });
});

exports.update = asyncHandler(async (req, res) => {
  const monitor = await findOwned(req);
  const changes = pick(req.body, EDITABLE);

  // Changing the target invalidates failure history for the old target.
  if (changes.url && changes.url !== monitor.url) {
    monitor.consecutiveFailures = 0;
    monitor.status = 'unknown';
    // An incident about the old target must not stay open (or be "resolved" by the new one).
    await resolveOpenIncident(monitor._id, new Date());
  }
  // Resuming a paused monitor should check promptly.
  if (changes.active === true && !monitor.active) monitor.nextCheckAt = new Date();
  // A new interval (or target) must not wait out the old schedule: check right away.
  if (
    (changes.intervalSeconds !== undefined && changes.intervalSeconds !== monitor.intervalSeconds) ||
    (changes.url && changes.url !== monitor.url)
  ) {
    monitor.nextCheckAt = new Date();
  }

  monitor.set(changes);
  await monitor.save();
  res.json({ monitor });
});

exports.remove = asyncHandler(async (req, res) => {
  const monitor = await findOwned(req);
  // Cascade: checks and incidents are meaningless without their monitor.
  await Promise.all([
    Check.deleteMany({ monitor: monitor._id }),
    Incident.deleteMany({ monitor: monitor._id }),
  ]);
  await monitor.deleteOne();
  res.status(204).end();
});

/** POST /monitors/:id/check: run a check immediately (the "Check now" button). */
exports.checkNow = asyncHandler(async (req, res) => {
  const monitor = await findOwned(req);
  const { result, monitor: updated } = await runCheck(monitor);
  res.json({ result, monitor: updated });
});

/** GET /monitors/:id/checks?limit=60: most recent checks, newest first. */
exports.checks = asyncHandler(async (req, res) => {
  const monitor = await findOwned(req);
  const limit = Math.min(Number(req.query.limit) || 60, 200);
  const checks = await Check.find({ monitor: monitor._id }).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ checks });
});
