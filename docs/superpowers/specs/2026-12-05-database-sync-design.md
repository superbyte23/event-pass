# Local ↔ online database sync (future work)

## Intent

Work happens on an offline/local MongoDB; the Vercel deployment holds the public
copy used to publish tickets. Data has to travel both ways: local edits and new
registrations go up before tickets are distributed, and online sign-ups/check-ins
come down before the event so one database is authoritative at the door.

Today the only path is CSV. It now preserves `qr_token`, but it does not preserve
`_id`, `user_id`, check-in state, or check-in history, and a CSV import resets
status to `confirmed`. A real sync must copy those fields too.

## Key constraint

The deployed app cannot reach a MongoDB running on the offline machine. Only the
local machine can initiate a sync: it connects out to Atlas and merges both
directions. Nothing runs inside Vercel; no new env vars are needed there.

## Decisions (confirmed)

- Runs on the local machine, automatically when the local app is running and
  Atlas is reachable. Manual command still available.
- Sync only `events`, `registrations`, `checkinlogs`.
  Do **not** sync `users`, `settings`, `mailaccounts`, `maillogs`, `mailbatches`:
  mail account passwords are encrypted with `MAIL_CREDENTIALS_KEY`, which may
  differ between local and Vercel, and copying them would break sending.
- Never delete. A row deleted on one side is not deleted on the other.
- No fuzzy dedupe. The same person entered separately on both sides gets two
  rows because their `qr_token`s differ.

## Proposed design

### Configuration (local `.env.local` only)

```
SYNC_ONLINE_URI=mongodb+srv://...
SYNC_AUTO=1
```

`MONGODB_URI` stays the local database. Atlas must allow the local machine's IP
(or a broader rule such as `0.0.0.0/0`) for the connection to succeed at a venue.

### Trigger

- `instrumentation.js` `register()` starts a loop only when `SYNC_AUTO=1` and
  `SYNC_ONLINE_URI` is set, and only when not running on Vercel.
- Retry every 30 seconds while offline; after a successful sync, run again every
  2 minutes. Never block the app or stack up overlapping runs.
- `npm run db:sync -- --dry-run` previews, `npm run db:sync` runs once now.

### Merge engine (`src/server/db-sync.js`)

Two short-lived connections (local + online), raw collections (so copied
`_id`/`updated_date` values are preserved verbatim).

- **Events**: identity is `slug` (unique in both DBs). When the same event has a
  different `_id` on each side, keep each side's id and build a source-id →
  target-id map for registrations. New events are inserted with the source id.
- **Registrations**: identity is `qr_token` (required on every row), scoped by
  the event-id map above. Insert missing rows. For a matched pair:
  - `status`, `checked_in_at`, `checked_in_by`, `check_in_method` come from the
    side with the later `checked_in_at`.
  - `email_status`, `email_sent_at`, `email_error`, `email_attempts` come from
    the side with the later `email_sent_at`.
  - Other fields come from the side with the later `updated_date`.
- **CheckInLog**: append-only union by `_id`; remap `registration_id` through
  the token → target-id map built while merging registrations.
- Print a per-collection summary (`inserted / updated / unchanged`) and log
  connection failures without throwing into the request path.

### Schema change

Add `updated_date` to `Event` and `Registration` via Mongoose timestamps with
`createdAt: false` (keep the existing `created_date` field untouched). Without
it, "which side is newer" cannot be answered for profile edits.

## Files (when implemented)

- Create `src/server/db-sync.js`, `instrumentation.js`, `scripts/db-sync.mjs`.
- Modify `src/db/models.js` (`updated_date` on Event/Registration),
  `package.json` (`db:sync` script), `.env.example`, `README.md`.
- No new dependencies.

## Verification (when implemented)

- Run the CLI against two throwaway local databases and assert: different ids
  for the same slug/token merge into one row on each side, a check-in made on
  one side appears on the other, check-in logs union, deletions do not remove
  rows, and a dry run writes nothing.
- `npm run lint`, `npm run typecheck`, `npm run build` stay green; build must not
  need `SYNC_ONLINE_URI`.

## Open questions

- 2-minute interval may need tuning once real traffic is known.
- What to do if the same event exists with different slugs on each side (no
  automatic match; treated as two events).
- Whether to add an admin-visible "last sync" status page later.
