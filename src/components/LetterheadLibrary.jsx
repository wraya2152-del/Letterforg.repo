import { FileImage, Plus, Trash2, ImageIcon } from "lucide-react";

export default function LetterheadLibrary({ letterheads, onNew, onDelete }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-ink">Letterheads</h2>
          <p className="text-sm text-muted mt-1">
            Capture a crest and header once, then swap it onto any template while you're
            setting it up — formatting and images carry over exactly.
          </p>
        </div>
        <button
          onClick={onNew}
          className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors shrink-0"
        >
          <Plus size={15} /> Capture letterhead
        </button>
      </div>

      {letterheads.length === 0 ? (
        <div className="border-2 border-dashed border-line rounded-2xl py-16 flex flex-col items-center gap-2 text-center bg-white">
          <FileImage size={26} className="text-muted" />
          <p className="text-sm text-ink font-medium">No saved letterheads yet</p>
          <p className="text-xs text-muted max-w-xs">
            Capture one from any letter that already has the crest and header you want to reuse.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {letterheads.map((l) => (
            <div
              key={l.id}
              className="bg-white border border-line rounded-xl shadow-card p-4 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <FileImage size={16} className="text-accent shrink-0" />
                  <span className="text-sm font-medium text-ink truncate">{l.name}</span>
                </div>
                <button
                  onClick={() => onDelete(l.id)}
                  className="text-muted hover:text-red-500 shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="text-xs text-muted flex items-center gap-1.5">
                {l.paragraphCount} line{l.paragraphCount === 1 ? "" : "s"}
                {l.hasImage && (
                  <span className="flex items-center gap-1 text-accent">
                    <ImageIcon size={11} /> crest image
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-muted mt-6">
        To use one, upload a template on the Templates tab — you'll get the option to swap in
        any saved letterhead before tagging fields.
      </p>
    </div>
  );
}
