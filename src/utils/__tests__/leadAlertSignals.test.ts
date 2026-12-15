import { describe, expect, it } from 'vitest';
import { flagWords, readSignals, textGate } from '../../../supabase/functions/lead-alert/signals';

const form = (over: Partial<Parameters<typeof readSignals>[0]>) => ({
  name: null,
  organization: null,
  email: null,
  phone: null,
  project_scope: null,
  message: null,
  ...over,
});

describe('lead-alert text gate', () => {
  it('texts only a screened lead with a clear fraud call', () => {
    expect(textGate('lead', 'clear')).toBe('text');
    expect(textGate('lead_not_fit', 'clear')).toBe('text');
  });

  it('holds a lead that might be fraud, or has no fraud call at all', () => {
    expect(textGate('lead', 'suspect')).toBe('held');
    expect(textGate('lead', 'fraud')).toBe('held');
    expect(textGate('lead_not_fit', 'suspect')).toBe('held');
    expect(textGate('lead', null)).toBe('held');
  });

  it('never texts an unscreened form', () => {
    expect(textGate('unscreened', null)).toBe('held');
    expect(textGate('unscreened', 'clear')).toBe('held');
  });

  it('keeps junk and not_lead quiet whatever the fraud call', () => {
    expect(textGate('junk', 'fraud')).toBe('quiet');
    expect(textGate('not_lead', 'clear')).toBe('quiet');
    expect(textGate(null, null)).toBe('quiet');
  });
});

describe('lead-alert fraud signals', () => {
  it('reads every sign off the Dec 13 fake-customer form', () => {
    const s = readSignals(
      form({
        name: 'Serah Crowell',
        organization: 'Async',
        email: 'serahcrowell31@gmail.com',
        phone: '2139039584',
        project_scope: 'Commercial Renovation',
        message:
          'Hi, I am looking for a general contractor to renovate the indoor facilities (bathroom & kitchen), restore the outdoor space, and install new features for tenant improvements in our multi-family residences here in Cicinnati.\n\nAre you available for a project of this scope, and is a Q1 2027 completion timeline feasible? I would be glad to share photos and project details to schedule an estimate. Best regards.',
      }),
    );
    expect(s.flags).toEqual(
      expect.arrayContaining(['free_mail_with_digits', 'phone_out_of_area', 'no_site_detail', 'offers_files']),
    );
    expect(s.flags).not.toContain('specific_site');
  });

  it('reads the shared-drive offer on the Nov 23 roofing form', () => {
    const s = readSignals(
      form({
        name: 'Travis Julian',
        organization: 'Travis Group Of Company',
        email: 'travisgroupofcompany25@gmail.com',
        phone: '2017367590',
        message:
          'I Am Seeking A Qualified Contractor For The Roofing, Siding, Gutters, Windows And Doors. I’ll Be Glad To Share The Building Plans, Drawings, Scope, Concepts, Address And Other Relevant Details Via google drive',
      }),
    );
    expect(s.flags).toEqual(
      expect.arrayContaining(['free_mail_with_digits', 'phone_out_of_area', 'no_site_detail', 'offers_files']),
    );
  });

  it('a real lead with an out-of-town phone still shows its specific site', () => {
    const s = readSignals(
      form({
        name: 'Bryan Cannon',
        organization: 'N/A',
        email: 'bcannon@mthcs.org',
        phone: '404-395-8886',
        message:
          'Project address: 703 State Ave, Cincinnati, OH 45204\n\nI am renovating a 3-unit residential building (permit 2026P10173) and need two commercial entry doors handled.',
      }),
    );
    expect(s.flags).toContain('specific_site');
    expect(s.flags).toContain('phone_out_of_area');
    expect(s.flags).not.toContain('no_site_detail');
    expect(s.flags).not.toContain('free_mail');
    expect(s.flags).not.toContain('offers_files');
  });

  it('a local office lead on its own domain carries no fraud sign', () => {
    const s = readSignals(
      form({
        name: 'Evelyn Oktavec',
        organization: 'Medicare One Stop',
        email: 'eoktavec@medicareonestop.com',
        phone: '9373045226',
        project_scope: 'Extending our office Bathrooms',
        message: 'Looking to get a quote for extending our bathrooms in our office, located at 8177 Washington church rd. , Dayton, OH. 45458',
      }),
    );
    expect(s.flags).toEqual(['specific_site']);
  });

  it('plain gmail with no number is noted but is not the numbered sign', () => {
    const s = readSignals(form({ email: 'david.kerns@gmail.com', phone: '513-555-0100', organization: 'Buckeye Home Health', message: 'Office build-out at 4400 Glen Este Rd' }));
    expect(s.flags).toContain('free_mail');
    expect(s.flags).not.toContain('free_mail_with_digits');
    expect(s.flags).not.toContain('phone_out_of_area');
  });

  it('flags a link and a missing phone', () => {
    const s = readSignals(form({ email: 'jon@hitt-contractings.com', message: 'See the proposal: https://example.test/abc' }));
    expect(s.flags).toEqual(expect.arrayContaining(['has_link', 'no_phone']));
  });

  it('flagWords drops the plain free-mail phrase when the numbered one is present', () => {
    expect(flagWords(['free_mail', 'free_mail_with_digits', 'no_site_detail'])).toEqual([
      'free e-mail with a number in it',
      'no address or site',
    ]);
  });
});
