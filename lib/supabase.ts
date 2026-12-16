import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  isSafeRedirectUrl,
  isValidEmailAddress,
  isValidNtfyTopicInput,
  maskEmailAddress,
  MAX_COMPANY_NAME_LENGTH,
  normalizeHttpUrlInput,
} from '@/lib/telemetry';
import {
  buildTelemetryForCompany,
  DailyRateLimitStatus,
  FeedbackCategory,
  FeedbackRecord,
  formatTimestampIST,
  SAMPLE_RAZORPAY_TRACKER,
  TrackerRecord,
} from '@/types/tracker';

/**
 * Public Supabase Configuration (used ONLY for the public feedback inbox).
 * All private tracker reads/writes run exclusively through /api/trackers* server routes
 * using SUPABASE_SERVICE_ROLE_KEY so the public anon key cannot enumerate trackers or events.
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    (supabaseUrl.startsWith('https://') || supabaseUrl.startsWith('http://'))
);

export const DAILY_LINK_LIMIT = 5;
export const OWNER_TOKEN_KEY = 'seenping_owner_token';
export const MY_TRACKER_IDS_KEY = 'seenping_my_tracker_ids';
export const DAILY_USAGE_KEY = 'seenping_daily_usage';
export const SAVED_USER_EMAIL_KEY = 'seenping_saved_user_email';
export const LOCAL_TRACKERS_FALLBACK_KEY = 'seenping_trackers_v1';
export const LOCAL_FEEDBACK_FALLBACK_KEY = 'seenping_feedback';

let hasLoggedEnvHelper = false;
export function logSupabaseSetupHelperOnce() {
  if (hasLoggedEnvHelper || isSupabaseConfigured || typeof window === 'undefined') return;
  hasLoggedEnvHelper = true;
  console.info(
    [
      'SeenPing: Running in private browser LocalStorage mode.',
      'To enable live Supabase persistence & webhooks, add these keys to .env.local:',
      '  NEXT_PUBLIC_SUPABASE_URL="https://YOUR-PROJECT.supabase.co"',
      '  NEXT_PUBLIC_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"',
      '  SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY"',
      'And run supabase/schema.sql inside your Supabase SQL Editor.',
    ].join('\n')
  );
}

function generateCryptoRandomString(length: number): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Generates or retrieves this browser's private owner_token (>= 16 chars, CSPRNG).
 */
export function getOrCreateOwnerToken(): string {
  if (typeof window === 'undefined') return 'server_preview_token_16';
  try {
    const existing = window.localStorage.getItem(OWNER_TOKEN_KEY);
    if (existing && /^[a-zA-Z0-9_-]{16,128}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `usr_${crypto.randomUUID().replace(/-/g, '')}`
        : `usr_${generateCryptoRandomString(28)}`;
    window.localStorage.setItem(OWNER_TOKEN_KEY, generated);
    return generated;
  } catch {
    return `usr_${generateCryptoRandomString(28)}`;
  }
}

let cachedFeedbackClient: SupabaseClient | null = null;

function getFeedbackSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!cachedFeedbackClient) {
    cachedFeedbackClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false },
    });
  }
  return cachedFeedbackClient;
}

const CLIENT_IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Kolkata',
});

