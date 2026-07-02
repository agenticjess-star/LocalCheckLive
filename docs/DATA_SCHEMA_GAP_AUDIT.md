# LocalCheck App/Data Schema Gap Audit

_Last audited: 2026-07-02_

## Scope

This audit compares the Expo app's data types, screen flows, local state, and API scaffolding against the Supabase schema pasted in the request. It focuses on fields and app logic that either are not persisted in Supabase today, are mapped to the wrong column names, or need additional query/view support to make location-first Explore and Map behavior work at 5.7k+ courts.

## Executive summary

The app currently has three overlapping data models:

1. **Live Supabase model**: `profiles`, `courts`, `check_ins`, `games`, `scheduled_games`, feed/likes/comments/friendships/subscriptions.
2. **Expo app model**: React Context + AsyncStorage, with rich UI fields in `constants/data.ts` and optimistic client-only mutations in `AppContext`.
3. **Express/Drizzle scaffold**: an unused API server and Drizzle `courts` schema with a different court shape (`sport`, `city`, `active_count`, `rating`, `popularity`, etc.).

The biggest user-facing gap is location scope. `fetchCourtsFromSupabase()` loads up to all 5,734 courts on startup, `CourtsScreen` sorts nearby courts only by `activeCount`, and `MapScreen` starts at a USA-wide region. Granting location permission cannot narrow the list or move the map because there is no persisted user location in `profiles`, no app-level current-location state, and no Supabase query API that accepts a user origin plus bounding box/summary views.

## Critical location-flow gaps

### 1. "Share my location" cannot filter Explore

Observed flow:

- `AppProvider` initializes `courts` by calling `fetchCourtsFromSupabase()` and stores all returned courts in memory.
- `fetchCourtsFromSupabase()` selects every non-archived court from `courts_with_stats` with `limit(6000)`.
- `CourtsScreen` computes `filteredNearbyCourts` from the full `courts` array, removes only the featured court, applies the sport filter, then sorts by `activeCount`.

Missing pieces:

- No `userLocation` / `searchOrigin` state in `AppContext`.
- No distance calculation or radius filter in `CourtsScreen`.
- No profile columns for persisted location permission state, last known coordinates, manual ZIP code, city/state, or location timestamp.
- No RPC/view/API in Supabase for `courts_nearby(lat, lng, radius_meters, sport)` or equivalent bounding-box + distance ordering.

Recommended Supabase additions:

- Add profile location columns:
  - `home_latitude float8 null`
  - `home_longitude float8 null`
  - `home_zip_code text null`
  - `home_city text null`
  - `home_state text null`
  - `location_source text null` (`device`, `zip`, `court`, `none`)
  - `location_updated_at timestamptz null`
  - `location_sharing_enabled bool not null default false`
- Add a nearby-courts RPC or view-backed endpoint that returns only courts within a radius and includes `distance_meters`.
- Keep `local_court_id` for home-court identity, but do not use it as the only location proxy.

### 2. Map does not drill down to user's area

Observed flow:

- `MapScreen` initializes `region` to a USA-wide default (`latitude: 37.5`, `longitude: -96.0`, `latitudeDelta: 38`, `longitudeDelta: 52`).
- The map fetches viewport data from the unused Express API only after region changes, but it also merges in `localCourts` from `AppContext`, which already contains the all-courts Supabase load.
- On web, `MapScreen.web.tsx` renders all `courts` from `AppContext` directly into Mapbox markers/list.

Missing pieces:

- No call to `expo-location` in `MapScreen`/`CourtsScreen` to request device coordinates and animate to a local region.
- No `profiles` location columns to restore a known area when the user returns.
- No use of `city_courts_summary` or `state_courts_summary` in app code; those names do not appear in the repo.
- No Supabase-side bounding-box query path. The only bounding-box code lives in the Express/Drizzle scaffold, which is documented as not used by the app and also does not match the live Supabase `courts` column names.

Recommended behavior:

1. On app startup, load high-level state/city summaries only for broad map zoom levels.
2. When the user grants device location, persist coordinates/source on `profiles`, set `AppContext.userLocation`, animate map to a neighborhood-sized region, and fetch courts in the viewport/radius only.
3. When the user enters a ZIP in Settings, geocode it server-side or via a controlled provider, persist the ZIP-derived location, and refetch Explore/Map from that origin.
4. At low zoom, render summary clusters from `state_courts_summary`/`city_courts_summary`; at high zoom, query courts by bounding box.

## App model fields not covered by the pasted Supabase schema

### Player/profile gaps

App `Player` fields and local settings that do not have a direct durable Supabase home today:

