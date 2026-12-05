import mongoose from 'mongoose';

let connecting = null;
let legacyIndexes = null;

// TEMPORARY: guest emails are allowed to repeat, so the old unique index must
// go. One-time schema cleanup on the first DB access of the process (memoized
// so it also runs when the process was already connected before this shipped).
// Remove this block when the unique { event_id, guest_email } index returns.
function dropLegacyIndexes() {
  if (!legacyIndexes) {
    legacyIndexes = mongoose.connection
      .collection('registrations')
      .dropIndex('event_id_1_guest_email_1')
      .catch(() => {});
  }
  return legacyIndexes;
}

// Lazily created so `next build` (which loads route handlers without env vars)
// never touches the database. Mongoose buffers model calls until connected.
export async function connectDb() {
  if (mongoose.connection.readyState !== 1) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      const err = new Error('MONGODB_URI is not configured.');
      err.status = 500;
      throw err;
    }

    if (!connecting) {
      connecting = mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 }).catch((error) => {
        connecting = null;
        throw error;
      });
    }
    await connecting;
  }

  await dropLegacyIndexes();
  return mongoose.connection;
}

export function getDb() {
  return connectDb();
}
