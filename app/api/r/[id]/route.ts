import { after, NextRequest, NextResponse } from 'next/server';
import { triggerInstantOpenAlert } from '@/lib/alerts';
import { extractClientIp, isDuplicateWebhookHit } from '@/lib/rateLimit';
import { getServerSupabaseClient } from '@/lib/supabase-server';
import {
  extractLocation,
  extractRequestOrigin,
  isPreviewCrawler,
  isSafeRedirectUrl,
  isValidTrackerSlug,
  parseDeviceAndOS,
} from '@/lib/telemetry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_EVENTS_PER_TRACKER = 50;

let supportsNtfyTopicColumn = true;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const fallbackHomeUrl = new URL('/', request.url);

  try {
    const { id: rawId } = await context.params;
    const trackerId = decodeURIComponent(rawId || '').trim();

    if (!isValidTrackerSlug(trackerId)) {
      return NextResponse.redirect(fallbackHomeUrl, 302);
    }

    const supabase = getServerSupabaseClient();
    if (!supabase) {
      return NextResponse.redirect(fallbackHomeUrl, 302);
    }

    const selectCols = supportsNtfyTopicColumn
      ? 'id, company_name, destination_url, user_email, ntfy_topic, alert_sent'
      : 'id, company_name, destination_url, user_email, alert_sent';

    let { data: tracker, error: lookupError } = await supabase
      .from('trackers')
      .select(selectCols)
      .eq('id', trackerId)
      .maybeSingle();

    if (
      supportsNtfyTopicColumn &&
      lookupError &&
      lookupError.message.toLowerCase().includes('ntfy_topic')
    ) {
      supportsNtfyTopicColumn = false;
      const retry = await supabase
        .from('trackers')
        .select('id, company_name, destination_url, user_email, alert_sent')
        .eq('id', trackerId)
        .maybeSingle();
      tracker = retry.data as typeof tracker;
      lookupError = retry.error;
    }

    const safeTracker = tracker as unknown as {
      id: string;
      company_name: string;
      destination_url: string;
      user_email: string;
      ntfy_topic?: string | null;
      alert_sent: boolean;
    } | null;

    if (
      lookupError ||
      !safeTracker ||
      !safeTracker.destination_url ||
      !isSafeRedirectUrl(safeTracker.destination_url)
    ) {
      return NextResponse.redirect(fallbackHomeUrl, 302);
    }

    // Re-validate parsed URL protocol immediately before executing 302 redirect
    let safeRedirectTarget: URL;
    try {
      safeRedirectTarget = new URL(safeTracker.destination_url.trim());
      if (
        (safeRedirectTarget.protocol !== 'https:' && safeRedirectTarget.protocol !== 'http:') ||
        safeRedirectTarget.username ||
        safeRedirectTarget.password
      ) {
        return NextResponse.redirect(fallbackHomeUrl, 302);
      }
    } catch {
      return NextResponse.redirect(fallbackHomeUrl, 302);
    }

    const userAgent = request.headers.get('user-agent') || '';
    const clientIp = extractClientIp(request);

    if (
      !isPreviewCrawler(userAgent) &&
      !isDuplicateWebhookHit(safeTracker.id, 'link_click', clientIp, userAgent)
    ) {
      const city = extractLocation(request);
      const deviceOs = parseDeviceAndOS(userAgent);
      const originUrl = extractRequestOrigin(request);

      after(async () => {
        try {
          const logEventTask = async () => {
            const { count: eventCount } = await supabase
              .from('events')
              .select('id', { count: 'exact', head: true })
              .eq('tracker_id', safeTracker.id);

            if (typeof eventCount === 'number' && eventCount >= MAX_EVENTS_PER_TRACKER) {
              return;
            }

            await supabase.from('events').insert({
              tracker_id: safeTracker.id,
              event_type: 'link_click',
              city,
              device_os: deviceOs,
              user_agent: userAgent.slice(0, 300) || null,
            });
          };

          await Promise.all([
            logEventTask(),
            triggerInstantOpenAlert({
              tracker: safeTracker,
              eventType: 'link_click',
              city,
              deviceOs,
              originUrl,
            }),
          ]);
        } catch (bgErr) {
          console.warn('Redirect background alert task error:', bgErr);
        }
      });
    }

    return NextResponse.redirect(safeRedirectTarget.toString(), 302);
  } catch (err) {
    console.warn('Redirect webhook error (falling back to homepage):', err);
    return NextResponse.redirect(fallbackHomeUrl, 302);
  }
}
