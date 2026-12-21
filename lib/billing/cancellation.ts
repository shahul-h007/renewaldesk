// A timeout, provider rejection or stale database binding must never become a success message.
export async function scheduleCancellation(
  id: string,
  cancel: (id: string, atEnd: true) => Promise<{ id: string; status: string }>,
  save: (id: string) => Promise<boolean>,
) {
  try {
    const response = await cancel(id, true);
    if (response.id !== id || !['active', 'cancelled'].includes(response.status)) return 'unconfirmed';
  } catch {
    return 'unconfirmed';
  }
  try {
    return (await save(id)) ? 'scheduled' : 'reconcile';
  } catch {
    return 'reconcile';
  }
}
