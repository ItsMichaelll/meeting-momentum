export function PageLoading({ label = "Loading page…" }: { label?: string }) {
  return (
    <main id="main-content" className="page-width session-loading">
      <div className="session-loading-status" role="status">
        <span className="session-spinner" aria-hidden="true" />
        <span>{label}</span>
      </div>
    </main>
  );
}
