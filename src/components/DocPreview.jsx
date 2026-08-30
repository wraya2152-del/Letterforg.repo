import { useCallback, useState } from "react";
import { Tag } from "lucide-react";
import { runTextStyle, paragraphStyle } from "../lib/runStyle";

/**
 * A visual approximation of a Word tab stop — there's no exact position
 * data without full default-tab-stop math against rendered text width, so
 * this just gives a deliberate gap instead of the tab silently vanishing
 * (which is what happened before this existed). Common in fee-breakdown
 * style lines built with tabs rather than a real table.
 */
function TabSpacer({ count = 1 }) {
  return <span style={{ display: "inline-block", width: `${1.5 * count}em` }} aria-hidden="true" />;
}

/**
 * Splits a run's text into an ordered list of {text, field} segments so
 * multiple separate substring fields (grade, date of birth, a name echo...)
 * can all live inside one long sentence-run and each highlight on its own,
 * instead of the whole run lighting up for just one of them.
 */
function buildSegments(run, runFields) {
  const wholeRunField = runFields.find((f) => !f.findText);
  if (wholeRunField) return [{ text: run.text, field: wholeRunField }];
  if (runFields.length === 0) return [{ text: run.text, field: null }];

  const matches = [];
  runFields.forEach((f) => {
    if (!f.findText) return;
    const idx = run.text.indexOf(f.findText);
    if (idx === -1) return;
    matches.push({ start: idx, end: idx + f.findText.length, field: f });
  });
  matches.sort((a, b) => a.start - b.start);

  const segments = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue; // overlapping match — skip, keep the earlier one
    if (m.start > cursor) segments.push({ text: run.text.slice(cursor, m.start), field: null });
    segments.push({ text: run.text.slice(m.start, m.end), field: m.field });
    cursor = m.end;
  }
  if (cursor < run.text.length) segments.push({ text: run.text.slice(cursor), field: null });
  return segments.length ? segments : [{ text: run.text, field: null }];
}

function closestRunKey(node) {
  let el = node && node.nodeType === 3 ? node.parentElement : node;
  while (el && !(el.dataset && el.dataset.key)) el = el.parentElement;
  return el ? el.dataset.key : null;
}

