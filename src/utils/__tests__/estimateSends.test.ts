import { describe, it, expect } from 'vitest';
import { ordinalWord, outsideRecipients, senderName, sentMessages, setAsideMessages, summarizeSends, type EstimateSend } from '../estimateSends';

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

  it("does not count staff's personal mail as a customer", () => {
    expect(outsideRecipients(send({ to_addresses: ['Matt.S.Radcliff@gmail.com', 'a@client.com'], cc_addresses: ['chris.l.radcliff@gmail.com'] })))
      .toEqual(['a@client.com']);
  });

  // Chris, Dec 27 2026: "the later send should read as the current one ... Every send should stay on record."
  it('reads the NEWEST send as the current one and keeps the earlier ones, newest first', () => {
    // 225-213 as it is on file: sent Dec 9, Dec 11 and Dec 21.
    const s = summarizeSends([
      send({ id: 's2', gmail_message_id: 'g2', sent_at: '2026-12-11T20:11:00.000Z', attachment_name: '225-213 S&ME Cincinnati - Proposal (1).pdf' }),
      send({ id: 's3', gmail_message_id: 'g3', sent_at: '2026-12-21T19:08:46.000Z', attachment_name: '225-213 S&ME Cincinnati - Proposal (2).pdf',
        to_addresses: ['a@x.com', 'b@x.com', 'c@x.com'] }),
      send({ id: 's1', gmail_message_id: 'g1', sent_at: '2026-12-09T17:52:00.000Z', attachment_name: '225-213 S&ME Cincinnati - Proposal.pdf' }),
    ]);
    expect(s?.current.sent_at).toBe('2026-12-21T19:08:46.000Z');
    expect(s?.current.files).toEqual(['225-213 S&ME Cincinnati - Proposal (2).pdf']);
    expect(s?.earlier.map((m) => m.sent_at)).toEqual(['2026-12-11T20:11:00.000Z', '2026-12-09T17:52:00.000Z']);
    expect(s?.count).toBe(3);
    // the people shown are the current send's, not the first send's
    expect(s?.recipients).toEqual(['a@x.com', 'b@x.com']);
    expect(s?.more).toBe(1);
  });

  it('counts messages, not files: two options in one e-mail are one send with two files', () => {
    const rows = [
      send({ id: 'a', gmail_message_id: 'g9', attachment_name: '225-222 Lab - Option 1 Proposal.pdf' }),
      send({ id: 'b', gmail_message_id: 'g9', attachment_name: '225-222 Lab - Option 2 Proposal.pdf' }),
    ];
    expect(sentMessages(rows)).toHaveLength(1);
    const s = summarizeSends(rows);
    expect(s?.count).toBe(1);
    expect(s?.earlier).toEqual([]);
    expect(s?.current.files).toEqual(['225-222 Lab - Option 1 Proposal.pdf', '225-222 Lab - Option 2 Proposal.pdf']);
  });

  it('keeps the same message id from two mailboxes apart, and a row with no message id on its own', () => {
    expect(sentMessages([
      send({ id: 'a', gmail_message_id: 'g1', sent_by: 'matt@radcliffcg.com' }),
      send({ id: 'b', gmail_message_id: 'g1', sent_by: 'tony@radcliffcg.com', sent_at: '2026-11-12T10:00:00.000Z' }),
      send({ id: 'c', gmail_message_id: null, sent_at: '2026-11-13T10:00:00.000Z' }),
      send({ id: 'd', sent_at: '2026-11-14T10:00:00.000Z' }),
    ])).toHaveLength(4);
  });

  it('one send is still just "the" send', () => {
    const s = summarizeSends([send()]);
    expect(s?.count).toBe(1);
    expect(s?.earlier).toEqual([]);
    expect(s?.current.sent_at).toBe('2026-11-11T21:24:16.000Z');
  });

  it('says which send it is in words', () => {
    expect([1, 2, 3, 4].map(ordinalWord)).toEqual(['first', 'second', 'third', 'fourth']);
    expect([11, 12, 13, 21, 22, 23, 101].map(ordinalWord)).toEqual(['11th', '12th', '13th', '21st', '22nd', '23rd', '101st']);
  });

  it('is nothing when there is no proof', () => {
    expect(summarizeSends([])).toBeNull();
    expect(summarizeSends(undefined)).toBeNull();
  });
});

describe('a send a person set aside (Rule 56)', () => {
  const first = send({ id: 's1', gmail_message_id: 'g1', sent_at: '2026-10-08T17:09:21.000Z' });
  const revised = send({ id: 's2', gmail_message_id: 'g2', sent_at: '2026-10-22T19:27:30.000Z', attachment_name: '225-182 Wall Protection - Revised Proposal 10_22_26.pdf' });
  const aside = { set_aside_at: '2026-12-28T05:00:00.000Z', set_aside_reason: 'The file belongs to another job' };

  it('is not the current send and is not counted', () => {
    const s = summarizeSends([first, { ...revised, ...aside }]);
    expect(s?.current.sent_at).toBe(first.sent_at);
    expect(s?.count).toBe(1);
    expect(s?.earlier).toEqual([]);
  });

  it('stays on record, with its reason', () => {
    const kept = setAsideMessages([first, { ...revised, ...aside }]);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ id: 's2', set_aside_reason: 'The file belongs to another job' });
    expect(setAsideMessages([first, revised])).toEqual([]);
  });

  it('takes every file of its message with it', () => {
    const second = send({ id: 's3', gmail_message_id: 'g2', sent_at: revised.sent_at, attachment_name: '225-182 Wall Protection - Option 2 Proposal.pdf', ...aside });
    const kept = setAsideMessages([first, { ...revised, ...aside }, second]);
    expect(kept).toHaveLength(1);
    expect(kept[0].files).toHaveLength(2);
    expect(summarizeSends([first, { ...revised, ...aside }, second])?.count).toBe(1);
  });

  it('leaves nothing to show when the only send was set aside', () => {
    expect(summarizeSends([{ ...first, ...aside }])).toBeNull();
    expect(setAsideMessages([{ ...first, ...aside }])).toHaveLength(1);
  });

  it('gives each message a handle to act on', () => {
    expect(sentMessages([first, revised]).map((m) => m.id)).toEqual(['s1', 's2']);
  });
});
