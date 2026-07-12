# Plan 001: Restore the mobile typecheck baseline

> **Executor instructions**: Follow this plan step by step. Run every verification command and confirm the expected result before moving to the next step. If anything in the STOP conditions section occurs, stop and report — do not improvise. When done, update the status row for this plan in `plans/README.md`.
>
> **Drift check (run first)**: `git diff --stat 6adc6c5..HEAD -- artifacts/mobile/tsconfig.json artifacts/mobile/app/'(tabs)'/elo.tsx artifacts/mobile/mockup-sandbox pnpm-lock.yaml`
> If any in-scope file changed since this plan was written, compare the Current state excerpts against the live code before proceeding; on a mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: dx
- **Planned at**: commit `6adc6c5`, 2026-07-12

## Why this matters

The repository currently has no green one-command verification baseline: `pnpm run typecheck` fails in the shipping mobile workspace. This blocks safe app improvements because executor agents cannot distinguish newly introduced type errors from pre-existing noise. The failure has two clear roots: the Expo app's `tsconfig` includes the nested Vite mockup sandbox, and the ELO screen uses a web-only `backdropFilter` key inside a React Native `StyleSheet.create` object.

## Current state

- `package.json` defines the root verification command as `pnpm run typecheck`, which runs lib typecheck first and then recursive package typechecks for `artifacts/**` and `scripts`.
- `artifacts/mobile/tsconfig.json` includes every `**/*.ts` and `**/*.tsx` under the mobile package, which pulls in `artifacts/mobile/mockup-sandbox/**` even though that sandbox has its own `package.json` and dependencies.
- `artifacts/mobile/app/(tabs)/elo.tsx` includes `backdropFilter: "blur(12px)" as any` in a React Native `StyleSheet.create` object. TypeScript rejects this because `backdropFilter` is not a valid `ViewStyle`, `TextStyle`, or `ImageStyle` key.
- `docs/PROJECT_STATE.md` already records this exact typecheck status as known debt: about 210 errors from `mockup-sandbox/` plus one `elo.tsx` StyleSheet typing error.

Relevant excerpts at planning time:

```json
// artifacts/mobile/tsconfig.json
"include": [
  "**/*.ts",
  "**/*.tsx",
  ".expo/types/**/*.ts",
  "expo-env.d.ts"
]
```

```tsx
// artifacts/mobile/app/(tabs)/elo.tsx
stickyHeader: {
  position: "absolute",
  top: 0,
  ...
  alignItems: "center",
  backdropFilter: "blur(12px)" as any,
},
```

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Root typecheck | `pnpm run typecheck` | exit 0, no TypeScript errors |
| Mobile typecheck | `pnpm --filter @workspace/mobile run typecheck` | exit 0, no TypeScript errors |
| Git inspection | `git status --short` | only intended files changed |

## Scope

**In scope**:
- `artifacts/mobile/tsconfig.json`
- `artifacts/mobile/app/(tabs)/elo.tsx`
- `docs/PROJECT_STATE.md` only if the typecheck-status note needs refreshing after the fix

**Out of scope**:
- Do not edit `artifacts/mobile/mockup-sandbox/**` source files.
- Do not edit `pnpm-lock.yaml` to solve this plan unless the current branch already intentionally owns lockfile repair.
- Do not install new dependencies.

## Git workflow

- Branch naming convention is not formalized. Use a short branch name like `advisor/001-typecheck-baseline` if creating a branch.
- Existing commit messages are concise imperative or conventional-commit style; use `fix(typecheck): restore mobile baseline`.
- Do not push or open a PR unless instructed.

## Steps

### Step 1: Stop the Expo app tsconfig from typechecking the nested Vite sandbox

Update `artifacts/mobile/tsconfig.json` so the Expo app includes the app files it owns but excludes `mockup-sandbox/**`. Prefer an `exclude` entry so the current broad include remains easy to understand:

```json
"exclude": [
  "mockup-sandbox/**"
]
```

If TypeScript still includes files from `mockup-sandbox`, replace the broad include with explicit mobile-app roots such as `app/**/*.ts`, `app/**/*.tsx`, `components/**/*.ts`, `components/**/*.tsx`, `constants/**/*.ts`, `context/**/*.ts`, `lib/**/*.ts`, `services/**/*.ts`, `server/**/*.js`, and `scripts/**/*.js` as appropriate.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` should no longer report missing Vite/Radix/lucide modules from `artifacts/mobile/mockup-sandbox/**`. It may still fail on the `backdropFilter` error until Step 2 is complete.

### Step 2: Remove the unsupported React Native style key from ELO sticky header

In `artifacts/mobile/app/(tabs)/elo.tsx`, remove `backdropFilter` from `styles.stickyHeader`. The existing `backgroundColor: "rgba(13,13,16,0.92)"` and border already provide the intended dark editorial header treatment from the README design tokens. If a blur is still desired on web later, implement it outside `StyleSheet.create` with a platform-specific web style in a separate plan.

**Verify**: `pnpm --filter @workspace/mobile run typecheck` exits 0.

### Step 3: Refresh docs only if needed

If `docs/PROJECT_STATE.md` still says mobile typecheck currently reports pre-existing errors, update that paragraph to say the baseline is now green and list the exact command that passed. Keep the doc focused; do not rewrite unrelated roadmap content.

**Verify**: `pnpm run typecheck` exits 0 from the repo root.

## Test plan

- No new runtime tests are required for this DX-only baseline plan.
- The regression check is TypeScript itself: the mobile workspace and root workspace typecheck commands must both pass.

## Done criteria

- [ ] `pnpm --filter @workspace/mobile run typecheck` exits 0.
- [ ] `pnpm run typecheck` exits 0.
- [ ] `git status --short` shows only the in-scope files changed.
- [ ] `plans/README.md` status row for Plan 001 is updated when executed.

## STOP conditions

Stop and report back if:

- `artifacts/mobile/tsconfig.json` no longer includes `mockup-sandbox/**` but TypeScript still reports sandbox dependency errors.
- Fixing typecheck requires installing packages or changing `pnpm-lock.yaml`.
- Removing `backdropFilter` reveals additional unrelated app TypeScript errors outside the in-scope files.

## Maintenance notes

A green typecheck baseline is a prerequisite for the rest of the plans. If the mockup sandbox needs its own verification later, wire it as a separate workspace command with its own installed dependency graph instead of letting the Expo app typecheck absorb it accidentally.
