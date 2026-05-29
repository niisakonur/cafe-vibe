const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export type Track = {
  uri: string;
  name: string;
  artist: string;
  albumArt: string | null;
  durationMs?: number;
};

export type QueuedTrack = Track & {
  votes: number;
  /** 0 = this session has not approved; 1 = approved. Downvotes were removed in favor of approval voting. */
  myVote: 0 | 1;
  addedBy?: string;
  addedAt?: number;
};

export type NowPlaying = (Track & { progressMs?: number; isPlaying?: boolean }) | null;

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  opts: RequestInit & { token?: string } = {}
): Promise<T> {
  const { token, headers, ...rest } = opts;
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers || {}),
    },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new ApiError(body?.error || res.statusText, res.status, body?.details);
  }
  return body as T;
}

// --- Auth ---
export const auth = {
  register: (data: { email: string; password: string; displayName?: string }) =>
    request<{ owner: any; token: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  login: (data: { email: string; password: string }) =>
    request<{ owner: any; token: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(data),
    }),
};

// --- Owner ---
export const owner = {
  listCafes: (token: string) =>
    request<{ cafes: any[] }>("/api/owner/cafes", { token }),
  createCafe: (token: string, data: { name: string; description?: string }) =>
    request<{ cafe: any }>("/api/owner/cafes", {
      method: "POST",
      token,
      body: JSON.stringify(data),
    }),
  getCafe: (token: string, id: string) =>
    request<{ cafe: any }>(`/api/owner/cafes/${id}`, { token }),
  startSpotifyAuth: (token: string, cafeId: string) =>
    request<{ url: string }>(`/api/spotify/authorize?cafeId=${encodeURIComponent(cafeId)}`, {
      token,
    }),
  clearQueue: (token: string, cafeId: string) =>
    request<{ ok: boolean }>(`/api/owner/cafes/${cafeId}/queue/clear`, {
      method: "POST",
      token,
    }),
  getAnalytics: (token: string, cafeId: string) =>
    request<{
      windowDays: number;
      totalPlays: number;
      topTracks: Array<{ uri: string; name: string; artist: string; albumArt: string | null; count: number }>;
      topArtists: Array<{ name: string; count: number }>;
      playsByHour: number[];
    }>(`/api/owner/cafes/${cafeId}/analytics`, { token }),
};

// --- Customer ---
export const customer = {
  getCafe: (slug: string) =>
    request<{ cafe: { id: string; name: string; slug: string; description: string | null; spotifyConnected: boolean } }>(
      `/api/cafes/${encodeURIComponent(slug)}`
    ),
  createSession: (slug: string) =>
    request<{ sessionId: string }>(`/api/cafes/${encodeURIComponent(slug)}/session`, { method: "POST" }),
  search: (slug: string, q: string) =>
    request<{ results: Track[] }>(`/api/cafes/${encodeURIComponent(slug)}/search?q=${encodeURIComponent(q)}`),
  getQueue: (slug: string, sessionId: string) =>
    request<{ queue: QueuedTrack[]; nowPlaying: NowPlaying; activeUsers: number }>(
      `/api/cafes/${encodeURIComponent(slug)}/queue?sessionId=${encodeURIComponent(sessionId)}`
    ),
  addTrack: (slug: string, sessionId: string, track: Track) =>
    request<{ queue: QueuedTrack[] }>(`/api/cafes/${encodeURIComponent(slug)}/queue`, {
      method: "POST",
      body: JSON.stringify({ sessionId, track }),
    }),
  /** Approval voting: a call toggles the session's +1 on/off. `direction` is always 1. */
  vote: (slug: string, sessionId: string, trackUri: string, direction: 1 = 1) =>
    request<{ votes: number; queue: QueuedTrack[] }>(`/api/cafes/${encodeURIComponent(slug)}/vote`, {
      method: "POST",
      body: JSON.stringify({ sessionId, trackUri, direction }),
    }),
};

export const API_BASE = API_URL;
