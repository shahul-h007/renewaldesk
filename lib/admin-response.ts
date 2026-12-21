// This device's protected page round trip. No browsing or customer data leaves the origin.
export async function checkAdminResponse(signal: AbortSignal): Promise<string> {
  const request = new AbortController();
  const stop = () => request.abort();
  if (signal.aborted) return 'Unavailable';
  signal.addEventListener('abort', stop, { once: true });
  const timeout = setTimeout(stop, 10000);
  const start = performance.now();
  try {
    const r = await fetch('/admin', {
      method: 'HEAD',
      cache: 'no-store',
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'manual',
      referrerPolicy: 'no-referrer',
      signal: request.signal,
    });
    // Login redirects, cached pages and hosting-provider screens cannot prove admin responded.
    if (
      r.status !== 200 ||
      r.redirected ||
      r.type === 'opaqueredirect' ||
      !r.headers.get('cache-control')?.toLowerCase().includes('no-store') ||
      !r.headers.get('x-robots-tag')?.toLowerCase().includes('noindex') ||
      !r.headers.get('content-security-policy')?.includes("frame-ancestors 'none'")
    )
      return 'Unavailable';
    return Math.max(1, Math.round(performance.now() - start)) + ' ms';
  } catch {
    return request.signal.aborted && !signal.aborted ? 'Timed out' : 'Unavailable';
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', stop);
  }
}
