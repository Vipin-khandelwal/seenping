import { NextRequest, NextResponse } from 'next/server';
import {
  checkTrackerCreationIpLimit,
  extractClientIp,
  generateCryptographicTrackerId,
} from '@/lib/rateLimit';
import { getServerSupabaseClient } from '@/lib/supabase-server';
import {
  isSafeRedirectUrl,
  isValidEmailAddress,
  isValidNtfyTopicInput,
  isValidOwnerToken,
  isValidTrackerSlug,
  maskEmailAddress,
  MAX_COMPANY_NAME_LENGTH,
} from '@/lib/telemetry';
import {
  buildTelemetryFromEvents,
  formatTimestampIST,
  TrackerEventRow,
  TrackerRecord,
} from '@/types/tracker';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DAILY_LINK_LIMIT = 5;

interface DbTrackerRow {
  id: string;
  owner_token: string;
  company_name: string;
  destination_url: string;
  user_email: string;
  ai_email_nudge?: string | null;
  ai_linkedin_nudge?: string | null;
  ai_generated_for_event_count?: number | null;
  alert_sent: boolean;
  created_at: string;
  events?: TrackerEventRow[] | null;
}

function sanitizeEventForClient(evt: TrackerEventRow): TrackerEventRow {
  return {
    id: evt.id,
    tracker_id: evt.tracker_id,
    event_type: evt.event_type,
    city: evt.city,
    device_os: evt.device_os,
    user_agent: null,
    opened_at: evt.opened_at,
  };
}

const IST_DAY_KEY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Kolkata',
});

let supportsAiColumns = true;

function mapDbRowToSafeTracker(row: DbTrackerRow): TrackerRecord {
  const rawEvents = Array.isArray(row.events) ? row.events : [];
  const events: TrackerEventRow[] = rawEvents.map(sanitizeEventForClient);
  const hasRealEvents = events.length > 0;

  return {
    id: row.id,
    company: row.company_name,
    resumeUrl: row.destination_url,
    userEmail: maskEmailAddress(row.user_email),
    aiEmailNudge: row.ai_email_nudge ?? null,
    aiLinkedinNudge: row.ai_linkedin_nudge ?? null,
    aiGeneratedForEventCount:
      typeof row.ai_generated_for_event_count === 'number'
        ? row.ai_generated_for_event_count
        : 0,
    alertSent: row.alert_sent,
    createdAt: formatTimestampIST(row.created_at),
    createdAtIso: row.created_at,
    status: hasRealEvents ? 'opened' : 'waiting',
    events,
    hasRealEvents,
    telemetry: buildTelemetryFromEvents(row.company_name, row.id, events),
  };
}

function getTodayStartIsoIST(): string {
  const istDay = IST_DAY_KEY_FORMATTER.format(new Date());
  return new Date(`${istDay}T00:00:00+05:30`).toISOString();
}

