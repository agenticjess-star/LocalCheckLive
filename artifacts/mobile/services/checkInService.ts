import { supabase } from "@/lib/supabase";

/**
 * Wiring against the live `check_ins` table.
 * Columns: id, user_id, court_id, note, checked_in_at, checked_out_at,
 * created_at, visibility. See docs/PROJECT_STATE.md (§4).
 *
 * RLS: authenticated + ownership (auth.uid() = user_id) for writes.
 * All functions return null/[] on failure instead of throwing, so the UI
 * can show a real error state rather than crash.
 */

export interface CheckInResult {
  id: string;
  courtId: string;
  checkedInAt: string;
}

/**
 * Checks the user into a court. Closes any previously open check-in first
 * (a user can only be checked into one court at a time).
 */
export async function checkInToCourt(
  userId: string,
  courtId: string
): Promise<CheckInResult | null> {
  try {
    await supabase
      .from("check_ins")
      .update({ checked_out_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("checked_out_at", null);

    const { data, error } = await supabase
      .from("check_ins")
      .insert({ user_id: userId, court_id: courtId })
      .select("id, court_id, checked_in_at")
      .single();

    if (error || !data) {
      if (__DEV__) console.warn("[checkInService] checkIn failed:", error?.message);
      return null;
    }
    return { id: data.id, courtId: data.court_id, checkedInAt: data.checked_in_at };
  } catch (err) {
    if (__DEV__) console.warn("[checkInService] Unexpected checkIn error:", err);
    return null;
  }
}

/** Closes the user's currently open check-in(s), if any. */
export async function checkOutOfCourt(userId: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("check_ins")
      .update({ checked_out_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("checked_out_at", null);
    if (error) {
      if (__DEV__) console.warn("[checkInService] checkOut failed:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    if (__DEV__) console.warn("[checkInService] Unexpected checkOut error:", err);
    return false;
  }
}

/** Returns the court_id of the user's currently open check-in, or null. */
export async function fetchActiveCheckInForUser(userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from("check_ins")
      .select("court_id")
      .eq("user_id", userId)
      .is("checked_out_at", null)
      .order("checked_in_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return data.court_id;
  } catch {
    return null;
  }
}

/**
 * Returns a map of courtId -> number of currently checked-in (active) users,
 * for the given list of court ids. Used to power "live" activity counts.
 */
export async function fetchOpenCheckInCountsForCourts(
  courtIds: string[]
): Promise<Record<string, number>> {
  if (courtIds.length === 0) return {};
  try {
    const { data, error } = await supabase
      .from("check_ins")
      .select("court_id")
      .in("court_id", courtIds)
      .is("checked_out_at", null);
    if (error || !data) return {};
    const counts: Record<string, number> = {};
    for (const row of data) {
      counts[row.court_id] = (counts[row.court_id] ?? 0) + 1;
    }
    return counts;
  } catch {
    return {};
  }
}

export interface RosterEntry {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  eloRating: number;
  checkedInAt: string;
}

/**
 * Returns the list of players currently checked into a court (open check-ins
 * joined with their profile). `check_ins.user_id` references `auth.users`,
 * not `profiles` directly, so PostgREST can't auto-embed — done as two
 * queries instead.
 */
export async function fetchRosterForCourt(courtId: string): Promise<RosterEntry[]> {
  try {
    const { data: checkIns, error } = await supabase
      .from("check_ins")
      .select("user_id, checked_in_at")
      .eq("court_id", courtId)
      .is("checked_out_at", null)
      .order("checked_in_at", { ascending: false });

    if (error || !checkIns || checkIns.length === 0) return [];

    const userIds = checkIns.map((c) => c.user_id);
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, display_name, username, avatar_url, elo_rating")
      .in("id", userIds);

    if (profileError || !profiles) return [];

    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    return checkIns
      .map((c) => {
        const p = profileMap.get(c.user_id);
        if (!p) return null;
        return {
          userId: p.id,
          displayName: p.display_name,
          username: p.username,
          avatarUrl: p.avatar_url,
          eloRating: p.elo_rating,
          checkedInAt: c.checked_in_at,
        };
      })
      .filter((r): r is RosterEntry => r !== null);
  } catch (err) {
    if (__DEV__) console.warn("[checkInService] Unexpected roster fetch error:", err);
    return [];
  }
}

/** Total number of check-ins ever logged by a user (their "check-ins" stat). */
export async function fetchCheckInCountForUser(userId: string): Promise<number> {
  try {
    const { count, error } = await supabase
      .from("check_ins")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    if (error || count === null) return 0;
    return count;
  } catch {
    return 0;
  }
}
