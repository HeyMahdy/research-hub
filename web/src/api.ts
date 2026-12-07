// Small JSON client for the local API. Tracks in-flight saves so list pages can
// wait for them before fetching (nothing typed is ever shown stale or lost).
const inflight = new Set<Promise<unknown>>();

export function trackSave<T>(p: Promise<T>): Promise<T> {
  inflight.add(p);
  p.finally(() => inflight.delete(p)).catch(() => {});
  return p;
}
export async function settled() {
  while (inflight.size) await Promise.allSettled([...inflight]);
}

async function req<T>(method: string, url: string, body?: unknown, opts: { keepalive?: boolean } = {}): Promise<T> {
  const init: RequestInit = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
  }
  if (opts.keepalive && typeof init.body === 'string' && init.body.length < 60000) init.keepalive = true;
  const r = await fetch('/api' + url, init);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as { error?: string }).error || `Request failed (${r.status})`);
  return data as T;
}

export const api = {
  get: <T>(url: string) => req<T>('GET', url),
  post: <T>(url: string, body?: unknown) => req<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => req<T>('PUT', url, body ?? {}),
  patch: <T>(url: string, body?: unknown, opts?: { keepalive?: boolean }) => req<T>('PATCH', url, body ?? {}, opts),
  del: <T>(url: string) => req<T>('DELETE', url),
};

export async function uploadImage(file: File): Promise<{ url: string; file_name: string }> {
  const fd = new FormData();
  fd.append('file', file, file.name || 'image.png');
  return trackSave(req('POST', '/images', fd));
}
