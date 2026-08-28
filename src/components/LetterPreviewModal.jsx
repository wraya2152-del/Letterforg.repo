import { X, Download } from "lucide-react";
import { runTextStyle, paragraphStyle } from "../lib/runStyle";

function TabSpacer({ count = 1 }) {
  return <span style={{ display: "inline-block", width: `${1.5 * count}em` }} aria-hidden="true" />;
}

export default function LetterPreviewModal({
  title,
  paragraphs,
  onClose,
  onDownload,
  downloading,
  actionLabel = "Download .docx",
  contentWidthPx,
}) {
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-6">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-line shrink-0">
          <h3 className="font-semibold text-ink">{title}</h3>
          <button onClick={onClose} className="text-muted hover:text-ink">
            <X size={18} />
          </button>
        </div>

        <div className="p-8 overflow-y-auto bg-paper">
          <div
            className="bg-white border border-line rounded-xl shadow-card p-10 font-serif text-ink mx-auto"
            style={contentWidthPx ? { maxWidth: contentWidthPx + 80 } : undefined}
          >
            {paragraphs.map((p) => {
              const hasContent = p.runs.some((r) => r.type === "image" || r.type === "tab" || r.text.trim());
              if (!hasContent) return <div key={p.pIndex} className="h-3" />;
              return (
                <p key={p.pIndex} style={paragraphStyle(p)}>
                  {p.runs.map((run) => {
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
                    return (
                      <span key={run.rIndex}>
                        {run.tabsBefore > 0 && <TabSpacer count={run.tabsBefore} />}
                        <span
                          style={runTextStyle(run)}
                          className={[
                            run.bold ? "font-bold" : "",
                            run.underline ? "underline" : "",
                            run.italic ? "italic" : "",
                          ].join(" ")}
                        >
                          {run.text}
                        </span>
                      </span>
                    );
                  })}
                </p>
              );
            })}
          </div>
        </div>

        <p className="px-6 pt-3 pb-1 text-[11px] text-muted shrink-0">
          Preview approximates layout — line wrapping and exact spacing may differ slightly from
          the downloaded file.
        </p>

        {onDownload && (
          <div className="px-6 py-4 border-t border-line flex justify-end shrink-0">
            <button
              onClick={onDownload}
              disabled={downloading}
              className="flex items-center gap-1.5 bg-accent text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-accent/90 transition-colors disabled:opacity-60"
            >
              <Download size={15} /> {downloading ? "Generating…" : actionLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
