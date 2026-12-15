// supabase/functions/lead-alert/signals.ts
//
// Fraud signs that code can read off a website form without guessing.
//
// A PURE module (no Deno imports): bundled into the lead-alert function AND
// unit-tested from vitest (src/utils/__tests__/leadAlertSignals.test.ts).
//
// These are FACTS handed to the screen, never a verdict. No single sign means
// fraud: real customers write from gmail, keep out-of-town cell numbers and
// leave the address off. The model weighs them together; the code only decides
// whether a text may go out (see textGate).

export interface SignalForm {
  name: string | null;
  organization: string | null;
  email: string | null;
  phone: string | null;
  project_scope: string | null;
  message: string | null;
}

export type SignalFlag =
  | 'free_mail'
  | 'free_mail_with_digits'
  | 'phone_out_of_area'
  | 'no_phone'
  | 'no_site_detail'
  | 'org_generic'
  | 'offers_files'
  | 'has_link'
  | 'specific_site';

export interface Signals {
  flags: SignalFlag[];
  /** Plain sentences for the screen and for the "held" e-mail. */
  facts: string[];
}

const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'aol.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.us', 'mail.com',
  'zoho.com', 'yandex.com', 'att.net', 'sbcglobal.net', 'comcast.net', 'verizon.net', 'fuse.net', 'twc.com',
  'roadrunner.com', 'cinci.rr.com', 'bellsouth.net',
]);

// Cincinnati, Northern Kentucky, Dayton and the counties between and around them.
// 513/283 Cincinnati, 859 Northern Kentucky, 937/326 Dayton, 812/930 SE Indiana, 606 NE Kentucky.
const SERVICE_AREA_CODES = new Set(['513', '283', '859', '937', '326', '812', '930', '606']);

const STREET =
  /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|pike|way|ln|lane|hwy|highway|pkwy|parkway|ct|court|pl|place|sq|square|cir|circle|ter|terrace|trl|trail)\b\.?/i;
const ZIP = /\b(?:OH|KY|IN|Ohio|Kentucky|Indiana)\.?,?\s+\d{5}\b|\b4[0-7]\d{3}\b/;
const PERMIT = /\bpermit\s*(?:no\.?|number|#)?\s*:?\s*[A-Z0-9-]*\d{3,}/i;
const LINK = /https?:\/\/|\bwww\.|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|co|us|info|biz|ai|app|dev|xyz|ru|cn)\/\S+/i;
const FILE_SHARE = /\b(?:google\s*drive|drop\s?box|one\s?drive|we\s?transfer|share\s?point|docu\s?sign)\b/i;
const OFFERS_FILES =
  /\b(?:share|send|forward|provide|e-?mail|pass along)\b[^.?!\n]{0,60}\b(?:photos?|pictures?|pics|images?|plans?|drawings?|blueprints?|documents?|docs|rfq|package|files?|links?|project details|scope of work|concepts?)\b/i;

function digits(phone: string | null): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? d : null;
}

function genericOrg(org: string | null, name: string | null): boolean {
  const o = (org ?? '').trim().toLowerCase();
  if (!o) return true;
  if (/^(n\/?a|none|no|na|-+|\.+|\d+|self|me|individual|personal|private|home ?owner)$/.test(o)) return true;
  if (o.length <= 2) return true;
  const n = (name ?? '').trim().toLowerCase();
  if (n && (o === n || n.split(/\s+/).includes(o))) return true;
  return false;
}

export function readSignals(f: SignalForm): Signals {
  const flags: SignalFlag[] = [];
  const facts: string[] = [];
  const text = `${f.project_scope ?? ''}\n${f.message ?? ''}`;

  const email = (f.email ?? '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at > 0) {
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (FREE_MAIL.has(domain)) {
      flags.push('free_mail');
      if (/\d/.test(local)) {
        flags.push('free_mail_with_digits');
        facts.push('E-mail is a free personal address with a number in it.');
      } else {
        facts.push('E-mail is a free personal address (common for real customers too).');
      }
    } else {
      facts.push(`E-mail is on its own domain (${domain}).`);
    }
  } else {
    facts.push('No usable e-mail address.');
  }

  const d = digits(f.phone);
  if (!d) {
    flags.push('no_phone');
    facts.push('No usable 10-digit phone number.');
  } else if (SERVICE_AREA_CODES.has(d.slice(0, 3))) {
    facts.push(`Phone area code ${d.slice(0, 3)} is inside the service area.`);
  } else {
    flags.push('phone_out_of_area');
    facts.push(`Phone area code ${d.slice(0, 3)} is outside the Cincinnati, Northern Kentucky and Dayton area (a cell number kept after a move is common).`);
  }

  if (STREET.test(text) || ZIP.test(text) || PERMIT.test(text)) {
    flags.push('specific_site');
    facts.push('The form names a street address, ZIP code or permit number.');
  } else {
    flags.push('no_site_detail');
    facts.push('No street address, ZIP code or permit number anywhere in the form.');
  }

  if (genericOrg(f.organization, f.name)) {
    flags.push('org_generic');
    facts.push('Organization is blank, a placeholder, or just the person\'s name.');
  }

  if (FILE_SHARE.test(text) || OFFERS_FILES.test(text)) {
    flags.push('offers_files');
    facts.push('The message offers to send photos, plans, documents or a shared-drive link later.');
  }

  if (LINK.test(text)) {
    flags.push('has_link');
    facts.push('The message contains a web link.');
  }

  return { flags, facts };
}

const FLAG_WORDS: Record<SignalFlag, string> = {
  free_mail: 'free personal e-mail',
  free_mail_with_digits: 'free e-mail with a number in it',
  phone_out_of_area: 'phone from outside the area',
  no_phone: 'no phone',
  no_site_detail: 'no address or site',
  org_generic: 'no real organization',
  offers_files: 'offers to send files or photos',
  has_link: 'link in the message',
  specific_site: 'names a specific site',
};

/** Short phrases for a ruling example or an e-mail line. free_mail is dropped when the numbered form is present. */
export function flagWords(flags: string[]): string[] {
  return (flags as SignalFlag[])
    .filter((x) => x in FLAG_WORDS && !(x === 'free_mail' && flags.includes('free_mail_with_digits')))
    .map((x) => FLAG_WORDS[x]);
}

export type Fraud = 'clear' | 'suspect' | 'fraud';

/**
 * The one rule for a phone buzz: the screen ran, it called the form a lead
 * (or a lead that may not fit), AND it found no sign of fraud. Anything else
 * is held for the inbox. "unscreened" never texts.
 */
export function textGate(verdict: string | null, fraud: string | null): 'text' | 'held' | 'quiet' {
  if (verdict === 'lead' || verdict === 'lead_not_fit') return fraud === 'clear' ? 'text' : 'held';
  if (verdict === 'unscreened') return 'held';
  return 'quiet';
}
