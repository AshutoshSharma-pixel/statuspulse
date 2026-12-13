const User = require('../models/User');
const Monitor = require('../models/Monitor');
const Incident = require('../models/Incident');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { uptimeByMonitor, DAY_MS } = require('../services/statsService');

/**
 * GET /api/public/status/:slug: public, unauthenticated status page data.
 * Deliberately omits monitor URLs, user email and error details.
 */
exports.statusPage = asyncHandler(async (req, res) => {
  const user = await User.findOne({ statusSlug: req.params.slug });
  if (!user) throw ApiError.notFound('Status page not found');

  const monitors = await Monitor.find({ user: user._id, active: true }).sort({ name: 1 }).lean();
  const stats = await uptimeByMonitor(
    monitors.map((m) => m._id),
    new Date(Date.now() - 7 * DAY_MS)
  );
  const incidents = await Incident.find({ user: user._id })
    .sort({ startedAt: -1 })
    .limit(10)
    .populate('monitor', 'name')
    .lean();

  const anyDown = monitors.some((m) => m.status === 'down');

  res.json({
    name: user.name,
    overall: !monitors.length ? 'unknown' : anyDown ? 'degraded' : 'operational',
    monitors: monitors.map((m) => ({
      name: m.name,
      status: m.status,
      uptime7d: stats.get(String(m._id))?.uptime ?? null,
    })),
    incidents: incidents.map((i) => ({
      monitor: i.monitor?.name || 'Deleted monitor',
      status: i.status,
      startedAt: i.startedAt,
      resolvedAt: i.resolvedAt,
      durationMs: i.durationMs,
    })),
  });
});