/**
 * GET /api/trackers
 * Single batched O(1) query returning ONLY trackers belonging to the caller's x-owner-token.
 * Strips telegram_chat_id, owner_token, raw user_agent, and masks user_email.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const ownerToken = request.headers.get('x-owner-token')?.trim() || '';
    if (!isValidOwnerToken(ownerToken)) {
      return NextResponse.json({ error: 'Invalid workspace token.' }, { status: 401 });
    }

    const supabase = getServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ mode: 'local', trackers: [] }, { status: 200 });
    }

    const idsParam = request.nextUrl.searchParams.get('ids') || '';
    const requestedIds = idsParam
      .split(',')
      .map((s) => s.trim())
      .filter((s) => isValidTrackerSlug(s))
      .slice(0, 100);

    const fullSelect =
      'id, owner_token, company_name, destination_url, user_email, ai_email_nudge, ai_linkedin_nudge, ai_generated_for_event_count, alert_sent, created_at, events(id, tracker_id, event_type, city, device_os, opened_at)';
    const baseSelect =
      'id, owner_token, company_name, destination_url, user_email, alert_sent, created_at, events(id, tracker_id, event_type, city, device_os, opened_at)';

    let query = supabase
      .from('trackers')
      .select(supportsAiColumns ? fullSelect : baseSelect)
      .eq('owner_token', ownerToken)
      .order('created_at', { ascending: false })
      .order('opened_at', { referencedTable: 'events', ascending: false })
      .limit(100);

    if (requestedIds.length > 0) {
      query = query.in('id', requestedIds);
    }

    let { data, error } = await query;

    if (supportsAiColumns && error && error.message.toLowerCase().includes('ai_email_nudge')) {
      supportsAiColumns = false;
      let retryQuery = supabase
        .from('trackers')
        .select(baseSelect)
        .eq('owner_token', ownerToken)
        .order('created_at', { ascending: false })
        .order('opened_at', { referencedTable: 'events', ascending: false })
        .limit(100);
      if (requestedIds.length > 0) {
        retryQuery = retryQuery.in('id', requestedIds);
      }
      const retry = await retryQuery;
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      console.warn('Server GET /api/trackers error:', error.message);
      return NextResponse.json({ error: 'Unable to load trackers.' }, { status: 500 });
    }

    const rows = Array.isArray(data) ? (data as unknown as DbTrackerRow[]) : [];
    return NextResponse.json({
      mode: 'supabase',
      trackers: rows.map(mapDbRowToSafeTracker),
    });
  } catch (err) {
    console.warn('GET /api/trackers unexpected error:', err);
    return NextResponse.json({ error: 'Unable to load trackers.' }, { status: 500 });
  }
}

interface CreateTrackerBody {
  clientId?: string | null;
  companyName?: string;
  destinationUrl?: string;
  userEmail?: string;
  telegramChatId?: string | null;
  ntfyTopic?: string | null;
}

/**
 * POST /api/trackers
 * Validates URLs & field lengths, enforces IP sliding-window + daily IST limits,
 * generates cryptographic 20-char IDs, and stores rows via SUPABASE_SERVICE_ROLE_KEY.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const ownerToken = request.headers.get('x-owner-token')?.trim() || '';
    if (!isValidOwnerToken(ownerToken)) {
      return NextResponse.json({ error: 'Invalid workspace token.' }, { status: 401 });
    }

    const clientIp = extractClientIp(request);
    const ipLimit = checkTrackerCreationIpLimit(clientIp);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many trackers created from this network. Please wait ${ipLimit.retryAfterSec}s before creating another.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(ipLimit.retryAfterSec) },
        }
      );
    }

    const body = (await request.json().catch(() => null)) as CreateTrackerBody | null;
    const companyName = typeof body?.companyName === 'string' ? body.companyName.trim() : '';
    const destinationUrl =
      typeof body?.destinationUrl === 'string' ? body.destinationUrl.trim() : '';
    const userEmail = typeof body?.userEmail === 'string' ? body.userEmail.trim() : '';
    const telegramChatId =
      typeof body?.telegramChatId === 'string' && body.telegramChatId.trim()
        ? body.telegramChatId.trim()
        : null;
    const ntfyTopic =
      typeof body?.ntfyTopic === 'string' && body.ntfyTopic.trim()
        ? body.ntfyTopic.trim()
        : null;

    if (!companyName || companyName.length > MAX_COMPANY_NAME_LENGTH) {
      return NextResponse.json(
        { error: `Company name must be between 1 and ${MAX_COMPANY_NAME_LENGTH} characters.` },
        { status: 400 }
      );
    }

    if (!isSafeRedirectUrl(destinationUrl)) {
      return NextResponse.json(
        { error: 'Please provide a valid https:// or http:// URL (max 500 characters).' },
        { status: 400 }
      );
    }

    if (!isValidEmailAddress(userEmail)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address (max 120 characters).' },
        { status: 400 }
      );
    }

    if (telegramChatId && !/^-?\d{4,20}$/.test(telegramChatId)) {
      return NextResponse.json(
        { error: 'Telegram Chat ID must be a valid numeric ID.' },
        { status: 400 }
      );
    }

    if (ntfyTopic && !isValidNtfyTopicInput(ntfyTopic)) {
      return NextResponse.json(
        { error: 'ntfy channel must be 8–64 letters, numbers, dashes, or underscores.' },
        { status: 400 }
      );
    }

    const supabase = getServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ mode: 'local', tracker: null }, { status: 200 });
    }

    // Enforce strict 5/day IST quota per owner_token on the server
    const { count: todayCount, error: countError } = await supabase
      .from('trackers')
      .select('id', { count: 'exact', head: true })
      .eq('owner_token', ownerToken)
      .gte('created_at', getTodayStartIsoIST());

    if (!countError && typeof todayCount === 'number' && todayCount >= DAILY_LINK_LIMIT) {
      return NextResponse.json(
        {
          error: `Daily limit reached (${DAILY_LINK_LIMIT}/${DAILY_LINK_LIMIT} links today). You can create more links after midnight IST.`,
        },
        { status: 429 }
      );
    }

    const rawClientId = typeof body?.clientId === 'string' ? body.clientId.trim() : '';
    const id = /^trk_[a-zA-Z0-9]{16,32}$/.test(rawClientId)
      ? rawClientId
      : generateCryptographicTrackerId();
    const insertPayload: Record<string, unknown> = {
      id,
      owner_token: ownerToken,
      company_name: companyName,
      destination_url: destinationUrl,
      user_email: userEmail,
      alert_sent: false,
    };
    if (telegramChatId) {
      insertPayload.telegram_chat_id = telegramChatId;
    }
    if (ntfyTopic) {
      insertPayload.ntfy_topic = ntfyTopic;
    }

    let { data, error } = await supabase
      .from('trackers')
      .insert(insertPayload)
      .select('id, owner_token, company_name, destination_url, user_email, alert_sent, created_at')
      .single();

    if (
      error &&
      (error.message.toLowerCase().includes('telegram_chat_id') ||
        error.message.toLowerCase().includes('ntfy_topic'))
    ) {
      if (error.message.toLowerCase().includes('telegram_chat_id')) {
        delete insertPayload.telegram_chat_id;
      }
      if (error.message.toLowerCase().includes('ntfy_topic')) {
        delete insertPayload.ntfy_topic;
      }
      const retry = await supabase
        .from('trackers')
        .insert(insertPayload)
        .select('id, owner_token, company_name, destination_url, user_email, alert_sent, created_at')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      console.warn('POST /api/trackers Supabase insert error:', error?.message);
      return NextResponse.json(
        { error: 'Unable to save tracker right now.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        mode: 'supabase',
        tracker: mapDbRowToSafeTracker({
          ...(data as DbTrackerRow),
          events: [],
        }),
      },
      { status: 201 }
    );
  } catch (err) {
    console.warn('POST /api/trackers unexpected error:', err);
    return NextResponse.json({ error: 'Unable to create tracker.' }, { status: 500 });
  }
}
