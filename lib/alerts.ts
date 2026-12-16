import { getServerSupabaseClient } from '@/lib/supabase-server';
import {
  isSafeRedirectUrl,
  isValidEmailAddress,
  isValidNtfyTopicInput,
} from '@/lib/telemetry';

export type AlertEventType = 'email_open' | 'link_click';
export type AlertEmailProvider = 'brevo';

export interface AlertTrackerPayload {
  id: string;
  company_name: string;
  user_email: string;
  alert_sent?: boolean;
  ntfy_topic?: string | null;
}

export interface TriggerAlertInput {
  tracker: AlertTrackerPayload;
  eventType: AlertEventType;
  city: string;
  deviceOs: string;
  originUrl?: string;
  /** Only true for manual rate-limited "Test Alert Email" triggers */
  skipDeduplication?: boolean;
}

export interface TriggerAlertResult {
  skipped: boolean;
  reason?: string;
  emailSent: boolean;
  emailProvider?: AlertEmailProvider;
  emailError?: string;
  ntfySent: boolean;
  ntfyError?: string;
  simulated: boolean;
}

interface EmailSendAttemptResult {
  configured: boolean;
  ok: boolean;
  error?: string;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeEmailSubject(value: string): string {
  return String(value ?? '').replace(/[\r\n\0]+/g, ' ').trim().slice(0, 180);
}

const ALERT_IST_DAY_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

const ALERT_IST_TIME_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

function formatISTDateTime(date = new Date()): string {
  try {
    const dayStr = ALERT_IST_DAY_FORMATTER.format(date);
    const timeStr = ALERT_IST_TIME_FORMATTER.format(date);
    return `${dayStr} · ${timeStr.toUpperCase()} IST`;
  } catch {
    return date.toISOString();
  }
}

function resolveSafeOrigin(originUrl?: string): string {
  if (originUrl && isSafeRedirectUrl(originUrl)) {
    return new URL(originUrl).origin;
  }
  return 'https://seenping.in';
}

function isConfiguredSecret(val?: string): val is string {
  const trimmed = (val || '').trim();
  if (!trimmed) return false;
  if (/^MY_[A-Z0-9_]+$/.test(trimmed)) return false;
  return true;
}

function buildAlertEmailHtml(params: {
  companyName: string;
  trackerId: string;
  actionLabel: string;
  badgeLabel: string;
  timestampIst: string;
  city: string;
  deviceOs: string;
  dashboardLink: string;
}): string {
  const company = escapeHtml(params.companyName);
  const trackerId = escapeHtml(params.trackerId);
  const actionLabel = escapeHtml(params.actionLabel);
  const badgeLabel = escapeHtml(params.badgeLabel);
  const timestampIst = escapeHtml(params.timestampIst);
  const city = escapeHtml(params.city);
  const deviceOs = escapeHtml(params.deviceOs);
  const dashboardLink = escapeHtml(params.dashboardLink);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SeenPing Alert — ${company}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F9F9FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111111;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F9F9FB;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:24px;overflow:hidden;">
            <tr>
              <td style="padding:32px 32px 24px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td style="font-size:16px;font-weight:700;letter-spacing:-0.02em;color:#111111;">
                      SeenPing
                    </td>
                    <td align="right">
                      <span style="display:inline-block;background-color:#C6F45E;color:#111111;font-size:11px;font-weight:700;padding:5px 12px;border-radius:9999px;">
                        ${badgeLabel}
                      </span>
                    </td>
                  </tr>
                </table>

                <h1 style="margin:22px 0 8px 0;font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-0.02em;color:#111111;">
                  Someone at ${company} just viewed your application
                </h1>
                <p style="margin:0;font-size:14px;line-height:1.6;color:#4A4D57;">
                  Your free read-receipt triggered in real time. Follow up while your profile is still top-of-mind.
                </p>
              </td>
            </tr>

            <tr>
              <td style="padding:0 32px 24px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F9F9FB;border:1px solid #EAECEF;border-radius:16px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size:13px;line-height:1.6;">
                        <tr>
                          <td style="padding:4px 0;color:#717582;width:135px;">Company</td>
                          <td style="padding:4px 0;font-weight:600;color:#111111;">${company}</td>
                        </tr>
                        <tr>
                          <td style="padding:4px 0;color:#717582;">Action</td>
                          <td style="padding:4px 0;font-weight:600;color:#111111;">${actionLabel}</td>
                        </tr>
                        <tr>
                          <td style="padding:4px 0;color:#717582;">Exact Time (IST)</td>
                          <td style="padding:4px 0;font-weight:600;color:#111111;">${timestampIst}</td>
                        </tr>
                        <tr>
                          <td style="padding:4px 0;color:#717582;">Location &amp; Device</td>
                          <td style="padding:4px 0;font-weight:600;color:#111111;">${city} &bull; ${deviceOs}</td>
                        </tr>
                        <tr>
                          <td style="padding:4px 0;color:#717582;">Tracker ID</td>
                          <td style="padding:4px 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#4A4D57;">#${trackerId}</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:4px 32px 32px 32px;">
                <a href="${dashboardLink}" style="display:inline-block;background-color:#111111;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:600;padding:14px 26px;border-radius:9999px;">
                  View Live Dashboard &amp; Copy Follow-Up &rarr;
                </a>
              </td>
            </tr>

            <tr>
              <td style="padding:16px 32px;background-color:#FAFAFC;border-top:1px solid #EAECEF;font-size:11px;line-height:1.5;color:#717582;text-align:center;">
                Sent free by SeenPing &middot; Open-Source Recruiter Read-Receipts (max 1 alert per tracker to prevent spam).
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * Brevo Transactional API v3: 300 free emails/day to ANY recipient email
 * using just a 1-click verified Gmail/personal sender address (no domain/DNS required).
 */
async function sendBrevoAlertEmail(params: {
  toEmail: string;
  subject: string;
  html: string;
}): Promise<EmailSendAttemptResult> {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!isConfiguredSecret(apiKey)) {
    return { configured: false, ok: false };
  }

  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim() || '';
  if (!isValidEmailAddress(senderEmail)) {
    return {
      configured: true,
      ok: false,
      error:
        'BREVO_API_KEY is set, but BREVO_SENDER_EMAIL is missing. Add the Gmail address you verified in Brevo -> Senders & IP.',
    };
  }

  if (!isValidEmailAddress(params.toEmail)) {
    return {
      configured: true,
      ok: false,
      error: 'Invalid or masked recipient email address.',
    };
  }

  const senderName =
    (process.env.BREVO_SENDER_NAME || '').replace(/[\r\n\0]+/g, ' ').trim().slice(0, 80) ||
    'SeenPing';

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: params.toEmail.trim() }],
        subject: sanitizeEmailSubject(params.subject),
        htmlContent: params.html,
      }),
    });

    if (response.ok) {
      return { configured: true, ok: true };
    }

    let message = `Brevo HTTP ${response.status}`;
    try {
      const bodyText = await response.text();
      const parsed = JSON.parse(bodyText) as { message?: string; code?: string };
      if (parsed?.message) {
        message = parsed.message;
      } else if (bodyText) {
        message = bodyText.slice(0, 220);
      }
    } catch {
      // Keep default status message
    }

    console.warn('Brevo delivery rejected:', response.status, message);

    if (response.status === 401) {
      return {
        configured: true,
        ok: false,
        error: 'Invalid BREVO_API_KEY. Check your Brevo v3 API key in Secrets.',
      };
    }

    if (/sender|not valid|verify/i.test(message)) {
      return {
        configured: true,
        ok: false,
        error: `Confirm the 1-click verification email for ${senderEmail} inside Brevo -> Senders & IP.`,
      };
    }

    return {
      configured: true,
      ok: false,
      error: `Brevo rejected email: ${message}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Brevo request failed';
    return {
      configured: true,
      ok: false,
      error: `Brevo delivery failed: ${msg.slice(0, 180)}`,
    };
  }
}

/**
 * Zero-account, zero-API-key instant mobile & desktop push via ntfy.sh.
 * Strictly validates topic format (/^[a-zA-Z0-9_-]{8,64}$/) before making an outbound POST.
 */
async function sendNtfyPushAlert(params: {
  topic: string;
  companyName: string;
  actionLabel: string;
  isClick: boolean;
  timestampIst: string;
  city: string;
  deviceOs: string;
  dashboardLink: string;
}): Promise<{ configured: boolean; ok: boolean; error?: string }> {
  const cleanTopic = (params.topic || '').trim();
  if (!isValidNtfyTopicInput(cleanTopic)) {
    return { configured: false, ok: false };
  }

  const title = sanitizeEmailSubject(
    `SeenPing: ${params.companyName} (${params.actionLabel})`
  );
  const body = [
    `Someone at ${params.companyName} just triggered "${params.actionLabel}".`,
    `Time: ${params.timestampIst}`,
    `Signal: ${params.city} • ${params.deviceOs}`,
    `Open dashboard to copy your follow-up nudge.`,
  ].join('\n');

  try {
    const response = await fetch(`https://ntfy.sh/${encodeURIComponent(cleanTopic)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(4000),
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        Title: title,
        Priority: 'high',
        Tags: params.isClick ? 'fire,briefcase' : 'eyes,briefcase',
        Click: params.dashboardLink,
      },
      body,
    });

    if (!response.ok) {
      return {
        configured: true,
        ok: false,
        error: `ntfy.sh push failed (${response.status})`,
      };
    }

    return { configured: true, ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ntfy.sh push failed';
    return {
      configured: true,
      ok: false,
      error: `ntfy.sh push failed: ${msg.slice(0, 150)}`,
    };
  }
}

