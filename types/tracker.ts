export type TrackerStatus = 'waiting' | 'opened';

export interface TrackerEventRow {
  id: string;
  tracker_id: string;
  event_type: 'email_open' | 'link_click';
  city: string;
  device_os: string;
  user_agent?: string | null;
  opened_at: string;
}

export interface TrackerTelemetry {
  openedAgoLabel: string;
  exactTimestamp: string;
  openCount: number;
  resumeClicks: number;
  location: string;
  device: string;
  nudgeMessage: string;
}

export interface TrackerRecord {
  id: string;
  ownerToken?: string;
  company: string;
  roleHint?: string;
  resumeUrl: string;
  userEmail: string;
  telegramChatId?: string | null;
  ntfyTopic?: string | null;
  aiEmailNudge?: string | null;
  aiLinkedinNudge?: string | null;
  aiGeneratedForEventCount?: number;
  alertSent?: boolean;
  createdAt: string;
  createdAtIso?: string;
  status: TrackerStatus;
  events: TrackerEventRow[];
  hasRealEvents: boolean;
  telemetry: TrackerTelemetry;
}

export interface DailyRateLimitStatus {
  used: number;
  limit: number;
  remaining: number;
  isLimited: boolean;
  dateKey: string;
}

export type FeedbackCategory =
  | 'Feature Request'
  | 'Bug Report'
  | 'UI Improvement'
  | 'Integration (WhatsApp/Telegram)';

export interface FeedbackRecord {
  id: string;
  category: FeedbackCategory | 'Integration';
  message: string;
  author: string;
  status: string;
  created_at: string;
}

const IST_DAY_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

const IST_TIME_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

export function formatTimestampIST(iso?: string | null): string {
  try {
    const date = iso ? new Date(iso) : new Date();
    if (Number.isNaN(date.getTime())) return 'Recently';
    const dayStr = IST_DAY_FORMATTER.format(date);
    const timeStr = IST_TIME_FORMATTER.format(date);
    return `${dayStr}, ${timeStr.toUpperCase()} IST`;
  } catch {
    return 'Today, Just now IST';
  }
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'Opened just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Opened just now';
  if (mins < 60) return `Opened ${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Opened ${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `Opened ${days} day${days === 1 ? '' : 's'} ago`;
}

export function buildEmptyTelemetry(company: string): TrackerTelemetry {
  const cleanCompany = company.trim() || 'the team';
  return {
    openedAgoLabel: 'Awaiting first open',
    exactTimestamp: '—',
    openCount: 0,
    resumeClicks: 0,
    location: 'Awaiting first open',
    device: '—',
    nudgeMessage: `Hi [Name], gently following up on my ${cleanCompany} application—happy to share a quick walkthrough of my work if helpful!`,
  };
}

export function buildTelemetryFromEvents(
  company: string,
  _id: string,
  events: TrackerEventRow[]
): TrackerTelemetry {
  if (!events || events.length === 0) {
    return buildEmptyTelemetry(company);
  }

  // Single O(E) linear pass: locate newest event and tally opens/clicks without extra sorting or copies
  let latest = events[0];
  let latestMs = new Date(latest.opened_at).getTime();
  if (Number.isNaN(latestMs)) latestMs = 0;

  let emailOpens = 0;
  let linkClicks = 0;

  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    if (evt.event_type === 'email_open') {
      emailOpens++;
    } else if (evt.event_type === 'link_click') {
      linkClicks++;
    }
    const ts = new Date(evt.opened_at).getTime();
    if (!Number.isNaN(ts) && ts > latestMs) {
      latestMs = ts;
      latest = evt;
    }
  }

  const base = buildEmptyTelemetry(company);

  return {
    openedAgoLabel: formatRelativeTime(latest.opened_at),
    exactTimestamp: formatTimestampIST(latest.opened_at),
    openCount: emailOpens,
    resumeClicks: linkClicks,
    location: latest.city && latest.city !== 'Unknown' ? latest.city : 'Location hidden by proxy',
    device: latest.device_os && latest.device_os !== 'Unknown' ? latest.device_os : 'Desktop Browser',
    nudgeMessage: base.nudgeMessage,
  };
}

