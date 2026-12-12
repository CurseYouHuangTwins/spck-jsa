export const USER_ID_COOKIE_NAME = "userId";
const TWO_DAYS_IN_SECONDS = 2 * 24 * 60 * 60;

export function getCookie(name) {
  const cookies = document.cookie ? document.cookie.split(";") : [];
  const prefix = `${name}=`;
  for (const rawCookie of cookies) {
    const cookie = rawCookie.trim();
    if (!cookie.startsWith(prefix)) continue;
    const rawValue = cookie.slice(prefix.length);
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function getUserIdCookie() {
  const value = getCookie(USER_ID_COOKIE_NAME);
  return value && value.trim() ? value.trim() : null;
}

export function setUserIdCookie(userId) {
  const normalized = String(userId ?? "").trim();
  if (!normalized) return;
  const expires = new Date(Date.now() + TWO_DAYS_IN_SECONDS * 1000).toUTCString();
  document.cookie =
    `${USER_ID_COOKIE_NAME}=${encodeURIComponent(normalized)}; ` +
    `max-age=${TWO_DAYS_IN_SECONDS}; expires=${expires}; path=/; SameSite=Lax`;
}

export function clearUserIdCookie() {
  document.cookie =
    `${USER_ID_COOKIE_NAME}=; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax`;
}

export function getCurrentUser() {
  try {
    const raw = localStorage.getItem("currentUser");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function saveAuthSession(user) {
  if (!user || typeof user !== "object") return;
  const cookieValue = user.id != null && String(user.id).trim() !== ""
    ? String(user.id)
    : String(user.username ?? "");
  setUserIdCookie(cookieValue);
  try {
    localStorage.setItem("currentUser", JSON.stringify(user));
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function clearAuthSession() {
  clearUserIdCookie();
  try {
    localStorage.removeItem("currentUser");
  } catch {
    // Ignore storage errors.
  }
}

export function getSafeRedirectUrl(fallback = "index.html") {
  const params = new URLSearchParams(window.location.search);
  const candidate = params.get("redirect");
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (
    !trimmed ||
    trimmed.startsWith("//") ||
    /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}