export function getTodayISTDateKey(): string {
  try {
    return CLIENT_IST_DATE_FORMATTER.format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getSavedUserEmail(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(SAVED_USER_EMAIL_KEY) || '';
    return isValidEmailAddress(saved) ? saved.trim() : '';
  } catch {
    return '';
  }
}

export function saveUserEmailToLocalStorage(email: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = email.trim();
  if (!isValidEmailAddress(trimmed)) return;
  try {
    window.localStorage.setItem(SAVED_USER_EMAIL_KEY, trimmed);
  } catch {
    // Ignore storage error
  }
}

function readDailyUsageCount(): { dateKey: string; count: number } {
  const today = getTodayISTDateKey();
  if (typeof window === 'undefined') return { dateKey: today, count: 0 };
  try {
    const raw = window.localStorage.getItem(DAILY_USAGE_KEY);
    if (!raw) return { dateKey: today, count: 0 };
    const parsed = JSON.parse(raw) as { dateKey?: string; count?: number };
    if (parsed.dateKey === today && typeof parsed.count === 'number') {
      return { dateKey: today, count: Math.max(0, parsed.count) };
    }
  } catch {
    // Reset on parse error
  }
  return { dateKey: today, count: 0 };
}

function incrementDailyUsageCount(): number {
  const current = readDailyUsageCount();
  const nextCount = current.count + 1;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        DAILY_USAGE_KEY,
        JSON.stringify({ dateKey: current.dateKey, count: nextCount })
      );
    } catch {
      // Ignore
    }
  }
  return nextCount;
}

export function getDailyRateLimitStatus(trackers?: TrackerRecord[]): DailyRateLimitStatus {
  const today = getTodayISTDateKey();
  const stored = readDailyUsageCount();

  let todayCreatedCount = 0;
  if (Array.isArray(trackers)) {
    for (let i = 0; i < trackers.length; i++) {
      const t = trackers[i];
      if (!t.createdAtIso || t.id === SAMPLE_RAZORPAY_TRACKER.id) continue;
      try {
        if (CLIENT_IST_DATE_FORMATTER.format(new Date(t.createdAtIso)) === today) {
          todayCreatedCount++;
        }
      } catch {
        // Ignore invalid date
      }
    }
  }

  const used = Math.max(stored.count, todayCreatedCount);
  const remaining = Math.max(0, DAILY_LINK_LIMIT - used);
  return {
    used,
    limit: DAILY_LINK_LIMIT,
    remaining,
    isLimited: used >= DAILY_LINK_LIMIT,
    dateKey: today,
  };
}

/**
 * Generates a cryptographically strong 20-character URL-safe tracking ID (`trk_` + 16 random chars)
 * using crypto.getRandomValues so tracker URLs cannot be brute-forced.
 */
export function generateShortTrackerId(): string {
  return `trk_${generateCryptoRandomString(16)}`;
}

export function isSafeHttpUrl(url: string): boolean {
  return isSafeRedirectUrl(url);
}

export function getSavedTrackerIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MY_TRACKER_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveTrackerIdToLocalStorage(id: string): string[] {
  if (typeof window === 'undefined') return [id];
  const existing = getSavedTrackerIds();
  const next = [id, ...existing.filter((item) => item !== id)];
  try {
    window.localStorage.setItem(MY_TRACKER_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeTrackerIdFromLocalStorage(id: string): string[] {
  if (typeof window === 'undefined') return [];
  const next = getSavedTrackerIds().filter((item) => item !== id);
  try {
    window.localStorage.setItem(MY_TRACKER_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  const ownerToken = getOrCreateOwnerToken();
  const localRecords = readLocalFallbackTrackers().filter(
    (t) => !(t.id === id && (!t.ownerToken || t.ownerToken === ownerToken))
  );
  writeLocalFallbackTrackers(localRecords);
  return next;
}

function readLocalFallbackTrackers(): TrackerRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_TRACKERS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrackerRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalFallbackTrackers(records: TrackerRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_TRACKERS_FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // Ignore
  }
}

function readLocalFallbackFeedback(): FeedbackRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_FEEDBACK_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FeedbackRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalFallbackFeedback(records: FeedbackRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_FEEDBACK_FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // Ignore
  }
}

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimitError';
  }
}

export function isValidTelegramChatIdInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return /^-?\d{4,20}$/.test(trimmed);
}

export function isValidNtfyTopicField(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return isValidNtfyTopicInput(trimmed);
}

export function generatePrivateNtfyTopic(): string {
  return `seenping-${generateCryptoRandomString(14)}`;
}

