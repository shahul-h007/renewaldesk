export const issues = ['Maintenance', 'Water leak', 'Not working', 'Other'] as const;
export const times = ['Any time', 'Morning', 'Afternoon', 'Evening'] as const;
export const tagToken = /^[A-Za-z0-9_-]{32}$/;
export const tagCode = /^RD-[A-F0-9]{8}$/;
export const packPrice = 499;

export type PublicShop = { shop: string; phone: string; code: string; canRequest: boolean };
export type Ticket = {
  id: string;
  asset: string;
  code: string;
  issue: string;
  phone: string;
  time: string;
  created: string;
  slot: string | null;
  status: 'new' | 'contacted' | 'booked' | 'completed' | 'closed';
};
export type Invite = {
  id: string;
  code: string;
  name: string | null;
  appliance: string | null;
  phone: string | null;
  expires: string;
};
export type Desk = {
  welcomeOpen?: boolean;
  refills?: boolean;
  shipping?: { courier: string | null; tracking: string | null; pay: string | null; paid: boolean } | null;
  testLabels?: Record<string, string>;
  invites: Invite[];
  manager: boolean;
  paid: boolean;
  welcome: boolean;
  contact: null | { label: string; phone: string };
  pack: null | { id: string; status: 'requested' | 'printed' | 'dispatched'; included: boolean };
  tags: { code: string; asset: string | null; state: 'active' | 'retired' | 'unused' }[];
  requests: Ticket[];
};
export type Submission = { phone: string; issue: string; time: string; consent: boolean; key: string };

export function mobile(input: unknown): string {
  if (typeof input !== 'string') return '';
  const n = input.replace(/[ ()-]/g, '').replace(/^(?:\+?91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(n) ? n : '';
}

export function requestFields(input: unknown): Submission | null {
  if (!input || typeof input !== 'object') return null;
  const { phone, issue, time, consent, key } = input as Submission;
  if (
    !mobile(phone) ||
    consent !== true ||
    !issues.some((i) => i === issue) ||
    !times.some((t) => t === time) ||
    typeof key !== 'string' ||
    !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(key)
  )
    return null;
  return { phone: mobile(phone), issue, time, consent, key };
}

export function parseSticker(text: string, origin: string) {
  const value = text.trim();
  if (tagCode.test(value.toUpperCase())) return { code: value.toUpperCase() };
  try {
    const url = new URL(value);
    const token = url.pathname.split('/')[2];
    if (
      url.origin === origin &&
      url.pathname === '/t/' + token &&
      tagToken.test(token) &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    )
      return { token };
  } catch {}
  return null;
}
