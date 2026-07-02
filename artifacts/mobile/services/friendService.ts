import { supabase } from "@/lib/supabase";

/**
 * Wiring against the live `friendships` table.
 * Columns: id, requester_id, addressee_id, status(pending/accepted/blocked),
 * created_at, updated_at. See attached_assets/localcheck-supabase-schema.ts.
 * RLS: authenticated + ownership for writes.
 */

export interface FriendProfile {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  eloRating: number;
  friendshipId: string;
  status: "pending" | "accepted" | "blocked";
  isIncomingRequest: boolean;
}

/** All friendships (any status) involving this user, resolved to profiles. */
export async function fetchFriendships(userId: string): Promise<FriendProfile[]> {
  try {
    const { data: rows, error } = await supabase
      .from("friendships")
      .select("id, requester_id, addressee_id, status")
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

    if (error || !rows || rows.length === 0) return [];

    const otherIds = rows.map((r) =>
      r.requester_id === userId ? r.addressee_id : r.requester_id
    );
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, display_name, username, avatar_url, elo_rating")
      .in("id", otherIds);

    if (profileError || !profiles) return [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));

    return rows
      .map((r) => {
        const otherId = r.requester_id === userId ? r.addressee_id : r.requester_id;
        const p = profileMap.get(otherId);
        if (!p) return null;
        return {
          id: p.id,
          displayName: p.display_name,
          username: p.username,
          avatarUrl: p.avatar_url,
          eloRating: p.elo_rating,
          friendshipId: r.id,
          status: r.status as FriendProfile["status"],
          isIncomingRequest: r.status === "pending" && r.addressee_id === userId,
        };
      })
      .filter((f): f is FriendProfile => f !== null);
  } catch (err) {
    if (__DEV__) console.warn("[friendService] Unexpected fetchFriendships error:", err);
    return [];
  }
}

export async function sendFriendRequest(
  requesterId: string,
  addresseeId: string
): Promise<boolean> {
  if (requesterId === addresseeId) return false;
  try {
    const { error } = await supabase
      .from("friendships")
      .insert({ requester_id: requesterId, addressee_id: addresseeId, status: "pending" });
    if (error) {
      if (__DEV__) console.warn("[friendService] sendFriendRequest failed:", error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function acceptFriendRequest(friendshipId: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("friendships")
      .update({ status: "accepted", updated_at: new Date().toISOString() })
      .eq("id", friendshipId);
    return !error;
  } catch {
    return false;
  }
}

export async function removeFriendship(friendshipId: string): Promise<boolean> {
  try {
    const { error } = await supabase.from("friendships").delete().eq("id", friendshipId);
    return !error;
  } catch {
    return false;
  }
}

export interface ProfileSearchResult {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  eloRating: number;
}

/** Search real profiles by username or display name for the Discover tab. */
export async function searchProfiles(
  query: string,
  excludeUserId: string,
  limit = 25
): Promise<ProfileSearchResult[]> {
  const trimmed = query.trim();
  try {
    let request = supabase
      .from("profiles")
      .select("id, display_name, username, avatar_url, elo_rating")
      .neq("id", excludeUserId)
      .limit(limit);

    if (trimmed.length > 0) {
      request = request.or(
        `username.ilike.%${trimmed}%,display_name.ilike.%${trimmed}%`
      );
    }

    const { data, error } = await request;
    if (error || !data) return [];
    return data.map((p) => ({
      id: p.id,
      displayName: p.display_name,
      username: p.username,
      avatarUrl: p.avatar_url,
      eloRating: p.elo_rating,
    }));
  } catch (err) {
    if (__DEV__) console.warn("[friendService] Unexpected searchProfiles error:", err);
    return [];
  }
}