export function buildOptimisticTrackerRecord(input: {
  id: string;
  companyName: string;
  destinationUrl: string;
  userEmail: string;
}): TrackerRecord {
  const nowIso = new Date().toISOString();
  return {
    id: input.id,
    company: input.companyName.trim(),
    resumeUrl: normalizeHttpUrlInput(input.destinationUrl),
    userEmail: maskEmailAddress(input.userEmail),
    alertSent: false,
    createdAt: formatTimestampIST(nowIso),
    createdAtIso: nowIso,
    status: 'waiting',
    events: [],
    hasRealEvents: false,
    telemetry: buildTelemetryForCompany(input.companyName, input.id),
  };
}

/**
 * 1. createTracker({ companyName, destinationUrl, userEmail, telegramChatId, ntfyTopic, clientId })
 * Auto-normalizes missing https://, validates URL & length caps, calls server-side /api/trackers,
 * and falls back cleanly to private localStorage when SUPABASE_SERVICE_ROLE_KEY is unset.
 */
export async function createTracker(input: {
  clientId?: string;
  companyName: string;
  destinationUrl: string;
  userEmail: string;
  telegramChatId?: string;
  ntfyTopic?: string;
}): Promise<{ tracker: TrackerRecord; source: 'supabase' | 'local' }> {
  const companyName = input.companyName.trim();
  const destinationUrl = normalizeHttpUrlInput(input.destinationUrl);
  const userEmail = input.userEmail.trim();
  const telegramChatId = input.telegramChatId?.trim() || undefined;
  const ntfyTopic = input.ntfyTopic?.trim() || undefined;

  if (!companyName || companyName.length > MAX_COMPANY_NAME_LENGTH) {
    throw new Error(`Company name must be 1–${MAX_COMPANY_NAME_LENGTH} characters.`);
  }
  if (!isSafeRedirectUrl(destinationUrl)) {
    throw new Error('Please provide a valid https:// or http:// URL (max 500 characters).');
  }
  if (!isValidEmailAddress(userEmail)) {
    throw new Error('Please provide a valid email address (max 120 characters).');
  }
  if (telegramChatId && !isValidTelegramChatIdInput(telegramChatId)) {
    throw new Error('Telegram Chat ID must be a valid numeric ID.');
  }
  if (ntfyTopic && !isValidNtfyTopicInput(ntfyTopic)) {
    throw new Error('ntfy channel must be 8–64 letters, numbers, dashes, or underscores.');
  }

  const limitStatus = getDailyRateLimitStatus();
  if (limitStatus.isLimited) {
    throw new RateLimitError(
      `Daily limit reached (${DAILY_LINK_LIMIT}/${DAILY_LINK_LIMIT} links today). You can create more links after midnight IST.`
    );
  }

  const ownerToken = getOrCreateOwnerToken();
  const id =
    input.clientId && /^trk_[a-zA-Z0-9]{16,32}$/.test(input.clientId)
      ? input.clientId
      : generateShortTrackerId();

  saveUserEmailToLocalStorage(userEmail);

  try {
    const response = await fetch('/api/trackers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-owner-token': ownerToken,
      },
      body: JSON.stringify({
        clientId: id,
        companyName,
        destinationUrl,
        userEmail,
        telegramChatId: telegramChatId || null,
        ntfyTopic: ntfyTopic || null,
      }),
    });

    if (response.status === 429) {
      const errJson = (await response.json().catch(() => ({}))) as { error?: string };
      throw new RateLimitError(errJson.error || 'Rate limit reached. Please try again shortly.');
    }

    if (!response.ok) {
      const errJson = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'Unable to create tracker.');
    }

    const json = (await response.json()) as {
      mode?: 'supabase' | 'local';
      tracker?: TrackerRecord | null;
    };

    if (json.mode === 'supabase' && json.tracker) {
      incrementDailyUsageCount();
      saveTrackerIdToLocalStorage(json.tracker.id);
      return { tracker: json.tracker, source: 'supabase' };
    }
  } catch (err) {
    if (err instanceof RateLimitError) {
      throw err;
    }
    if (err instanceof Error && err.message.includes('valid')) {
      throw err;
    }
  }

  // Graceful private local fallback when server Supabase key is not configured
  const nowIso = new Date().toISOString();
  const fallbackRecord: TrackerRecord = {
    id,
    ownerToken,
    company: companyName,
    resumeUrl: destinationUrl,
    userEmail: maskEmailAddress(userEmail),
    alertSent: false,
    createdAt: formatTimestampIST(nowIso),
    createdAtIso: nowIso,
    status: 'waiting',
    events: [],
    hasRealEvents: false,
    telemetry: buildTelemetryForCompany(companyName, id),
  };

  // Store unmasked email & push topic only in private browser localStorage for local-mode test alerts
  const localStorageRecord: TrackerRecord = {
    ...fallbackRecord,
    userEmail,
    telegramChatId: telegramChatId || null,
    ntfyTopic: ntfyTopic || null,
  };

  incrementDailyUsageCount();
  saveTrackerIdToLocalStorage(id);
  const currentLocal = readLocalFallbackTrackers();
  writeLocalFallbackTrackers([localStorageRecord, ...currentLocal]);
  return { tracker: fallbackRecord, source: 'local' };
}

