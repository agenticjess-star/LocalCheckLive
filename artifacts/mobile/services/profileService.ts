import { supabase } from "@/lib/supabase";

/**
 * Additional `profiles` / `subscriptions` queries beyond auth (see
 * context/AuthContext.tsx for profile creation/session handling).
 */

export interface LeaderboardEntry {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  eloRating: number;
  wins: number;
  losses: number;
}

export async function fetchLeaderboard(
  options: { limit?: number; localCourtId?: string | null } = {}
): Promise<LeaderboardEntry[]> {
  const { limit = 50, localCourtId } = options;
  try {
    let query = supabase
      .from("profiles")
      .select("id, display_name, username, avatar_url, elo_rating, wins, losses")
      .order("elo_rating", { ascending: false })
      .limit(limit);
    if (localCourtId) {
      query = query.eq("local_court_id", localCourtId);
    }
    const { data, error } = await query;
    if (error || !data) return [];
    return data.map((p) => ({
      id: p.id,
      displayName: p.display_name,
      username: p.username,
      avatarUrl: p.avatar_url,
      eloRating: p.elo_rating,
      wins: p.wins,
      losses: p.losses,
    }));
  } catch (err) {
    if (__DEV__) console.warn("[profileService] Unexpected leaderboard error:", err);
    return [];
  }
}

export interface ProfileDetail extends LeaderboardEntry {
  memberSince: string;
}

/** Fetch a single real profile by id, for player detail screens. */
export async function fetchProfileById(userId: string): Promise<ProfileDetail | null> {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name, username, avatar_url, elo_rating, wins, losses, created_at")
      .eq("id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      id: data.id,
      displayName: data.display_name,
      username: data.username,
      avatarUrl: data.avatar_url,
      eloRating: data.elo_rating,
      wins: data.wins,
      losses: data.losses,
      memberSince: data.created_at,
    };
  } catch (err) {
    if (__DEV__) console.warn("[profileService] Unexpected fetchProfileById error:", err);
    return null;
  }
}

export async function updateLocalCourt(userId: string, courtId: string | null): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("profiles")
      .update({ local_court_id: courtId, updated_at: new Date().toISOString() })
      .eq("id", userId);
    return !error;
  } catch {
    return false;
  }
}

/** Real (not mocked) Local Plus status, based on an active row in `subscriptions`. */
export async function fetchIsLocalPlus(userId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("status")
      .eq("user_id", userId)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    if (error || !data) return false;
    return true;
  } catch {
    return false;
  }
}
