import { useEffect, useState } from "react";
import { FileText, BookUser, Feather, FileImage } from "lucide-react";
import TemplateLibrary from "./components/TemplateLibrary";
import TemplateWorkspace from "./components/TemplateWorkspace";
import GenerateModal from "./components/GenerateModal";
import AddressBook from "./components/AddressBook";
import LetterheadLibrary from "./components/LetterheadLibrary";
import LetterheadCapture from "./components/LetterheadCapture";
import LetterPreviewModal from "./components/LetterPreviewModal";
import BackupPanel from "./components/BackupPanel";
import { parseDocx, resolveImages } from "./lib/docxEngine";
import {
  loadTemplates,
  saveTemplates,
  loadAddresses,
  saveAddresses,
  loadLetterheads,
  saveLetterheads,
  loadDocxBlob,
  deleteDocxBlob,
  deleteLetterheadRecord,
} from "./lib/storage";

const NAV = [
  { id: "templates", label: "Templates", icon: FileText },
  { id: "letterheads", label: "Letterheads", icon: FileImage },
  { id: "addresses", label: "Address Book", icon: BookUser },
];

export default function App() {
  const [tab, setTab] = useState("templates");
  const [templates, setTemplates] = useState(loadTemplates());
  const [addresses, setAddresses] = useState(loadAddresses());
  const [letterheads, setLetterheads] = useState(loadLetterheads());
  const [creating, setCreating] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [capturingLetterhead, setCapturingLetterhead] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [previewing, setPreviewing] = useState(null); // { name, paragraphs, template }
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);

  useEffect(() => saveTemplates(templates), [templates]);
  useEffect(() => saveAddresses(addresses), [addresses]);
  useEffect(() => saveLetterheads(letterheads), [letterheads]);

  function handleSaved(saved) {
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === saved.id);
      return exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved];
    });
    setCreating(false);
    setEditingTemplate(null);
  }

  async function handleDeleteTemplate(id) {
    await deleteDocxBlob(id);
    setTemplates(templates.filter((t) => t.id !== id));
  }

  function handleRenameTemplate(id, newName) {
    setTemplates(templates.map((t) => (t.id === id ? { ...t, name: newName } : t)));
  }

  function handleEditTemplate(t) {
    setEditingTemplate(t);
    setCreating(true);
  }

  async function handlePreviewTemplate(t) {
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const buf = await loadDocxBlob(t.id);
      if (!buf) throw new Error("This template's file is missing from storage.");
      const parsed = await parseDocx(buf);
      await resolveImages(parsed);
      setPreviewing({
        name: t.name,
        paragraphs: parsed.paragraphs,
        contentWidthPx: parsed.contentWidthPx,
        template: t,
      });
    } catch (e) {
      setPreviewError(e.message || "Couldn't load that template.");
    } finally {
      setPreviewLoading(false);
    }
  }

  function handleLetterheadSaved(newLetterhead) {
    setLetterheads([...letterheads, newLetterhead]);
    setCapturingLetterhead(false);
  }

  async function handleDeleteLetterhead(id) {
    await deleteLetterheadRecord(id);
    setLetterheads(letterheads.filter((l) => l.id !== id));
  }

  function handleImported(result) {
    setTemplates(result.templates);
    setAddresses(result.addresses);
    setLetterheads(result.letterheads);
  }

  return (
    <div className="flex h-screen bg-paper">
      <aside className="w-56 border-r border-line flex flex-col shrink-0">
        <div className="px-5 py-5 flex items-center gap-2 border-b border-line">
          <Feather size={18} className="text-accent" />
          <span className="font-semibold text-ink">Letterforg</span>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setCreating(false);
                  setEditingTemplate(null);
                  setCapturingLetterhead(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                  active
                    ? "bg-accentSoft text-accent font-medium"
                    : "text-ink/70 hover:bg-line/50"
                }`}
              >
                <Icon size={16} />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="px-5 py-4 text-[11px] text-muted border-t border-line">
          Everything stays in this browser — nothing is uploaded anywhere.
        </div>
        <BackupPanel onImported={handleImported} />
      </aside>

      <main className="flex-1 overflow-y-auto px-10 py-8">
        {tab === "templates" &&
          (creating ? (
            <TemplateWorkspace
              onSaved={handleSaved}
              onCancel={() => {
                setCreating(false);
                setEditingTemplate(null);
              }}
              letterheads={letterheads}
              existingTemplate={editingTemplate}
              existingFolders={[...new Set(templates.map((t) => t.folder).filter(Boolean))].sort()}
            />
          ) : (
            <>
              {previewError && <p className="text-sm text-red-600 mb-3">{previewError}</p>}
              <TemplateLibrary
                templates={templates}
                onNew={() => setCreating(true)}
                onUse={setActiveTemplate}
                onDelete={handleDeleteTemplate}
                onRename={handleRenameTemplate}
                onEdit={handleEditTemplate}
                onPreview={handlePreviewTemplate}
              />
            </>
          ))}
        {tab === "letterheads" &&
          (capturingLetterhead ? (
            <LetterheadCapture
              onSaved={handleLetterheadSaved}
              onCancel={() => setCapturingLetterhead(false)}
            />
          ) : (
            <LetterheadLibrary
              letterheads={letterheads}
              onNew={() => setCapturingLetterhead(true)}
              onDelete={handleDeleteLetterhead}
            />
          ))}
        {tab === "addresses" && (
          <AddressBook addresses={addresses} setAddresses={setAddresses} />
        )}
      </main>

      {activeTemplate && (
        <GenerateModal
          template={activeTemplate}
          addresses={addresses}
          onClose={() => setActiveTemplate(null)}
        />
      )}

      {previewing && (
        <LetterPreviewModal
          title={`Preview — ${previewing.name}`}
          paragraphs={previewing.paragraphs}
          contentWidthPx={previewing.contentWidthPx}
          onClose={() => setPreviewing(null)}
          actionLabel="Use this template"
          onDownload={() => {
            setActiveTemplate(previewing.template);
            setPreviewing(null);
          }}
        />
      )}
      {previewLoading && (
        <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 text-sm text-white">
          Loading preview…
        </div>
      )}
    </div>
  );
}
