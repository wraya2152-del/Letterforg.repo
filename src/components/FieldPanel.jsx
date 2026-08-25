import { X, Tag, ScanSearch, Eraser } from "lucide-react";

const TYPE_OPTIONS = ["name", "date", "amount", "grade", "address", "custom"];

export default function FieldPanel({
  fields,
  onRelabel,
  onRemove,
  onAdd,
  addressBlock,
  onRescan,
  rescanMessage,
  onClearData,
}) {
  const visible = fields.filter((f) => f.type !== "name-echo");
  const echoCountFor = (id) => fields.filter((f) => f.echoOf === id).length;
  return (
    <div className="bg-white border border-line rounded-xl shadow-card p-5 sticky top-6">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="text-sm font-semibold text-ink">Fields to fill in</h3>
        {onRescan && (
          <button
            onClick={onRescan}
            className="flex items-center gap-1 text-[11px] text-accent hover:text-accent/80 shrink-0"
            title="Check the letter again for fields the current detector would catch"
          >
            <ScanSearch size={12} /> Re-scan
          </button>
        )}
      </div>
      <p className="text-xs text-muted mb-1">
        Click any word in the letter to tag or untag it as a field. Give each one a clear
        label — that's what shows on the fill-in form.
      </p>
      {onClearData && (
        <button
          onClick={onClearData}
          className="flex items-center gap-1 text-[11px] text-muted hover:text-red-600 mb-3"
          title='Replace every tagged field&rsquo;s text with a placeholder like "[Name]" in the saved file'
        >
          <Eraser size={11} /> Clear real data → placeholders
        </button>
      )}
      {rescanMessage && <p className="text-xs text-accent mb-3">{rescanMessage}</p>}
      {!rescanMessage && <div className="mb-4" />}

      {addressBlock && (
        <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200/70">
          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
            <Tag size={12} /> Recipient address block detected
          </div>
          <p className="text-[11px] text-amber-700/80 mt-1">
            The highlighted lines will become one "Recipient" field you can fill from your
            address book, or type fresh.
          </p>
        </div>
      )}

      <div className="space-y-2 max-h-[46vh] overflow-y-auto pr-1">
        {visible.length === 0 && (
          <p className="text-xs text-muted italic">No fields yet — click text in the letter.</p>
        )}
        {visible.map((f) => {
          const echoes = echoCountFor(f.id);
          return (
            <div key={f.id} className="border border-line rounded-lg px-2.5 py-2">
              <div className="flex items-center gap-2">
                <select
                  value={f.type}
                  onChange={(e) => onRelabel(f.id, { type: e.target.value })}
                  className="text-xs bg-transparent border-none text-muted focus:outline-none capitalize shrink-0"
                >
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <input
                  value={f.label}
                  onChange={(e) => onRelabel(f.id, { label: e.target.value })}
                  className="flex-1 text-sm bg-transparent border-none focus:outline-none min-w-0 truncate"
                />
                <button
                  onClick={() => onRemove(f.id)}
                  className="text-muted hover:text-red-500 shrink-0"
                >
                  <X size={14} />
                </button>
              </div>
              {echoes > 0 && (
                <div className="text-[11px] text-accent/80 mt-1 pl-1">
                  Also appears {echoes} more place{echoes === 1 ? "" : "s"} — linked automatically
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
