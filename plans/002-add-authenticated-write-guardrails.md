# Plan 002: Add signed-out guardrails for write actions

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in the STOP conditions section occurs, stop and report — do not improvise. When done, update the status row for this plan in `plans/README.md`.
>
> **Drift check (run first)**: `git diff --stat 6adc6c5..HEAD -- artifacts/mobile/context/AppContext.tsx artifacts/mobile/components/CourtsScreen.tsx artifacts/mobile/components/MapScreen.tsx artifacts/mobile/components/AddCourtModal.tsx artifacts/mobile/app/auth.tsx docs/APP_STORE_READINESS.md`
> If any in-scope file changed since this plan was written, compare the Current state excerpts against the live code before proceeding; on a mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: plans/001-restore-mobile-typecheck-baseline.md
- **Category**: correctness
- **Planned at**: commit `6adc6c5`, 2026-07-12

## Why this matters

The roadmap recommends public court browsing with writes gated behind sign-in, but the UI currently allows signed-out users to press check-in and add-court controls that silently do nothing because `AppContext` returns early when no Supabase profile exists. Silent no-ops create dead ends in the app's core loop and violate the launch blocker that the app must either work signed-out or provide a clean login gate. This plan makes every signed-out write action explicit and routes the user to auth before attempting the mutation.

## Current state

- `docs/APP_STORE_READINESS.md` records the decision under consideration: browse courts before login is recommended, with writes gated by sign-in.
- The same roadmap lists the launch blocker: app works fully signed-out OR has a clean login gate, and the core loop open → browse → sign in → check in → persists must be crash-free.
- `AppContext.checkIn`, `addCourt`, and `setLocalCourt` return early when `profile` is missing. The caller receives no structured reason for the failure.
- `CourtsScreen.handleCheckIn` calls `checkIn(featuredCourt.id)` for signed-out users and then may play success haptics even if the check-in was ignored.
- `MapScreen` always opens `AddCourtModal` from the FAB; if the user is signed out, `AppContext.addCourt` returns `null` and the UX depends on the modal's local handling rather than a consistent sign-in prompt.

Relevant excerpts at planning time:

```tsx
// artifacts/mobile/context/AppContext.tsx
const checkIn = useCallback(
  async (courtId: string) => {
    if (!profile) return;
    const result = await checkInToCourt(profile.id, courtId);
    if (!result) return;
    ...
  },
  [checkedInCourtId, courts, currentUser, profile]
);
```

```tsx
// artifacts/mobile/components/CourtsScreen.tsx
if (isCheckedIn) {
  await checkOut();
} else {
  await checkIn(featuredCourt.id);
  if (Platform.OS !== "web") {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
}
```

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Mobile typecheck | `pnpm --filter @workspace/mobile run typecheck` | exit 0, no TypeScript errors |
| Root typecheck | `pnpm run typecheck` | exit 0, no TypeScript errors |
| Search for early returns | `rg -n "if \(!profile\) return" artifacts/mobile/context artifacts/mobile/components artifacts/mobile/app` | no ungated user-facing writes remain |

## Suggested executor toolkit

If available, invoke a React Native/Expo best-practices skill before editing UI state and navigation. Keep the UI consistent with the README design direction: dark background, high-contrast text, orange accent for primary actions, hard edges, and concise copy.

## Scope

**In scope**:
- `artifacts/mobile/context/AppContext.tsx`
- `artifacts/mobile/components/CourtsScreen.tsx`
- `artifacts/mobile/components/MapScreen.tsx`
- `artifacts/mobile/components/AddCourtModal.tsx` if it needs to accept an auth-required callback or disabled state
- `artifacts/mobile/app/auth.tsx` only if route params/copy need to identify the post-auth intent

**Out of scope**:
- Do not change Supabase RLS or database schema.
- Do not implement a full subscription/paywall flow.
- Do not change browse-before-login product strategy; implement the currently recommended gate-for-writes behavior.

## Git workflow

- Use a short branch such as `advisor/002-auth-write-guardrails` if branching.
- Commit message: `fix(auth): gate signed-out write actions`.
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Make AppContext write actions report success or auth-required status

Change write action signatures that currently return `Promise<void>` to return a small discriminated result or boolean where the UI needs feedback. For example:

```ts
type WriteResult = { ok: true } | { ok: false; reason: "auth" | "request" };
```

Apply this to `checkIn`, `checkOut`, `addCourt`, and `setLocalCourt` first. Preserve existing Supabase calls and optimistic state updates on success. Do not throw for expected auth or request failures.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` may fail until callers are updated, but it should point only to the changed action signatures.

### Step 2: Route signed-out check-in attempts to auth instead of silent no-op

In `CourtsScreen`, read `isSignedIn` from `useApp()`. Before haptics and before calling `checkIn`, detect signed-out state and navigate to `/auth` using Expo Router. If you pass an intent parameter, keep it simple, such as `{ next: "check-in", courtId: featuredCourt.id }`, and make `auth.tsx` ignore unknown params safely.

Only play success haptics after `checkIn` returns `{ ok: true }`. On `{ ok: false, reason: "request" }`, show an inline error or non-success haptic if there is already a pattern for error feedback.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` reports no type errors in `CourtsScreen.tsx`.

### Step 3: Gate add-court and local-court writes consistently

In `MapScreen`, read `isSignedIn` and route the FAB to `/auth` when signed out instead of opening `AddCourtModal`. If `AddCourtModal` can submit while auth state changes, also handle an auth-required result from `addCourt` inside the modal.

For any local-court selection UI that calls `setLocalCourt`, use the same pattern: signed-out users get the auth route or a clear sign-in CTA, not a no-op.

**Verify**: `rg -n "if \(!profile\) return" artifacts/mobile/context artifacts/mobile/components artifacts/mobile/app` shows either no remaining user-facing write no-ops or only internal helpers with explicit caller handling.

### Step 4: Document the decided UX in the roadmap

Update `docs/APP_STORE_READINESS.md` decision D2 from pending to decided if the implementation clearly adopts browse-before-login plus gated writes. Add one concise line under Stage 3 or Launch blockers noting signed-out write guardrails are implemented.

**Verify**: `pnpm run typecheck` exits 0.

## Test plan

- Add or update tests only if a test framework already exists by the time this plan is executed. At planning time, no app tests were present.
- Manual verification on device/emulator/web:
  - Signed-out user can browse Explore/Map.
  - Signed-out check-in tap navigates to auth and does not play success haptic.
  - Signed-in check-in still writes through `checkInToCourt` and updates UI.
  - Signed-out add-court FAB navigates to auth.

## Done criteria

- [ ] `pnpm --filter @workspace/mobile run typecheck` exits 0.
- [ ] `pnpm run typecheck` exits 0.
- [ ] Signed-out write controls route to auth or show a clear sign-in CTA.
- [ ] Successful haptics/toasts only fire after successful writes.
- [ ] `plans/README.md` status row for Plan 002 is updated when executed.

## STOP conditions

Stop and report back if:

- There is no existing `/auth` route or Expo Router navigation cannot be imported without a broader navigation refactor.
- Fixing a write gate requires changing database policies.
- Auth route params collide with an existing auth flow in a way that could strand users after sign-in.

## Maintenance notes

Keep signed-out browse behavior and signed-in write behavior as explicit product rules. Future features such as run RSVP, friend requests, game logging, and LocalPlus purchase should reuse the same auth-required result pattern instead of adding more silent no-ops.
