const mongoose = require('mongoose');

const incidentSchema = new mongoose.Schema(
  {
    monitor: { type: mongoose.Schema.Types.ObjectId, ref: 'Monitor', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    cause: { type: String, default: 'Unknown' },
    startedAt: { type: Date, default: Date.now },
    resolvedAt: Date,
    durationMs: Number,
  },
  { timestamps: true }
);

incidentSchema.index({ user: 1, startedAt: -1 });
// Guarantees at most ONE open incident per monitor, even if two checks race.
incidentSchema.index(
  { monitor: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } }
);

incidentSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Incident', incidentSchema);