/**
 * Fault-tolerant instant open/click alert dispatcher (Brevo email + zero-key ntfy.sh push).
 * Uses an atomic Supabase conditional update (`alert_sent = false -> true`) so rapid
 * concurrent hits never spam the job seeker with duplicate alerts.
 */
export async function triggerInstantOpenAlert(
  input: TriggerAlertInput
): Promise<TriggerAlertResult> {
  try {
    const { tracker, eventType, city, deviceOs, originUrl, skipDeduplication } = input;

    if (!skipDeduplication) {
      if (tracker.alert_sent) {
        return {
          skipped: true,
          reason: 'already_alerted',
          emailSent: false,
          ntfySent: false,
          simulated: false,
        };
      }

      const supabase = getServerSupabaseClient();
      if (!supabase) {
        return {
          skipped: true,
          reason: 'server_db_unconfigured',
          emailSent: false,
          ntfySent: false,
          simulated: false,
        };
      }

      const { data: claimed, error: claimError } = await supabase
        .from('trackers')
        .update({ alert_sent: true })
        .eq('id', tracker.id)
        .eq('alert_sent', false)
        .select('id')
        .maybeSingle();

      if (claimError || !claimed) {
        return {
          skipped: true,
          reason: 'already_alerted',
          emailSent: false,
          ntfySent: false,
          simulated: false,
        };
      }
    }

    const safeOrigin = resolveSafeOrigin(originUrl);
    const dashboardLink = `${safeOrigin}/dashboard?tracker=${encodeURIComponent(tracker.id)}`;
    const timestampIst = formatISTDateTime();

    const isClick = eventType === 'link_click';
    const actionLabel = isClick ? 'Resume Link Clicked' : 'Email Opened';
    const badgeLabel = isClick ? 'Resume Clicked' : 'Email Opened';
    const safeCompanyHeader = sanitizeEmailSubject(tracker.company_name);
    const subject = isClick
      ? `🔥 Someone at ${safeCompanyHeader} just clicked your resume!`
      : `👀 Someone at ${safeCompanyHeader} just opened your application!`;

    const html = buildAlertEmailHtml({
      companyName: tracker.company_name,
      trackerId: tracker.id,
      actionLabel,
      badgeLabel,
      timestampIst,
      city,
      deviceOs,
      dashboardLink,
    });

    const hasBrevo = isConfiguredSecret(process.env.BREVO_API_KEY);
    const hasNtfy = Boolean(tracker.ntfy_topic && isValidNtfyTopicInput(tracker.ntfy_topic));

    const emailTask = async (): Promise<{
      ok: boolean;
      provider?: AlertEmailProvider;
      error?: string;
    }> => {
      if (!hasBrevo) {
        return { ok: false };
      }
      if (!tracker.user_email) {
        return { ok: false, error: 'Missing recipient email address.' };
      }

      const brevoRes = await sendBrevoAlertEmail({
        toEmail: tracker.user_email,
        subject,
        html,
      });
      return brevoRes.ok
        ? { ok: true, provider: 'brevo' }
        : { ok: false, error: brevoRes.error };
    };

    const ntfyTask = async () => {
      if (!tracker.ntfy_topic || !isValidNtfyTopicInput(tracker.ntfy_topic)) {
        return { configured: false, ok: false };
      }
      return sendNtfyPushAlert({
        topic: tracker.ntfy_topic,
        companyName: tracker.company_name,
        actionLabel,
        isClick,
        timestampIst,
        city,
        deviceOs,
        dashboardLink,
      });
    };

    const [emailOutcome, ntfyOutcome] = await Promise.all([emailTask(), ntfyTask()]);

    return {
      skipped: false,
      emailSent: emailOutcome.ok,
      emailProvider: emailOutcome.provider,
      emailError: emailOutcome.error,
      ntfySent: ntfyOutcome.ok,
      ntfyError: ntfyOutcome.error,
      simulated: !hasBrevo && !hasNtfy,
    };
  } catch (err) {
    console.warn('triggerInstantOpenAlert error (isolated safely):', err);
    return {
      skipped: false,
      reason: 'dispatch_error',
      emailSent: false,
      emailError: 'Unexpected error dispatching alert.',
      ntfySent: false,
      simulated: false,
    };
  }
}
