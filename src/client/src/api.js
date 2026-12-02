import React from 'react';

let csrfToken = null;

export async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    if (!csrfToken) {
      const session = await fetch('/api/auth/session', { credentials: 'same-origin' });
      if (session.ok) csrfToken = (await session.json()).csrfToken || null;
    }
    if (csrfToken) headers.set('x-csrf-token', csrfToken);
    if (!headers.has('idempotency-key')) headers.set('idempotency-key', crypto.randomUUID());
  }
  const response = await fetch(path, { ...options, method, headers, credentials: 'same-origin' });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  if (payload.csrfToken) csrfToken = payload.csrfToken;
  return payload;
}

export const formatUsd = (cents = 0) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2
}).format((Number.isSafeInteger(cents) ? cents : 0) / 100);

export const formatDate = (value) => value ? new Date(value).toLocaleString() : '—';

export const useResource = (path) => {
  const [state, setState] = React.useState({ data: null, error: null, loading: true });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setState((s) => ({ ...s, loading: true }));
    api(path).then((data) => active && setState({ data, error: null, loading: false }))
      .catch((error) => active && setState({ data: null, error, loading: false }));
    return () => { active = false; };
  }, [path, tick]);
  return { ...state, refetch: () => setTick((t) => t + 1) };
};
