const API_BASE = '/api';

/** @typedef {Error & { status?: number, data?: any }} ApiError */

// ---------------------------------------------------------------------------
// Low-level fetch: same error shape the Base44 SDK threw ({ status, message })
// so existing catch blocks keep working.
// ---------------------------------------------------------------------------
async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    const error = /** @type {ApiError} */ (new Error(data?.message || `Request failed (${response.status}).`));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function query(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

function entityUrl(entity, suffix = '') {
  return `${API_BASE}/entities/${encodeURIComponent(entity)}${suffix}`;
}

function entityApi(entity) {
  return {
    list: (sort, limit) => request(entityUrl(entity, query({ sort, limit }))),
    filter: (filter, sort, limit) =>
      request(entityUrl(entity, query({ filter, sort, limit }))),
    get: (id) => request(entityUrl(entity, `/${encodeURIComponent(id)}`)),
    create: (data) =>
      request(entityUrl(entity), { method: 'POST', body: JSON.stringify({ data }) }),
    bulkCreate: (items) =>
      request(entityUrl(entity), { method: 'POST', body: JSON.stringify({ items }) }),
    update: (id, data) =>
      request(entityUrl(entity, `/${encodeURIComponent(id)}`), {
        method: 'PATCH',
        body: JSON.stringify({ data }),
      }),
    delete: (id) =>
      request(entityUrl(entity, `/${encodeURIComponent(id)}`), { method: 'DELETE' }),
    deleteMany: (filter) =>
      request(entityUrl(entity, query({ filter })), { method: 'DELETE' }),
    // Session-scoped "my" rows for Registration: account registrations plus
    // guest registrations made with the signed-in user's email.
    ...(entity === 'Registration'
      ? { mine: (eventId) => request(`${API_BASE}/my-tickets${query({ event_id: eventId })}`) }
      : {}),
  };
}

// Auth callbacks may arrive with absolute URLs; the SPA only navigates by path.
function toPath(value) {
  if (!value) return '/';
  try {
    const url = new URL(value, window.location.origin);
    return `${url.pathname}${url.search}${url.hash}` || '/';
  } catch {
    return '/';
  }
}

async function signOutRequest() {
  try {
    const csrf = await fetch('/api/auth/csrf', { credentials: 'same-origin' }).then((res) =>
      res.ok ? res.json() : null,
    );
    await fetch('/api/auth/signout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrfToken: csrf?.csrfToken || '' }),
    });
  } catch {
    // best effort — the cookie is cleared server-side or on the next request
  }
}

async function uploadFile({ file }) {
  if (!file) throw new Error('No file provided.');
  const form = new FormData();
  form.append('file', file);
  return request(`${API_BASE}/uploads`, { method: 'POST', body: form });
}

