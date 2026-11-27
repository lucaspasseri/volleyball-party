const maximumAttempts = 3;
const maximumRetryAfterMs = 60_000;

export function deliveryRetryDelay(
  attempt: number,
  status: number | undefined,
  retryAfter: string | null,
  now: number,
  jitter: number,
) {
  if (status !== undefined && status !== 408 && status !== 429 && (status < 500 || status > 599)) return null;
  if (attempt >= maximumAttempts) return null;
  const requested = !retryAfter ? 0 : /^\d+$/.test(retryAfter)
    ? Number(retryAfter) * 1000
    : Date.parse(retryAfter) - now;
  const backoff = 750 * 2 ** (attempt - 1) * (1 + jitter);
  return Math.max(backoff, Math.min(maximumRetryAfterMs, requested || 0));
}
