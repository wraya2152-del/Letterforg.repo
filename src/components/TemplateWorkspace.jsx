import { useState, useCallback, useEffect } from "react";
import { UploadCloud, ArrowLeft, Check, FileImage, Lightbulb, Eraser, Sparkles } from "lucide-react";
import {
  parseDocx,
  detectFields,
  detectAddressBlock,
  applyLetterhead,
  generateDocx,
  resolveImages,
  placeholderFor,
} from "../lib/docxEngine";
import { saveDocxBlob, loadDocxBlob, loadLetterheadRecord, uid, LETTER_TYPES } from "../lib/storage";
import DocPreview from "./DocPreview";
import FieldPanel from "./FieldPanel";

export default function TemplateWorkspace({
  onSaved,
  onCancel,
  letterheads = [],
  existingTemplate = null,
  existingFolders = [],
}) {
  const [fileName, setFileName] = useState(existingTemplate?.fileName || null);
  const [arrayBuffer, setArrayBuffer] = useState(null);
  const [model, setModel] = useState(null); // { paragraphs }
  const [fields, setFields] = useState(existingTemplate?.fields || []);
  const [addressBlock, setAddressBlock] = useState(existingTemplate?.addressBlock || null);
  const [templateName, setTemplateName] = useState(existingTemplate?.name || "");
  const [folder, setFolder] = useState(existingTemplate?.folder || "");
  const [letterType, setLetterType] = useState(existingTemplate?.letterType || "");
  const [loading, setLoading] = useState(!!existingTemplate);
  const [error, setError] = useState(null);
  const [swappingLetterhead, setSwappingLetterhead] = useState(false);
  const [appliedLetterheadName, setAppliedLetterheadName] = useState(null);
  const [rescanMessage, setRescanMessage] = useState(null);
  // Tracks whether the "clear real data" step has run yet this session, so
  // the auto-blank banner (only relevant for a fresh upload of a real,
  // filled-in letter) disappears once it's done its job.
  const [dataCleared, setDataCleared] = useState(false);

  // Editing an existing template: load its saved bytes and reuse its saved
  // field/address-block tagging rather than re-detecting from scratch, so
  // prior manual labels and untagged fields aren't lost.
  useEffect(() => {
    if (!existingTemplate) return;
    let cancelled = false;
    (async () => {
      try {
        const buf = await loadDocxBlob(existingTemplate.id);
        if (!buf) throw new Error("This template's file is missing from storage.");
        const parsed = await parseDocx(buf);
        await resolveImages(parsed);
        if (cancelled) return;
        setArrayBuffer(buf);
        setModel(parsed);
      } catch (e) {
        if (!cancelled) setError(e.message || "Couldn't load that template.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingTemplate]);

  const handleFile = useCallback(async (file) => {
    setError(null);
    setLoading(true);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseDocx(buf);
      await resolveImages(parsed);
      const suggested = detectFields(parsed.paragraphs);
      const addrBlock = detectAddressBlock(parsed.paragraphs);
      setArrayBuffer(buf);
      setModel(parsed);
      setFields(suggested);
      setAddressBlock(addrBlock);
      setFileName(file.name);
      setTemplateName(file.name.replace(/\.docx?$/i, "").replace(/[_-]+/g, " "));
    } catch (e) {
      setError(e.message || "Couldn't read that file.");
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleSwapLetterhead(letterheadId) {
    if (!letterheadId) return;
    setError(null);
    setSwappingLetterhead(true);
    try {
      const record = await loadLetterheadRecord(letterheadId);
      if (!record) throw new Error("That letterhead is missing from storage.");
      const swapped = await applyLetterhead(model, record);
      // Re-serialize now so the stored template bytes reflect the swap —
      // otherwise saving would keep the original, unswapped letterhead.
      const blob = await generateDocx(swapped, []);
      const newBuf = await blob.arrayBuffer();
      const reparsed = await parseDocx(newBuf);
      await resolveImages(reparsed);

      setModel(reparsed);
      setArrayBuffer(newBuf);
      setFields(detectFields(reparsed.paragraphs));
      setAddressBlock(detectAddressBlock(reparsed.paragraphs));
      setAppliedLetterheadName(letterheads.find((l) => l.id === letterheadId)?.name || "Custom");
    } catch (e) {
      setError(e.message || "Couldn't apply that letterhead.");
    } finally {
      setSwappingLetterhead(false);
    }
  }

  function toggleRun(pIndex, rIndex, text) {
    const existing = fields.find((f) => f.pIndex === pIndex && f.rIndex === rIndex);
    if (existing) {
      setFields(fields.filter((f) => f.id !== existing.id));
    } else {
      setFields([
        ...fields,
        { id: uid(), type: "custom", label: "Field", pIndex, rIndex, originalText: text },
      ]);
    }
  }

  // Detection heuristics improve over time, but a saved template's fields
  // are frozen at whatever was found when it was last tagged. Re-scanning
  // picks up anything the current detector would catch that isn't already
  // tagged — without touching or removing fields already there.
  function handleRescan() {
    const fresh = detectFields(model.paragraphs);
    const keyOf = (f) => `${f.pIndex}-${f.rIndex}-${f.findText || ""}`;
    const existingKeys = new Set(fields.map(keyOf));
    const newOnes = fresh.filter((f) => !existingKeys.has(keyOf(f)));
    if (newOnes.length > 0) {
      setFields([...fields, ...newOnes]);
    }
    if (!addressBlock) {
      const addrBlock = detectAddressBlock(model.paragraphs);
      if (addrBlock) setAddressBlock(addrBlock);
    }
    setRescanMessage(
      newOnes.length > 0
        ? `Found ${newOnes.length} new field${newOnes.length > 1 ? "s" : ""}`
        : "No new fields found — everything detectable is already tagged"
    );
  }

  // Replaces every tagged field's real text in the saved file with a
  // bracketed placeholder ("[Date]", "[Name]"...) so a template built from
  // one real letter doesn't quietly keep showing that student's actual
  // information if a field gets left unfilled later.
  async function handleClearData() {
    if (!model) return;
    const primary = fields.filter((f) => !f.echoOf);
    if (primary.length === 0) {
      setRescanMessage(null);
      setError("No fields are tagged yet — tag fields first, then clear their real data.");
      return;
    }
    const ok = window.confirm(
      "Replace every tagged field's text with a placeholder like \"[Name]\" in the saved file? " +
        "You can always re-upload the original document again if you need the real data back."
    );
    if (!ok) return;

    setError(null);
    try {
      const echoes = fields.filter((f) => f.echoOf);
      const placeholderById = {};
      const edits = primary.map((f) => {
        const placeholder = placeholderFor(f);
        placeholderById[f.id] = placeholder;
        return f.findText
          ? { pIndex: f.pIndex, rIndex: f.rIndex, findText: f.findText, value: placeholder }
          : { pIndex: f.pIndex, rIndex: f.rIndex, value: placeholder };
      });
      echoes.forEach((echo) => {
        const placeholder = placeholderById[echo.echoOf] || `[${echo.label}]`;
        edits.push({
          pIndex: echo.pIndex,
          rIndex: echo.rIndex,
          findText: echo.findText,
          value: placeholder,
        });
      });

      const blob = await generateDocx(model, edits);
      const newBuf = await blob.arrayBuffer();
      const reparsed = await parseDocx(newBuf);
      await resolveImages(reparsed);

      setModel(reparsed);
      setArrayBuffer(newBuf);
      setFields(
        fields.map((f) => ({
          ...f,
          originalText:
            f.echoOf
              ? placeholderById[f.echoOf] || f.originalText
              : placeholderById[f.id] || f.originalText,
        }))
      );
      setRescanMessage("Real data cleared — fields now show placeholders like \"[Name]\".");
      setDataCleared(true);
    } catch (e) {
      setError(e.message || "Couldn't clear the template's data.");
    }
  }

  function relabelField(id, patch) {
    setFields(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }
  function removeField(id) {
    setFields(fields.filter((f) => f.id !== id));
  }

  // A selection confined to one run: if it covers the whole run's text,
  // tag it the simple way; otherwise it's a substring within a longer
  // sentence (an address, a date of birth, anything the detector missed)
  // and gets tagged via the same findText mechanism used for grade/DOB.
  function handleSelectionTag(pIndex, rIndex, selectedText) {
    const trimmedSelected = selectedText.trim();
    if (!trimmedSelected) return;
    const run = model.paragraphs.find((p) => p.pIndex === pIndex)?.runs.find((r) => r.rIndex === rIndex);
    const fullText = (run?.text || "").trim();
    const isWholeRun = trimmedSelected === fullText;
    setFields([
      ...fields,
      isWholeRun
        ? { id: uid(), type: "custom", label: "Field", pIndex, rIndex, originalText: trimmedSelected }
        : {
            id: uid(),
            type: "custom",
            label: "Field",
            pIndex,
            rIndex,
            originalText: trimmedSelected,
            findText: trimmedSelected,
          },
    ]);
  }

  async function handleSave() {
    if (!templateName.trim()) {
      setError("Give the template a name first.");
      return;
    }
    const id = existingTemplate?.id || uid();
    await saveDocxBlob(id, arrayBuffer);
    onSaved({
      id,
      name: templateName.trim(),
      fileName,
      fields,
      addressBlock,
      folder: folder.trim(),
      letterType: letterType || null,
      createdAt: existingTemplate?.createdAt || Date.now(),
    });
  }

  if (loading && existingTemplate) {
    return (
      <div className="max-w-xl mx-auto mt-16 text-center text-sm text-muted">
        Loading template…
      </div>
    );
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
            {loading ? "Reading document…" : "Drop a .docx letter here, or click to choose one"}
          </div>
          <div className="text-xs text-muted">
            Your formatting, letterhead, and layout stay exactly as-is.
          </div>
          <input
            type="file"
            accept=".docx"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
          />
        </label>
        {error && <p className="text-sm text-red-600 mt-4">{error}</p>}

        <div className="mt-6 bg-accentSoft/60 border border-accent/20 rounded-xl p-4">
          <p className="text-xs font-medium text-ink mb-1.5 flex items-center gap-1.5">
            <Lightbulb size={13} className="text-accent" /> Two ways to build a template
          </p>
          <ul className="text-xs text-muted space-y-1.5 leading-relaxed">
            <li>
              <span className="text-ink font-medium">From a real letter</span> — upload one
              that's already filled in for a real student. Dates, names, amounts, and grades get
              detected automatically; you can select any other text to tag it too.
            </li>
            <li>
              <span className="text-ink font-medium">From a blank template you write</span> —
              type placeholders like <code className="bg-white px-1 py-0.5 rounded text-[11px]">[Name]</code>,{" "}
              <code className="bg-white px-1 py-0.5 rounded text-[11px]">[Date]</code>, or{" "}
              <code className="bg-white px-1 py-0.5 rounded text-[11px]">[Grade]</code> directly
              in the Word document wherever something needs to change. Every bracket becomes an
              editable field automatically — the same placeholder repeated more than once links
              together, so you only fill it in once.
            </li>
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <button
          onClick={onCancel}
          className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"
        >
          <ArrowLeft size={15} /> Cancel
        </button>
        <input
          value={templateName}
          onChange={(e) => setTemplateName(e.target.value)}
          className="text-lg font-semibold bg-transparent border-b border-transparent hover:border-line focus:border-accent focus:outline-none text-center"
        />
        <button
          onClick={handleSave}
          className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors"
        >
          <Check size={15} /> {existingTemplate ? "Save changes" : "Save template"}
        </button>
      </div>

      <div className="flex items-center gap-2 mb-4">
        <input
          list="folder-options"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
          placeholder="Folder (optional) — e.g. Grade 11, 2026 Applications"
          className="text-sm bg-white border border-line rounded-lg px-3 py-1.5 flex-1 focus:outline-none focus:border-accent"
        />
        <datalist id="folder-options">
          {existingFolders.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <select
          value={letterType}
          onChange={(e) => setLetterType(e.target.value)}
          className="text-sm bg-white border border-line rounded-lg px-3 py-1.5 focus:outline-none focus:border-accent"
        >
          <option value="">Letter type (optional)</option>
          {LETTER_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      {!existingTemplate && !dataCleared && fields.some((f) => !f.echoOf) && (
        <div className="flex items-center gap-3 mb-4 bg-accentSoft/60 border border-accent/20 rounded-xl px-4 py-3">
          <Sparkles size={16} className="text-accent shrink-0" />
          <div className="flex-1 text-xs text-ink">
            <span className="font-medium">This looks like a real, filled-in letter.</span>{" "}
            Check the detected fields on the right — rename, remove, or add any it missed by
            clicking text in the letter — then turn it into a reusable blank template.
          </div>
          <button
            onClick={handleClearData}
            className="flex items-center gap-1.5 bg-white border border-accent/40 text-accent text-xs font-medium px-3 py-1.5 rounded-lg hover:bg-accent hover:text-white transition-colors shrink-0"
          >
            <Eraser size={12} /> Blank this template now
          </button>
        </div>
      )}

      {letterheads.length > 0 && (
        <div className="flex items-center gap-2 mb-4 bg-white border border-line rounded-lg px-3 py-2">
          <FileImage size={14} className="text-muted shrink-0" />
          <span className="text-xs text-muted shrink-0">Letterhead:</span>
          <select
            defaultValue=""
            disabled={swappingLetterhead}
            onChange={(e) => handleSwapLetterhead(e.target.value)}
            className="text-sm bg-transparent border-none focus:outline-none flex-1"
          >
            <option value="">
              {appliedLetterheadName ? `Swapped to: ${appliedLetterheadName}` : "Keep as uploaded"}
            </option>
            {letterheads.map((l) => (
              <option key={l.id} value={l.id}>
                Use "{l.name}"
              </option>
            ))}
          </select>
          {swappingLetterhead && <span className="text-xs text-muted shrink-0">Applying…</span>}
        </div>
      )}

      <div className="grid grid-cols-[1fr_320px] gap-6">
        <DocPreview
          paragraphs={model.paragraphs}
          contentWidthPx={model.contentWidthPx}
          fields={fields}
          onRunClick={toggleRun}
          onRemoveField={removeField}
          onSelectionTag={handleSelectionTag}
          addressBlock={addressBlock}
        />
        <FieldPanel
          fields={fields}
          onRelabel={relabelField}
          onRemove={removeField}
          addressBlock={addressBlock}
          onRescan={handleRescan}
          rescanMessage={rescanMessage}
          onClearData={handleClearData}
        />
      </div>
    </div>
  );
}
