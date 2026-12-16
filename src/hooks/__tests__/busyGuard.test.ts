import { describe, expect, it, vi } from 'vitest';
import { createBusyGuard } from '@/hooks/useBusyAction';

// The double-tap guard (docs/MOBILE_USABILITY_PLAN.md, sweep "Taps").

const deferred = () => {
  let resolve: (v?: unknown) => void = () => undefined;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

describe('createBusyGuard', () => {
  it('a second tap while the first is still running does nothing', async () => {
    const guard = createBusyGuard();
    const work = deferred();
    const action = vi.fn(() => work.promise);
    const first = guard.run('', action);
    const second = guard.run('', action); // the double tap
    expect(action).toHaveBeenCalledTimes(1);
    expect(await second).toBeUndefined();
    work.resolve('done');
    expect(await first).toBe('done');
  });

  it('is busy from the very first line, before anything has been awaited', () => {
    const guard = createBusyGuard();
    void guard.run('', () => new Promise(() => undefined));
    expect(guard.isBusy()).toBe(true);
  });

  it('is free again afterwards, so the button works next time', async () => {
    const guard = createBusyGuard();
    const action = vi.fn(async () => 'ok');
    await guard.run('', action);
    expect(guard.isBusy()).toBe(false);
    await guard.run('', action);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('is free again after a failure', async () => {
    const guard = createBusyGuard();
    await expect(guard.run('', async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(guard.isBusy()).toBe(false);
  });

  it('keys are independent: one row busy, the others live', async () => {
    const guard = createBusyGuard();
    const a = deferred();
    const onB = vi.fn(async () => 'b');
    void guard.run('row-a', () => a.promise);
    expect(guard.isBusy('row-a')).toBe(true);
    expect(guard.isBusy('row-b')).toBe(false);
    expect(await guard.run('row-b', onB)).toBe('b');
    expect(guard.anyBusy()).toBe(true);
    a.resolve();
  });

  it('tells the component when to re-render (start and finish)', async () => {
    const onChange = vi.fn();
    const guard = createBusyGuard(onChange);
    await guard.run('', async () => undefined);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
