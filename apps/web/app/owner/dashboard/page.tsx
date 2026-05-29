"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { owner } from "@/lib/api";
import { clearOwnerToken, getOwnerToken } from "@/lib/session";

export default function DashboardPage() {
  return (
    <Suspense fallback={<main className="container" style={{ paddingTop: 48 }}><span className="spinner" /></main>}>
      <DashboardInner />
    </Suspense>
  );
}

type CafeListItem = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  spotifyUserId: string | null;
  spotifyTokenExpiresAt: string | null;
  createdAt: string;
};

type CafeDetail = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  spotifyConnected: boolean;
  spotifyUserId: string | null;
  customerUrl: string;
  qrDataUrl: string;
};

type Analytics = {
  windowDays: number;
  totalPlays: number;
  topTracks: Array<{ uri: string; name: string; artist: string; albumArt: string | null; count: number }>;
  topArtists: Array<{ name: string; count: number }>;
  playsByHour: number[];
};

function DashboardInner() {
  const router = useRouter();
  const search = useSearchParams();
  const [token, setToken] = useState<string | null>(null);
  const [cafes, setCafes] = useState<CafeListItem[]>([]);
  const [selected, setSelected] = useState<CafeDetail | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Bootstrap: read token + handle Spotify callback redirect query.
  useEffect(() => {
    const t = getOwnerToken();
    if (!t) {
      router.replace("/owner/login");
      return;
    }
    setToken(t);
    const sp = search?.get("spotify");
    const cafeId = search?.get("cafeId");
    if (sp === "connected") setBanner("Spotify connected.");
    if (sp === "denied") setBanner("Spotify connection cancelled.");
    if (cafeId) localStorage.setItem("cafe-vibe:selectedCafeId", cafeId);
  }, [router, search]);

  const loadCafes = useCallback(async () => {
    if (!token) return;
    try {
      const { cafes } = await owner.listCafes(token);
      setCafes(cafes);
      const savedId = typeof window !== "undefined" ? localStorage.getItem("cafe-vibe:selectedCafeId") : null;
      const pick = cafes.find((c) => c.id === savedId) || cafes[0];
      if (pick) {
        await loadCafeDetail(pick.id);
      } else {
        setSelected(null);
        setAnalytics(null);
      }
    } catch (e: any) {
      if (e?.status === 401) {
        clearOwnerToken();
        router.replace("/owner/login");
        return;
      }
      setError(e?.message || "Could not load cafes");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const loadCafeDetail = useCallback(
    async (cafeId: string) => {
      if (!token) return;
      try {
        const { cafe } = await owner.getCafe(token, cafeId);
        setSelected(cafe);
        localStorage.setItem("cafe-vibe:selectedCafeId", cafe.id);
        try {
          const a = await owner.getAnalytics(token, cafeId);
          setAnalytics(a);
        } catch {
          setAnalytics(null);
        }
      } catch (e: any) {
        setError(e?.message || "Could not load cafe");
      }
    },
    [token]
  );

  useEffect(() => {
    if (token) loadCafes();
  }, [token, loadCafes]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const { cafe } = await owner.createCafe(token, { name: newName.trim() });
      setNewName("");
      await loadCafes();
      await loadCafeDetail(cafe.id);
    } catch (e: any) {
      setError(e?.message || "Could not create cafe");
    } finally {
      setCreating(false);
    }
  }

  async function onConnectSpotify() {
    if (!token || !selected) return;
    try {
      const { url } = await owner.startSpotifyAuth(token, selected.id);
      window.location.href = url;
    } catch (e: any) {
      setError(e?.message || "Could not start Spotify auth");
    }
  }

  async function onClearQueue() {
    if (!token || !selected) return;
    if (!confirm("Clear the entire live queue for this cafe?")) return;
    try {
      await owner.clearQueue(token, selected.id);
      setBanner("Queue cleared.");
    } catch (e: any) {
      setError(e?.message || "Could not clear queue");
    }
  }

  function onLogout() {
    clearOwnerToken();
    router.replace("/owner/login");
  }

  if (loading) {
    return (
      <main className="container" style={{ paddingTop: 48 }}>
        <span className="spinner" />
      </main>
    );
  }

  return (
    <main>
      <header className="dashboard-header">
        <div>
          <div className="label">Cafe Vibe</div>
          <div className="h2">Owner dashboard</div>
        </div>
        <button className="btn btn-ghost" onClick={onLogout}>
          Sign out
        </button>
      </header>

      <div className="container" style={{ paddingTop: 16 }}>
        {banner && (
          <div className="card" style={{ marginBottom: 12, borderColor: "rgba(34,197,94,0.4)" }}>
            {banner}
          </div>
        )}
        {error && (
          <div className="card" style={{ marginBottom: 12, color: "var(--danger)", borderColor: "rgba(239,68,68,0.4)" }}>
            {error}
          </div>
        )}

        {/* Cafes selector + create */}
        <section className="card stack">
          <div className="row-between">
            <div className="h2">Your cafes</div>
            <span className="badge">{cafes.length}</span>
          </div>

          {cafes.length > 0 && (
            <div className="row" style={{ flexWrap: "wrap" }}>
              {cafes.map((c) => (
                <button
                  key={c.id}
                  className={`btn ${selected?.id === c.id ? "btn-primary" : ""}`}
                  onClick={() => loadCafeDetail(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          <form className="row" style={{ gap: 8 }} onSubmit={onCreate}>
            <input
              className="input"
              placeholder="New cafe name (e.g. Kahve Dünyası Etlik)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button className="btn btn-primary" type="submit" disabled={creating || !newName.trim()}>
              {creating ? "…" : "Add"}
            </button>
          </form>
        </section>

        {selected && (
          <>
            <section className="card stack" style={{ marginTop: 16 }}>
              <div className="row-between">
                <div>
                  <div className="label">Selected</div>
                  <div className="h2">{selected.name}</div>
                  <div className="muted">/{selected.slug}</div>
                </div>
                {selected.spotifyConnected ? (
                  <span className="badge green">Spotify · {selected.spotifyUserId || "connected"}</span>
                ) : (
                  <span className="badge" style={{ color: "var(--danger)", borderColor: "rgba(239,68,68,0.4)" }}>
                    Spotify · not connected
                  </span>
                )}
              </div>

              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <button className="btn btn-primary" onClick={onConnectSpotify}>
                  {selected.spotifyConnected ? "Reconnect Spotify" : "Connect Spotify"}
                </button>
                <a className="btn" href={selected.customerUrl} target="_blank" rel="noreferrer">
                  Open customer view
                </a>
                <button className="btn btn-danger" onClick={onClearQueue}>
                  Clear live queue
                </button>
              </div>
            </section>

            <section className="card stack" style={{ marginTop: 16 }}>
              <div className="h2">Table QR</div>
              <p className="muted" style={{ margin: 0 }}>
                Print this on your tables. Scanning it opens the live queue for this cafe in any phone's browser.
              </p>
              <div className="row" style={{ gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
                <div className="qr-frame">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={selected.qrDataUrl} alt="Cafe QR" width={220} height={220} />
                </div>
                <div className="stack-sm" style={{ minWidth: 0, flex: 1 }}>
                  <div className="label">Customer URL</div>
                  <span className="code-pill" style={{ wordBreak: "break-all" }}>
                    {selected.customerUrl}
                  </span>
                  <button
                    className="btn"
                    onClick={() => {
                      navigator.clipboard.writeText(selected.customerUrl);
                      setBanner("Link copied to clipboard.");
                    }}
                  >
                    Copy link
                  </button>
                  <a className="btn" href={selected.qrDataUrl} download={`${selected.slug}-qr.png`}>
                    Download QR PNG
                  </a>
                </div>
              </div>
            </section>

            <section className="card stack" style={{ marginTop: 16 }}>
              <div className="row-between">
                <div className="h2">Last 14 days</div>
                <span className="badge">{analytics?.totalPlays ?? 0} plays</span>
              </div>
              {analytics && analytics.totalPlays === 0 && (
                <div className="muted">No plays yet. Connect Spotify and let customers queue a few songs to see analytics here.</div>
              )}
              {analytics && analytics.totalPlays > 0 && (
                <div className="grid-2">
                  <div>
                    <div className="label">Top tracks</div>
                    <div className="stack-sm" style={{ marginTop: 8 }}>
                      {analytics.topTracks.map((t) => (
                        <div key={t.uri + t.count} className="track-row" style={{ gridTemplateColumns: "40px 1fr auto" }}>
                          {t.albumArt ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img className="track-art" src={t.albumArt} alt="" style={{ width: 40, height: 40 }} />
                          ) : (
                            <div className="track-art" style={{ width: 40, height: 40 }} />
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div className="track-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {t.name}
                            </div>
                            <div className="track-artist" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {t.artist}
                            </div>
                          </div>
                          <span className="badge">×{t.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="label">Top artists</div>
                    <div className="stack-sm" style={{ marginTop: 8 }}>
                      {analytics.topArtists.map((a) => (
                        <div key={a.name} className="row-between" style={{ padding: "8px 12px", background: "var(--bg-elev)", border: "1px solid var(--border)", borderRadius: 10 }}>
                          <span>{a.name}</span>
                          <span className="badge">×{a.count}</span>
                        </div>
                      ))}
                    </div>

                    <div className="label" style={{ marginTop: 16 }}>Plays by hour</div>
                    <HourChart buckets={analytics.playsByHour} />
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function HourChart({ buckets }: { buckets: number[] }) {
  const max = Math.max(1, ...buckets);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(24, 1fr)", gap: 2, alignItems: "end", height: 80, marginTop: 8 }}>
      {buckets.map((n, h) => (
        <div key={h} title={`${h}:00 — ${n}`} style={{
          height: `${(n / max) * 100}%`,
          background: n === 0 ? "var(--bg-elev-2)" : "linear-gradient(180deg, var(--accent-2), var(--accent))",
          borderRadius: 3,
          minHeight: 2,
        }} />
      ))}
    </div>
  );
}
