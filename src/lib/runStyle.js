// Word's default body text size when a run has no explicit <w:sz> — most
// docs never override this, so it's a reasonable fallback for preview
// rendering (we don't parse styles.xml's docDefaults for this; not worth
// the complexity for a preview-only concern).
const DEFAULT_SIZE_PT = 10;

// A handful of common Word fonts have no reliable web equivalent — give
// each a same-flavor fallback stack so the preview reads close to the
// original even though the exact typeface won't render in a browser.
const FONT_FALLBACKS = {
  "edwardian script itc": '"Brush Script MT", cursive',
  "times new roman": '"Times New Roman", Times, serif',
  calibri: "Calibri, Candara, Segoe, sans-serif",
  cambria: "Cambria, Georgia, serif",
  "book antiqua": '"Book Antiqua", Palatino, serif',
};

export function runTextStyle(run) {
  const style = {
    fontSize: `${run.sizePt || DEFAULT_SIZE_PT}pt`,
  };
  if (run.color) style.color = run.color;
  if (run.fontFamily) {
    const key = run.fontFamily.toLowerCase();
    style.fontFamily = FONT_FALLBACKS[key] || `"${run.fontFamily}", serif`;
  }
  return style;
}

export function paragraphStyle(p) {
  const style = {
    textAlign: p.align || "left",
    marginTop: p.beforePx != null ? p.beforePx : undefined,
    // Fall back to a comfortable default gap rather than Tailwind's very
    // tight mb-1 — this only triggers if the document's own styles truly
    // specify nothing anywhere (paragraph, its style chain, docDefaults).
    marginBottom: p.afterPx != null ? p.afterPx : 8,
    lineHeight: p.lineHeight != null ? p.lineHeight : 1.5,
  };
  if (p.leftPx != null) style.marginLeft = p.leftPx;
  if (p.rightPx != null) style.marginRight = p.rightPx;
  if (p.firstLinePx != null) style.textIndent = p.firstLinePx;
  return style;
}
