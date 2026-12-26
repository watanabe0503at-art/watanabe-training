import { createClient } from "@supabase/supabase-js";

// For calls a visitor is waiting on: give up quickly instead of retrying when
// the database is paused or unreachable.
export const DB_TIMEOUT_MS = 4_000;

export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}