| App field / state | Current source | Supabase status | Suggested home |
|---|---|---|---|
| `name` | `Player.name` | Similar to `profiles.display_name`, but different naming | map to `display_name` |
| `elo` | `Player.elo` | Similar to `profiles.elo_rating`, different naming | map to `elo_rating` |
| `tier` | derived/sample | no column | derive from `elo_rating`, do not persist unless needed |
| `avatar` initials | sample/local | `avatar_url` exists, but not initials/color | derive initials from name, optionally add profile theme fields |
| `checkIns` count | sample/local | no count column; `check_ins` rows exist | derive count from `check_ins` or materialized stat |
| `sport` | sample/local | no profile preference column | add `preferred_sport sport_type null` |
| `courtId` | sample/local | similar to `profiles.local_court_id` | map to `local_court_id` |
| `memberSince` | sample/local | similar to `created_at` | map to `created_at` |
| `visibility` | AsyncStorage | `check_ins.visibility` exists only per check-in | add `profiles.profile_visibility` / `activity_visibility` |
| `isLocalPlus` | AsyncStorage | subscriptions table exists | derive from `subscriptions.status`/entitlement |
| `friendIds` | AsyncStorage/sample | friendships table exists | use `friendships` rows |
| `preferredSport` | AsyncStorage | no column | add `profiles.preferred_sport` |
| `preferredCourtId` | AsyncStorage | no column distinct from local court | add `profiles.preferred_court_id` if distinct from home court |
| `notifications`, `locationSharing`, `haptics`, `darkMode` | Settings local component state only | partial notification booleans exist; location/haptics/theme absent | persist notification booleans and add location/theme/preferences columns as needed |
| manual ZIP code | absent in UI | absent | add `home_zip_code` plus settings UI |
| last known device location | absent | absent | add `home_latitude`, `home_longitude`, `location_source`, `location_updated_at` |

### Court gaps

App `Court` fields and map/list requirements that do not exist in the pasted `courts` table:

| App field | Supabase status | Notes |
|---|---|---|
| `sport` | `sport_type` exists | name/enum casing mismatch only |
| `neighborhood` | no direct column | app derives from `location/state/address`; consider `neighborhood` if needed |
| `city` | `location` exists | naming mismatch; app treats `location` as city |
| `activeCount` | no `courts` column | should derive from active `check_ins` where `checked_out_at is null` |
| `maxCapacity` | absent | add to `courts` or derive by sport/defaults |
| `rating`, `ratingCount` | absent | requires court ratings/reviews table or remove UI |
| `surface`, `lights`, `covered` | absent | add court amenities columns/table |
| `status` | not stored | app derives from verification/local count; DB has `verification_threshold` and view `is_confirmed` |
| `localCount` | not in base table | available via `courts_with_stats.local_player_count`; likely count of profiles with `local_court_id` |
| `verificationPhoto` | absent | current DB has `image_url`; separate verification evidence may need storage/table |
| `courtCount`, `hoopCount`, `netType`, `rimType`, `waterFountain`, `addedDate` | absent | add amenities/details columns or a `court_features` table |
| `popularity` | API scaffold only | not in pasted live `courts`; do not rely on it unless added/materialized |
| `distance_meters` | absent | required for nearby sorting; calculate via RPC/view/query |

### Check-in gaps

Current app check-in behavior is local-only:

- `checkIn(courtId)` increments `activeCount`, writes `checkedInCourtId`/`lastVisitedCourtId` to AsyncStorage, adds a local feed item, and increments `currentUser.checkIns`.
- `checkOut()` decrements local `activeCount` and removes `checkedInCourtId` from AsyncStorage.

Supabase has `check_ins`, but the app does not create or update rows there. Missing durable behavior:

- Insert `check_ins(user_id, court_id, visibility, note, checked_in_at)` on check-in.
- Update `checked_out_at` on checkout.
- Prevent or resolve multiple open check-ins for one user.
- Derive `activeCount` from open check-ins.
- Increment `profiles.total_court_time_minutes` from closed check-ins.
- Apply privacy rules using `visibility` and friendships.

### Game, match, and ELO gaps

The app has `GameRun`, `MatchResult`, `recordResult`, `recordWin`, and `recordLoss`, but most of this logic is local-only or shaped differently than Supabase:

| App concept | Current app field(s) | Supabase status | Gap |
|---|---|---|---|
| scheduled run | `GameRun` | `scheduled_games` + `scheduled_game_participants` | app has `teamA/teamB`, `autoBalance`, `skillLevel`, `date/time` strings; DB has organizer/title/note/start/max/status/open invite/RSVP |
| joining run | `joinRun` mutates local `teamA/teamB` | participants table exists | no DB RSVP write or team assignment column in scheduled participants |
| logged match | `MatchResult` | `games` + `game_participants` | app stores display-only `result`, `eloDelta`, `teamScore`, `opposingScore`, `gameType`; DB stores scores and participants but no ELO delta/game type |
| ELO update | local `currentUser.elo`, wins/losses | `profiles.elo_rating`, wins, losses | no transaction tying game insert, participants, ELO deltas, and feed post together |
| game likes/comments | UI roadmap/sample | `game_likes`, `game_comments` exist | app needs real data wiring |

