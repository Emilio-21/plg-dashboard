import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

/** Browser-safe client. Uses anon key + RLS. */
let _anon: SupabaseClient | null = null;
export function supabaseAnon(): SupabaseClient {
  if (!_anon) {
    _anon = createClient(url, anonKey, {
      auth: { persistSession: false },
    });
  }
  return _anon;
}

/** Server-only client with service-role privileges. Bypasses RLS. */
let _admin: SupabaseClient | null = null;
export function supabaseAdmin(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('supabaseAdmin() called from the browser — service role key would leak.');
  }
  if (!_admin) {
    _admin = createClient(url, serviceKey, {
      auth: { persistSession: false },
    });
  }
  return _admin;
}
