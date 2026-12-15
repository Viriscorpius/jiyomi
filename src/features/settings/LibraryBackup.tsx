import { useState } from "react";
import { createLibraryBackup, LibraryBackup as Backup, parseLibraryBackup, restoreLibraryBackup } from "../../db/backup";

export function LibraryBackup({ onRestored }: { onRestored: () => void }) {
  const [backup, setBackup] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const download = async () => {
    setBusy(true); setMessage(""); setError("");
    try {
      const data = await createLibraryBackup();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url; link.download = `jiyomi-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setMessage("Backup download started. Keep the JSON file in Files or your downloads folder.");
    } catch { setError("The backup could not be downloaded. Your saved data has not changed."); }
    finally { setBusy(false); }
  };
  const load = async (file?: File) => {
    if (!file) return;
    setBusy(true); setBackup(null); setConfirmed(false); setError(""); setMessage("");
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error("Choose a backup smaller than 50 MB.");
      setBackup(parseLibraryBackup(await file.text()));
    } catch (error) { setError(error instanceof Error ? error.message : "This backup could not be read."); }
    finally { setBusy(false); }
  };
  const restore = async () => {
    if (!backup || !confirmed || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await restoreLibraryBackup(backup);
      setBackup(null); setConfirmed(false); onRestored();
      setMessage("Backup restored. Your readings, progress, and study data are available on this device.");
    } catch { setError("The backup could not be restored. No partial database import was saved."); }
    finally { setBusy(false); }
  };
  return <section className="library-backup" aria-labelledby="backup-heading">
    <h2 id="backup-heading">Backup and restore</h2>
    <p>Download your readings, progress, vocabulary, flashcards, annotations, and reading settings before changing installations or devices. Everything stays local; a backup is not uploaded to a server.</p>
    <button className="primary-action" disabled={busy} onClick={() => void download()}>Download backup</button>
    <label className="backup-file">Backup file
      <input type="file" accept=".json,application/json" disabled={busy} onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => void load(event.target.files?.[0])} />
    </label>
    {backup && <div className="backup-preview">
      <p>{backup.tables.documents.length} readings · {backup.tables.readingPositions.length} reading positions · {backup.tables.vocabulary.length} vocabulary items · {backup.tables.annotations.length + backup.tables.penStrokes.length} annotations</p>
      <p>Restore adds missing items and replaces matching items with the backup’s version, including progress and settings. Other readings remain. Download a current backup first if you want to keep both versions.</p>
      <label className="import-checkbox"><input type="checkbox" disabled={busy} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> Use this backup’s versions of matching items</label>
      <button className="primary-action" disabled={!confirmed || busy} onClick={() => void restore()}>Restore backup</button>
    </div>}
    {busy && <p role="status">Working with your backup…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="import-error">{error}</p>}
  </section>;
}