Recommended additions/decisions:

- Add `game_type text/enum` and optionally `elo_delta int` per participant if ELO history must be auditable.
- Add team assignment to scheduled participants or a separate scheduled-game slots table if pre-game teams matter.
- Move ELO/win/loss changes into a Supabase RPC transaction.

### Feed and social gaps

The app `FeedItem` shape does not match `feed_posts`:

| App field | Supabase status | Gap |
|---|---|---|
| `type` values: `checkin`, `run_result`, `new_court`, `run_started` | `feed_posts.post_type` enum exists | enum values must be verified/aligned |
| `playerId`, `playerName`, `courtName` | IDs exist partially | display names/court names require joins |
| `runId` | `game_id` nullable exists | no scheduled-game ID on feed posts |
| `message` | `content` exists | naming mismatch |
| `timestamp` display string | `created_at` exists | derive display text |
| `hypeCount`, `huped` | `feed_post_likes` exists | must aggregate likes and user's liked state |
| `imageUri` | absent on feed_posts | add media table/column if needed |

Friendship UI is also local-only. Supabase `friendships` exists, but the app currently uses `friendIds` in AsyncStorage and sample players. It needs request/accept/reject flows, status constraints, and profile search.

### Subscription/settings gaps

Supabase has `subscriptions` and `subscription_events`, but Settings uses local `isLocalPlus` and a stub modal. The app needs RevenueCat identity mapping to `profiles.id`, entitlement reads from `subscriptions`, and UI states for active/trial/cancelled/expired.

Existing profile notification columns cover push, check-in reminders, and game alerts, but Settings only has a generic local `notifications` switch. There is no persistence for haptics/dark mode, and no `expo_push_token` or device table in the pasted schema.

## Schema/API mismatches that should be cleaned up

1. `lib/db/src/schema/courts.ts` defines a non-live court schema (`sport`, `city`, `active_count`, `rating`, `popularity`, etc.) while Supabase uses `sport_type`, `location`, `state`, and no ratings/popularity columns.
2. `artifacts/api-server/src/routes/courts.ts` implements bounding-box querying against that non-live Drizzle schema. It is useful as a pattern but not currently a real app data path.
3. `MapScreen.mapApiCourt()` expects the scaffold API shape, not the Supabase shape.
4. `courtService` correctly targets `courts_with_stats`, but its all-courts startup load should be replaced with location/viewport/summary fetches.
5. The app stores important source-of-truth data in AsyncStorage (`feed`, `matches`, `friendIds`, `visibility`, `preferredSport`, `preferredCourtId`, local courts), which will not sync across devices or users.

## Recommended implementation plan

### Phase 1: profile location and settings persistence

- Add `profiles` columns for manual ZIP, home coordinates, city/state, source, sharing enabled, and update timestamp.
- Add `preferred_sport`, `preferred_court_id`, `profile_visibility`, `theme_preference`, `haptics_enabled` if these settings are expected to sync.
- Update `AuthContext.UserProfile` and `ensureProfile()` default insert values.
- Add a Settings ZIP input and save action.

### Phase 2: location-aware Explore

- Add `userLocation` state to `AppContext` from profile and/or device permission.
- Request device location from the Explore CTA and persist it.
- Replace the all-courts list with `fetchNearbyCourts({ lat, lng, radius, sport })`.
- Sort by `distance_meters` with activity as a secondary signal.

### Phase 3: map summaries and bounding-box fetches

- Create/confirm `state_courts_summary` and `city_courts_summary` views with court counts, sport counts, active counts, and representative centroid/bounds.
- Add a bounding-box Supabase RPC or PostgREST-compatible view/function for `minLat/maxLat/minLng/maxLng/zoom/sport`.
- At low zoom, render summaries; at high zoom, render courts for the viewport only.
- Remove merging of all `AppContext.courts` into the map once viewport fetches are in place.

### Phase 4: durable interaction events

- Wire check-in/check-out to `check_ins`.
- Wire local court selection to `profiles.local_court_id`.
- Wire friend add/remove to `friendships`.
- Wire run RSVP/join to `scheduled_game_participants`.
- Wire game result recording to a transaction that inserts `games`, `game_participants`, updates `profiles`, and emits feed posts.

## Acceptance criteria for the two focus issues

- With 5,734 courts in Supabase, launching Explore should not render all courts by default.
- After tapping "Share my location", the Explore list should show courts within the configured radius, sorted by distance, and include a visible distance label.
- After tapping "Share my location", the map camera should animate to the user's local region and fetch markers only for the current bounding box.
- At broad zooms, the map should render summary clusters from state/city summaries instead of individual court markers.
- Settings should allow manual ZIP entry, persist it to `profiles`, and use it as the location source when device location is denied or disabled.
