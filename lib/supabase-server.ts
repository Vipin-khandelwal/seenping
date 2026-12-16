import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-only Supabase client for Next.js Route Handlers.
 * Strictly requires SUPABASE_SERVICE_ROLE_KEY (never exposed to browser or NEXT_PUBLIC_).
 * Because trackers and events tables are locked down against public anon access via RLS,
 * server routes return clean local/preview fallbacks if SUPABASE_SERVICE_ROLE_KEY is unset.
 */
export function isServerSupabaseConfigured(): boolean {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  return Boolean(
    supabaseUrl &&
      serviceRoleKey &&
      (supabaseUrl.startsWith('https://') || supabaseUrl.startsWith('http://'))
  );
}

let cachedServerClient: SupabaseClient | null = null;
let cachedEnvSignature = '';

export function getServerSupabaseClient(): SupabaseClient | null {
  if (!isServerSupabaseConfigured()) {
    return null;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  const signature = `${supabaseUrl}:${serviceRoleKey.length}`;

  if (cachedServerClient && cachedEnvSignature === signature) {
    return cachedServerClient;
  }

  cachedEnvSignature = signature;
  cachedServerClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedServerClient;
}
