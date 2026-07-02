import { Court, CourtSport, CourtStatus } from "@/constants/data";
import { supabase } from "@/lib/supabase";

// Max courts to pull on initial load. The live table holds ~5.7k courts; this
// cap keeps the first paint bounded. Location-scoped fetching is a roadmap item.
const COURT_FETCH_LIMIT = 6000;

/**
 * Row shape returned by the `courts_with_stats` view (and the base `courts`
 * table). Mirrors the live Supabase schema — see docs/PROJECT_STATE.md.
 */
interface SupabaseCourtRow {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  sport_type: string;
  added_by?: string | null;
  image_url?: string | null;
  verification_threshold?: number | null;
  is_archived?: boolean | null;
  location?: string | null;
  state?: string | null;
  // courts_with_stats only
  local_player_count?: number | null;
  is_confirmed?: boolean | null;
}

function normalizeSport(raw: string | null | undefined): CourtSport {
  const upper = (raw ?? "").toUpperCase();
  const valid: CourtSport[] = [
    "BASKETBALL",
    "PICKLEBALL",
    "TENNIS",
    "SOCCER",
    "VOLLEYBALL",
  ];
  return valid.includes(upper as CourtSport) ? (upper as CourtSport) : "BASKETBALL";
}

function maxCapacityForSport(sport: CourtSport): number {
  if (sport === "BASKETBALL") return 10;
  if (sport === "TENNIS") return 4;
  return 8;
}

/**
 * Build a human-readable "neighborhood" line from the available location
 * columns, falling back to parsing the free-text address (which is typically
 * "Street, City, ST, ZIP").
 */
function deriveNeighborhood(row: SupabaseCourtRow): string {
  if (row.location && row.state) return `${row.location}, ${row.state}`;
  if (row.location) return row.location;
  if (row.state) return row.state;

  const parts = (row.address ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) return `${parts[1]}, ${parts[2]}`; // City, ST
  if (parts.length === 2) return parts[1];
  return parts[0] ?? "";
}

function statusFromStats(row: SupabaseCourtRow): CourtStatus {
  const locals = row.local_player_count ?? 0;
  const threshold = row.verification_threshold ?? 5;
  if (row.is_confirmed || locals >= threshold) return "community";
  return "confirmed";
}

function mapRow(row: SupabaseCourtRow): Court {
  const sport = normalizeSport(row.sport_type);
  return {
    id: String(row.id),
    name: row.name ?? "Unknown Court",
    sport,
    neighborhood: deriveNeighborhood(row),
    city: row.location ?? "",
    address: row.address ?? "",
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    // No live presence column yet — populated client-side / future check-in join.
    activeCount: 0,
    maxCapacity: maxCapacityForSport(sport),
    // Ratings are not yet modelled in the DB; default to "no ratings".
    rating: 0,
    ratingCount: 0,
    surface: "",
    lights: false,
    covered: false,
    imageUri: row.image_url ?? undefined,
    status: statusFromStats(row),
    localCount: row.local_player_count ?? 0,
    addedBy: row.added_by ?? undefined,
  };
}

/**
 * Fetch courts from Supabase.
 * Tries the enriched `courts_with_stats` view first, falls back to the base
 * `courts` table. Returns `null` on any failure (or empty result) so the caller
 * can fall back to local sample data.
 *
 * NOTE: the base `courts` table is RLS-restricted to authenticated users, but
 * `courts_with_stats` is a security-definer view that is readable anonymously,
 * so logged-out users still see the map. See docs/PROJECT_STATE.md (§4).
 */
export interface NewCourtInput {
  name: string;
  sport: CourtSport;
  latitude: number;
  longitude: number;
  addedBy: string;
  imageUrl?: string | null;
}

/**
 * Inserts a new court into the live `courts` table. RLS requires an
 * authenticated user and `added_by = auth.uid()`. Returns the inserted
 * court's Supabase id on success, or null on failure (RLS rejection,
 * network error, etc.) so the caller can show a real error instead of
 * silently faking success.
 */
export async function insertCourtToSupabase(input: NewCourtInput): Promise<Court | null> {
  try {
    const { data, error } = await supabase
      .from("courts")
      .insert({
        name: input.name,
        address: "",
        latitude: input.latitude,
        longitude: input.longitude,
        sport_type: input.sport.toLowerCase(),
        added_by: input.addedBy,
        image_url: input.imageUrl ?? null,
      })
      .select("*")
      .single();

    if (error || !data) {
      if (__DEV__) console.warn("[courtService] insertCourt failed:", error?.message);
      return null;
    }
    return mapRow(data as SupabaseCourtRow);
  } catch (err) {
    if (__DEV__) console.warn("[courtService] Unexpected insertCourt error:", err);
    return null;
  }
}

export async function fetchCourtsFromSupabase(): Promise<Court[] | null> {
  try {
    let { data, error } = await supabase
      .from("courts_with_stats")
      .select("*")
      .eq("is_archived", false)
      .limit(COURT_FETCH_LIMIT);

    if (error || !data || data.length === 0) {
      const fallback = await supabase
        .from("courts")
        .select("*")
        .eq("is_archived", false)
        .limit(COURT_FETCH_LIMIT);
      if (fallback.error || !fallback.data || fallback.data.length === 0) {
        if (__DEV__ && (error || fallback.error)) {
          console.warn(
            "[courtService] Supabase court fetch failed:",
            error?.message ?? fallback.error?.message,
          );
        }
        return null;
      }
      data = fallback.data;
    }

    return (data as SupabaseCourtRow[])
      .map(mapRow)
      .filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude));
  } catch (err) {
    if (__DEV__) {
      console.warn("[courtService] Unexpected error fetching courts:", err);
    }
    return null;
  }
}
