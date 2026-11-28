import { decode } from 'next-auth/jwt';
import { connectDb } from '../db/index.js';
import { User } from '../db/models.js';

const SESSION_COOKIES = [
  '__Secure-authjs.session-token',
  'authjs.session-token',
  '__Secure-next-auth.session-token',
  'next-auth.session-token',
];

// JWTs carry the name and picture captured at sign-in. Read the stored profile
// so self-service edits (including a cleared photo) show up without re-login.
async function storedProfile(userId) {
  if (!userId) return null;
  try {
    await connectDb();
    const doc = await User.findById(userId).select('full_name image').lean();
    return doc || null;
  } catch {
    return null;
  }
}

// Decodes the Auth.js JWT session cookie without going through
// getServerSession(), so any route handler can read the caller's identity.
export async function getSessionUser(req) {
  for (const name of SESSION_COOKIES) {
    const token = req.cookies?.get?.(name)?.value;
    if (!token) continue;
    try {
      const payload = await decode({ token, secret: process.env.AUTH_SECRET });
      if (!payload?.email || !payload.uid) continue;
      const profile = await storedProfile(payload.uid);
      return {
        id: payload.uid,
        email: payload.email,
        full_name: profile?.full_name || payload.name || null,
        image: typeof profile?.image === 'string' ? profile.image : (payload.picture || null),
        role: payload.role === 'admin' ? 'admin' : 'user',
      };
    } catch {
      // try the next cookie name
    }
  }
  return null;
}

export function isAdmin(user) {
  return user?.role === 'admin';
}

export function requireUser(user) {
  if (!user) {
    const err = new Error('You must be signed in to do that.');
    err.status = 401;
    throw err;
  }
  return user;
}

export function requireAdmin(user) {
  requireUser(user);
  if (!isAdmin(user)) {
    const err = new Error('You need an admin account to do that.');
    err.status = 403;
    throw err;
  }
  return user;
}
