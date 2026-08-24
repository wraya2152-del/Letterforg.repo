export default function DocPreview({ paragraphs, fields, onRunClick, addressBlock }) {
  const fieldByRun = new Map(fields.map((f) => [`${f.pIndex}-${f.rIndex}`, f]));

  return (
    <div className="bg-white border border-line rounded-xl shadow-card p-10 font-serif text-[13px] leading-relaxed text-ink max-h-[70vh] overflow-y-auto">
      {paragraphs.map((p) => {
        const inAddressBlock =
          addressBlock && p.pIndex >= addressBlock.startP && p.pIndex <= addressBlock.endP;
        if (p.runs.length === 0) return <div key={p.pIndex} className="h-3" />;
        return (
          <p
            key={p.pIndex}
            className={`mb-1 ${inAddressBlock ? "bg-amber-50/60 -mx-2 px-2 rounded" : ""}`}
          >
            {p.runs.map((run) => {
              if (!run.text.trim()) {
                return <span key={run.rIndex}>{run.text}</span>;
              }
              const field = fieldByRun.get(`${p.pIndex}-${run.rIndex}`);
              return (
                <span
                  key={run.rIndex}
                  onClick={() => onRunClick(p.pIndex, run.rIndex, run.text)}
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
