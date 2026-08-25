import { useEffect, useState } from "react";
import { X, Download, BookUser, Eye } from "lucide-react";
import { parseDocx, generateDocx, applyEditsToModel, resolveImages, isLetterDateField, todayFormatted } from "../lib/docxEngine";
import { loadDocxBlob } from "../lib/storage";
import LetterPreviewModal from "./LetterPreviewModal";

export default function GenerateModal({ template, addresses, onClose }) {
  const [values, setValues] = useState({});
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [previewParagraphs, setPreviewParagraphs] = useState(null);
  const [previewWidthPx, setPreviewWidthPx] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const primaryFields = template.fields.filter((f) => f.type !== "name-echo");
  const echoFields = template.fields.filter((f) => f.type === "name-echo");

  useEffect(() => {
    const init = {};
    primaryFields.forEach((f) => {
      // Default the letter's own date to today rather than whatever date
      // happened to be in the letter when it was first uploaded — a stale
      // date is an easy, easy-to-miss mistake otherwise. Still editable.
      init[f.id] = isLetterDateField(f) ? todayFormatted() : f.originalText;
    });
    setValues(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template]);

  function setValue(id, v) {
    setValues((prev) => ({ ...prev, [id]: v }));
  }

  function nameFieldId() {
    const nameField = template.fields.find((f) => f.type === "name");
    return nameField?.id;
  }

  function buildEdits(model) {
    const edits = primaryFields.map((f) => {
      const value = values[f.id] ?? f.originalText;
      // A field can itself be a substring match within a longer run (e.g.
      // "grade 7" embedded mid-sentence) rather than the whole run — same
      // mechanism as the name-echo linking below.
      return f.findText
        ? { pIndex: f.pIndex, rIndex: f.rIndex, findText: f.findText, value }
        : { pIndex: f.pIndex, rIndex: f.rIndex, value };
    });

    // Propagate each primary field's new value to every linked echo
    // (same name mentioned elsewhere in plain prose) via substring replace.
    echoFields.forEach((echo) => {
      const primary = primaryFields.find((p) => p.id === echo.echoOf);
      if (!primary) return;
      edits.push({
        pIndex: echo.pIndex,
        rIndex: echo.rIndex,
        findText: echo.findText,
        value: values[primary.id] ?? primary.originalText,
      });
    });

    // Address block: if the recipient field maps to a saved address,
    // spread its lines across the block's paragraphs (whole-paragraph
    // replace so we don't fight the original run split).
    if (template.addressBlock) {
      const chosen = values["__address__"];
      if (chosen) {
        const lines = chosen.split("\n").filter((l) => l.trim());
        const { startP, endP } = template.addressBlock;
        const blockParaIndices = model.paragraphs
          .map((p) => p.pIndex)
          .filter((i) => i >= startP && i <= endP && model.paragraphs[i]?.runs.length);
        blockParaIndices.forEach((pIndex, i) => {
          edits.push({
            pIndex,
            wholeParagraph: true,
            value: lines[i] ?? "",
          });
        });
      }
    }

    return edits;
  }

  async function loadFilledModel(withImages = false) {
    const buf = await loadDocxBlob(template.id);
    if (!buf) throw new Error("Original template file is missing from storage.");
    const model = await parseDocx(buf);
    if (withImages) await resolveImages(model);
    const edits = buildEdits(model);
    applyEditsToModel(model, edits);
    return model;
  }

  async function handlePreview() {
    setError(null);
    setPreviewLoading(true);
    try {
      const model = await loadFilledModel(true);
      setPreviewParagraphs(model.paragraphs);
      setPreviewWidthPx(model.contentWidthPx);
    } catch (e) {
      setError(e.message || "Couldn't build a preview.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const model = await loadFilledModel();
      const blob = await generateDocx(model, []); // edits already applied by loadFilledModel
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName =
        (values[nameFieldId()] || template.name || "letter").replace(/[^\w\- ]+/g, "").trim() ||
        "letter";
      a.href = url;
      a.download = `${template.name.replace(/\s+/g, "_")}_${safeName.replace(/\s+/g, "_")}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDone(true);
    } catch (e) {
      setError(e.message || "Something went wrong generating the letter.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-6">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-line">
          <h3 className="font-semibold text-ink">{template.name}</h3>
          <button onClick={onClose} className="text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4 overflow-y-auto">
          {primaryFields.map((f) => (
            <div key={f.id}>
              <label className="text-xs font-medium text-muted uppercase tracking-wide">
                {f.label}
              </label>
              <input
                value={values[f.id] ?? ""}
                onChange={(e) => setValue(f.id, e.target.value)}
                className="mt-1 w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-accent"
              />
            </div>
          ))}

          {template.addressBlock && (
            <div>
              <label className="text-xs font-medium text-muted uppercase tracking-wide flex items-center gap-1">
                <BookUser size={12} /> Recipient
              </label>
              <select
                className="mt-1 w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-accent bg-white"
                onChange={(e) => {
                  if (e.target.value === "__custom__") {
                    setValue("__address__", template.addressBlock.lines.join("\n"));
                  } else if (e.target.value === "__original__") {
                    setValue("__address__", template.addressBlock.lines.join("\n"));
                  } else {
                    const addr = addresses.find((a) => a.id === e.target.value);
                    if (addr) setValue("__address__", `${addr.name}\n${addr.lines}`);
                  }
                }}
                defaultValue="__original__"
              >
                <option value="__original__">Keep as in template</option>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
                <option value="__custom__">Type custom below</option>
              </select>
              <textarea
                value={values["__address__"] ?? template.addressBlock.lines.join("\n")}
                onChange={(e) => setValue("__address__", e.target.value)}
                rows={template.addressBlock.lines.length + 1}
                className="mt-2 w-full border border-line rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-accent"
              />
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          {done && <p className="text-sm text-green-600">Downloaded — check your downloads folder.</p>}
        </div>

        <div className="px-6 py-4 border-t border-line flex justify-end gap-2">
          <button
            onClick={handlePreview}
            disabled={previewLoading}
            className="flex items-center gap-1.5 border border-line text-ink text-sm font-medium px-4 py-2 rounded-lg hover:border-accent hover:text-accent transition-colors disabled:opacity-60"
          >
            <Eye size={15} /> {previewLoading ? "Loading…" : "Preview"}
          </button>
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors disabled:opacity-60"
          >
            <Download size={15} /> {generating ? "Generating…" : "Generate & download"}
          </button>
        </div>
      </div>

      {previewParagraphs && (
        <LetterPreviewModal
          title={`Preview — ${template.name}`}
          paragraphs={previewParagraphs}
          contentWidthPx={previewWidthPx}
          onClose={() => setPreviewParagraphs(null)}
          onDownload={async () => {
            setPreviewParagraphs(null);
            await handleGenerate();
          }}
          downloading={generating}
        />
      )}
    </div>
  );
}
