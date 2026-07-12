# Plan 003: Make court discovery location-aware without loading every court into every view

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in the STOP conditions section occurs, stop and report — do not improvise. When done, update the status row for this plan in `plans/README.md`.
>
> **Drift check (run first)**: `git diff --stat 6adc6c5..HEAD -- artifacts/mobile/services/courtService.ts artifacts/mobile/context/AppContext.tsx artifacts/mobile/components/CourtsScreen.tsx artifacts/mobile/components/MapScreen.tsx artifacts/mobile/components/MapScreen.web.tsx docs/DATA_SCHEMA_GAP_AUDIT.md docs/APP_STORE_READINESS.md`
> If any in-scope file changed since this plan was written, compare the Current state excerpts against the live code before proceeding; on a mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: MED
- **Depends on**: plans/001-restore-mobile-typecheck-baseline.md, plans/002-add-authenticated-write-guardrails.md
- **Category**: perf
- **Planned at**: commit `6adc6c5`, 2026-07-12

## Why this matters

LocalCheck's north star is nearby court discovery, but the app currently fetches up to every non-archived court from Supabase on startup, stores the entire list in context, starts the native map at a USA-wide region, and renders the full list in Explore/Map list mode. The existing docs already identify this as the biggest user-facing data gap: sharing location cannot narrow Explore or move the map because the app has no current-location state and no nearby/viewport query path. This plan scopes the work into a safe first implementation: add client-side current-location state and a service boundary for nearby/viewport court fetching, then switch Explore/Map to consume scoped data with sample/all-court fallback.

## Current state

- `courtService.ts` sets `COURT_FETCH_LIMIT = 6000` and selects all non-archived rows from `courts_with_stats` with that limit.
- `AppContext` calls `fetchCourtsFromSupabase()` on mount and stores the result in `courts`.
- `CourtsScreen` builds `filteredNearbyCourts` from the entire `courts` array and sorts only by `activeCount`.
- `MapScreen` initializes to a USA-wide region and clusters `allCourts` from context.
- `MapScreen.web.tsx` renders all context courts as Mapbox markers.
- `docs/DATA_SCHEMA_GAP_AUDIT.md` states that launching Explore should not render all courts by default and that after sharing location, Explore should show courts within a configured radius sorted by distance.

Relevant excerpts at planning time:

```ts
// artifacts/mobile/services/courtService.ts
const COURT_FETCH_LIMIT = 6000;
...
.from("courts_with_stats")
.select("*")
.eq("is_archived", false)
.limit(COURT_FETCH_LIMIT);
```

```tsx
// artifacts/mobile/components/CourtsScreen.tsx
const filteredNearbyCourts = courts
  .filter((c) => {
    if (c.id === featuredCourt?.id) return false;
    if (sportFilter === "ALL") return true;
    return c.sport === sportFilter;
  })
  .sort((a, b) => b.activeCount - a.activeCount);
```

```tsx
// artifacts/mobile/components/MapScreen.tsx
const INITIAL_REGION: Region = {
  latitude: 37.5,
  longitude: -96.0,
  latitudeDelta: 38,
  longitudeDelta: 52,
};
```

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Mobile typecheck | `pnpm --filter @workspace/mobile run typecheck` | exit 0, no TypeScript errors |
| Root typecheck | `pnpm run typecheck` | exit 0, no TypeScript errors |
| Find all-court consumers | `rg -n "fetchCourtsFromSupabase|COURT_FETCH_LIMIT|filteredNearbyCourts|allCourts" artifacts/mobile` | only intentional fallback/all-court references remain |

## Suggested executor toolkit

Use React Native/Expo architecture guidance if available because this plan touches app state, service boundaries, location permission UX, and map rendering. Keep the implementation incremental: do not attempt a full PostGIS/RPC migration unless the backend function already exists.

## Scope

**In scope**:
- `artifacts/mobile/services/courtService.ts`
- `artifacts/mobile/context/AppContext.tsx`
- `artifacts/mobile/components/CourtsScreen.tsx`
- `artifacts/mobile/components/MapScreen.tsx`
- `artifacts/mobile/components/MapScreen.web.tsx`
- `docs/DATA_SCHEMA_GAP_AUDIT.md` and `docs/APP_STORE_READINESS.md` to reflect the chosen staged approach

**Out of scope**:
- Do not add database columns or migrations in this plan unless a Supabase RPC/view already exists and is documented.
- Do not remove the sample-court offline fallback.
- Do not implement RevenueCat, ELO persistence, or scheduled-game persistence.

## Git workflow

- Use branch `advisor/003-location-aware-courts` if branching.
- Commit message: `feat(courts): scope discovery by location`.
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Introduce a typed user/search location state in AppContext

