import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseClient } from '@/lib/supabase-server';
import {
  isValidOwnerToken,
  isValidTrackerSlug,
  maskEmailAddress,
} from '@/lib/telemetry';
import {
  buildTelemetryFromEvents,
  formatTimestampIST,
  TrackerEventRow,
  TrackerRecord,
} from '@/types/tracker';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

let supportsAiColumns = true;

interface DbSingleTrackerRow {
  id: string;
  company_name: string;
  destination_url: string;
  user_email: string;
  ai_email_nudge?: string | null;
  ai_linkedin_nudge?: string | null;
  ai_generated_for_event_count?: number | null;
  alert_sent: boolean;
  created_at: string;
  events?: Array<{
    id: string;
    tracker_id: string;
    event_type: 'email_open' | 'link_click';
    city: string | null;
    device_os: string | null;
    opened_at: string;
  }> | null;
}

const FULL_SELECT =
  'id, company_name, destination_url, user_email, ai_email_nudge, ai_linkedin_nudge, ai_generated_for_event_count, alert_sent, created_at, events(id, tracker_id, event_type, city, device_os, opened_at)';
const BASE_SELECT =
  'id, company_name, destination_url, user_email, alert_sent, created_at, events(id, tracker_id, event_type, city, device_os, opened_at)';

/**
 * Single-tracker deep-link lookup for `?tracker=trk_...` links from alert emails.
 * Always masks user_email, omits owner_token & telegram_chat_id, and strips raw user_agent.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const { id: rawId } = await context.params;
    const trackerId = decodeURIComponent(rawId || '').trim();

    if (!isValidTrackerSlug(trackerId)) {
      return NextResponse.json({ error: 'Invalid tracker ID.' }, { status: 400 });
    }

    const supabase = getServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ tracker: null }, { status: 200 });
    }

    let { data, error } = await supabase
      .from('trackers')
      .select(supportsAiColumns ? FULL_SELECT : BASE_SELECT)
      .eq('id', trackerId)
      .order('opened_at', { referencedTable: 'events', ascending: false })
      .maybeSingle();

    if (supportsAiColumns && error && error.message.toLowerCase().includes('ai_email_nudge')) {
      supportsAiColumns = false;
      const retry = await supabase
        .from('trackers')
        .select(BASE_SELECT)
        .eq('id', trackerId)
        .order('opened_at', { referencedTable: 'events', ascending: false })
        .maybeSingle();
      data = retry.data as typeof data;
      error = retry.error;
    }

    const row = data as unknown as DbSingleTrackerRow | null;
    if (error || !row) {
      return NextResponse.json({ tracker: null }, { status: 404 });
    }

    const events = Array.isArray(row.events)
      ? (row.events.map((evt) => ({
          ...evt,
          user_agent: null,
        })) as TrackerEventRow[])
      : [];
    const hasRealEvents = events.length > 0;

    const record: TrackerRecord = {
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

    return NextResponse.json({ tracker: record });
  } catch (err) {
    console.warn('Single tracker lookup error:', err);
    return NextResponse.json({ error: 'Unable to load tracker.' }, { status: 500 });
  }
}

interface PatchNudgesBody {
  emailNudge?: string;
  linkedinNudge?: string;
  eventCount?: number;
}

/**
 * PATCH /api/trackers/[id]
 * Saves client-generated Browser AI follow-up nudges for the verified owner_token.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const ownerToken = request.headers.get('x-owner-token')?.trim() || '';
    if (!isValidOwnerToken(ownerToken)) {
      return NextResponse.json({ error: 'Invalid workspace token.' }, { status: 401 });
    }

    const { id: rawId } = await context.params;
    const trackerId = decodeURIComponent(rawId || '').trim();
    if (!isValidTrackerSlug(trackerId)) {
      return NextResponse.json({ error: 'Invalid tracker ID.' }, { status: 400 });
    }

    const body = (await request.json().catch(() => null)) as PatchNudgesBody | null;
    const emailNudge = typeof body?.emailNudge === 'string' ? body.emailNudge.trim() : '';
    const linkedinNudge =
      typeof body?.linkedinNudge === 'string' ? body.linkedinNudge.trim() : '';
    const eventCount =
      typeof body?.eventCount === 'number' && Number.isFinite(body.eventCount)
        ? Math.max(0, Math.min(500, Math.floor(body.eventCount)))
        : 0;

    if (!emailNudge || !linkedinNudge || emailNudge.length > 500 || linkedinNudge.length > 500) {
      return NextResponse.json({ error: 'Invalid nudge payload.' }, { status: 400 });
    }

    const supabase = getServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ ok: true, mode: 'local' }, { status: 200 });
    }

    const { error } = await supabase
      .from('trackers')
      .update({
        ai_email_nudge: emailNudge,
        ai_linkedin_nudge: linkedinNudge,
        ai_generated_for_event_count: eventCount,
      })
      .eq('id', trackerId)
      .eq('owner_token', ownerToken);

    if (error) {
      return NextResponse.json({ ok: false }, { status: 200 });
    }

    return NextResponse.json({ ok: true, mode: 'supabase' }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'Unable to update tracker.' }, { status: 500 });
  }
}

/**
 * DELETE /api/trackers/[id]
 * Deletes a tracker strictly matching both id and caller's owner_token.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const ownerToken = request.headers.get('x-owner-token')?.trim() || '';
    if (!isValidOwnerToken(ownerToken)) {
      return NextResponse.json({ error: 'Invalid workspace token.' }, { status: 401 });
    }

    const { id: rawId } = await context.params;
    const trackerId = decodeURIComponent(rawId || '').trim();
    if (!isValidTrackerSlug(trackerId)) {
      return NextResponse.json({ error: 'Invalid tracker ID.' }, { status: 400 });
    }

    const supabase = getServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ ok: true, mode: 'local' }, { status: 200 });
    }

    await supabase
      .from('trackers')
      .delete()
      .eq('id', trackerId)
      .eq('owner_token', ownerToken);

    return NextResponse.json({ ok: true, mode: 'supabase' }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'Unable to delete tracker.' }, { status: 500 });
  }
}
