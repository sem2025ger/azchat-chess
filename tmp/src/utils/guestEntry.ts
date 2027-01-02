import type { SupabaseClient } from '@supabase/supabase-js';

// Temporary guest entry for the isolated QA copy only. Off unless a build sets
// VITE_GUEST_ENTRY_UNTIL, and never active against any other database.
const QA_SUPABASE_URL = 'https://iukmpcytsuofqhxsumbu.supabase.co';

export function guestEntryOpen(until: string | undefined, supabaseUrl: string | undefined, now = Date.now()): boolean {
  if (!until || supabaseUrl !== QA_SUPABASE_URL) return false;
  const end = Date.parse(until);
  return Number.isFinite(end) && now < end;
}

/** Start of the visible chat history on the QA guest copy; null keeps the whole history. */
export function visibleSince(since: string | undefined, supabaseUrl: string | undefined): string | null {
  if (!since || supabaseUrl !== QA_SUPABASE_URL) return null;
  const start = Date.parse(since);
  return Number.isFinite(start) ? new Date(start).toISOString() : null;
}

let pending: Promise<boolean> | null = null;

/** Signs the visitor in without email or password. Resolves false when that is not possible. */
export function enterAsGuest(client: SupabaseClient): Promise<boolean> {
  // One attempt at a time: a repeated effect must not create a second guest.
  pending ??= signInGuest(client).finally(() => { pending = null; });
  return pending;
}

async function signInGuest(client: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await client.auth.signInAnonymously({ options: { data: { username: 'Guest' } } });
    if (error || !data.user) {
      console.error('Guest entry failed:', error?.message ?? 'no user returned');
      return false;
    }
    // Schach-Treff otherwise asks a new player to press "Join" first.
    const club = await client.from('chess_clubs').select('id').eq('slug', 'chessaz-deutsch').maybeSingle<{ id: string }>();
    if (club.data) {
      const joined = await client.from('chess_club_members').insert({ club_id: club.data.id, user_id: data.user.id, role: 'member' });
      if (joined.error) console.warn('Guest could not join Schach-Treff:', joined.error.code);
    }
    return true;
  } catch (error) {
    console.error('Guest entry failed:', error);
    return false;
  }
}
