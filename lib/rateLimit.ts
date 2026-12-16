/**
 * Server-side rate limiting, IP extraction, and cryptographically strong ID helpers.
 * Runs in Node.js server routes only (never imported by client components).
 */

interface RateLimitBucket {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitBucket>();
const webhookDedupStore = new Map<string, number>();

const MAX_STORE_ENTRIES = 5000;

function pruneRateLimitStore(now: number, maxWindowMs: number) {
  if (rateLimitStore.size < MAX_STORE_ENTRIES) return;
  for (const [key, bucket] of rateLimitStore.entries()) {
    const recent = bucket.timestamps.filter((ts) => now - ts < maxWindowMs);
    if (recent.length === 0) {
      rateLimitStore.delete(key);
    } else {
      bucket.timestamps = recent;
    }
  }
}

function pruneWebhookDedupStore(now: number, ttlMs: number) {
  if (webhookDedupStore.size < MAX_STORE_ENTRIES) return;
  for (const [key, ts] of webhookDedupStore.entries()) {
    if (now - ts >= ttlMs) {
      webhookDedupStore.delete(key);
    }
  }
}

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp =
    request.headers.get('x-real-ip') ||
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-vercel-forwarded-for');
  return realIp ? realIp.trim().slice(0, 64) : 'unknown';
}

export function checkSlidingWindowLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  pruneRateLimitStore(now, windowMs);

  const bucket = rateLimitStore.get(key) ?? { timestamps: [] };
  const recent = bucket.timestamps.filter((ts) => now - ts < windowMs);

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    bucket.timestamps = recent;
    rateLimitStore.set(key, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
    };
  }

  recent.push(now);
  bucket.timestamps = recent;
  rateLimitStore.set(key, bucket);

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSec: 0,
  };
}

/**
 * Limits tracker creation to max 5 trackers per IP per 10 minutes.
 */
export function checkTrackerCreationIpLimit(ip: string) {
  return checkSlidingWindowLimit(`create_ip:${ip}`, 5, 10 * 60 * 1000);
}

/**
 * Checks per-IP burst limit (max 10 attempts/hour) and successful per-tracker quota (max 3/24h).
 * Only successful deliveries consume the per-tracker quota so fixing API keys never locks out users.
 */
export function checkTestAlertRateLimit(
  trackerId: string,
  ip: string
): { allowed: boolean; reason?: string; retryAfterSec: number } {
  const now = Date.now();
  const trackerWindowMs = 24 * 60 * 60 * 1000;
  const trackerKey = `test_alert_trk_ok:${trackerId}`;
  const bucket = rateLimitStore.get(trackerKey);
  const recentSuccesses = bucket
    ? bucket.timestamps.filter((ts) => now - ts < trackerWindowMs)
    : [];

  if (recentSuccesses.length >= 3) {
    const oldest = recentSuccesses[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + trackerWindowMs - now) / 1000));
    return {
      allowed: false,
      reason: 'Maximum 3 live test alert emails allowed per tracker (24h limit).',
      retryAfterSec,
    };
  }

  const perIp = checkSlidingWindowLimit(`test_alert_ip:${ip}`, 10, 60 * 60 * 1000);
  if (!perIp.allowed) {
    return {
      allowed: false,
      reason: 'Too many test alert requests from your network. Please wait before trying again.',
      retryAfterSec: perIp.retryAfterSec,
    };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function recordSuccessfulTestAlert(trackerId: string) {
  checkSlidingWindowLimit(`test_alert_trk_ok:${trackerId}`, 3, 24 * 60 * 60 * 1000);
}

/**
 * Deduplicates identical IP + User-Agent webhook hits on the same tracker within 60 seconds.
 */
export function isDuplicateWebhookHit(
  trackerId: string,
  eventType: 'email_open' | 'link_click',
  ip: string,
  userAgent: string
): boolean {
  const WINDOW_MS = 60_000;
  const now = Date.now();
  pruneWebhookDedupStore(now, WINDOW_MS);

  const key = `${trackerId}:${eventType}:${ip}:${userAgent.slice(0, 120)}`;
  const lastSeen = webhookDedupStore.get(key);
  if (typeof lastSeen === 'number' && now - lastSeen < WINDOW_MS) {
    return true;
  }

  webhookDedupStore.set(key, now);
  return false;
}

/**
 * Generates a cryptographically strong 20-character tracking ID (`trk_` + 16 random chars)
 * using Web Crypto (`crypto.getRandomValues`) so tracker URLs cannot be brute-forced.
 */
export function generateCryptographicTrackerId(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `trk_${suffix}`;
}
