/**
 * Proof that an estimate went out (table estimate_sends, Rules 53 and 55). One row per file a message
 * carried: found in an RCG mailbox's Sent mail by the estimate sync, or sent from the app. A send
 * belongs to the JOB; the estimate is filled in when the job has one loaded from its sheet.
 */
export interface EstimateSend {
  id: string;
  project_id?: string;
  estimate_id: string | null;
  origin: 'mailbox' | 'app';
  sent_at: string;
  sent_by: string;
  to_addresses: string[];
  cc_addresses: string[];
  subject: string | null;
  attachment_name: string | null;
  /** the message's id in the sender's mailbox; rows that share it are one message */
  gmail_message_id?: string | null;
  /** a person set this send aside (Rule 56): it stays on record and stops counting as the estimate */
  set_aside_at?: string | null;
  set_aside_reason?: string | null;
}

const OWN = /@(radcliffcg\.com|radcliffconstructiongroup\.com|teamradcliff\.com)$/i;

/** "matt@radcliffcg.com" -> "Matt". The mailbox is shown as it is when it has no plain first name. */
export function senderName(mailbox: string): string {
  const local = String(mailbox ?? '').split('@')[0];
  if (!/^[a-z]+$/i.test(local)) return mailbox;
  return local.charAt(0).toUpperCase() + local.slice(1).toLowerCase();
}

/** Staff's personal mail: RCG's own, as in the rule itself (scripts/estimate-sync/decide.ts). */
const OWN_ADDRESSES = new Set(['matt.s.radcliff@gmail.com', 'chris.l.radcliff@gmail.com']);

/** The people it went to outside RCG, To first, then Cc. */
export function outsideRecipients(send: { to_addresses: string[]; cc_addresses: string[] }): string[] {
  return [...(send.to_addresses ?? []), ...(send.cc_addresses ?? [])]
    .filter((a) => a && !OWN.test(a) && !OWN_ADDRESSES.has(a.toLowerCase()));
}

/** One message that carried the estimate. Two files in one message (two options) are one send. */
export interface SentMessage {
  /** one row of the message: the handle for setting the whole message aside or putting it back */
  id: string;
  sent_at: string;
  sent_by: string;
  to_addresses: string[];
  cc_addresses: string[];
  subject: string | null;
  /** every estimate file the message carried, in the order they were recorded */
  files: string[];
  /** when a person set it aside, and why; null for a send that counts */
  set_aside_at: string | null;
  set_aside_reason: string | null;
}

export interface SendSummary {
  /** the newest send: this is the estimate the customer has now */
  current: SentMessage;
  /** the sends before it, newest first */
  earlier: SentMessage[];
  /** how many messages carried it, the current one included */
  count: number;
  /** the people outside RCG the current send went to (the first two) */
  recipients: string[];
  /** recipients beyond the two that are shown */
  more: number;
}

/** "third" for 3. Past the tenth it is "11th". */
export function ordinalWord(n: number): string {
  const words = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  if (n >= 1 && n <= words.length) return words[n - 1];
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** Rows grouped into messages, oldest first. A row with no message id stands alone. */
export function sentMessages(sends: EstimateSend[] | undefined | null): SentMessage[] {
  const byKey = new Map<string, SentMessage>();
  for (const s of [...(sends ?? [])].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at))) {
    const key = s.gmail_message_id ? `${s.sent_by}|${s.gmail_message_id}` : `row|${s.id}`;
    const at = byKey.get(key);
    if (at) {
      if (s.attachment_name && !at.files.includes(s.attachment_name)) at.files.push(s.attachment_name);
      if (s.set_aside_at && !at.set_aside_at) { at.set_aside_at = s.set_aside_at; at.set_aside_reason = s.set_aside_reason ?? null; }
      continue;
    }
    byKey.set(key, {
      id: s.id, sent_at: s.sent_at, sent_by: s.sent_by, to_addresses: s.to_addresses ?? [], cc_addresses: s.cc_addresses ?? [],
      subject: s.subject, files: s.attachment_name ? [s.attachment_name] : [],
      set_aside_at: s.set_aside_at ?? null, set_aside_reason: s.set_aside_reason ?? null,
    });
  }
  return [...byKey.values()];
}

/** The sends a person set aside, newest first. They stay on record and count for nothing. */
export function setAsideMessages(sends: EstimateSend[] | undefined | null): SentMessage[] {
  return sentMessages(sends).filter((m) => m.set_aside_at).reverse();
}

/**
 * What to show for an estimate that was sent more than once: the NEWEST send is the current one,
 * the earlier ones stay listed, and sends are counted as messages. Decided by Chris, Dec 27 2026:
 * "the later send should read as the current one ... Every send should stay on record."
 */
export function summarizeSends(sends: EstimateSend[] | undefined | null): SendSummary | null {
  // A send a person set aside is not the estimate: it is neither the current one nor counted.
  const messages = sentMessages(sends).filter((m) => !m.set_aside_at);
  if (messages.length === 0) return null;
  const current = messages[messages.length - 1];
  const all = outsideRecipients(current);
  return {
    current,
    earlier: messages.slice(0, -1).reverse(),
    count: messages.length,
    recipients: all.slice(0, 2),
    more: Math.max(0, all.length - 2),
  };
}