Add a `UserLocation` or `CourtSearchOrigin` type with latitude, longitude, source (`device` | `manual` | `fallback`), and optional label/timestamp. Expose it from `AppContext` along with actions such as `requestDeviceLocation()` and `setSearchOrigin(...)`.

Use `expo-location`, which is already listed in the mobile package manifest, to request foreground permission from the UI action rather than on app startup. Persist only a minimal non-sensitive origin if the product decision requires persistence; otherwise keep device coordinates in memory and document that choice.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` should fail only where new context fields are not yet consumed, or pass if defaults are complete.

### Step 2: Add service functions for scoped court fetches

In `courtService.ts`, keep `fetchCourtsFromSupabase()` as an offline/bootstrap fallback, but add a new function such as `fetchNearbyCourtsFromSupabase({ latitude, longitude, radiusMeters, sport, limit })`.

Preferred implementation if a Supabase RPC exists: call the RPC/view that returns courts plus `distance_meters`, map rows through the existing `mapRow`, and attach distance to a new optional `distanceMeters` field on the app `Court` type.

Fallback implementation if no RPC exists: fetch a bounded set with a conservative `.limit(...)`, calculate distance client-side with a small haversine helper, filter to radius, sort by distance then `activeCount`, and return only the visible page. This is not the final scalable backend, but it gives the UI correct nearby semantics while keeping the all-court fallback available.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` exits 0 for the service and type updates.

### Step 3: Switch Explore to nearby semantics

In `CourtsScreen`, derive featured and nearby courts from the scoped result when `searchOrigin` exists. Add a visible CTA for location sharing when no origin is set, using the existing brutalist button style and orange accent. Once an origin exists, sort by distance first and activity second, and show a distance label if `CourtListItem` supports it or extend that component narrowly.

Keep sample/all-court fallback copy honest: if no origin exists, label the section as popular/live courts rather than nearby.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` exits 0, and `rg -n "NEARBY COURTS|CLOSEST COURT" artifacts/mobile/components/CourtsScreen.tsx` shows copy that reflects the actual data source.

### Step 4: Switch native and web map to scoped markers

For native `MapScreen`, initialize the region from `searchOrigin` when present; otherwise keep the USA-wide fallback. On region changes, debounce viewport/scoped fetches rather than rendering the entire context array. Keep clustering, but cluster the scoped marker set.

For `MapScreen.web.tsx`, avoid recreating thousands of DOM markers for every context court. Feed it the same scoped court array and update markers incrementally if possible.

**Verify**: `rg -n "courts\.forEach|mapItems\.map|allCourts\.map" artifacts/mobile/components/MapScreen*` confirms marker/list rendering uses scoped data or a clearly named fallback, not an unconditional all-court list.

### Step 5: Update roadmap docs

Update `docs/DATA_SCHEMA_GAP_AUDIT.md` to mark the client-side location-aware first step as implemented, while keeping backend RPC/PostGIS as the scalable follow-up if it was not added. Update `docs/APP_STORE_READINESS.md` Stage 5 or Stage 3 checkboxes to reflect what actually changed.

**Verify**: `pnpm run typecheck` exits 0.

## Test plan

- Manual device/emulator verification:
  - Launch signed out; app does not request location immediately.
  - Tap the location CTA; permission prompt appears.
  - If granted, Explore shows courts within the configured radius sorted by distance, with distance labels.
  - If denied, app keeps browse fallback and explains how to continue.
  - Map animates or initializes to the local region after origin is set.
- If automated tests are introduced before execution, add unit tests for the distance helper and scoped sorting.

## Done criteria

- [ ] `pnpm --filter @workspace/mobile run typecheck` exits 0.
- [ ] `pnpm run typecheck` exits 0.
- [ ] Explore no longer labels an all-court activity sort as nearby when no origin exists.
- [ ] With a granted device location, Explore and Map consume scoped court data and sort by distance.
- [ ] The full 5.7k court fetch remains only as an explicit fallback/bootstrap path.
- [ ] `plans/README.md` status row for Plan 003 is updated when executed.

## STOP conditions

Stop and report back if:

- Supabase cannot support a nearby query and the client-side fallback would still require downloading all 5.7k courts on every startup.
- Location permission UX requires new privacy copy, app config permissions, or store metadata not present in the repo.
- Adding distance fields to `Court` ripples into broad unrelated UI changes.

## Maintenance notes

The client-side fallback is a stepping stone. The scalable destination remains a Supabase RPC/view backed by geospatial filtering or bounding boxes, with summary clusters at broad zoom levels. Reviewers should scrutinize privacy copy, permission timing, and whether the UI ever claims a court is nearby without an actual origin.
