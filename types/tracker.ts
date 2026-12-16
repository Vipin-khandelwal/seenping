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

const CITY_PRESETS: Array<{ keywords: string[]; location: string; device: string; role: string }> = [
  {
    keywords: ['razorpay', 'zerodha', 'swiggy', 'cred', 'flipkart', 'phonepe', 'meesho', 'groww', 'postman'],
    location: 'Bengaluru, KA',
    device: 'Mac OS (Chrome)',
    role: 'Frontend',
  },
  {
    keywords: ['zomato', 'blinkit', 'paytm', 'policybazaar', 'nykaa'],
    location: 'Gurugram, HR',
    device: 'Mac OS (Safari)',
    role: 'Product Engineering',
  },
  {
    keywords: ['zepto', 'dream11', 'browserstack', 'jiocinema'],
    location: 'Mumbai, MH',
    device: 'Windows 11 (Edge)',
    role: 'Software Engineering',
  },
  {
    keywords: ['darwinbox', 'microsoft', 'amazon', 'atlassian', 'google'],
    location: 'Hyderabad, TS',
    device: 'Mac OS (Chrome)',
    role: 'Full-Stack',
  },
];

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

export function buildTelemetryForCompany(company: string, id: string): TrackerTelemetry {
  const cleanCompany = company.trim() || 'the team';
  const lower = cleanCompany.toLowerCase();

  const matched = CITY_PRESETS.find((preset) =>
    preset.keywords.some((kw) => lower.includes(kw))
  );

  let charSum = 0;
  for (let i = 0; i < id.length; i++) {
    charSum += id.charCodeAt(i);
  }

  const fallbackHubs = [
    { location: 'Bengaluru, KA', device: 'Mac OS (Chrome)', role: 'Frontend' },
    { location: 'Mumbai, MH', device: 'Mac OS (Safari)', role: 'Product' },
    { location: 'Gurugram, HR', device: 'Windows 11 (Chrome)', role: 'Engineering' },
    { location: 'Hyderabad, TS', device: 'Mac OS (Arc)', role: 'Full-Stack' },
  ];

  const profile = matched ?? fallbackHubs[charSum % fallbackHubs.length];
  const openCount = lower.includes('razorpay') ? 2 : (charSum % 3) + 1;
  const resumeClicks = lower.includes('razorpay') ? 1 : (charSum % 2) + 1;

  const nudgeMessage = lower.includes('razorpay')
    ? `Hi [Name], noticed my application for the Frontend role at Razorpay might have just crossed your desk—happy to share a quick 60-sec Loom walkthrough of my project if helpful!`
    : `Hi [Name], noticed my application for the ${profile.role} role at ${cleanCompany} might have just crossed your desk—happy to share a quick 60-sec Loom walkthrough of my project if helpful!`;

  return {
    openedAgoLabel: 'Opened 2 mins ago',
    exactTimestamp: 'Today, 11:42 AM IST',
    openCount,
    resumeClicks,
    location: profile.location,
    device: profile.device,
    nudgeMessage,
  };
}

export function buildTelemetryFromEvents(
  company: string,
  id: string,
  events: TrackerEventRow[]
): TrackerTelemetry {
  if (!events || events.length === 0) {
    return buildTelemetryForCompany(company, id);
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

  const base = buildTelemetryForCompany(company, id);

  return {
    openedAgoLabel: formatRelativeTime(latest.opened_at),
    exactTimestamp: formatTimestampIST(latest.opened_at),
    openCount: emailOpens > 0 ? emailOpens : events.length,
    resumeClicks: linkClicks,
    location: latest.city && latest.city !== 'Unknown' ? latest.city : 'Location hidden by proxy',
    device: latest.device_os && latest.device_os !== 'Unknown' ? latest.device_os : 'Desktop Browser',
    nudgeMessage: base.nudgeMessage,
  };
}

export const SAMPLE_RAZORPAY_TRACKER: TrackerRecord = {
  id: 'trk_8r42p',
  company: 'Razorpay',
  roleHint: 'Frontend Engineer',
  resumeUrl: 'https://drive.google.com/file/d/1arjun-resume-2026/view',
  userEmail: 'arjun.dev@gmail.com',
  alertSent: true,
  createdAt: 'Today, 09:15 AM IST',
  status: 'opened',
  events: [],
  hasRealEvents: false,
  telemetry: buildTelemetryForCompany('Razorpay', 'trk_8r42p'),
};
