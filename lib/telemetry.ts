/**
 * Shared Telemetry, Input Validation & Bot-Filtering Utility for SeenPing
 * Used by both server routes (/api/p/[id], /api/r/[id], /api/trackers) and client validation.
 */

const SENDER_GRACE_WINDOW_MS = 30_000;
const GMAIL_COMPOSE_REFERER_WINDOW_MS = 3 * 60 * 1000;

export const MAX_COMPANY_NAME_LENGTH = 80;
export const MAX_DESTINATION_URL_LENGTH = 500;
export const MAX_EMAIL_LENGTH = 120;

const EMAIL_SCANNER_PATTERNS: RegExp[] = [
  /barracuda/i,
  /mimecast/i,
  /proofpoint/i,
  /urldefense/i,
  /safelinks/i,
  /microsoft-atp/i,
  /office365.*link/i,
  /symantec/i,
  /messagelabs/i,
  /fireeye/i,
  /fortimail/i,
  /sophos/i,
  /trendmicro/i,
  /ironport/i,
  /cisco.*esa/i,
  /spamhaus/i,
  /headlesschrome/i,
  /phantomjs/i,
  /\bcurl\b/i,
  /\bwget\b/i,
  /python-requests/i,
  /go-http-client/i,
  /axios\//i,
  /node-fetch/i,
  /uptimerobot/i,
  /pingdom/i,
  /statuscake/i,
];

const PREVIEW_CRAWLER_PATTERNS: RegExp[] = [
  /linkedinbot/i,
  /slackbot/i,
  /twitterbot/i,
  /whatsapp/i,
  /facebookexternalhit/i,
  /facebot/i,
  /discordbot/i,
  /telegrambot/i,
  /skypeuripreview/i,
  /applebot/i,
  /googlebot/i,
  /bingbot/i,
  /ia_archiver/i,
];

export function isGmailImageProxy(userAgent: string): boolean {
  return /googleimageproxy/i.test(userAgent);
}

/**
 * Returns true if the User-Agent belongs to a known automated security scanner
 * or social/chat link-preview crawler (not a real human recruiter).
 */
export function isPreviewOrSecurityBot(userAgent: string): boolean {
  const ua = (userAgent || '').trim();
  if (!ua) return false;
  if (isGmailImageProxy(ua)) {
    return false;
  }
  return (
    EMAIL_SCANNER_PATTERNS.some((pattern) => pattern.test(ua)) ||
    PREVIEW_CRAWLER_PATTERNS.some((pattern) => pattern.test(ua))
  );
}

/**
 * Checks whether a resume/portfolio link hit is a link-preview crawler or security pre-fetcher.
 */
export function isPreviewCrawler(userAgent: string): boolean {
  const ua = (userAgent || '').trim();
  if (!ua) return false;
  return (
    PREVIEW_CRAWLER_PATTERNS.some((pattern) => pattern.test(ua)) ||
    EMAIL_SCANNER_PATTERNS.some((pattern) => pattern.test(ua))
  );
}

/**
 * Extracts a clean, human-readable OS & Browser string from a User-Agent header.
 */
