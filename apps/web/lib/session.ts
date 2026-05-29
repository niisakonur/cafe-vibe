"use client";

const SESSION_KEY_PREFIX = "cafe-vibe:session:";
const TOKEN_KEY = "cafe-vibe:owner-token";

export function getCustomerSession(slug: string): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(SESSION_KEY_PREFIX + slug);
}

export function setCustomerSession(slug: string, sessionId: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(SESSION_KEY_PREFIX + slug, sessionId);
}

export function getOwnerToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setOwnerToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearOwnerToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
}
