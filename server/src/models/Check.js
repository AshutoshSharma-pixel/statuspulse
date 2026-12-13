const mongoose = require('mongoose');
const config = require('../config/env');

/** One result of pinging a monitor. High volume, so raw rows expire automatically. */
const checkSchema = new mongoose.Schema(
  {
    monitor: { type: mongoose.Schema.Types.ObjectId, ref: 'Monitor', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    ok: { type: Boolean, required: true },
    statusCode: Number,
    responseMs: Number,
    error: String,
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

checkSchema.index({ monitor: 1, createdAt: -1 });
checkSchema.index({ user: 1, createdAt: -1 });
// TTL: MongoDB deletes documents once createdAt is older than the retention window.
checkSchema.index({ createdAt: 1 }, { expireAfterSeconds: config.checkRetentionDays * 86400 });

module.exports = mongoose.model('Check', checkSchema);
