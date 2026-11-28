# Admin Logout + Profile Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add sign-out to the admin shell and let a signed-in user edit their own full name and photo URL from `/profile`, with changes visible immediately.

**Architecture:** A session-scoped `PATCH /api/profile` writes only two whitelisted fields through a small server service; `getSessionUser()` prefers the stored profile over the JWT so the new values appear on the next auth refresh. The `db` shim is the UI's only data path. Admin logout reuses the existing `useAuth().logout(false)` + client navigate pattern.

**Tech Stack:** Next.js 16 route handlers, React 19, react-router SPA, Mongoose, Tailwind/shadcn-style UI, plain Node assert script (no test runner).

**Spec:** `docs/superpowers/specs/2026-11-28-admin-logout-profile-settings-design.md`

## Global Constraints

- No dependency changes.
- Views/components use the `db` shim as their only data-access path.
- The session is the only source of user identity; the client never supplies a user id.
- `role`, `email`, `id`, and `default_mail_account_id` are never writable through this endpoint.
- Server errors return JSON `{ message }` with a proper HTTP status.
- `npm run lint`, `npm run typecheck`, and `npm run build` stay green; build needs no env vars.
- Work in `C:\envkit\projects\event-pass` on `main` (user direction: "for now on, work only in main").

## Review Focus

- Unauthenticated PATCH must return 401 and must not touch the database — pinned by Task 1's `getSessionUser`/`status: 401` assertions.
- A body containing `role: 'admin'`, `email`, or `id` must have those keys dropped — pinned by Task 1's `validateProfilePatch` deep-equality assertion.
- Over-long `full_name` or non-string `image` must be rejected with a 400-class error instead of a Mongo cast error — pinned by Task 1's two `assert.throws` calls.
- A saved `full_name` must not be shadowed by the old name in the Auth.js JWT — pinned by Task 1's session source assertion.
- Clearing the photo URL must win over a Google `picture` claim — pinned by Task 1's `typeof profile?.image === 'string'` assertion.
- Admin logout must land on `/` rather than leaving a signed-out user on an admin URL — pinned by Task 3's `logout(false)` + `navigate("/")` assertions.

---

### Task 1: Profile service, session read-through, and PATCH route

**Files:**
- Create: `src/server/profile.js`
- Create: `app/api/profile/route.js`
- Modify: `src/server/session.js:12-48`
- Test: `C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs` (throwaway)

**Interfaces:**
- Consumes: `getSessionUser(request)` from `src/server/session.js` (returns `{ id, email, full_name, image, role }` or null); `connectDb()` and `User` from `src/db`.
- Produces: `validateProfilePatch(body)` → `{ full_name?: string, image?: string }`, throwing an `Error` with `.status = 400` for invalid values; `updateOwnProfile(userId, patch)` → `{ id, email, full_name, image, role }`, throwing with `.status = 404` if the user is missing. `PATCH /api/profile` consumes the JSON body `{ full_name?, image? }`.

- [ ] **Step 1: Commit the approved design doc**

```bash
git add docs/superpowers/specs/2026-11-28-admin-logout-profile-settings-design.md
git commit -m "docs: admin logout and profile settings design"
```

- [ ] **Step 2: Write the failing assertions**

Create `C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs` with:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateProfilePatch } from 'file:///C:/envkit/projects/event-pass/src/server/profile.js';

const ROOT = 'C:/envkit/projects/event-pass/';
assert.deepEqual(
  validateProfilePatch({ full_name: '  Ada Lovelace  ', image: 'https://x/y.png', role: 'admin', email: 'evil@x.com', id: 'other' }),
  { full_name: 'Ada Lovelace', image: 'https://x/y.png' },
);
assert.deepEqual(validateProfilePatch({ image: '' }), { image: '' });
assert.throws(() => validateProfilePatch({ full_name: 'x'.repeat(101) }), /100/);
assert.throws(() => validateProfilePatch({ image: 42 }), /image/);

const session = readFileSync(`${ROOT}src/server/session.js`, 'utf8');
assert.match(session, /full_name: profile\?\.full_name \|\| payload\.name/);
assert.match(session, /typeof profile\?\.image === 'string'/);

