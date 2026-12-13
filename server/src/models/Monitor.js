const mongoose = require('mongoose');

const monitorSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    url: { type: String, required: true, trim: true, maxlength: 2000 },
    method: { type: String, enum: ['GET', 'HEAD'], default: 'GET' },
    intervalSeconds: { type: Number, default: 60, min: 10, max: 86400 },
    timeoutMs: { type: Number, default: 10000, min: 1000, max: 30000 },
    expectedStatus: { type: Number, default: 200, min: 100, max: 599 },
    // An incident opens only after this many consecutive failed checks (avoids flapping alerts).
    failureThreshold: { type: Number, default: 2, min: 1, max: 10 },
    active: { type: Boolean, default: true },

    // Runtime state, maintained by the monitor service
    status: { type: String, enum: ['unknown', 'up', 'down'], default: 'unknown' },
    consecutiveFailures: { type: Number, default: 0 },
    lastCheckedAt: Date,
    lastResponseMs: Number,
    lastError: String,
    // Scheduler reads this to know which monitors are due.
    nextCheckAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

monitorSchema.index({ active: 1, nextCheckAt: 1 });

monitorSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Monitor', monitorSchema);
