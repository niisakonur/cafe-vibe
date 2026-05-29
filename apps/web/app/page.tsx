import Link from "next/link";

export default function Landing() {
  return (
    <main className="app-shell">
      <div className="app-shell-body" style={{ paddingBottom: 16 }}>
        <div className="stack" style={{ marginTop: 32 }}>
          <span className="badge">QR · WebSockets · Spotify API</span>
          <h1 className="h1" style={{ fontSize: 32 }}>
            Cafe Vibe
          </h1>
          <p className="muted" style={{ fontSize: 16 }}>
            The cafe's music, decided by the room. Customers scan the table QR, suggest songs
            from Spotify, and upvote what plays next — live, no app install.
          </p>
        </div>

        <div className="stack" style={{ marginTop: 32 }}>
          <Link href="/owner/register" className="btn btn-primary" style={{ width: "100%" }}>
            I run a cafe — get started
          </Link>
          <Link href="/owner/login" className="btn btn-ghost" style={{ width: "100%" }}>
            Owner sign in
          </Link>
        </div>

        <div className="card" style={{ marginTop: 32 }}>
          <div className="label">For customers</div>
          <div className="muted" style={{ marginTop: 8 }}>
            Just scan the QR on your table. No accounts, no installs.
          </div>
        </div>

        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Under the hood</div>
          <ul style={{ margin: "8px 0 0", paddingLeft: 20, color: "var(--text-dim)" }}>
            <li>Node.js + Socket.io rooms (one per cafe)</li>
            <li>Redis sorted sets for live vote scoring</li>
            <li>Spotify OAuth 2.0 with auto-refresh middleware</li>
            <li>PostgreSQL + Prisma for cafes & play history</li>
            <li>Next.js mobile-first PWA</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
