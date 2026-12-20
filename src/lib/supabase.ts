import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Public Supabase client configuration.
 * Only VITE_ prefixed public keys are ever read on the client.
 * Never store SUPABASE_SERVICE_ROLE_KEY or payment secret keys in the frontend.
 */
const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const supabaseUrl = (env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('YOUR_PROJECT') &&
    !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY') &&
    /^https:\/\//i.test(supabaseUrl),
);

export const SUPABASE_ENV_MISSING_MESSAGE =
  'Supabase connect nahi hai. Please VITE_SUPABASE_URL aur VITE_SUPABASE_ANON_KEY environment variables set karein (local .env ya Cloudflare Pages settings me), phir app reload karein.';

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    try {
      clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    } catch {
      return null;
    }
  }
  return clientInstance;
}