const route = readFileSync(`${ROOT}app/api/profile/route.js`, 'utf8');
assert.match(route, /getSessionUser\(request\)/);
assert.match(route, /status: 401/);
assert.match(route, /validateProfilePatch/);
assert.match(route, /updateOwnProfile/);
```

Run: `node C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs`
Expected: FAIL (module `src/server/profile.js` does not exist).

- [ ] **Step 3: Implement `src/server/profile.js`**

`validateProfilePatch(body)`: accept only `full_name` and `image`. If `full_name` is present it must be a string that trims to 1–100 chars; store the trimmed value. If `image` is present it must be a string of at most 2048 chars; store the trimmed value (empty string is valid and clears the photo). Ignore every other key. Throw `Error` with `.status = 400` and a message naming the bad field for invalid input.

`updateOwnProfile(userId, patch)`: `await connectDb()`, then `User.findByIdAndUpdate(userId, patch, { new: true, runValidators: true })`. If null, throw `Error('User not found.')` with `.status = 404`. Return `{ id: doc._id.toString(), email: doc.email, full_name: doc.full_name ?? null, image: doc.image ?? null, role: doc.role === 'admin' ? 'admin' : 'user' }`.

- [ ] **Step 4: Implement `PATCH` in `app/api/profile/route.js`**

Follow `app/api/auth/me/route.js`: `export const dynamic = 'force-dynamic'`. Call `getSessionUser(request)`; if null return `NextResponse.json({ message: 'Authentication required.' }, { status: 401 })`. Parse `await request.json()` (invalid JSON → 400), call `validateProfilePatch`, call `updateOwnProfile(user.id, patch)`, return the result as JSON. Wrap handler logic in try/catch returning `NextResponse.json({ message: error?.message || 'Request failed.' }, { status: error?.status || 500 })`. Do not read `user.id` or any identity field from the body.

- [ ] **Step 5: Make the session prefer stored profile values**

In `src/server/session.js`, replace `storedProfileImage(userId)` with `storedProfile(userId)` that selects `'full_name image'` and returns the lean doc or null. In `getSessionUser`, call it once and use `full_name: profile?.full_name || payload.name || null` and `image: typeof profile?.image === 'string' ? profile.image : (payload.picture || null)`. Keep the existing cookie loop, decode and error handling unchanged.

- [ ] **Step 6: Run the assertions to GREEN**

Run: `node C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs`
Expected: PASS (all assertions).

- [ ] **Step 7: Verify and commit**

Run: `npm run lint`, `npm run typecheck`, `npm run build`, `git diff --check`.
Commit: `git add app/api/profile/route.js src/server/profile.js src/server/session.js` then `git commit -m "feat: add session-scoped profile update endpoint"`.

### Task 2: Shim method and editable profile page

**Files:**
- Modify: `src/api/db.js:231-233`
- Modify: `src/views/Profile.jsx:1-58`
- Test: `C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs` (append)

**Interfaces:**
- Consumes: `db.profile.update({ full_name?: string, image?: string })` → `{ id, email, full_name, image, role }` (this task); `checkUserAuth()` from `useAuth()` (Task 1's server change makes it return stored values).
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Append failing assertions**

Append to the assert script:

```js
const shim = readFileSync(`${ROOT}src/api/db.js`, 'utf8');
assert.match(shim, /profile:\s*\{\s*update:/);
assert.match(shim, /\$\{API_BASE\}\/profile/);
const profile = readFileSync(`${ROOT}src/views/Profile.jsx`, 'utf8');
assert.match(profile, /db\.profile\.update/);
assert.match(profile, /checkUserAuth\(\)/);
assert.match(profile, /Photo URL/);
assert.match(profile, /Full name/);
```

Run: `node C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs`
Expected: FAIL on the `profile:` shim assertion.

- [ ] **Step 2: Add `db.profile.update`**

In `src/api/db.js`, insert a `profile` key between `auth` and `admin` in the exported `db` object: `profile: { update: (data) => request(\`${API_BASE}/profile\`, { method: 'PATCH', body: JSON.stringify(data) }) }`. Keep all other shim methods unchanged.

- [ ] **Step 3: Add the editable settings card to `src/views/Profile.jsx`**

Destructure `checkUserAuth` from `useAuth()`. Add `useState` for `fullName` and `image`, initialized from `user`, plus a `useEffect` that re-syncs them when `user?.full_name` or `user?.image` changes. Add a `saving` flag. Render a second `Card` after the existing one with `Label` + `Input` for "Full name" and "Photo URL", a "Save changes" `Button` that is disabled while saving, and a success/error `toast` from `@/components/ui/use-toast`. On submit call `db.profile.update({ full_name: fullName, image })`, then `await checkUserAuth()` so the header/avatar refresh, then toast success; on failure toast with `e?.message`. Keep "My tickets" and "Sign out" exactly as they are.

- [ ] **Step 4: Run assertions to GREEN**

Run: `node C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs`
Expected: PASS.

- [ ] **Step 5: Verify and commit**

Run: `npm run lint`, `npm run typecheck`, `npm run build`, `git diff --check`.
Commit: `git add src/api/db.js src/views/Profile.jsx` then `git commit -m "feat: let users edit their profile settings"`.

### Task 3: Logout in the admin shell

**Files:**
- Modify: `src/components/AdminLayout.jsx:1-137`
- Test: `C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs` (append)

**Interfaces:**
- Consumes: `logout(shouldRedirect)` from `useAuth()`; `useNavigate` already imported in `AdminLayout.jsx`.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Append failing assertions**

```js
const layout = readFileSync(`${ROOT}src/components/AdminLayout.jsx`, 'utf8');
assert.match(layout, /const \{[^}]*\blogout\b[^}]*\} = useAuth\(\)/);
assert.match(layout, /logout\(false\)/);
assert.match(layout, /navigate\("\/"\)/);
assert.match(layout, /Log out|Sign out/);
```

Run: `node C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs`
Expected: FAIL on the `logout(false)` assertion.

- [ ] **Step 2: Add logout to both menus**

In `src/components/AdminLayout.jsx`, add `LogOut` to the lucide import. In `MobileMenu`, destructure `logout` from `useAuth()` and add `handleLogout = () => { logout(false); navigate("/"); }`; render a "Log out" button in the user row at lines 50-53. In `AdminLayout`, destructure `logout` too, add the same handler, and render a "Log out" button in the desktop sidebar footer at lines 99-109, using the existing `COLLAPSED_LABEL` tooltip pattern when `sidebarCollapsed` is true. Do not change `LINKS`, the collapse toggle, or any admin route.

- [ ] **Step 3: Run assertions to GREEN**

Run: `node C:\Users\Windows\AppData\Local\Temp\opencode\profile-settings-assert.mjs`
Expected: PASS.

- [ ] **Step 4: Verify and commit**

Run: `npm run lint`, `npm run typecheck`, `npm run build`, `git diff --check`.
Commit: `git add src/components/AdminLayout.jsx` then `git commit -m "feat: add logout to admin sidebar and mobile menu"`.