/**
 * 2. getUserTrackers(trackerIds)
 * Calls server-side GET /api/trackers scoped strictly to this browser's owner_token,
 * with local fallback if Supabase server key is unconfigured.
 */
export async function getUserTrackers(
  trackerIds: string[]
): Promise<{ trackers: TrackerRecord[]; source: 'supabase' | 'local' }> {
  const ownerToken = getOrCreateOwnerToken();

  try {
    const qs =
      trackerIds && trackerIds.length > 0
        ? `?ids=${encodeURIComponent(trackerIds.join(','))}`
        : '';
    const response = await fetch(`/api/trackers${qs}`, {
      headers: {
        'x-owner-token': ownerToken,
      },
      cache: 'no-store',
    });

    if (response.ok) {
      const json = (await response.json()) as {
        mode?: 'supabase' | 'local';
        trackers?: TrackerRecord[];
      };
      if (json.mode === 'supabase' && Array.isArray(json.trackers)) {
        return { trackers: json.trackers, source: 'supabase' };
      }
    }
  } catch {
    // Fallback to localStorage
  }

  const localAll = readLocalFallbackTrackers();
  const idSet = new Set(trackerIds);
  const matched = localAll
    .filter((item) => {
      const matchesOwner = !item.ownerToken || item.ownerToken === ownerToken;
      const matchesId = trackerIds.length === 0 || idSet.has(item.id);
      return matchesOwner && matchesId;
    })
    .map((item) => ({
      ...item,
      userEmail: maskEmailAddress(item.userEmail),
      telegramChatId: undefined,
    }));
  return { trackers: matched, source: 'local' };
}

/**
 * Caches browser-generated AI nudges on the user's own tracker row via PATCH /api/trackers/[id].
 */
