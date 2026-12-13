const Monitor = require('../models/Monitor');
const config = require('../config/env');
const { runCheck } = require('./monitorService');

let timer = null;
let claiming = false;
const inFlight = new Set();

/**
 * Finds monitors that are due and "claims" each one by moving nextCheckAt forward with a
 * conditional update. If two scheduler instances see the same due monitor, only one
 * update matches, so each check runs once.
 *
 * @returns the monitors this instance claimed
 */
async function claimDue(now = new Date()) {
  const due = await Monitor.find({ active: true, nextCheckAt: { $lte: now } })
    .sort({ nextCheckAt: 1 })
    .limit(config.schedulerBatchSize);

  const claimed = await Promise.all(
    due.map((m) =>
      Monitor.findOneAndUpdate(
        { _id: m._id, nextCheckAt: m.nextCheckAt },
        { $set: { nextCheckAt: new Date(now.getTime() + m.intervalSeconds * 1000) } },
        { new: true }
      )
    )
  );
  return claimed.filter(Boolean);
}

/** Starts a check without waiting for it, and tracks it so shutdown can wait for it. */
function launch(monitor) {
  const job = runCheck(monitor)
    .catch((err) => console.error(`[scheduler] check failed for ${monitor._id}:`, err))
    .finally(() => inFlight.delete(job));
  inFlight.add(job);
  return job;
}

/**
 * One full pass: claim due monitors and wait for their checks to finish.
 * Used by tests. The running scheduler does NOT wait (see start), so one slow
 * or hanging site can never delay the checks of other monitors.
 * @returns number of monitors checked
 */
async function tick(now = new Date()) {
  const claimed = await claimDue(now);
  await Promise.all(claimed.map(launch));
  return claimed.length;
}

function start() {
  if (timer) return;
  const run = async () => {
    if (claiming) return;
    claiming = true;
    try {
      // Fire and forget: checks run in the background while the next tick can already begin.
      // Concurrency stays bounded because each monitor is claimed once per interval.
      (await claimDue()).forEach(launch);
    } catch (err) {
      console.error('[scheduler] error:', err);
    } finally {
      claiming = false;
    }
  };
  timer = setInterval(run, config.schedulerTickMs);
  run();
  console.log(`[scheduler] started, tick every ${config.schedulerTickMs}ms`);
}

/** Stops scheduling and waits for checks that are already running. */
async function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  await Promise.allSettled([...inFlight]);
}

module.exports = { start, stop, tick, claimDue };
