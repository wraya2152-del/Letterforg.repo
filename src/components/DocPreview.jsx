import { runTextStyle, paragraphStyle } from "../lib/runStyle";

export default function DocPreview({ paragraphs, fields, onRunClick, addressBlock, contentWidthPx }) {
  const fieldByRun = new Map(fields.map((f) => [`${f.pIndex}-${f.rIndex}`, f]));

  return (
    <div
      className="bg-white border border-line rounded-xl shadow-card p-10 font-serif leading-snug text-ink max-h-[70vh] overflow-y-auto mx-auto"
      style={contentWidthPx ? { maxWidth: contentWidthPx + 80 } : undefined}
    >
      {paragraphs.map((p) => {
        const inAddressBlock =
          addressBlock && p.pIndex >= addressBlock.startP && p.pIndex <= addressBlock.endP;
        const hasContent = p.runs.some((r) => r.type === "image" || r.text.trim());
        if (!hasContent) return <div key={p.pIndex} className="h-3" />;
        return (
          <p
            key={p.pIndex}
            className={`mb-1 ${inAddressBlock ? "bg-amber-50/60 -mx-2 px-2 rounded" : ""}`}
            style={paragraphStyle(p)}
          >
            {p.runs.map((run) => {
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
              const field = fieldByRun.get(`${p.pIndex}-${run.rIndex}`);
              return (
                <span
                  key={run.rIndex}
                  onClick={() => onRunClick(p.pIndex, run.rIndex, run.text)}
                  style={runTextStyle(run)}
                  className={[
                    "cursor-pointer rounded px-0.5 transition-colors",
                    run.bold ? "font-bold" : "",
                    run.underline ? "underline" : "",
                    run.italic ? "italic" : "",
                    field
                      ? "bg-accentSoft outline outline-1 outline-accent/40"
                      : "hover:bg-line/60",
                  ].join(" ")}
                  title={field ? `Field: ${field.label} (click to remove)` : "Click to tag as a field"}
                >
                  {run.text}
                </span>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}
