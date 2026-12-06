// Own boundary so navigating from search shows this immediately; the root loading.tsx is already revealed by then.
export default function Loading(){return <div className="page" role="status" aria-label="Loading"><div className="skeleton"/><div className="skeleton"/><p>Gathering the available evidence…</p></div>;}
