import { NextRequest, NextResponse } from 'next/server';
import { triggerInstantOpenAlert } from '@/lib/alerts';
import {
  checkTestAlertRateLimit,
  extractClientIp,
  recordSuccessfulTestAlert,
} from '@/lib/rateLimit';
import { getServerSupabaseClient } from '@/lib/supabase-server';
import {
  extractLocation,
  extractRequestOrigin,
  isValidEmailAddress,
  isValidNtfyTopicInput,
  isValidOwnerToken,
  isValidTrackerSlug,
  maskEmailAddress,
  MAX_COMPANY_NAME_LENGTH,
  parseDeviceAndOS,
} from '@/lib/telemetry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface TestAlertBody {
  trackerId?: string;
  companyName?: string;
  userEmail?: string;
  ntfyTopic?: string | null;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const ownerToken = request.headers.get('x-owner-token')?.trim() || '';
    if (!isValidOwnerToken(ownerToken)) {
      return NextResponse.json(
        { error: 'Missing or invalid private workspace token.' },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => null)) as TestAlertBody | null;
    const trackerId = (body?.trackerId || '').trim();

    if (!isValidTrackerSlug(trackerId)) {
      return NextResponse.json({ error: 'Invalid tracker ID.' }, { status: 400 });
    }

    const clientIp = extractClientIp(request);
    const rateCheck = checkTestAlertRateLimit(trackerId, clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: rateCheck.reason || 'Test alert rate limit reached.',
          retryAfterSec: rateCheck.retryAfterSec,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfterSec) },
        }
      );
    }

    const supabase = getServerSupabaseClient();
    let targetTracker: {
      id: string;
      company_name: string;
      user_email: string;
      ntfy_topic?: string | null;
    } | null = null;

    if (supabase) {
      let { data: row, error: lookupError } = await supabase
        .from('trackers')
        .select('id, owner_token, company_name, user_email, ntfy_topic')
        .eq('id', trackerId)
        .maybeSingle();

      if (lookupError && lookupError.message.toLowerCase().includes('ntfy_topic')) {
        const retry = await supabase
          .from('trackers')
          .select('id, owner_token, company_name, user_email')
          .eq('id', trackerId)
          .maybeSingle();
        row = retry.data as typeof row;
        lookupError = retry.error;
      }

      if (lookupError || !row) {
        return NextResponse.json(
          { error: 'Tracker not found for this workspace.' },
          { status: 404 }
        );
      }

      if (row.owner_token !== ownerToken) {
        return NextResponse.json(
          { error: 'You can only send test alerts for your own trackers.' },
          { status: 403 }
        );
      }

      targetTracker = {
        id: row.id,
        company_name: row.company_name,
        user_email: row.user_email,
        ntfy_topic: (row as { ntfy_topic?: string | null }).ntfy_topic ?? null,
      };
    } else {
      // Local/demo preview mode (only when SUPABASE_SERVICE_ROLE_KEY is not configured)
      const companyName = (body?.companyName || '').trim();
      const userEmail = (body?.userEmail || '').trim();
      const ntfyTopic = body?.ntfyTopic?.trim() || null;

      if (!companyName || companyName.length > MAX_COMPANY_NAME_LENGTH) {
        return NextResponse.json(
          { error: 'Provide a valid company name for the test alert.' },
          { status: 400 }
        );
      }

      if (!isValidEmailAddress(userEmail)) {
        return NextResponse.json(
          {
            error:
              'No unmasked recipient email found for this local tracker. Create a tracker with your personal email to test live inbox alerts.',
          },
          { status: 400 }
        );
      }

      if (ntfyTopic && !isValidNtfyTopicInput(ntfyTopic)) {
        return NextResponse.json({ error: 'Invalid ntfy.sh channel name.' }, { status: 400 });
      }

      targetTracker = {
        id: trackerId,
        company_name: companyName,
        user_email: userEmail,
        ntfy_topic: ntfyTopic,
      };
    }

    const userAgent = request.headers.get('user-agent') || '';
    const city = extractLocation(request);
    const deviceOs = parseDeviceAndOS(userAgent);
    const originUrl = extractRequestOrigin(request);

    const result = await triggerInstantOpenAlert({
      tracker: targetTracker,
      eventType: 'email_open',
      city: city === 'Unknown City' ? 'Bengaluru, KA (Test)' : city,
      deviceOs,
      originUrl,
      skipDeduplication: true,
    });

    if (result.simulated) {
      return NextResponse.json({
        ok: true,
        emailSent: false,
        ntfySent: false,
        simulated: true,
        toEmail: maskEmailAddress(targetTracker.user_email),
      });
    }

    if (!result.emailSent && !result.ntfySent) {
      return NextResponse.json(
        {
          ok: false,
          emailSent: false,
          ntfySent: false,
          simulated: false,
          toEmail: maskEmailAddress(targetTracker.user_email),
          error:
            result.emailError ||
            result.ntfyError ||
            'Email delivery failed. Add BREVO_API_KEY + BREVO_SENDER_EMAIL (300 free emails/day, no domain needed) or enable zero-key ntfy.sh push.',
        },
        { status: 502 }
      );
    }

    recordSuccessfulTestAlert(trackerId);

    return NextResponse.json({
      ok: true,
      emailSent: result.emailSent,
      emailProvider: result.emailProvider,
      emailError: result.emailError,
      ntfySent: result.ntfySent,
      simulated: false,
      toEmail: maskEmailAddress(targetTracker.user_email),
    });
  } catch (err) {
    console.warn('Test alert endpoint error:', err);
    return NextResponse.json(
      { error: 'Could not dispatch test alert right now.' },
      { status: 500 }
    );
  }
}
