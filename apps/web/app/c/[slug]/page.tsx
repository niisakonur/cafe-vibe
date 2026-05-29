"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { customer, type QueuedTrack, type Track, type NowPlaying, ApiError } from "@/lib/api";
import { getSocket, disconnectSocket } from "@/lib/socket";
import { getCustomerSession, setCustomerSession } from "@/lib/session";

type Tab = "queue" | "search";

export default function CustomerPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug;

  const [cafe, setCafe] = useState<{ id: string; name: string; description: string | null; spotifyConnected: boolean } | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueuedTrack[]>([]);
  const [nowPlaying, setNowPlaying] = useState<NowPlaying>(null);
  const [activeUsers, setActiveUsers] = useState(0);
  const [tab, setTab] = useState<Tab>("queue");
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const toastTimer = useRef<NodeJS.Timeout | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  // 1) Bootstrap: load cafe + ensure session.
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      try {
        const { cafe } = await customer.getCafe(slug);
        if (cancelled) return;
        setCafe(cafe);

        let sid = getCustomerSession(slug);
        if (!sid) {
          const r = await customer.createSession(slug);
          sid = r.sessionId;
          setCustomerSession(slug, sid);
        }
        if (cancelled) return;
        setSessionId(sid);

        const snap = await customer.getQueue(slug, sid);
        if (cancelled) return;
        setQueue(snap.queue);
        setNowPlaying(snap.nowPlaying);
        setActiveUsers(snap.activeUsers);
      } catch (e: any) {
        setError(e?.message || "Could not load cafe.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // 2) Once we have a sessionId, join the socket room and listen for updates.
  useEffect(() => {
    if (!slug || !sessionId) return;
    const socket = getSocket();

    const onConnect = () => {
      socket.emit(
        "join_cafe",
        { cafeSlug: slug, sessionId },
        (resp: any) => {
          if (resp?.ok) {
            setQueue(resp.queue || []);
            setNowPlaying(resp.nowPlaying || null);
            setActiveUsers(resp.activeUsers || 0);
          }
        }
      );
    };
    // Broadcasts carry vote totals but NOT this session's `myVote` — preserve our
    // local vote highlight by merging by URI. New tracks default to myVote=0.
    const onQueueUpdated = (data: { queue: QueuedTrack[] }) => {
      setQueue((prev) => {
        const localMine = new Map(prev.map((t) => [t.uri, t.myVote]));
        return data.queue.map((t) => ({ ...t, myVote: localMine.get(t.uri) ?? 0 }));
      });
    };
    const onNowPlaying = (data: { nowPlaying: NowPlaying }) => setNowPlaying(data.nowPlaying);
    const onActiveUsers = (data: { count: number }) => setActiveUsers(data.count);

    socket.on("connect", onConnect);
    socket.on("queue:updated", onQueueUpdated);
    socket.on("now_playing", onNowPlaying);
    socket.on("active_users", onActiveUsers);

    if (socket.connected) onConnect();

    const heartbeat = setInterval(() => {
      if (socket.connected) socket.emit("heartbeat");
    }, 45_000);

    return () => {
      clearInterval(heartbeat);
      socket.off("connect", onConnect);
      socket.off("queue:updated", onQueueUpdated);
      socket.off("now_playing", onNowPlaying);
      socket.off("active_users", onActiveUsers);
      disconnectSocket();
    };
  }, [slug, sessionId]);

  // Approval voting: a click toggles this session's approval on/off.
  const toggleApprove = useCallback(
    async (trackUri: string) => {
      if (!slug || !sessionId) return;
      setQueue((prev) =>
        prev
          .map((t) => {
            if (t.uri !== trackUri) return t;
            const newVote: 0 | 1 = t.myVote === 1 ? 0 : 1;
            const delta = newVote - t.myVote;
            return { ...t, votes: t.votes + delta, myVote: newVote };
          })
          .sort((a, b) => b.votes - a.votes)
      );
      try {
        const socket = getSocket();
        if (socket.connected) {
          socket.emit("vote", { trackUri, direction: 1 }, (r: any) => {
            if (!r?.ok) showToast(r?.error || "Vote failed");
          });
        } else {
          await customer.vote(slug, sessionId, trackUri, 1);
        }
      } catch (e: any) {
        showToast(e?.message || "Vote failed");
      }
    },
    [slug, sessionId, showToast]
  );

  const handleAdd = useCallback(
    async (track: Track) => {
      if (!slug || !sessionId) return;
      try {
        await customer.addTrack(slug, sessionId, track);
        showToast(`Added: ${track.name}`);
        setTab("queue");
      } catch (e: any) {
        showToast(e?.message || "Could not add track");
      }
    },
    [slug, sessionId, showToast]
  );

  if (loading) {
    return (
      <main className="app-shell">
        <div className="app-shell-body" style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "60vh" }}>
          <span className="spinner" />
        </div>
      </main>
    );
  }

  if (error || !cafe) {
    return (
      <main className="app-shell">
        <div className="app-shell-body">
          <div className="card">
            <h1 className="h2">Couldn't load this cafe</h1>
            <p className="muted">{error || "Cafe not found."}</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-shell-header">
        <div className="row-between">
          <div>
            <div className="label">You're vibing at</div>
            <div className="h2">{cafe.name}</div>
          </div>
          <span className="badge green">
            <span className="np-pulse" />
            {activeUsers} live
          </span>
        </div>
        {!cafe.spotifyConnected && (
          <div className="card" style={{ marginTop: 12, background: "rgba(239,68,68,0.1)", borderColor: "rgba(239,68,68,0.35)" }}>
            <div className="muted">This cafe hasn't connected Spotify yet — searching and queueing won't work.</div>
          </div>
        )}
      </header>

      <div className="app-shell-body">
        {nowPlaying && (
          <div className="now-playing" style={{ marginBottom: 16 }}>
            {nowPlaying.albumArt ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={nowPlaying.albumArt} alt="" />
            ) : (
              <div style={{ width: 72, height: 72, borderRadius: 10, background: "var(--bg-elev-2)" }} />
            )}
            <div>
              <div className="label">
                <span className="np-pulse" /> Now playing
              </div>
              <div className="track-title">{nowPlaying.name}</div>
              <div className="track-artist">{nowPlaying.artist}</div>
            </div>
          </div>
        )}

        {tab === "queue" ? (
          <QueueTab queue={queue} onApprove={toggleApprove} onGoSearch={() => setTab("search")} />
        ) : (
          <SearchTab slug={slug!} onAdd={handleAdd} disabled={!cafe.spotifyConnected} />
        )}
      </div>

      <nav className="bottom-nav">
        <button className={tab === "queue" ? "active" : ""} onClick={() => setTab("queue")}>
          <span className="icon">🎵</span>
          <span>Queue</span>
        </button>
        <button className={tab === "search" ? "active" : ""} onClick={() => setTab("search")}>
          <span className="icon">🔍</span>
          <span>Search</span>
        </button>
      </nav>

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

function QueueTab({
  queue,
  onApprove,
  onGoSearch,
}: {
  queue: QueuedTrack[];
  onApprove: (uri: string) => void;
  onGoSearch: () => void;
}) {
  if (queue.length === 0) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 32 }}>
        <div style={{ fontSize: 36, marginBottom: 8 }}>🎶</div>
        <div className="h2" style={{ marginBottom: 4 }}>The queue is empty</div>
        <div className="muted" style={{ marginBottom: 16 }}>
          Be the first to suggest a song — what should play next?
        </div>
        <button className="btn btn-primary" onClick={onGoSearch}>
          Find a song
        </button>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <div className="label">Up next — tap ▲ on songs you want to hear</div>
      {queue.map((t) => {
        const mine = t.myVote === 1;
        return (
          <div key={t.uri} className="track-row">
            {t.albumArt ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="track-art" src={t.albumArt} alt="" />
            ) : (
              <div className="track-art" />
            )}
            <div style={{ minWidth: 0 }}>
              <div className="track-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {t.name}
              </div>
              <div className="track-artist" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {t.artist}
              </div>
            </div>
            <div className="vote-cluster">
              <span className="vote-count">{t.votes}</span>
              <button
                className={`vote-btn up ${mine ? "active" : ""}`}
                onClick={() => onApprove(t.uri)}
                aria-label={mine ? "Withdraw approval" : "Approve"}
                aria-pressed={mine}
              >
                ▲
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SearchTab({
  slug,
  onAdd,
  disabled,
}: {
  slug: string;
  onAdd: (t: Track) => void;
  disabled: boolean;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounced search
  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    setError(null);
    const handle = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await customer.search(slug, q.trim());
        setResults(r.results);
      } catch (e: any) {
        setError(e instanceof ApiError ? e.message : "Search failed");
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [q, slug]);

  return (
    <div className="stack">
      <input
        className="input"
        placeholder={disabled ? "Search unavailable — Spotify not connected" : "Search Spotify…"}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        disabled={disabled}
        autoFocus
      />
      {searching && (
        <div className="row muted">
          <span className="spinner" /> Searching…
        </div>
      )}
      {error && <div className="card" style={{ color: "var(--danger)" }}>{error}</div>}

      <div className="stack-sm">
        {results.map((t) => (
          <button
            key={t.uri}
            className="track-row"
            style={{ textAlign: "left", border: "1px solid var(--border)", cursor: "pointer", color: "inherit" }}
            onClick={() => onAdd(t)}
          >
            {t.albumArt ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="track-art" src={t.albumArt} alt="" />
            ) : (
              <div className="track-art" />
            )}
            <div style={{ minWidth: 0 }}>
              <div className="track-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {t.name}
              </div>
              <div className="track-artist" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {t.artist}
              </div>
            </div>
            <div className="badge">+ Add</div>
          </button>
        ))}
      </div>
    </div>
  );
}
