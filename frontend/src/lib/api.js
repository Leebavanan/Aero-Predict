const BASE = "/api";
const cache = new Map();

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

function errorMessageFromBody(body, fallback) {
  if (!body) return fallback;
  const detail = body.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const location = Array.isArray(item.loc) ? item.loc.filter((part) => part !== "body").join(".") : "";
        return location ? `${location}: ${item.msg}` : item.msg;
      })
      .join(" · ");
  }
  return fallback;
}

async function request(path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("Could not reach the AeroPredict API. Make sure the backend server is running.", 0);
  }
  let payload = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    throw new ApiError(
      errorMessageFromBody(payload, `Request failed with status ${response.status}`),
      response.status,
    );
  }
  return payload;
}

function cachedGet(cacheKey, path, params) {
  if (cache.has(cacheKey)) return Promise.resolve(cache.get(cacheKey));
  return request(`${path}${buildQuery(params)}`).then((payload) => {
    cache.set(cacheKey, payload);
    return payload;
  });
}

function stableKey(params = {}) {
  return JSON.stringify(Object.keys(params).sort().map((key) => [key, params[key] ?? ""]));
}

export const api = {
  health: () => cachedGet("health", "/health"),
  overview: () => cachedGet("overview", "/overview"),
  model: () => cachedGet("model", "/model"),
  engines: (params = {}) => cachedGet(`engines:${stableKey(params)}`, "/engines", params),
  engine: (engineId) => cachedGet(`engine:${engineId}`, `/engines/${encodeURIComponent(engineId)}`),
  maintenance: (params = {}) => cachedGet(`maintenance:${stableKey(params)}`, "/maintenance", params),
  twinOptions: () => cachedGet("twinOptions", "/twin/options"),
  scenario: (payload, signal) => request("/scenario", { method: "POST", body: payload, signal }),
  twinRun: (payload, signal) => request("/twin/run", { method: "POST", body: payload, signal }),
  clearCache: () => cache.clear(),
};
