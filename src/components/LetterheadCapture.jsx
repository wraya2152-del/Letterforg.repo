import { useState, useCallback } from "react";
import { UploadCloud, ArrowLeft, Check, ImageIcon } from "lucide-react";
import { parseDocx, detectLetterheadEnd, extractLetterhead } from "../lib/docxEngine";
import { saveLetterheadRecord, uid } from "../lib/storage";

export default function LetterheadCapture({ onSaved, onCancel }) {
  const [model, setModel] = useState(null);
  const [endPIndex, setEndPIndex] = useState(null);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleFile = useCallback(async (file) => {
    setError(null);
    setLoading(true);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseDocx(buf);
      const suggestedEnd = detectLetterheadEnd(parsed.paragraphs);
      setModel(parsed);
      setEndPIndex(Math.max(0, suggestedEnd));
      setName(file.name.replace(/\.docx?$/i, "").replace(/[_-]+/g, " ") + " letterhead");
    } catch (e) {
      setError(e.message || "Couldn't read that file.");
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleSave() {
    if (!name.trim()) {
      setError("Give the letterhead a name first.");
      return;
    }
    try {
      const record = await extractLetterhead(model, endPIndex);
      const id = uid();
      await saveLetterheadRecord(id, record);
      onSaved({
        id,
        name: name.trim(),
        paragraphCount: record.paragraphsXml.length,
        hasImage: record.media.length > 0,
        createdAt: Date.now(),
      });
    } catch (e) {
      setError(e.message || "Couldn't save that letterhead.");
    }
  }

  if (!model) {
    return (
      <div className="max-w-xl mx-auto mt-16">
        <button
          onClick={onCancel}
          className="flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-6"
        >
          <ArrowLeft size={15} /> Back
        </button>
        <label
          className="flex flex-col items-center justify-center gap-3 border-2 border-dashed border-line rounded-2xl py-16 cursor-pointer hover:border-accent/50 hover:bg-accentSoft/40 transition-colors bg-white"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
        >
          <UploadCloud size={28} className="text-muted" />
          <div className="text-sm text-ink font-medium">
            {loading ? "Reading document…" : "Drop a .docx letter with the letterhead you want, or click to choose one"}
          </div>
          <div className="text-xs text-muted">
            Any letter that already has the crest and header works fine.
          </div>
          <input
            type="file"
            accept=".docx"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
          />
        </label>
        {error && <p className="text-sm text-red-600 mt-4">{error}</p>}
      </div>
    );
  }

  const hasImage = model.paragraphs
    .slice(0, endPIndex + 1)
    .some((p) => p.node && p.node.getElementsByTagName && Array.from(p.node.getElementsByTagName("*")).some((n) => n.localName === "blip"));

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-5">
        <button
          onClick={onCancel}
          className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"
        >
          <ArrowLeft size={15} /> Cancel
        </button>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="text-lg font-semibold bg-transparent border-b border-transparent hover:border-line focus:border-accent focus:outline-none text-center"
        />
        <button
          onClick={handleSave}
          className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors"
        >
          <Check size={15} /> Save letterhead
        </button>
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      <p className="text-xs text-muted mb-3">
        Click a line below to mark where the letterhead ends — everything at or above the
        highlighted line is captured, including any crest image. We guessed a sensible default;
        adjust if it's off.
      </p>
      {hasImage && (
        <div className="flex items-center gap-1.5 text-xs text-accent mb-3">
          <ImageIcon size={13} /> Crest image detected — will be captured too
        </div>
      )}

      <div className="bg-white border border-line rounded-xl shadow-card p-6 font-serif text-[13px] leading-relaxed text-ink max-h-[60vh] overflow-y-auto">
        {model.paragraphs.map((p) => {
          const text = p.runs.map((r) => r.text).join("");
          const included = p.pIndex <= endPIndex;
          return (
            <div
              key={p.pIndex}
              onClick={() => setEndPIndex(p.pIndex)}
              className={`cursor-pointer px-2 py-0.5 rounded mb-0.5 transition-colors ${
                included ? "bg-accentSoft" : "hover:bg-line/50"
              }`}
            >
              {text.trim() ? text : <span className="text-muted italic">(blank line)</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
