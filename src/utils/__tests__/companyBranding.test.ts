import { beforeEach, describe, expect, it, vi } from 'vitest';

// The branding row is asked for by the app shell, the sidebar and every
// loading screen. These tests pin the cache that stops that being 8–9
// requests per page load (docs/MOBILE_USABILITY_PLAN.md, finding 7).

const maybeSingle = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ maybeSingle }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  },
}));

import {
  BRANDING_MAX_AGE_MS,
  clearCompanyBrandingCache,
  getCompanyBranding,
  updateCompanyBranding,
} from '@/utils/companyBranding';

const row = { id: 'b1', company_name: 'RCG' };

describe('getCompanyBranding cache', () => {
  beforeEach(() => {
    vi.useRealTimers();
    clearCompanyBrandingCache();
    maybeSingle.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('asks the database once for many callers at the same time', async () => {
    maybeSingle.mockResolvedValue({ data: row, error: null });
    const results = await Promise.all([getCompanyBranding(), getCompanyBranding(), getCompanyBranding()]);
    expect(results).toEqual([row, row, row]);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });

  it('answers later callers from memory', async () => {
    maybeSingle.mockResolvedValue({ data: row, error: null });
    await getCompanyBranding();
    await getCompanyBranding();
    await getCompanyBranding();
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });

  it('does not keep "no row" — the signed-out sign-in page must not poison the signed-in app', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await getCompanyBranding()).toBeNull();
    maybeSingle.mockResolvedValueOnce({ data: row, error: null });
    expect(await getCompanyBranding()).toEqual(row);
    expect(maybeSingle).toHaveBeenCalledTimes(2);
  });

  it('does not keep an error', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    expect(await getCompanyBranding()).toBeNull();
    maybeSingle.mockResolvedValueOnce({ data: row, error: null });
    expect(await getCompanyBranding()).toEqual(row);
  });

  it('asks again once the cached copy is too old', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    maybeSingle.mockResolvedValue({ data: row, error: null });
    await getCompanyBranding();
    vi.setSystemTime(new Date(Date.now() + BRANDING_MAX_AGE_MS - 1000));
    await getCompanyBranding();
    expect(maybeSingle).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(Date.now() + 2000));
    await getCompanyBranding();
    expect(maybeSingle).toHaveBeenCalledTimes(2);
  });

  it('forgets the cached copy after branding is edited', async () => {
    maybeSingle.mockResolvedValue({ data: row, error: null });
    await getCompanyBranding();
    await updateCompanyBranding({ id: 'b1', company_name: 'New name' });
    await getCompanyBranding();
    expect(maybeSingle).toHaveBeenCalledTimes(2);
  });

  it('a result that arrives after the cache was cleared is not kept', async () => {
    let release: (v: unknown) => void = () => undefined;
    maybeSingle.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const pending = getCompanyBranding();
    clearCompanyBrandingCache();
    release({ data: row, error: null });
    expect(await pending).toEqual(row);
    maybeSingle.mockResolvedValueOnce({ data: row, error: null });
    await getCompanyBranding();
    expect(maybeSingle).toHaveBeenCalledTimes(2);
  });
});
