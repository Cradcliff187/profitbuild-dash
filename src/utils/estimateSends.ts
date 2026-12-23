/**
 * Proof that an estimate went out (table estimate_sends, Rule 53). One row per message that
 * carried it: found in an RCG mailbox's Sent mail by the estimate sync, or sent from the app.
 */
export interface EstimateSend {
  id: string;
  estimate_id: string;
  origin: 'mailbox' | 'app';
  sent_at: string;
  sent_by: string;
  to_addresses: string[];
  cc_addresses: string[];
  subject: string | null;
  attachment_name: string | null;
}

const OWN = /@(radcliffcg\.com|radcliffconstructiongroup\.com|teamradcliff\.com)$/i;

/** "matt@radcliffcg.com" -> "Matt". The mailbox is shown as it is when it has no plain first name. */
export function senderName(mailbox: string): string {
  const local = String(mailbox ?? '').split('@')[0];
  if (!/^[a-z]+$/i.test(local)) return mailbox;
  return local.charAt(0).toUpperCase() + local.slice(1).toLowerCase();
}

/** The people it went to outside RCG, To first, then Cc. */
export function outsideRecipients(send: Pick<EstimateSend, 'to_addresses' | 'cc_addresses'>): string[] {
  return [...(send.to_addresses ?? []), ...(send.cc_addresses ?? [])].filter((a) => a && !OWN.test(a));
}

export interface SendSummary {
  /** the first time it went out */
  first: EstimateSend;
  count: number;
  recipients: string[];
  /** recipients beyond the two that are shown */
  more: number;
}

/** What to show for an estimate: its first send, who got it, and how many sends there are. */
export function summarizeSends(sends: EstimateSend[] | undefined | null): SendSummary | null {
  if (!sends || sends.length === 0) return null;
  const sorted = [...sends].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at));
  const first = sorted[0];
  const all = outsideRecipients(first);
  return { first, count: sorted.length, recipients: all.slice(0, 2), more: Math.max(0, all.length - 2) };
}
