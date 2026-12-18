export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); }
}

/** Called when any request answers 401 (login required). */
let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) { onUnauthorized = fn; }

export async function api<T = unknown>(
  method: string, path: string, body?: unknown, opts: { ifMatch?: number; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  // A request that never answers (a stuck proxy or server) must fail, or the caller waits forever and
  // every later save queues behind it ("Saving…" until reload).
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 45_000);
  const signal = !opts.signal ? timeout : typeof AbortSignal.any === "function" ? AbortSignal.any([opts.signal, timeout]) : opts.signal;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (opts.ifMatch !== undefined) headers["if-match"] = String(opts.ifMatch);
  let res: Response;
  try {
    res = await fetch(path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin", cache: "no-store", signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError" && opts.signal?.aborted) throw e;
    throw new ApiError(0, "Offline");
  }
  const text = await res.text();
  let data: unknown = undefined;
  try { data = text ? JSON.parse(text) : undefined; } catch { data = text; }
  // Only the dashboard's own login gate means "sign in"; TickTick also answers 401 when not connected.
  if (res.status === 401 && path !== "/api/login" && (data as { error?: string } | undefined)?.error === "login required") onUnauthorized();
  if (!res.ok) {
    const msg = (data as { error?: string } | undefined)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}

export const get = <T,>(p: string) => api<T>("GET", p);
