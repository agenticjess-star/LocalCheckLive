import { supabase } from "@/lib/supabase";

/**
 * Wiring against the live `games` / `game_participants` tables.
 * games: id, court_id, created_by, played_at, score_a, score_b,
 *   winner_side('a'|'b'), notes
 * game_participants: game_id, user_id, team_side('a'|'b'), display_order
 * RLS: authenticated + ownership for writes.
 */

export interface LogGameInput {
  courtId: string;
  createdBy: string;
  scoreA: number;
  scoreB: number;
  winnerSide: "a" | "b";
  notes?: string | null;
  opponentId?: string | null;
}

/** Logs a 1v1 game: the current user on side A, the opponent (if any) on side B. */
export async function logGame(input: LogGameInput): Promise<boolean> {
  try {
    const { data: game, error } = await supabase
      .from("games")
      .insert({
        court_id: input.courtId,
        created_by: input.createdBy,
        score_a: input.scoreA,
        score_b: input.scoreB,
        winner_side: input.winnerSide,
        notes: input.notes ?? null,
      })
      .select("id")
      .single();

    if (error || !game) {
      if (__DEV__) console.warn("[gameService] logGame insert failed:", error?.message);
      return false;
    }

    const participants = [
      { game_id: game.id, user_id: input.createdBy, team_side: "a", display_order: 1 },
    ];
    if (input.opponentId) {
      participants.push({
        game_id: game.id,
        user_id: input.opponentId,
        team_side: "b",
        display_order: 1,
      });
    }

    const { error: participantsError } = await supabase
      .from("game_participants")
      .insert(participants);
    if (participantsError && __DEV__) {
      console.warn("[gameService] participants insert failed:", participantsError.message);
    }
    return true;
  } catch (err) {
    if (__DEV__) console.warn("[gameService] Unexpected logGame error:", err);
    return false;
  }
}

export interface HeadToHeadMatch {
  id: string;
  playedAt: string;
  courtId: string;
  scoreA: number;
  scoreB: number;
  won: boolean;
}

export interface HeadToHeadStats {
  wins: number;
  losses: number;
  total: number;
  winRate: number;
  matches: HeadToHeadMatch[];
}

/** Real head-to-head record between two users, from shared logged games. */
export async function fetchHeadToHead(
  userId: string,
  opponentId: string
): Promise<HeadToHeadStats> {
  const empty: HeadToHeadStats = { wins: 0, losses: 0, total: 0, winRate: 0, matches: [] };
  try {
    const { data: userRows, error: userError } = await supabase
      .from("game_participants")
      .select("game_id, team_side")
      .eq("user_id", userId);
    if (userError || !userRows || userRows.length === 0) return empty;

    const { data: opponentRows, error: oppError } = await supabase
      .from("game_participants")
      .select("game_id")
      .eq("user_id", opponentId);
    if (oppError || !opponentRows || opponentRows.length === 0) return empty;

    const opponentGameIds = new Set(opponentRows.map((r) => r.game_id));
    const sharedRows = userRows.filter((r) => opponentGameIds.has(r.game_id));
    if (sharedRows.length === 0) return empty;

    const gameIds = sharedRows.map((r) => r.game_id);
    const { data: games, error: gamesError } = await supabase
      .from("games")
      .select("id, played_at, court_id, score_a, score_b, winner_side")
      .in("id", gameIds)
      .order("played_at", { ascending: false });
    if (gamesError || !games) return empty;

    const sideByGame = new Map(sharedRows.map((r) => [r.game_id, r.team_side]));
    let wins = 0;
    let losses = 0;
    const matches: HeadToHeadMatch[] = games.map((g) => {
      const mySide = sideByGame.get(g.id);
      const won = mySide === g.winner_side;
      if (won) wins++;
      else losses++;
      return {
        id: g.id,
        playedAt: g.played_at,
        courtId: g.court_id,
        scoreA: g.score_a,
        scoreB: g.score_b,
        won,
      };
    });

    const total = wins + losses;
    return { wins, losses, total, winRate: total > 0 ? Math.round((wins / total) * 100) : 0, matches };
  } catch (err) {
    if (__DEV__) console.warn("[gameService] Unexpected fetchHeadToHead error:", err);
    return empty;
  }
}
