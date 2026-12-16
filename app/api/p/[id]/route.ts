import { after, NextRequest, NextResponse } from 'next/server';
import { triggerInstantOpenAlert } from '@/lib/alerts';
import { extractClientIp, isDuplicateWebhookHit } from '@/lib/rateLimit';
import { getServerSupabaseClient } from '@/lib/supabase-server';
import {
  extractLocation,
  extractRequestOrigin,
  isLikelyFalseOpen,
  isValidTrackerSlug,
  parseDeviceAndOS,
} from '@/lib/telemetry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_EVENTS_PER_TRACKER = 50;

// Valid 43-byte transparent 1x1 PNG buffer
const TRANSPARENT_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

const PIXEL_RESPONSE_HEADERS: Record<string, string> = {
  'Content-Type': 'image/png',
  'Content-Length': String(TRANSPARENT_1X1_PNG.length),
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
};

let supportsNtfyTopicColumn = true;

function createPixelResponse(): NextResponse {
  return new NextResponse(new Uint8Array(TRANSPARENT_1X1_PNG), {
    status: 200,
    headers: PIXEL_RESPONSE_HEADERS,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const { id: rawId } = await context.params;
    const trackerId = decodeURIComponent(rawId || '')
      .replace(/\.png$/i, '')
      .trim();

    if (!isValidTrackerSlug(trackerId)) {
      return createPixelResponse();
    }

    const userAgent = request.headers.get('user-agent') || '';
    const referer = request.headers.get('referer') || '';
    const clientIp = extractClientIp(request);

    // 60-second IP + User-Agent deduplication window to prevent event flooding
    if (isDuplicateWebhookHit(trackerId, 'email_open', clientIp, userAgent)) {
      return createPixelResponse();
    }

    const city = extractLocation(request);
    const deviceOs = parseDeviceAndOS(userAgent);
    const originUrl = extractRequestOrigin(request);

    after(async () => {
      try {
        const supabase = getServerSupabaseClient();
        if (!supabase) return;

        const selectCols = supportsNtfyTopicColumn
          ? 'id, company_name, user_email, ntfy_topic, created_at, alert_sent'
          : 'id, company_name, user_email, created_at, alert_sent';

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
            .select('id, company_name, user_email, created_at, alert_sent')
            .eq('id', trackerId)
            .maybeSingle();
          tracker = retry.data as typeof tracker;
          lookupError = retry.error;
        }

        if (lookupError || !tracker) return;
        const safeTracker = tracker as unknown as {
          id: string;
          company_name: string;
          user_email: string;
          ntfy_topic?: string | null;
          created_at: string;
          alert_sent: boolean;
        };

        if (isLikelyFalseOpen(safeTracker.created_at, userAgent, referer)) return;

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
            event_type: 'email_open',
            city,
            device_os: deviceOs,
            user_agent: userAgent.slice(0, 300) || null,
          });
        };

        await Promise.all([
          logEventTask(),
          triggerInstantOpenAlert({
            tracker: safeTracker,
            eventType: 'email_open',
            city,
            deviceOs,
            originUrl,
          }),
        ]);
      } catch (bgErr) {
        console.warn('Pixel background alert task error:', bgErr);
      }
    });
  } catch (err) {
    console.warn('Pixel webhook error (returning 1x1 PNG safely):', err);
  }

  return createPixelResponse();
}
