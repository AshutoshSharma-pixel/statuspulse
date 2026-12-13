/**
 * Scheduler logic with the database mocked out, so these run anywhere.
 * (The end-to-end scheduler tests with a real database are in incidents.test.js.)
 */
jest.mock('../src/models/Monitor');
jest.mock('../src/services/monitorService');

const Monitor = require('../src/models/Monitor');
const { runCheck } = require('../src/services/monitorService');
const scheduler = require('../src/services/scheduler');

const NOW = new Date('2026-06-01T12:00:00Z');
const due = (id, intervalSeconds = 60) => ({ _id: id, intervalSeconds, nextCheckAt: new Date('2026-06-01T11:59:00Z') });

function mockFind(monitors) {
  Monitor.find.mockReturnValue({ sort: () => ({ limit: () => Promise.resolve(monitors) }) });
}

beforeEach(() => {
  jest.resetAllMocks();
});

describe('claimDue', () => {
  it('claims with a conditional update that moves nextCheckAt forward by the interval', async () => {
    mockFind([due('a', 30)]);
    Monitor.findOneAndUpdate.mockImplementation((_filter, _update) => Promise.resolve({ _id: 'a' }));

    const claimed = await scheduler.claimDue(NOW);

    expect(claimed).toEqual([{ _id: 'a' }]);
    const [filter, update] = Monitor.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: 'a', nextCheckAt: new Date('2026-06-01T11:59:00Z') }); // the optimistic lock
    expect(update.$set.nextCheckAt).toEqual(new Date(NOW.getTime() + 30_000));
  });

  it('drops monitors another instance already claimed', async () => {
    mockFind([due('a'), due('b')]);
    Monitor.findOneAndUpdate
      .mockResolvedValueOnce(null) // lost the race for "a"
      .mockResolvedValueOnce({ _id: 'b' });

    const claimed = await scheduler.claimDue(NOW);
    expect(claimed).toEqual([{ _id: 'b' }]);
  });
});

describe('tick', () => {
  it('runs a check for each claimed monitor and returns the count', async () => {
    mockFind([due('a'), due('b')]);
    Monitor.findOneAndUpdate.mockImplementation((f) => Promise.resolve({ _id: f._id }));
    runCheck.mockResolvedValue({});

    expect(await scheduler.tick(NOW)).toBe(2);
    expect(runCheck).toHaveBeenCalledTimes(2);
  });

  it('does not run anything when nothing is due', async () => {
    mockFind([]);
    expect(await scheduler.tick(NOW)).toBe(0);
    expect(runCheck).not.toHaveBeenCalled();
  });

  it('keeps going when one check throws', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFind([due('a'), due('b')]);
    Monitor.findOneAndUpdate.mockImplementation((f) => Promise.resolve({ _id: f._id }));
    runCheck.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({});

    await expect(scheduler.tick(NOW)).resolves.toBe(2);
    expect(runCheck).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('stop', () => {
  it('waits for checks that are already running', async () => {
    let finish;
    runCheck.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    mockFind([due('a')]);
    Monitor.findOneAndUpdate.mockResolvedValue({ _id: 'a' });

    const tickPromise = scheduler.tick(NOW);
    await new Promise((r) => setImmediate(r)); // let the check start

    let stopped = false;
    const stopPromise = scheduler.stop().then(() => { stopped = true; });
    await new Promise((r) => setImmediate(r));
    expect(stopped).toBe(false); // still waiting on the running check

    finish({});
    await Promise.all([tickPromise, stopPromise]);
    expect(stopped).toBe(true);
  });
});
