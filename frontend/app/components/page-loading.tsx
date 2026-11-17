export function PageLoading({ label = "Loading page…" }: { label?: string }) {
  return (
    <main
      id="main-content"
      className="page-width session-loading"
      aria-busy="true"
    >
      <div role="status">
        <span className="session-spinner" aria-hidden="true" />
        <span className="visually-hidden">{label}</span>
      </div>
    </main>
  );
}
