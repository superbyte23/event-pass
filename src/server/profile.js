// Self-service profile edits. Only the two whitelisted fields reach Mongo;
// identity and role stay owned by the auth provider and admin tooling.

import { connectDb } from '../db/index.js';
import { User } from '../db/models.js';

export function validateProfilePatch(body) {
  const input = body && typeof body === 'object' ? body : {};
  const patch = {};

  if (input.full_name !== undefined) {
    if (typeof input.full_name !== 'string') {
      const err = new Error('full_name must be a string.');
      err.status = 400;
      throw err;
    }
    const name = input.full_name.trim();
    if (!name || name.length > 100) {
      const err = new Error('full_name must be between 1 and 100 characters.');
      err.status = 400;
      throw err;
    }
    patch.full_name = name;
  }

  if (input.image !== undefined) {
    if (typeof input.image !== 'string') {
      const err = new Error('image must be a URL string.');
      err.status = 400;
      throw err;
    }
    const value = input.image.trim();
    if (value) {
      // Ticket rendering fetches this URL server-side, so keep it public http(s).
      let url;
      try {
        url = new URL(value);
      } catch {
        url = null;
      }
      const host = url?.hostname.toLowerCase() || '';
      const blockedHost =
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
        host.startsWith('[');
      if (!url || value.length > 2048 || !/^https?:$/.test(url.protocol) || blockedHost) {
        const err = new Error('image must be an http(s) URL on a public host.');
        err.status = 400;
        throw err;
      }
    }
    patch.image = value;
  }

  return patch;
}

export async function updateOwnProfile(userId, patch) {
  await connectDb();
  const doc = await User.findByIdAndUpdate(userId, patch, { new: true, runValidators: true }).lean();
  if (!doc) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }
  return {
    id: doc._id.toString(),
    email: doc.email,
    full_name: doc.full_name ?? null,
    image: doc.image ?? null,
    role: doc.role === 'admin' ? 'admin' : 'user',
  };
}
