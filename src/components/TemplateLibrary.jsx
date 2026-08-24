import { FileText, Plus, Trash2, Play } from "lucide-react";

export default function TemplateLibrary({ templates, onNew, onUse, onDelete }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-ink">Templates</h2>
          <p className="text-sm text-muted mt-1">
            Upload a letter once, tag its variable text, then reuse it for every student.
          </p>
        </div>
        <button
          onClick={onNew}
          className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors shrink-0"
        >
          <Plus size={15} /> Upload template
        </button>
      </div>

      {templates.length === 0 ? (
        <div className="border-2 border-dashed border-line rounded-2xl py-16 flex flex-col items-center gap-2 text-center bg-white">
          <FileText size={26} className="text-muted" />
          <p className="text-sm text-ink font-medium">No templates yet</p>
          <p className="text-xs text-muted max-w-xs">
            Upload a reference letter, embassy letter, or status letter to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {templates.map((t) => (
            <div
              key={t.id}
              className="bg-white border border-line rounded-xl shadow-card p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText size={16} className="text-accent shrink-0" />
                  <span className="text-sm font-medium text-ink truncate">{t.name}</span>
                </div>
                <button
                  onClick={() => onDelete(t.id)}
                  className="text-muted hover:text-red-500 shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="text-xs text-muted">
                {t.fields.length} field{t.fields.length === 1 ? "" : "s"}
                {t.addressBlock ? " · recipient address" : ""}
              </div>
              <button
                onClick={() => onUse(t)}
                className="flex items-center justify-center gap-1.5 border border-line rounded-lg py-1.5 text-sm text-ink hover:border-accent hover:text-accent transition-colors"
              >
                <Play size={13} /> Use template
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
