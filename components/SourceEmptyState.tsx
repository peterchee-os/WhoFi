export function SourceEmptyState({
  message,
  onOpenSettings
}: {
  message: string;
  onOpenSettings: () => void;
}) {
  return (
    <section className="panel">
      <div className="source-empty">
        <strong>{message}</strong>
        <button className="text-button" onClick={onOpenSettings} type="button">
          Open Settings
        </button>
      </div>
    </section>
  );
}
