const Monitor = require('../models/Monitor');
const Check = require('../models/Check');
const Incident = require('../models/Incident');
const { performCheck } = require('./checker');

/**
 * Applies the result of one check:
 *  1. updates the monitor's runtime state (atomically, to stay correct under concurrency)
 *  2. stores the raw check
 *  3. opens an incident after `failureThreshold` consecutive failures
 *  4. resolves the open incident when the monitor recovers
 *
 * @returns the updated monitor, or null if it was deleted while the check was running
 */
async function recordResult(monitorId, result, now = new Date()) {
  const state = {
    lastCheckedAt: now,
    lastResponseMs: result.responseMs,
    lastError: result.ok ? null : result.error,
  };

  const update = result.ok
    ? { $set: { ...state, consecutiveFailures: 0, status: 'up' } }
    : { $set: state, $inc: { consecutiveFailures: 1 } };

  let monitor = await Monitor.findByIdAndUpdate(monitorId, update, { new: true });
  if (!monitor) return null; // deleted mid-check

  await Check.create({
    monitor: monitor._id,
    user: monitor.user,
    ok: result.ok,
    statusCode: result.statusCode,
    responseMs: result.responseMs,
    error: result.error,
    createdAt: now,
  });

  if (result.ok) {
    await resolveOpenIncident(monitor._id, now);
  } else if (monitor.consecutiveFailures >= monitor.failureThreshold) {
    if (monitor.status !== 'down') {
      monitor = await Monitor.findByIdAndUpdate(monitor._id, { status: 'down' }, { new: true });
    }
    await openIncident(monitor, result.error, now);
  }

  return monitor;
}

async function openIncident(monitor, cause, now) {
  const existing = await Incident.exists({ monitor: monitor._id, status: 'open' });
  if (existing) return;
  try {
    await Incident.create({
      monitor: monitor._id,
      user: monitor.user,
      cause: cause || 'Unknown',
      startedAt: now,
    });
  } catch (err) {
    // The partial unique index rejected a duplicate open incident. That's fine.
    if (err.code !== 11000) throw err;
  }
}

async function resolveOpenIncident(monitorId, now) {
  const incident = await Incident.findOne({ monitor: monitorId, status: 'open' });
  if (!incident) return;
  incident.status = 'resolved';
  incident.resolvedAt = now;
  incident.durationMs = Math.max(0, now.getTime() - incident.startedAt.getTime());
  await incident.save();
}

/** Runs a check now and records it. Used by the scheduler and the "Check now" button. */
async function runCheck(monitor) {
  const result = await performCheck(monitor);
  const updated = await recordResult(monitor._id, result);
  return { result, monitor: updated };
}

module.exports = { recordResult, runCheck, resolveOpenIncident };
