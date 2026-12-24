import type { StorageProblem } from '../utils/storage';

interface StorageBannerProps {
  problem: StorageProblem;
  onExport: () => void;
  onDownloadRaw: (raw: string) => void;
}

export function StorageBanner({ problem, onExport, onDownloadRaw }: StorageBannerProps) {
  const unsaved = problem.kind === 'unsaved';
  return (
    <div className="storage-banner" role="alert">
      <span>
        {unsaved
          ? "Your latest changes aren't saved: this browser's storage is full or blocked. Export before closing."
          : "Some saved data was damaged and couldn't be read. Download it before going on."}
      </span>
      <button className="banner-btn" onClick={() => unsaved ? onExport() : onDownloadRaw(problem.raw ?? '')}>
        {unsaved ? 'Export' : 'Download'}
      </button>
    </div>
  );
}
