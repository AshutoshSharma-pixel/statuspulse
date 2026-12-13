const Incident = require('../models/Incident');
const asyncHandler = require('../utils/asyncHandler');

/** GET /incidents?status=open|resolved&monitor=<id>&limit=50 */
exports.list = asyncHandler(async (req, res) => {
  const filter = { user: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.monitor) filter.monitor = req.query.monitor;

  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const incidents = await Incident.find(filter)
    .sort({ startedAt: -1 })
    .limit(limit)
    .populate('monitor', 'name url')
    .lean();

  res.json({ incidents });
});
