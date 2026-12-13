const asyncHandler = require('../utils/asyncHandler');
const { overview } = require('../services/statsService');

exports.overview = asyncHandler(async (req, res) => {
  res.json(await overview(req.user._id));
});