export async function saveTrackerAiNudges(
  trackerId: string,
  payload: {
    emailNudge: string;
    linkedinNudge: string;
    eventCount: number;
  }
): Promise<void> {
  const ownerToken = getOrCreateOwnerToken();

  const localRecords = readLocalFallbackTrackers();
  const hasLocalMatch = localRecords.some(
    (t) => t.id === trackerId && (!t.ownerToken || t.ownerToken === ownerToken)
  );
  if (hasLocalMatch) {
    const updatedLocal = localRecords.map((t) =>
      t.id === trackerId && (!t.ownerToken || t.ownerToken === ownerToken)
        ? {
            ...t,
            aiEmailNudge: payload.emailNudge,
            aiLinkedinNudge: payload.linkedinNudge,
            aiGeneratedForEventCount: payload.eventCount,
          }
        : t
    );
    writeLocalFallbackTrackers(updatedLocal);
  }

  if (trackerId === SAMPLE_RAZORPAY_TRACKER.id) return;

  try {
    await fetch(`/api/trackers/${encodeURIComponent(trackerId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-owner-token': ownerToken,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-critical cache failure
  }
}

/**
 * Loads a single deep-linked tracker (`?tracker=trk_...`) from an alert email.
 */
export async function fetchDeepLinkedTracker(id: string): Promise<TrackerRecord | null> {
  const cleanId = id.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanId)) return null;

  const ownerToken = getOrCreateOwnerToken();
  try {
    const res = await fetch(`/api/trackers/${encodeURIComponent(cleanId)}`, {
      headers: {
        'x-owner-token': ownerToken,
      },
      cache: 'no-store',
    });
    if (res.ok) {
      const json = (await res.json()) as { tracker?: TrackerRecord | null };
      if (json.tracker) {
        saveTrackerIdToLocalStorage(json.tracker.id);
        return json.tracker;
      }
    }
  } catch {
    // Fallback to local records
  }

  const localMatch = readLocalFallbackTrackers().find((t) => t.id === cleanId);
  if (localMatch) {
    return {
      ...localMatch,
      userEmail: maskEmailAddress(localMatch.userEmail),
      telegramChatId: undefined,
    };
  }
  if (cleanId === SAMPLE_RAZORPAY_TRACKER.id) return SAMPLE_RAZORPAY_TRACKER;
  return null;
}

/**
 * Triggers a manual test alert email (and Telegram ping if configured) via POST /api/alerts/test.
 */
export async function sendTestAlertEmail(
  tracker: TrackerRecord,
  overrideEmail?: string
): Promise<{
  ok: boolean;
  emailSent: boolean;
  emailProvider?: 'brevo';
  ntfySent: boolean;
  simulated: boolean;
  toEmail?: string;
  retryAfterSec?: number;
  error?: string;
}> {
  const ownerToken = getOrCreateOwnerToken();

  // In local fallback mode, read raw email from local storage (or valid sample override)
  const localMatch = readLocalFallbackTrackers().find((t) => t.id === tracker.id);
  const cleanOverride = overrideEmail?.trim();
  const localEmail =
    cleanOverride && isValidEmailAddress(cleanOverride)
      ? cleanOverride
      : localMatch && isValidEmailAddress(localMatch.userEmail)
        ? localMatch.userEmail
        : isValidEmailAddress(tracker.userEmail)
          ? tracker.userEmail
          : undefined;

  const res = await fetch('/api/alerts/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-owner-token': ownerToken,
    },
    body: JSON.stringify({
      trackerId: tracker.id,
      companyName: tracker.company,
      userEmail: localEmail,
      ntfyTopic: localMatch?.ntfyTopic ?? null,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    emailSent?: boolean;
    emailProvider?: 'brevo';
    ntfySent?: boolean;
    simulated?: boolean;
    toEmail?: string;
    retryAfterSec?: number;
    error?: string;
  };

  if (!res.ok) {
    return {
      ok: false,
      emailSent: false,
      ntfySent: false,
      simulated: false,
      retryAfterSec: data.retryAfterSec,
      error: data.error || 'Could not send test alert.',
    };
  }

  return {
    ok: Boolean(data.ok),
    emailSent: Boolean(data.emailSent),
    emailProvider: data.emailProvider,
    ntfySent: Boolean(data.ntfySent),
    simulated: Boolean(data.simulated),
    toEmail: data.toEmail,
  };
}

/**
 * Deletes a tracker owned by this browser via DELETE /api/trackers/[id] & localStorage.
 */
export async function deleteUserTracker(id: string): Promise<void> {
  const ownerToken = getOrCreateOwnerToken();

  try {
    await fetch(`/api/trackers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        'x-owner-token': ownerToken,
      },
    });
  } catch {
    // Proceed with local removal
  }

  removeTrackerIdFromLocalStorage(id);
}

/**
 * 3. submitFeedback({ category, message, author })
 * Saves to Supabase `feedback` table (where UPDATE & DELETE are blocked for anon)
 * with localStorage fallback.
 */
