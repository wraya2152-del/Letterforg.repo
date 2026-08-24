import { useEffect, useState } from "react";
import { FileText, BookUser, Feather } from "lucide-react";
import TemplateLibrary from "./components/TemplateLibrary";
import TemplateWorkspace from "./components/TemplateWorkspace";
import GenerateModal from "./components/GenerateModal";
import AddressBook from "./components/AddressBook";
import {
  loadTemplates,
  saveTemplates,
  loadAddresses,
  saveAddresses,
  deleteDocxBlob,
} from "./lib/storage";

const NAV = [
  { id: "templates", label: "Templates", icon: FileText },
  { id: "addresses", label: "Address Book", icon: BookUser },
];

export default function App() {
  const [tab, setTab] = useState("templates");
  const [templates, setTemplates] = useState(loadTemplates());
  const [addresses, setAddresses] = useState(loadAddresses());
  const [creating, setCreating] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState(null);

  useEffect(() => saveTemplates(templates), [templates]);
  useEffect(() => saveAddresses(addresses), [addresses]);

  function handleSaved(newTemplate) {
    setTemplates([...templates, newTemplate]);
    setCreating(false);
  }

  async function handleDeleteTemplate(id) {
    await deleteDocxBlob(id);
    setTemplates(templates.filter((t) => t.id !== id));
  }

  return (
    <div className="flex h-screen bg-paper">
      <aside className="w-56 border-r border-line flex flex-col shrink-0">
        <div className="px-5 py-5 flex items-center gap-2 border-b border-line">
          <Feather size={18} className="text-accent" />
          <span className="font-semibold text-ink">LetterForge</span>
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
      </aside>

      <main className="flex-1 overflow-y-auto px-10 py-8">
        {tab === "templates" &&
          (creating ? (
            <TemplateWorkspace onSaved={handleSaved} onCancel={() => setCreating(false)} />
          ) : (
            <TemplateLibrary
              templates={templates}
              onNew={() => setCreating(true)}
              onUse={setActiveTemplate}
              onDelete={handleDeleteTemplate}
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
    </div>
  );
}
