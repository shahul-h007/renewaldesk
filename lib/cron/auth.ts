import crypto from 'node:crypto';

/**
 * Verifies incoming cron requests against CRON_SECRET using constant-time comparison.
 * Fails CLOSED when CRON_SECRET is unset or when the Authorization header is missing/invalid.
 */
export function verifyCronAuth(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || cronSecret.trim().length === 0) {
    return false;
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }

  const providedToken = authHeader.slice(7);
  const expectedBuf = Buffer.from(cronSecret, 'utf8');
  const providedBuf = Buffer.from(providedToken, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