export function parseDeviceAndOS(userAgent: string): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Unknown Device';

  if (isGmailImageProxy(ua)) {
    return 'Gmail Web / App';
  }

  if (isPreviewOrSecurityBot(ua)) {
    if (/linkedinbot/i.test(ua)) return 'Bot • LinkedInBot';
    if (/slackbot/i.test(ua)) return 'Bot • Slackbot';
    if (/whatsapp/i.test(ua)) return 'Bot • WhatsApp Preview';
    if (/twitterbot/i.test(ua)) return 'Bot • Twitterbot';
    if (/mimecast/i.test(ua)) return 'Bot • Mimecast Scanner';
    if (/barracuda/i.test(ua)) return 'Bot • Barracuda Scanner';
    if (/proofpoint|urldefense/i.test(ua)) return 'Bot • Proofpoint Scanner';
    if (/safelinks/i.test(ua)) return 'Bot • Outlook SafeLinks';
    return 'Bot • Automated Crawler';
  }

  let os = 'Desktop';
  if (/iphone/i.test(ua)) {
    os = 'iPhone';
  } else if (/ipad/i.test(ua)) {
    os = 'iPad';
  } else if (/android/i.test(ua)) {
    os = 'Android';
  } else if (/mac os x|macintosh/i.test(ua)) {
    os = 'Mac OS';
  } else if (/windows nt/i.test(ua)) {
    os = 'Windows';
  } else if (/cros/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Browser';
  if (/edg\//i.test(ua) || /edgios\//i.test(ua) || /edga\//i.test(ua)) {
    browser = 'Edge';
  } else if (/opr\//i.test(ua) || /opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/crios\//i.test(ua) || (/chrome\//i.test(ua) && !/edg/i.test(ua))) {
    browser = 'Chrome';
  } else if (/fxios\//i.test(ua) || /firefox\//i.test(ua)) {
    browser = 'Firefox';
  } else if (/safari\//i.test(ua) && !/chrome|crios|android/i.test(ua)) {
    browser = 'Safari';
  } else if (/outlook|thunderbird|applemail/i.test(ua)) {
    browser = 'Mail App';
  }

  return `${os} • ${browser}`;
}

function safeDecodeHeader(value: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    return decodeURIComponent(trimmed).slice(0, 80);
  } catch {
    return trimmed.slice(0, 80);
  }
}

/**
 * Reads standard serverless geo headers (Vercel / Cloudflare / App Engine)
 * with graceful fallback to "Unknown City" when running locally.
 */
export function extractLocation(request: Request): string {
  const headers = request.headers;
  const rawCity =
    headers.get('x-vercel-ip-city') ||
    headers.get('cf-ipcity') ||
    headers.get('x-appengine-city') ||
    headers.get('x-geo-city');

  const rawRegion =
    headers.get('x-vercel-ip-country-region') ||
    headers.get('cf-region-code') ||
    headers.get('x-vercel-ip-country') ||
    headers.get('cf-ipcountry');

  const city = safeDecodeHeader(rawCity);
  const region = safeDecodeHeader(rawRegion);

  if (city && region) {
    return `${city}, ${region}`;
  }
  if (city) {
    return city;
  }
  return 'Unknown City';
}

function isGmailWebReferer(referer?: string | null): boolean {
  const raw = (referer || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    return host === 'mail.google.com' || host.endsWith('.mail.google.com');
  } catch {
    return false;
  }
}

/**
 * Enforces 30-second sender grace window, 3-minute Gmail compose referer window,
 * and automated scanner/crawler filtering.
 */
export function isLikelyFalseOpen(
  trackerCreatedAt: string,
  userAgent: string,
  referer?: string | null
): boolean {
  const ua = (userAgent || '').trim();

  if (isPreviewOrSecurityBot(ua)) {
    return true;
  }

  const createdMs = new Date(trackerCreatedAt).getTime();
  if (!Number.isNaN(createdMs)) {
    const elapsedMs = Date.now() - createdMs;
    if (elapsedMs < SENDER_GRACE_WINDOW_MS) {
      return true;
    }
    if (elapsedMs < GMAIL_COMPOSE_REFERER_WINDOW_MS && isGmailWebReferer(referer)) {
      return true;
    }
  }

  return false;
}

export function isValidTrackerSlug(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,64}$/.test(id);
}

