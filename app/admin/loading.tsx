// Shown instantly while an admin page loads, so tapping a tab never feels stuck.
export default function AdminLoading() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Loading">
      <div className="h-12 w-full animate-pulse rounded-full bg-black/5" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-36 w-full animate-pulse rounded-3xl bg-black/5" />
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