export default function DocPreview({
  paragraphs,
  fields,
  onRunClick,
  onRemoveField,
  onSelectionTag,
  addressBlock,
  contentWidthPx,
}) {
  const [selectionPopup, setSelectionPopup] = useState(null);

  const fieldsByRunKey = new Map();
  fields.forEach((f) => {
    const key = `${f.pIndex}-${f.rIndex}`;
    if (!fieldsByRunKey.has(key)) fieldsByRunKey.set(key, []);
    fieldsByRunKey.get(key).push(f);
  });

  const handleMouseUp = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      setSelectionPopup(null);
      return;
    }
    const text = sel.toString().trim();
    if (!text) {
      setSelectionPopup(null);
      return;
    }
    const anchorKey = closestRunKey(sel.anchorNode);
    const focusKey = closestRunKey(sel.focusNode);
    // Only offer tagging when the selection stays inside a single run —
    // tagging across runs/paragraphs isn't supported, keeps this reliable.
    if (!anchorKey || anchorKey !== focusKey) {
      setSelectionPopup(null);
      return;
    }
    const [pIndex, rIndex] = anchorKey.split("-").map(Number);
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setSelectionPopup({ pIndex, rIndex, text, top: rect.top, left: rect.left + rect.width / 2 });
  }, []);

  function confirmSelectionTag() {
    if (!selectionPopup) return;
    onSelectionTag(selectionPopup.pIndex, selectionPopup.rIndex, selectionPopup.text);
    window.getSelection()?.removeAllRanges();
    setSelectionPopup(null);
  }

  return (
    <div className="relative">
      {selectionPopup && (
        <button
          onClick={confirmSelectionTag}
          style={{
            position: "fixed",
            top: selectionPopup.top - 36,
            left: selectionPopup.left,
            transform: "translateX(-50%)",
          }}
          className="z-50 flex items-center gap-1 bg-ink text-white text-xs font-medium px-2.5 py-1.5 rounded-lg shadow-lg hover:bg-ink/90"
        >
          <Tag size={11} /> Tag as field
        </button>
      )}
      <div
        onMouseUp={handleMouseUp}
        className="bg-white border border-line rounded-xl shadow-card p-10 font-serif text-ink max-h-[70vh] overflow-y-auto mx-auto"
        style={contentWidthPx ? { maxWidth: contentWidthPx + 80 } : undefined}
      >
        {paragraphs.map((p) => {
          const inAddressBlock =
            addressBlock && p.pIndex >= addressBlock.startP && p.pIndex <= addressBlock.endP;
          const hasContent = p.runs.some((r) => r.type === "image" || r.type === "tab" || r.text.trim());
          if (!hasContent) {
            // An intentionally blank line used purely for vertical spacing.
            // Previously rendered as a flat 12px div regardless of the
            // paragraph's real spacing/line-height, which is exactly the
            // kind of gap that makes a letterhead (crest + blank line +
            // address) look compressed compared to the actual document —
            // rendering it as a real (empty) paragraph with its own
            // resolved style lets it take up its true height.
            return (
              <p key={p.pIndex} style={paragraphStyle(p)}>
                &nbsp;
              </p>
            );
          }
          // Floating (anchored) images — e.g. a crest positioned beside a
          // school name with text wrap turned off — are pulled out of the
          // normal inline run flow and layered on top of the paragraph at
          // their real offset instead, so they render where Word actually
          // puts them rather than jammed inline against adjacent text.
          const anchoredImages = p.runs.filter((r) => r.type === "image" && r.anchored);
          const inlineRuns = p.runs.filter((r) => !(r.type === "image" && r.anchored));
          return (
            <p
              key={p.pIndex}
              className={`relative ${inAddressBlock ? "bg-amber-50/60 -mx-2 px-2 rounded" : ""}`}
              style={paragraphStyle(p)}
            >
              {anchoredImages.map((run) =>
                run.dataUrl ? (
                  <img
                    key={run.rIndex}
                    src={run.dataUrl}
                    alt=""
                    style={{
                      position: "absolute",
                      left: run.offsetXPx,
                      top: run.offsetYPx,
                      width: run.widthPx || undefined,
                      height: run.heightPx || undefined,
                      pointerEvents: "none",
                    }}
                  />
                ) : null
              )}
              {inlineRuns.map((run) => {
                if (run.type === "tab") {
                  return <TabSpacer key={run.rIndex} count={run.tabCount} />;
                }
                if (run.type === "image") {
                  return run.dataUrl ? (
                    <img
                      key={run.rIndex}
                      src={run.dataUrl}
                      alt=""
                      style={{
                        width: run.widthPx || undefined,
                        height: run.heightPx || undefined,
                        display: "inline-block",
                        verticalAlign: "middle",
                      }}
                    />
                  ) : null;
                }
                if (!run.text.trim()) {
                  return <span key={run.rIndex}>{run.text}</span>;
                }
                const runKey = `${p.pIndex}-${run.rIndex}`;
                const runFields = fieldsByRunKey.get(runKey) || [];
                const segments = buildSegments(run, runFields);
                const isSimpleRun = segments.length === 1 && !segments[0].field;

                return (
                  <span key={run.rIndex}>
                    {run.tabsBefore > 0 && <TabSpacer count={run.tabsBefore} />}
                    <span
                      data-key={runKey}
                      style={runTextStyle(run)}
                      className={[
                        run.bold ? "font-bold" : "",
                        run.underline ? "underline" : "",
                        run.italic ? "italic" : "",
                      ].join(" ")}
                    >
                      {segments.map((seg, i) => (
                        <span
                          key={i}
                          onClick={() => {
                            if (seg.field) {
                              onRemoveField(seg.field.id);
                              return;
                            }
                            // A native click fires right after a real drag-
                            // selection too — without this guard, selecting
                            // "just this phrase" for the popup would also
                            // simultaneously whole-run-tag the entire
                            // sentence via this same click, masking the
                            // precise selection with the whole run.
                            const sel = window.getSelection();
                            const hasActiveSelection =
                              sel && !sel.isCollapsed && sel.toString().trim().length > 0;
                            if (isSimpleRun && !hasActiveSelection) {
                              onRunClick(p.pIndex, run.rIndex, run.text);
                            }
                          }}
                          className={[
                            "rounded px-0.5 transition-colors",
                            seg.field
                              ? "cursor-pointer bg-accentSoft outline outline-1 outline-accent/40"
                              : isSimpleRun
                              ? "cursor-pointer hover:bg-line/60"
                              : "",
                          ].join(" ")}
                          title={
                            seg.field
                              ? `Field: ${seg.field.label} (click to remove)`
                              : isSimpleRun
                              ? "Click to tag as a field, or select part of the text to tag just that"
                              : "Select this text to tag just that part as a field"
                          }
                        >
                          {seg.text}
                        </span>
                      ))}
                    </span>
                  </span>
                );
              })}
            </p>
          );
        })}
      </div>
    </div>
  );
}
