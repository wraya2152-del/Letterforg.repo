import { useState } from "react";
import {
  FileText,
  Plus,
  Trash2,
  Play,
  Eye,
  Pencil,
  Check,
  X,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Folder,
} from "lucide-react";
import { findMissingStandardFields } from "../lib/docxEngine";
import { LETTER_TYPES } from "../lib/storage";

const UNFILED = "Unfiled";

export default function TemplateLibrary({ templates, onNew, onUse, onDelete, onPreview, onEdit, onRename }) {
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [collapsed, setCollapsed] = useState(new Set());

  function startRename(t) {
    setRenamingId(t.id);
    setRenameValue(t.name);
  }
  function commitRename(id) {
    if (renameValue.trim()) onRename(id, renameValue.trim());
    setRenamingId(null);
  }
  function toggleFolder(name) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  const filtered =
    typeFilter === "All" ? templates : templates.filter((t) => (t.letterType || "") === typeFilter);

  // Group by folder — an empty/missing folder buckets into "Unfiled" so
  // nothing is lost from view, and folders are ordered alphabetically with
  // Unfiled last.
  const folderNames = [...new Set(filtered.map((t) => t.folder || UNFILED))].sort((a, b) =>
    a === UNFILED ? 1 : b === UNFILED ? -1 : a.localeCompare(b)
  );
  const byFolder = folderNames.map((name) => ({
    name,
    items: filtered.filter((t) => (t.folder || UNFILED) === name),
  }));

  function renderCard(t) {
    const missing = findMissingStandardFields(t.fields);
    return (
      <div
        key={t.id}
        className="bg-white border border-line rounded-xl shadow-card p-4 flex flex-col gap-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FileText size={16} className="text-accent shrink-0" />
            {renamingId === t.id ? (
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename(t.id);
                  if (e.key === "Escape") setRenamingId(null);
                }}
                className="text-sm font-medium text-ink border-b border-accent bg-transparent focus:outline-none min-w-0 flex-1"
              />
            ) : (
              <span className="text-sm font-medium text-ink truncate">{t.name}</span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {renamingId === t.id ? (
              <>
                <button onClick={() => commitRename(t.id)} className="text-accent hover:text-accent/80">
                  <Check size={14} />
                </button>
                <button onClick={() => setRenamingId(null)} className="text-muted hover:text-ink">
                  <X size={14} />
                </button>
              </>
            ) : (
              <>
                <button onClick={() => startRename(t)} className="text-muted hover:text-ink" title="Rename">
                  <Pencil size={13} />
                </button>
                <button
                  onClick={() => onDelete(t.id)}
                  className="text-muted hover:text-red-500"
                  title="Delete"
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="text-xs text-muted flex items-center gap-1.5 flex-wrap">
          <span>
            {t.fields.length} field{t.fields.length === 1 ? "" : "s"}
            {t.addressBlock ? " · recipient address" : ""}
          </span>
          {t.letterType && (
            <span className="bg-accentSoft text-accent text-[10px] font-medium px-1.5 py-0.5 rounded">
              {t.letterType}
            </span>
          )}
        </div>
        {missing.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200/70 rounded-lg px-2 py-1">
            <AlertTriangle size={12} className="shrink-0" />
            Missing {missing.join(" and ")} field{missing.length > 1 ? "s" : ""} — edit to add
          </div>
        )}
        <div className="flex gap-2">
          <button
            onClick={() => onPreview(t)}
            className="flex items-center justify-center gap-1.5 border border-line rounded-lg py-1.5 px-2 text-sm text-ink hover:border-accent hover:text-accent transition-colors"
            title="Preview"
          >
            <Eye size={13} />
          </button>
          <button
            onClick={() => onEdit(t)}
            className="flex items-center justify-center gap-1.5 border border-line rounded-lg py-1.5 px-2 text-sm text-ink hover:border-accent hover:text-accent transition-colors"
            title="Edit fields"
          >
            <Pencil size={13} />
          </button>
          <button
            onClick={() => onUse(t)}
            className="flex-1 flex items-center justify-center gap-1.5 border border-line rounded-lg py-1.5 text-sm text-ink hover:border-accent hover:text-accent transition-colors"
          >
            <Play size={13} /> Use template
          </button>
        </div>
      </div>
    );
  }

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
        <>
          <div className="flex items-center gap-1.5 mb-5 flex-wrap">
            {["All", ...LETTER_TYPES].map((type) => (
              <button
                key={type}
                onClick={() => setTypeFilter(type)}
                className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                  typeFilter === type
                    ? "bg-accent text-white border-accent"
                    : "bg-white text-muted border-line hover:border-accent/50 hover:text-ink"
                }`}
              >
                {type}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <p className="text-sm text-muted">No templates match that letter type.</p>
          ) : (
            <div className="space-y-6">
              {byFolder.map(({ name, items }) => {
                const isCollapsed = collapsed.has(name);
                return (
                  <div key={name}>
                    <button
                      onClick={() => toggleFolder(name)}
                      className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2.5 hover:text-accent transition-colors"
                    >
                      {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                      <Folder size={14} className="text-muted" />
                      {name}
                      <span className="text-xs text-muted font-normal">({items.length})</span>
                    </button>
                    {!isCollapsed && (
                      <div className="grid grid-cols-2 gap-3">{items.map(renderCard)}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
