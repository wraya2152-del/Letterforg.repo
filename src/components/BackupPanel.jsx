import { useRef, useState } from "react";
import { Download, Upload, ShieldAlert } from "lucide-react";
import { exportLibrary, importLibrary } from "../lib/storage";

export default function BackupPanel({ onImported }) {
  const fileInputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  async function handleExport() {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const bundle = await exportLibrary();
      const json = JSON.stringify(bundle, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const date = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `letterforg-backup-${date}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage("Backup downloaded.");
    } catch (e) {
      setError(e.message || "Couldn't create a backup.");
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFile(file) {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      const result = await importLibrary(bundle);
      onImported(result);
      const { templates, letterheads, addresses } = result.counts;
      setMessage(
        `Imported ${templates} template${templates === 1 ? "" : "s"}, ${letterheads} letterhead${
          letterheads === 1 ? "" : "s"
        }, ${addresses} address${addresses === 1 ? "" : "es"}.`
      );
    } catch (e) {
      setError(e.message || "Couldn't read that backup file.");
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="px-5 py-4 border-t border-line">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink mb-2">
        <ShieldAlert size={12} className="text-amber-600" /> Backup
      </div>
      <p className="text-[11px] text-muted mb-2 leading-relaxed">
        Everything here lives only in this browser. Export a backup regularly — clearing browser
        data or switching computers loses it otherwise.
      </p>
      <div className="flex gap-2">
        <button
          onClick={handleExport}
          disabled={busy}
          className="flex-1 flex items-center justify-center gap-1 text-[11px] font-medium border border-line rounded-lg py-1.5 hover:border-accent hover:text-accent transition-colors disabled:opacity-60"
        >
          <Download size={11} /> Export
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="flex-1 flex items-center justify-center gap-1 text-[11px] font-medium border border-line rounded-lg py-1.5 hover:border-accent hover:text-accent transition-colors disabled:opacity-60"
        >
          <Upload size={11} /> Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && handleImportFile(e.target.files[0])}
        />
      </div>
      {message && <p className="text-[11px] text-green-600 mt-2">{message}</p>}
      {error && <p className="text-[11px] text-red-600 mt-2">{error}</p>}
    </div>
  );
}
