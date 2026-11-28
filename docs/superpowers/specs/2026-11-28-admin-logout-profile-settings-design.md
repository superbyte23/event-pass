# Admin logout + user profile settings

Date: 2026-11-28
Status: proposed

## Intent

Two gaps: staff inside the admin area have no way to sign out without first going to the public site, and `/profile` is read-only. Add logout to the admin shell and let a signed-in user edit a couple of their own profile fields.

## Goals

- Sign out reachable from the admin desktop sidebar and the mobile sheet menu.
- `/profile` lets the signed-in user edit full name and photo URL and save them.
- Saved values appear everywhere the name/avatar renders, without a manual reload.

## Non-goals / anti-goals

- No changes to email, role, password, or `default_mail_account_id`.
- No avatar file upload: photo is a URL string, and an empty value clears it.
- No admin editing of other users here; no new dependencies; no changes to global admin settings.

## Constraints

- Views/components use the `db` shim as their only data-access path (`AGENTS.md`).
- Generic `User.update` is admin-only (`src/server/entity-api.js`), so self-service saves need a dedicated endpoint.
- The session is the only source of user identity; the client never sends a user id.
- Server errors return JSON `{ message }` with a proper HTTP status.
- `npm run lint`, `npm run typecheck`, and `npm run build` stay green; build needs no env vars.

## Approaches considered

1. **Extend `/profile` with a session-scoped PATCH — chosen.** Reuses the existing route and auth helper; one new endpoint with a strict two-field whitelist. Identity fields stay locked server-side.
2. **New `/settings` page with browser-local preferences.** No server change, but settings do not follow the user to another device and do not update the profile shown elsewhere.
3. **Reuse `User.update`.** Ruled out: it is admin-only, so ordinary users get a 403.

## Design

### Admin logout

- `src/components/AdminLayout.jsx`: use `useAuth()` and add a Sign out button beside the user row in the desktop sidebar and in `MobileMenu`, following `SiteNav.jsx`'s `logout(false)` + `navigate("/")` pattern so the user lands on the public home page instead of an admin URL. Keep it usable when the sidebar is collapsed.

### Profile settings

- `app/api/profile/route.js`: PATCH reads a JSON body; 401 without a session user. Accepts only `full_name` (string, trimmed, max 100 chars) and `image` (string URL, or empty to clear); ignores every other field, including `role`, `email`, and `id`. Updates the session user's row and returns `{ id, email, full_name, image, role }`. Failures return JSON `{ message }` with the right status.
- `src/api/db.js`: `db.profile.update(data)` through the existing `request()` helper.
- `src/views/Profile.jsx`: add a card with Full name and Photo URL inputs plus a Save button; use the existing toast for success/error. After a successful save call `checkUserAuth()` so the name and avatar refresh across the app. Keep "My tickets" and "Sign out" unchanged.

## Left to builder

Exact labels and spacing, the form's pending/disabled state, and the route handler's internal layout.