export const db = {
  entities: /** @type {any} */ (
    new Proxy(
      {},
      {
        get: (_target, entity) =>
          typeof entity === 'string' && !entity.startsWith('_')
            ? entityApi(entity)
            : undefined,
      },
    )
  ),

  checkinLogs: {
    list: async (eventId) =>
      (await request(`${API_BASE}/admin/checkin${query({ event_id: eventId })}`))?.logs || [],
  },

  tickets: {
    downloadImage: async (ticketId, format = 'webp') => {
      const response = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(ticketId)}/image?format=${encodeURIComponent(format)}`,
        { credentials: 'same-origin', cache: 'no-store' },
      );
      if (!response.ok) {
        let message = `Could not download ticket (${response.status}).`;
        try {
          const data = await response.json();
          message = data?.message || message;
        } catch {
          // Keep the generic message for non-JSON errors.
        }
        const error = /** @type {ApiError} */ (new Error(message));
        error.status = response.status;
        throw error;
      }
      return response.blob();
    },
  },

  auth: {
    isAuthenticated: async () => {
      try {
        await request(`${API_BASE}/auth/me`);
        return true;
      } catch {
        return false;
      }
    },
    me: () => request(`${API_BASE}/auth/me`),
    // NextAuth v4 only initiates OAuth on POST (with a CSRF token); a plain
    // GET to /api/auth/signin/:provider just bounces back to /login. So this
    // submits a hidden form, exactly like next-auth/react's signIn() does.
    loginWithProvider: async (provider, returnTo) => {
      const csrf = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'same-origin' }).then((res) =>
        res.ok ? res.json() : null,
      );
      if (!csrf?.csrfToken) {
        const error = /** @type {ApiError} */ (new Error('Could not start Google sign-in. Please try again.'));
        error.status = 500;
        throw error;
      }
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = `${API_BASE}/auth/signin/${encodeURIComponent(provider)}`;
      const add = (name, value) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      };
      add('csrfToken', csrf.csrfToken);
      add('callbackUrl', toPath(returnTo));
      document.body.appendChild(form);
      form.submit();
    },
    loginWithCredentials: async (email, password, returnTo) => {
      const { signIn } = await import('next-auth/react');
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });
      if (!result || result.error) {
        const error = /** @type {ApiError} */ (new Error('Invalid admin email or password.'));
        error.status = 401;
        throw error;
      }
      // Full reload so AuthProvider re-runs /api/auth/me with the new session.
      // Admins land in the dashboard; everyone else returns to where they
      // started and is never sent into /admin.
      let target = toPath(returnTo);
      if (target.startsWith('/admin')) target = '/';
      try {
        const me = await request(`${API_BASE}/auth/me`);
        if (me?.role === 'admin') target = '/admin';
      } catch {
        // keep the non-admin target
      }
      window.location.href = target;
    },
    redirectToLogin: (returnTo) => {
      window.location.href = `/login?returnTo=${encodeURIComponent(toPath(returnTo))}`;
    },
    logout: async (redirectTo) => {
      await signOutRequest();
      if (redirectTo) window.location.href = redirectTo;
    },
    resetPasswordRequest: async (...args) => {
      void args;
      throw new Error('Password reset is not enabled for this app.');
    },
    resetPassword: async (...args) => {
      void args;
      throw new Error('Password reset is not enabled for this app.');
    },
  },

  profile: {
    update: (data) =>
      request(`${API_BASE}/profile`, { method: 'PATCH', body: JSON.stringify(data) }),
  },

  admin: {
    eventAdmins: {
      list: (eventId) =>
        request(`${API_BASE}/admin/events/${encodeURIComponent(eventId)}/admins`),
      add: (eventId, data) =>
        request(`${API_BASE}/admin/events/${encodeURIComponent(eventId)}/admins`, {
          method: 'POST',
          body: JSON.stringify({ data }),
        }),
      remove: (eventId, adminId) =>
        request(
          `${API_BASE}/admin/events/${encodeURIComponent(eventId)}/admins/${encodeURIComponent(adminId)}`,
          { method: 'DELETE' },
        ),
    },

    mailBatches: {
      latest: (eventId) =>
        request(`${API_BASE}/admin/events/${encodeURIComponent(eventId)}/mail-batch`),
      start: (eventId, data) =>
        request(`${API_BASE}/admin/events/${encodeURIComponent(eventId)}/mail-batch`, {
          method: 'POST',
          body: JSON.stringify({ data }),
        }),
      get: (eventId, batchId) =>
        request(
          `${API_BASE}/admin/events/${encodeURIComponent(eventId)}/mail-batch/${encodeURIComponent(batchId)}`,
        ),
      process: (eventId, batchId) =>
        request(
          `${API_BASE}/admin/events/${encodeURIComponent(eventId)}/mail-batch/${encodeURIComponent(batchId)}/process`,
          { method: 'POST' },
        ),
      cancel: (eventId, batchId) =>
        request(
          `${API_BASE}/admin/events/${encodeURIComponent(eventId)}/mail-batch/${encodeURIComponent(batchId)}/cancel`,
          { method: 'POST' },
        ),
    },

    mailAccounts: {
      list: () => request(`${API_BASE}/admin/mail-accounts`),
      create: (data) =>
        request(`${API_BASE}/admin/mail-accounts`, {
          method: 'POST',
          body: JSON.stringify({ data }),
        }),
      update: (id, data) =>
        request(`${API_BASE}/admin/mail-accounts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ data }),
        }),
      remove: (id) =>
        request(`${API_BASE}/admin/mail-accounts/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
      setDefault: (id) =>
        request(`${API_BASE}/admin/mail-accounts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ set_default: true }),
        }),
      test: (id, data) =>
        request(`${API_BASE}/admin/mail-accounts/${encodeURIComponent(id)}/test`, {
          method: 'POST',
          body: JSON.stringify({ data }),
        }),
      exportData: () => request(`${API_BASE}/admin/mail-accounts/export`),
      importData: (data, options = {}) =>
        request(`${API_BASE}/admin/mail-accounts/import`, {
          method: 'POST',
          body: JSON.stringify({ data, options }),
        }),
    },
  },

  app: {
    getPublicSettings: () => request(`${API_BASE}/public-settings`),
  },

  integrations: {
    Core: {
      UploadPublicFile: uploadFile,
      UploadFile: uploadFile,
    },
  },
};

export const base44 = db;
export default db;