export async function submitFeedback(input: {
  category: FeedbackCategory;
  message: string;
  author?: string;
}): Promise<{ source: 'supabase' | 'local' }> {
  const message = input.message.trim().slice(0, 2000);
  const author = (input.author?.trim() || 'Anonymous').slice(0, 80);
  const category = input.category;

  if (message.length < 3) {
    throw new Error('Please enter a feedback message.');
  }

  const client = getFeedbackSupabaseClient();
  if (client) {
    try {
      const { error } = await client.from('feedback').insert({
        category,
        message,
        author,
        status: 'Planned',
      });

      if (!error) {
        return { source: 'supabase' };
      }
      console.warn('Supabase feedback insert failed, falling back to localStorage:', error.message);
    } catch (err) {
      console.warn('Supabase submitFeedback network fallback:', err);
    }
  }

  const localEntry: FeedbackRecord = {
    id: `fb_${generateCryptoRandomString(10)}`,
    category,
    message,
    author,
    status: 'Planned',
    created_at: new Date().toISOString(),
  };
  const next = [localEntry, ...readLocalFallbackFeedback()];
  writeLocalFallbackFeedback(next);
  return { source: 'local' };
}

/**
 * Sanitizes CSV cells against Excel CSV Formula Injection by prefixing any value
 * starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a leading single quote (`'`),
 * and escaping embedded double quotes.
 */
export function escapeCsvCell(value: string): string {
  let safe = String(value ?? '');
  if (/^[\s\u00A0]*[=+\-@\t\r]/.test(safe) || /^[=+\-@\t\r]/.test(safe)) {
    safe = `'${safe}`;
  }
  return `"${safe.replace(/"/g, '""')}"`;
}

export function getTrackingOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'https://seenping.in';
}

/**
 * Exports ONLY the current user's own tracked links to an Excel-ready CSV file
 * with CSV formula injection sanitization.
 */
export function exportMyTrackersToExcelCSV(trackers: TrackerRecord[]): number {
  const origin = getTrackingOrigin();
  const header = [
    'Tracking ID',
    'Company',
    'Tracked Link',
    'Destination Resume URL',
    'Alert Email',
    'Status',
    'Open Count',
    'Link Clicks',
    'City',
    'Device OS',
    'Created At',
  ];

  const rows = trackers.map((t) =>
    [
      escapeCsvCell(t.id),
      escapeCsvCell(t.company),
      escapeCsvCell(`${origin}/r/${t.id}`),
      escapeCsvCell(t.resumeUrl),
      escapeCsvCell(maskEmailAddress(t.userEmail)),
      escapeCsvCell(t.status === 'opened' ? 'Opened' : 'Waiting'),
      escapeCsvCell(String(t.status === 'opened' ? t.telemetry.openCount : 0)),
      escapeCsvCell(String(t.status === 'opened' ? t.telemetry.resumeClicks : 0)),
      escapeCsvCell(t.status === 'opened' ? t.telemetry.location : '—'),
      escapeCsvCell(t.status === 'opened' ? t.telemetry.device : '—'),
      escapeCsvCell(t.createdAt),
    ].join(',')
  );

  const csvContent = '\uFEFF' + [header.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `seenping-my-trackers-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return trackers.length;
}

/**
 * Sanitizes feedback rows with CSV formula injection protection before Excel export.
 */
export function exportFeedbackToExcelCSV(records: FeedbackRecord[]): number {
  const header = ['ID', 'Category', 'Message', 'Author', 'Status', 'Created At'];
  const rows = records.map((item) =>
    [
      escapeCsvCell(item.id),
      escapeCsvCell(item.category),
      escapeCsvCell(item.message),
      escapeCsvCell(item.author),
      escapeCsvCell(item.status),
      escapeCsvCell(item.created_at),
    ].join(',')
  );

  const csvContent = '\uFEFF' + [header.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `seenping-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return records.length;
}

export function resetAllLocalDemoData() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MY_TRACKER_IDS_KEY);
    window.localStorage.removeItem(LOCAL_TRACKERS_FALLBACK_KEY);
  } catch {
    // Ignore
  }
}
