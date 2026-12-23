import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every "my time" query needs the signed-in user's payee ids first. These
// tests pin the cache that stops that being four identical requests per visit
// to the Time tab (docs/MOBILE_USABILITY_PLAN.md, sweep item W9).

const eq = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ eq }) }) },
}));

import { clearMyPayeeIdsCache, fetchMyPayeeIds } from '@/utils/ownTimeEntries';

describe('fetchMyPayeeIds cache', () => {
  beforeEach(() => {
    vi.useRealTimers();
    clearMyPayeeIdsCache();
    eq.mockReset();
  });

  it('asks once for several callers at the same time', async () => {
    eq.mockResolvedValue({ data: [{ id: 'p1' }], error: null });
    const results = await Promise.all([fetchMyPayeeIds('u1'), fetchMyPayeeIds('u1'), fetchMyPayeeIds('u1')]);
    expect(results).toEqual([['p1'], ['p1'], ['p1']]);
    expect(eq).toHaveBeenCalledTimes(1);
  });

  it('remembers the answer for the next caller', async () => {
    eq.mockResolvedValue({ data: [{ id: 'p1' }], error: null });
    await fetchMyPayeeIds('u1');
    await fetchMyPayeeIds('u1');
    expect(eq).toHaveBeenCalledTimes(1);
  });

  it('keeps users apart', async () => {
    eq.mockResolvedValueOnce({ data: [{ id: 'p1' }], error: null }).mockResolvedValueOnce({ data: [], error: null });
    expect(await fetchMyPayeeIds('u1')).toEqual(['p1']);
    expect(await fetchMyPayeeIds('u2')).toEqual([]);
    expect(eq).toHaveBeenCalledTimes(2);
  });

  it('asks again after a minute', async () => {
    vi.useFakeTimers();
    eq.mockResolvedValue({ data: [{ id: 'p1' }], error: null });
    await fetchMyPayeeIds('u1');
    vi.advanceTimersByTime(61_000);
    await fetchMyPayeeIds('u1');
    expect(eq).toHaveBeenCalledTimes(2);
  });

  it('does not remember a failed lookup', async () => {
    eq.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await expect(fetchMyPayeeIds('u1')).rejects.toThrow('offline');
    eq.mockResolvedValueOnce({ data: [{ id: 'p1' }], error: null });
    expect(await fetchMyPayeeIds('u1')).toEqual(['p1']);
  });
});
