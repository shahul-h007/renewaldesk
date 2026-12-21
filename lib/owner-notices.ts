// No user-written text is interpolated into outbound alerts.
const copy = {
  'New support request': 'A shop needs help. Open Support to review its request.',
  'New order for 50 stickers': 'A shop requested a pack of 50 SmartTags. Review it in Sticker orders.',
  'Order still awaiting review':
    'This pack has been waiting for two hours. Review the order before printing.',
  'Payment requires review': 'A sticker payment needs review. Keep printing on hold.',
  'Sticker payment confirmed': 'Payment is confirmed. Review the order before preparing the sheet.',
  'Daily review': 'Check outstanding requests in the owner console.',
  'System health warning': 'Open System health and check the latest readings.',
  'Site check failed': 'Two site checks failed. Review the deployment and database.',
} as const;
type Counts = { orders: number; tickets: number };
const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function ownerNotice(event: string, ref: string, counts?: Counts | null) {
  if (!Object.hasOwn(copy, event) || !/^[0-9a-f]{8}$/i.test(ref)) throw Error('Unexpected notice');
  let message: string = copy[event as keyof typeof copy];
  if (event === 'Daily review') {
    if (!counts || !validCount(counts.orders) || !validCount(counts.tickets)) throw Error('Missing counts');
    message = [
      counts.orders + (counts.orders === 1 ? ' pack to dispatch' : ' packs to dispatch'),
      counts.tickets + (counts.tickets === 1 ? ' open ticket' : ' open tickets'),
    ].join(' · ');
  } else if (event !== 'System health warning' && event !== 'Site check failed') {
    message += '\nReference ' + ref.toUpperCase();
  }
  return { title: event, text: message };
}

export function noticeDelivery(
  config: { project: string; site: string; from: string; to: string },
  id: string,
  value: { title: string; text: string },
) {
  const { project, site, from, to } = config;
  const singleMailbox = /^[A-Za-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  if (
    !/^[a-z0-9]{20}$/.test(project) ||
    !/^https:\/\/[a-z0-9.-]+$/.test(site) ||
    !singleMailbox.test(from) ||
    !singleMailbox.test(to) ||
    !/^(notice|offline)-[0-9]+$/.test(id) ||
    !Object.hasOwn(copy, value.title)
  )
    throw Error('Invalid delivery settings');
  return {
    key: 'rd-' + project + '-' + id,
    body: {
      from,
      to: [to],
      subject: 'RenewalDesk · ' + value.title,
      text: value.text + '\n\nOpen your private console at ' + site + '/admin',
    },
  };
}

export function requireAccepted(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.id)
  )
    throw Error('Email acceptance unconfirmed');
}