export function isValidOwnerToken(token: string): boolean {
  return /^[a-zA-Z0-9_-]{16,128}$/.test(token);
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH) return false;
  if (/[\r\n\0]/.test(trimmed) || trimmed.includes('***')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidNtfyTopicInput(topic: string): boolean {
  const trimmed = topic.trim();
  if (!trimmed) return false;
  return /^[a-zA-Z0-9_-]{8,64}$/.test(trimmed);
}

const GENERIC_RESUME_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'sites.google.com',
  'dropbox.com',
  'www.dropbox.com',
  'onedrive.live.com',
  '1drv.ms',
  'notion.so',
  'www.notion.so',
  'notion.site',
  'github.com',
  'gist.github.com',
  'linkedin.com',
  'www.linkedin.com',
  'figma.com',
  'www.figma.com',
  'canva.com',
  'www.canva.com',
  'read.cv',
  'bit.ly',
  'tinyurl.com',
  'vercel.app',
  'netlify.app',
  'framer.website',
  'webflow.io',
  'behance.net',
  'dribbble.com',
  'medium.com',
  'substack.com',
  'box.com',
  'icloud.com',
  'flowcv.com',
  'rxresu.me',
]);

const ATS_COMPANY_PATH_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
  'jobs.lever.co',
  'jobs.ashbyhq.com',
  'apply.workable.com',
  'jobs.smartrecruiters.com',
]);

/**
 * Auto-prepends `https://` ONLY when the input has no explicit URI scheme
 * and matches a valid domain pattern (never alters javascript:, data:, or /relative paths).
 */
export function normalizeHttpUrlInput(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  if (/^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:[/:?#]|$)/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

/**
 * Extracts a clean company suggestion when pasting a company-specific career/portfolio URL
 * while ignoring generic resume hosts (Drive, Notion, GitHub, Figma, etc.).
 */
export function suggestCompanyFromUrl(rawUrl: string): string {
  const normalized = normalizeHttpUrlInput(rawUrl);
  if (!isSafeRedirectUrl(normalized)) return '';
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (ATS_COMPANY_PATH_HOSTS.has(host)) {
      const slug = parsed.pathname.split('/').filter(Boolean)[0] || '';
      if (slug && /^[a-zA-Z0-9-]{2,40}$/.test(slug)) {
        return slug
          .split('-')
          .filter(Boolean)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
          .slice(0, MAX_COMPANY_NAME_LENGTH);
      }
      return '';
    }

    if (
      GENERIC_RESUME_HOSTS.has(host) ||
      host.endsWith('.notion.site') ||
      host.endsWith('.github.io') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.netlify.app')
    ) {
      return '';
    }

    const parts = host.split('.').filter(Boolean);
    const ignoredSubdomains = new Set(['careers', 'jobs', 'apply', 'app', 'hire', 'talent']);
    const candidate =
      parts.length >= 2 && ignoredSubdomains.has(parts[0]) ? parts[1] : parts[0];
    if (!candidate || candidate.length < 2 || /^\d+$/.test(candidate)) return '';
    return (candidate.charAt(0).toUpperCase() + candidate.slice(1)).slice(
      0,
      MAX_COMPANY_NAME_LENGTH
    );
  } catch {
    return '';
  }
}

/**
 * Strictly validates that a destination URL uses https:// or http://, has a valid hostname,
 * contains no embedded userinfo credentials or control characters, and fits within 500 chars.
 * Blocks javascript:, data:, file:, vbscript:, and relative paths.
 */
export function isSafeRedirectUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.length > MAX_DESTINATION_URL_LENGTH) return false;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false;
  // Reject relative paths explicitly
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function maskEmailAddress(email: string): string {
  const trimmed = (email || '').trim();
  const parts = trimmed.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return 'Private alert email';
  }
  const [local, domain] = parts;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function extractRequestOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProto =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  if (forwardedHost && /^[a-zA-Z0-9.:-]+$/.test(forwardedHost)) {
    const candidate = `${forwardedProto === 'http' ? 'http' : 'https'}://${forwardedHost}`;
    if (isSafeRedirectUrl(candidate)) {
      return new URL(candidate).origin;
    }
  }

  try {
    const reqOrigin = new URL(request.url).origin;
    if (isSafeRedirectUrl(reqOrigin) && !reqOrigin.includes('0.0.0.0')) {
      return reqOrigin;
    }
  } catch {
    // Fallback below
  }

  return 'https://seenping.in';
}
