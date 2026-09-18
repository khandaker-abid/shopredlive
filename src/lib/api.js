const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8000';

const cache = new Map();
const CACHE_TTL = 60000;

// Session token issued by /api/auth/login and /api/auth/register. AuthContext
// owns persistence; this module only holds the current value and attaches it.
let authToken = null;

export function setAuthToken(token) {
  authToken = token || null;
}

export function getAuthToken() {
  return authToken;
}

// Only send the token to our own backends, never to third-party URLs.
export function shouldAttachAuth(url) {
  if (typeof url !== 'string') return false;
  return url.startsWith(BACKEND_URL) || url.startsWith('/api/');
}

export function withAuthHeaders(url, headers) {
  const merged = new Headers(headers || undefined);
  if (authToken && shouldAttachAuth(url) && !merged.has('Authorization')) {
    merged.set('Authorization', `Bearer ${authToken}`);
  }
  return merged;
}

// Components still call fetch() against BACKEND_URL directly. Wrap the global
// fetch once so those requests carry the session token without touching every
// call site.
export function installAuthFetch() {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  if (window.fetch.__shopredliveAuth) return;
  const originalFetch = window.fetch.bind(window);
  const authFetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url;
    if (!authToken || !shouldAttachAuth(url)) return originalFetch(input, init);
    const baseHeaders = init.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined);
    return originalFetch(input, { ...init, headers: withAuthHeaders(url, baseHeaders) });
  };
  authFetch.__shopredliveAuth = true;
  window.fetch = authFetch;
}

async function cachedFetch(url, options = {}) {
  // Responses can be user-specific, so cache per token.
  const cacheKey = authToken ? `${url}#${authToken.slice(-12)}` : url;
  const cached = cache.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const authHeader = authToken && shouldAttachAuth(url) ? { Authorization: `Bearer ${authToken}` } : {};
  const response = await fetch(url, {
    ...options,
    headers: { 'Accept': 'application/json', ...authHeader, ...(options.headers || {}) }
  });

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const data = await response.json();
  cache.set(cacheKey, { data, timestamp: Date.now() });

  return data;
}

export function clearCache(pattern) {
  if (!pattern) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.includes(pattern)) {
      cache.delete(key);
    }
  }
}

export async function fetchProducts(page = 1, limit = 20) {
  return cachedFetch(`${BACKEND_URL}/products?page=${page}&limit=${limit}`);
}

export async function searchProducts(params) {
  const searchParams = new URLSearchParams(params);
  return cachedFetch(`${BACKEND_URL}/products/search?${searchParams.toString()}`);
}

export async function fetchProductById(id) {
  return cachedFetch(`${BACKEND_URL}/product/${id}`);
}

export async function fetchCategories() {
  return cachedFetch(`${BACKEND_URL}/categories`);
}

export async function fetchUser(id) {
  return cachedFetch(`${BACKEND_URL}/user/${id}`);
}

export async function fetchConversations(userId) {
  return cachedFetch(`${BACKEND_URL}/conversations/${userId}`);
}

export async function fetchNotifications(userId) {
  return cachedFetch(`${BACKEND_URL}/notifications/${userId}`);
}

export async function fetchOrders(userId) {
  return cachedFetch(`${BACKEND_URL}/orders/user/${userId}`);
}

export async function fetchReviews(userId) {
  return cachedFetch(`${BACKEND_URL}/reviews/user/${userId}`);
}

export async function fetchOffers(userId) {
  return cachedFetch(`${BACKEND_URL}/offers/user/${userId}`);
}

export { BACKEND_URL, cachedFetch };
