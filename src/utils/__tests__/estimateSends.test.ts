import { describe, it, expect } from 'vitest';
import { outsideRecipients, senderName, summarizeSends, type EstimateSend } from '../estimateSends';

const send = (over: Partial<EstimateSend> = {}): EstimateSend => ({
  id: 's1', estimate_id: 'e1', origin: 'mailbox', sent_at: '2026-11-11T21:24:16.000Z', sent_by: 'matt@radcliffcg.com',
  to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'EAP proposal',
  attachment_name: '225-210 UC Health EAP - Proposal.pdf', ...over,
});

describe('proof an estimate was sent', () => {
  it('names the sender from the mailbox', () => {
    expect(senderName('matt@radcliffcg.com')).toBe('Matt');
    expect(senderName('TONY@radcliffcg.com')).toBe('Tony');
    expect(senderName('info.desk@radcliffcg.com')).toBe('info.desk@radcliffcg.com');
  });

  it('lists the people outside RCG, To before Cc', () => {
    expect(outsideRecipients(send({ to_addresses: ['tony@radcliffcg.com', 'a@client.com'], cc_addresses: ['b@client.com', 'chris@radcliffconstructiongroup.com'] })))
      .toEqual(['a@client.com', 'b@client.com']);
  });

  it('shows the first send and counts the rest', () => {
    const s = summarizeSends([
      send({ id: 's2', sent_at: '2026-12-21T19:08:46.000Z', attachment_name: '225-213 S&ME Cincinnati - Proposal (2).pdf' }),
      send({ id: 's1', sent_at: '2026-12-09T15:00:00.000Z', to_addresses: ['a@x.com', 'b@x.com', 'c@x.com'] }),
    ]);
    expect(s?.first.id).toBe('s1');
    expect(s?.count).toBe(2);
    expect(s?.recipients).toEqual(['a@x.com', 'b@x.com']);
    expect(s?.more).toBe(1);
  });

  it('is nothing when there is no proof', () => {
    expect(summarizeSends([])).toBeNull();
    expect(summarizeSends(undefined)).toBeNull();
  });
});
