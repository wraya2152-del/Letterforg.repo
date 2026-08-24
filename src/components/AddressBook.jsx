import { useState } from "react";
import { Plus, Trash2, Pencil } from "lucide-react";
import { uid } from "../lib/storage";

export default function AddressBook({ addresses, setAddresses }) {
  const [editing, setEditing] = useState(null); // {id?, name, lines}
  const isNew = editing && !addresses.some((a) => a.id === editing.id);

  function startNew() {
    setEditing({ id: uid(), name: "", lines: "" });
  }
  function startEdit(a) {
    setEditing({ ...a });
  }
  function save() {
    if (!editing.name.trim()) return;
    const exists = addresses.some((a) => a.id === editing.id);
    if (exists) {
      setAddresses(addresses.map((a) => (a.id === editing.id ? editing : a)));
    } else {
      setAddresses([...addresses, editing]);
    }
    setEditing(null);
  }
  function remove(id) {
    setAddresses(addresses.filter((a) => a.id !== id));
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-ink">Address book</h2>
          <p className="text-sm text-muted mt-1">
            Recurring recipients — the PATH office, embassies, MPs, the Ministry — saved once,
            picked from a dropdown when you generate a letter.
          </p>
        </div>
        <button
          onClick={startNew}
          className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors shrink-0"
        >
          <Plus size={15} /> Add recipient
        </button>
      </div>

      {editing && (
        <div className="bg-white border border-line rounded-xl shadow-card p-5 mb-6">
          <input
            placeholder="Recipient name / office (e.g. The PATH Officer)"
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            className="w-full border border-line rounded-lg px-3 py-2 text-sm mb-3 focus:outline-none focus:border-accent"
          />
          <textarea
            placeholder={"Address lines, one per line\ne.g.\nMinistry of Labour and Social Security\n4 Windsor Road\nSt. Ann's Bay P.O.\nSt. Ann"}
            value={editing.lines}
            onChange={(e) => setEditing({ ...editing, lines: e.target.value })}
            rows={4}
            className="w-full border border-line rounded-lg px-3 py-2 text-sm font-mono mb-3 focus:outline-none focus:border-accent"
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setEditing(null)}
              className="text-sm text-muted px-3 py-1.5 hover:text-ink"
            >
              Cancel
            </button>
            <button
              onClick={save}
              className="bg-accent text-white text-sm font-medium px-4 py-1.5 rounded-lg hover:bg-accent/90"
            >
              {isNew ? "Add" : "Save"}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {addresses.length === 0 && !editing && (
          <p className="text-sm text-muted italic">No saved recipients yet.</p>
        )}
        {addresses.map((a) => (
          <div
            key={a.id}
            className="bg-white border border-line rounded-xl px-4 py-3 flex items-start justify-between group"
          >
            <div>
              <div className="text-sm font-medium text-ink">{a.name}</div>
              <div className="text-xs text-muted whitespace-pre-line mt-0.5">{a.lines}</div>
            </div>
            <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              <button onClick={() => startEdit(a)} className="text-muted hover:text-ink">
                <Pencil size={14} />
              </button>
              <button onClick={() => remove(a.id)} className="text-muted hover:text-red-500">
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
