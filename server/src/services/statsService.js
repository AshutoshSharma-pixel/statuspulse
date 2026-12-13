const mongoose = require('mongoose');
const Monitor = require('../models/Monitor');
const Check = require('../models/Check');
const Incident = require('../models/Incident');

const DAY_MS = 24 * 60 * 60 * 1000;
const toId = (id) => new mongoose.Types.ObjectId(String(id));

const round = (n, digits = 2) => (n == null ? null : Number(n.toFixed(digits)));

/**
 * Uptime % and average response time per monitor over a time window.
 * One aggregation for all monitors, so the dashboard avoids N queries.
 * @returns Map<monitorId string, { total, ok, uptime, avgResponseMs }>
 */
async function uptimeByMonitor(monitorIds, since) {
  if (!monitorIds.length) return new Map();

  const rows = await Check.aggregate([
    { $match: { monitor: { $in: monitorIds.map(toId) }, createdAt: { $gte: since } } },
    {
      $group: {
        _id: '$monitor',
        total: { $sum: 1 },
        ok: { $sum: { $cond: ['$ok', 1, 0] } },
        // $avg ignores null, so failed checks don't drag the average response time
        avgResponseMs: { $avg: { $cond: ['$ok', '$responseMs', null] } },
      },
    },
  ]);

  return new Map(
    rows.map((r) => [
      String(r._id),
      {
        total: r.total,
        ok: r.ok,
        uptime: round((r.ok / r.total) * 100),
        avgResponseMs: r.avgResponseMs == null ? null : Math.round(r.avgResponseMs),
      },
    ])
  );
}

/** Dashboard summary for one user. */
async function overview(userId) {
  const uid = toId(userId);
  const now = Date.now();
  const since24h = new Date(now - DAY_MS);
  const since30d = new Date(now - 30 * DAY_MS);

  const [statusCounts, openIncidents, checks24h, incidents30d] = await Promise.all([
    Monitor.aggregate([{ $match: { user: uid, active: true } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Incident.countDocuments({ user: uid, status: 'open' }),
    Check.aggregate([
      { $match: { user: uid, createdAt: { $gte: since24h } } },
      { $group: { _id: null, total: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } } } },
    ]),
    Incident.aggregate([
      { $match: { user: uid, startedAt: { $gte: since30d } } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          // MTTR = mean time to resolve, computed from resolved incidents only
          mttrMs: { $avg: { $cond: [{ $eq: ['$status', 'resolved'] }, '$durationMs', null] } },
        },
      },
    ]),
  ]);

  const counts = { up: 0, down: 0, unknown: 0 };
  statusCounts.forEach((s) => {
    counts[s._id] = s.count;
  });

  const c = checks24h[0];
  const i = incidents30d[0];

  return {
    monitors: { total: counts.up + counts.down + counts.unknown, ...counts },
    openIncidents,
    uptime24h: c ? round((c.ok / c.total) * 100) : null,
    incidents30d: i ? i.total : 0,
    mttrMs: i && i.mttrMs != null ? Math.round(i.mttrMs) : null,
  };
}

module.exports = { uptimeByMonitor, overview, DAY_MS };
