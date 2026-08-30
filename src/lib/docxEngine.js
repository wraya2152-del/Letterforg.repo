import JSZip from "jszip";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const TWIPS_PER_PX = 15; // 1440 twips/inch, 96px/inch

function twipsAttr(el, name) {
  const v = el && el.getAttribute(name);
  return v != null && v !== "" ? parseInt(v, 10) : null;
}

/** Reads only what's explicitly set on this exact <w:pPr> — no inheritance. */
function readPPrRaw(pPr) {
  if (!pPr) return { spacing: null, ind: null, align: null, pStyleId: null };
  const spacing = qDirect(pPr, "spacing")[0];
  const ind = qDirect(pPr, "ind")[0];
  const jc = qDirect(pPr, "jc")[0];
  const pStyle = qDirect(pPr, "pStyle")[0];
  return {
    spacing: spacing
      ? {
          before: twipsAttr(spacing, "w:before"),
          after: twipsAttr(spacing, "w:after"),
          line: twipsAttr(spacing, "w:line"),
          lineRule: spacing.getAttribute("w:lineRule"),
        }
      : null,
    ind: ind
      ? {
          left: twipsAttr(ind, "w:left") ?? twipsAttr(ind, "w:start"),
          right: twipsAttr(ind, "w:right") ?? twipsAttr(ind, "w:end"),
          firstLine: twipsAttr(ind, "w:firstLine"),
          hanging: twipsAttr(ind, "w:hanging"),
        }
      : null,
    align: jc ? alignFromJc(jc.getAttribute("w:val")) : null,
    pStyleId: pStyle ? pStyle.getAttribute("w:val") : null,
  };
}

/** Reads only what's explicitly set on this exact <w:rPr> — no inheritance. */
function readRPrRaw(rPr) {
  if (!rPr) return {};
  const szEl = qDirect(rPr, "sz")[0];
  const colorEl = qDirect(rPr, "color")[0];
  const fontsEl = qDirect(rPr, "rFonts")[0];
  const rStyleEl = qDirect(rPr, "rStyle")[0];
  const colorVal = colorEl && colorEl.getAttribute("w:val");
  return {
    sizePt: szEl ? parseInt(szEl.getAttribute("w:val"), 10) / 2 : null,
    color: colorVal && colorVal.toLowerCase() !== "auto" ? `#${colorVal}` : null,
    fontFamily: fontsEl ? fontsEl.getAttribute("w:ascii") || fontsEl.getAttribute("w:hAnsi") : null,
    bold: qDirect(rPr, "b").length > 0 ? true : null,
    underline: qDirect(rPr, "u").length > 0 ? true : null,
    italic: qDirect(rPr, "i").length > 0 ? true : null,
    rStyleId: rStyleEl ? rStyleEl.getAttribute("w:val") : null,
  };
}

function mergeSpacing(base, override) {
  if (!override) return base;
  return {
    before: override.before ?? base?.before ?? null,
    after: override.after ?? base?.after ?? null,
    line: override.line ?? base?.line ?? null,
    lineRule: override.lineRule ?? base?.lineRule ?? null,
  };
}
function mergeInd(base, override) {
  if (!override) return base;
  return {
    left: override.left ?? base?.left ?? null,
    right: override.right ?? base?.right ?? null,
    firstLine: override.firstLine ?? base?.firstLine ?? null,
    hanging: override.hanging ?? base?.hanging ?? null,
  };
}
function mergeRPr(base, override) {
  if (!override) return base || {};
  return {
    sizePt: override.sizePt ?? base?.sizePt ?? null,
    color: override.color ?? base?.color ?? null,
    fontFamily: override.fontFamily ?? base?.fontFamily ?? null,
    bold: override.bold ?? base?.bold ?? null,
    underline: override.underline ?? base?.underline ?? null,
    italic: override.italic ?? base?.italic ?? null,
  };
}

/**
 * Parses word/styles.xml into a lookup table: docDefaults (docDefaults ->
 * rPrDefault/pPrDefault, the bottom of Word's inheritance chain) plus each
 * named style (paragraph or character) with its own basedOn/pPr/rPr, left
 * unresolved — resolution happens per-paragraph in effective*ForStyle,
 * since which style applies depends on what each paragraph references.
 */
function parseStylesXml(stylesXmlText) {
  const empty = { docDefaults: { pPr: {}, rPr: {} }, styles: new Map(), defaultParagraphStyleId: null };
  if (!stylesXmlText) return empty;
  const parser = new DOMParser();
  const doc = parser.parseFromString(stylesXmlText, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return empty;

  let docDefaultPPr = { spacing: null, ind: null, align: null };
  let docDefaultRPr = {};
  const docDefaultsEl = qAll(doc, "docDefaults")[0];
  if (docDefaultsEl) {
    const rPrDefault = qDirect(docDefaultsEl, "rPrDefault")[0];
    const pPrDefault = qDirect(docDefaultsEl, "pPrDefault")[0];
    if (rPrDefault) docDefaultRPr = readRPrRaw(qDirect(rPrDefault, "rPr")[0]);
    if (pPrDefault) docDefaultPPr = readPPrRaw(qDirect(pPrDefault, "pPr")[0]);
  }

  const styles = new Map();
  let defaultParagraphStyleId = null;
  qAll(doc, "style").forEach((styleEl) => {
    const styleId = styleEl.getAttribute("w:styleId");
    if (!styleId) return;
    const type = styleEl.getAttribute("w:type");
    const isDefault = styleEl.getAttribute("w:default") === "1";
    const basedOnEl = qDirect(styleEl, "basedOn")[0];
    styles.set(styleId, {
      type,
      basedOn: basedOnEl ? basedOnEl.getAttribute("w:val") : null,
      pPr: readPPrRaw(qDirect(styleEl, "pPr")[0]),
      rPr: readRPrRaw(qDirect(styleEl, "rPr")[0]),
    });
    if (type === "paragraph" && isDefault) defaultParagraphStyleId = styleId;
  });
  if (!defaultParagraphStyleId && styles.has("Normal")) defaultParagraphStyleId = "Normal";

  return { docDefaults: { pPr: docDefaultPPr, rPr: docDefaultRPr }, styles, defaultParagraphStyleId };
}

function resolveStyleChain(styleId, styleTable, seen = new Set()) {
  if (!styleId || seen.has(styleId) || !styleTable.styles.has(styleId)) return [];
  seen.add(styleId);
  const style = styleTable.styles.get(styleId);
  const ancestors = style.basedOn ? resolveStyleChain(style.basedOn, styleTable, seen) : [];
  return [...ancestors, style];
}

/** A paragraph's effective spacing/indent, from docDefaults up through its style's basedOn chain — before any direct overrides on the paragraph itself are applied. */
function effectivePPrForStyle(styleId, styleTable) {
  const chain = resolveStyleChain(styleId, styleTable);
  let spacing = styleTable.docDefaults.pPr.spacing || null;
  let ind = styleTable.docDefaults.pPr.ind || null;
  let align = styleTable.docDefaults.pPr.align || null;
  for (const s of chain) {
    spacing = mergeSpacing(spacing, s.pPr.spacing);
    ind = mergeInd(ind, s.pPr.ind);
    align = s.pPr.align ?? align;
  }
  return { spacing, ind, align };
}

/** A style's effective run properties (font/size/color/bold/etc), from docDefaults up through its basedOn chain. Used both for a paragraph style (run defaults for text in that paragraph) and a character style (rStyle on a specific run). */
function effectiveRPrForStyle(styleId, styleTable) {
  const chain = resolveStyleChain(styleId, styleTable);
  let rPr = styleTable.docDefaults.rPr || {};
  for (const s of chain) rPr = mergeRPr(rPr, s.rPr);
  return rPr;
}

async function getStyleTable(zip) {
  const file = zip.file("word/styles.xml");
  if (!file) return parseStylesXml(null);
  const text = await file.async("string");
  return parseStylesXml(text);
}

// ---------- low-level helpers ----------

function qAll(el, tag) {
  return Array.from(el.getElementsByTagNameNS(W_NS, tag));
}
function qDirect(el, tag) {
  return Array.from(el.childNodes).filter(
    (n) => n.nodeType === 1 && n.localName === tag
  );
}

/**
 * Runs (<w:r>) inside a paragraph aren't always direct children — Word
 * wraps recognized text (addresses, names, dates) in <w:smartTag>, and
 * tracked changes wrap runs in <w:ins>/<w:del>/<w:hyperlink>. Using
 * getElementsByTagNameNS walks the whole subtree (still in document
 * order) so none of those wrapped runs get silently dropped.
 */
function runsInParagraph(p) {
  return qAll(p, "r");
}

/** Signature string for a run's formatting, used to decide if two adjacent runs can merge. */
function rprSignature(run) {
  const rPr = qDirect(run, "rPr")[0];
  return rPr ? rPr.outerHTML : "";
}

function runText(run) {
  return qAll(run, "t")
    .map((t) => t.textContent)
    .join("");
}

/**
 * Merge adjacent <w:r> siblings within each paragraph that share identical
 * formatting, so a name/date/amount typed as one visual run isn't split
 * across 5 XML runs (common after spell-check/revision saves in Word).
 * Mutates the DOM in place.
 */
function mergeRunsInPlace(doc) {
  const body = doc.getElementsByTagNameNS(W_NS, "body")[0];
  const paragraphs = qAll(body, "p");
  for (const p of paragraphs) {
    const runs = runsInParagraph(p);
    let i = 0;
    while (i < runs.length - 1) {
      const a = runs[i];
      const b = runs[i + 1];
      // Only merge simple text runs (no drawings/tabs/breaks) with identical rPr
      const aHasOnlyText =
        qAll(a, "t").length > 0 &&
        qAll(a, "drawing").length === 0 &&
        qAll(a, "tab").length === 0 &&
        qAll(a, "br").length === 0;
      const bHasOnlyText =
        qAll(b, "t").length > 0 &&
        qAll(b, "drawing").length === 0 &&
        qAll(b, "tab").length === 0 &&
        qAll(b, "br").length === 0;
      if (aHasOnlyText && bHasOnlyText && rprSignature(a) === rprSignature(b)) {
        const aT = qAll(a, "t")[0];
        aT.textContent = runText(a) + runText(b);
        aT.setAttribute("xml:space", "preserve");
        // remove any extra <w:t> in a (shouldn't normally happen) and all of b
        qAll(a, "t")
          .slice(1)
          .forEach((extra) => extra.parentNode.removeChild(extra));
        b.parentNode.removeChild(b);
        runs.splice(i + 1, 1);
        // don't advance i — re-check merged run against the new next sibling
      } else {
        i++;
      }
    }
  }
}

// ---------- public: parse ----------

function alignFromJc(val) {
  if (val === "center") return "center";
  if (val === "right" || val === "end") return "right";
  if (val === "both" || val === "distribute") return "justify";
  return "left";
}

/**
 * Rebuilds the paragraphs array (pIndex/runs/node refs) by walking the
 * current state of an xmlDoc. Used both by parseDocx (first parse) and
 * after mutating the DOM directly (e.g. applyLetterhead), so callers
 * always have fresh, correct pIndex/rIndex references afterward.
 *
 * Captures enough styling (alignment, indentation, font size/color/family,
 * embedded images) for an accurate visual preview, not just plain text.
 * Most Word documents don't set every property directly on every paragraph
 * or run — they rely on the document's named styles (usually "Normal") or
 * docDefaults for font/spacing, so `styleTable` (from parseStylesXml) is
 * consulted as a fallback chain: direct pPr/rPr > referenced style's chain
 * > docDefaults. Without this, anything relying on style-level defaults
 * (very common — e.g. body text with no explicit <w:sz>) renders at a
 * generic guessed size/font instead of the document's real one.
 */
function deriveParagraphs(xmlDoc, styleTable) {
  const table = styleTable || {
    docDefaults: { pPr: {}, rPr: {} },
    styles: new Map(),
    defaultParagraphStyleId: null,
  };
  const body = xmlDoc.getElementsByTagNameNS(W_NS, "body")[0];
  const pNodes = qAll(body, "p");

  return pNodes.map((pNode, pIndex) => {
    const pPr = qDirect(pNode, "pPr")[0];
    const raw = readPPrRaw(pPr);
    const pStyleId = raw.pStyleId || table.defaultParagraphStyleId;
    const styleDefaults = effectivePPrForStyle(pStyleId, table);
    const finalSpacing = mergeSpacing(styleDefaults.spacing, raw.spacing);
    const finalInd = mergeInd(styleDefaults.ind, raw.ind);
    const align = raw.align || styleDefaults.align || "left";

    const beforePx = finalSpacing?.before != null ? Math.round(finalSpacing.before / TWIPS_PER_PX) : null;
    const afterPx = finalSpacing?.after != null ? Math.round(finalSpacing.after / TWIPS_PER_PX) : null;
    let lineHeight = null;
    if (finalSpacing?.line != null) {
      if (finalSpacing.lineRule === "exact" || finalSpacing.lineRule === "atLeast") {
        lineHeight = `${Math.round(finalSpacing.line / TWIPS_PER_PX)}px`;
      } else {
        // "auto" (the common case): value is in 240ths of a single line.
        lineHeight = finalSpacing.line / 240;
      }
    }
    const leftPx = finalInd?.left != null ? Math.round(finalInd.left / TWIPS_PER_PX) : null;
    const rightPx = finalInd?.right != null ? Math.round(finalInd.right / TWIPS_PER_PX) : null;
    let firstLinePx = null;
    if (finalInd?.firstLine != null) firstLinePx = Math.round(finalInd.firstLine / TWIPS_PER_PX);
    else if (finalInd?.hanging != null) firstLinePx = -Math.round(finalInd.hanging / TWIPS_PER_PX);

    // Runs with no explicit <w:rPr> (or a partial one) inherit font/size/
    // color/bold from the paragraph's own style chain — computed once per
    // paragraph rather than per run since it only depends on pStyleId.
    const pRunDefaults = effectiveRPrForStyle(pStyleId, table);

    const runNodes = runsInParagraph(pNode);
    const runs = runNodes
      .map((rNode, rIndex) => {
        const rPr = qDirect(rNode, "rPr")[0];
        const rawR = readRPrRaw(rPr);
        // A run can also reference its own character style (rStyle) —
        // rare in these letters, but resolved the same way: direct run
        // properties win, then the character style's chain, then the
        // paragraph style's chain, then docDefaults.
        const rStyleDefaults = rawR.rStyleId ? effectiveRPrForStyle(rawR.rStyleId, table) : null;
        const finalR = mergeRPr(mergeRPr(pRunDefaults, rStyleDefaults), rawR);

        const bold = !!finalR.bold;
        const underline = !!finalR.underline;
        const italic = !!finalR.italic;
        const sizePt = finalR.sizePt;
        const color = finalR.color;
        const fontFamily = finalR.fontFamily;

        const tNode = qAll(rNode, "t")[0];
        const blip = Array.from(rNode.getElementsByTagNameNS("*", "blip")).find(
          (b) => b.localName === "blip"
        );
        const tabCount = qDirect(rNode, "tab").length;

        if (tNode) {
          return {
            pIndex,
            rIndex,
            type: "text",
            text: tNode.textContent,
            bold,
            underline,
            italic,
            sizePt,
            color,
            fontFamily,
            tabsBefore: tabCount, // a <w:tab/> can sit alongside <w:t> in the same run
            node: tNode,
          };
        }
        if (blip) {
          const extentEl = Array.from(rNode.getElementsByTagNameNS("*", "extent"))[0];
          const cx = extentEl ? parseInt(extentEl.getAttribute("cx"), 10) : 0;
          const cy = extentEl ? parseInt(extentEl.getAttribute("cy"), 10) : 0;

          // A picture is either <wp:inline> (flows with the text, sized by
          // its own space in the run) or <wp:anchor> (floats at a fixed
          // offset, often overlapping the text with wrap turned off — the
          // common way a crest sits beside a school name). Treating both
          // as plain inline images collapses the floating case into the
          // text flow with no offset, which is what made anchored crests
          // render jammed up against adjacent text.
          const drawing = Array.from(rNode.getElementsByTagNameNS("*", "drawing"))[0];
          const anchorEl =
            drawing &&
            Array.from(drawing.childNodes).find((n) => n.nodeType === 1 && n.localName === "anchor");

          let anchored = false;
          let offsetXPx = 0;
          let offsetYPx = 0;
          let wrapNone = false;
          if (anchorEl) {
            anchored = true;
            const posH = Array.from(anchorEl.childNodes).find(
              (n) => n.nodeType === 1 && n.localName === "positionH"
            );
            const posV = Array.from(anchorEl.childNodes).find(
              (n) => n.nodeType === 1 && n.localName === "positionV"
            );
            const offH =
              posH && Array.from(posH.childNodes).find((n) => n.nodeType === 1 && n.localName === "posOffset");
            const offV =
              posV && Array.from(posV.childNodes).find((n) => n.nodeType === 1 && n.localName === "posOffset");
            offsetXPx = offH ? Math.round(parseInt(offH.textContent, 10) / 9525) : 0;
            offsetYPx = offV ? Math.round(parseInt(offV.textContent, 10) / 9525) : 0;
            wrapNone = Array.from(anchorEl.childNodes).some(
              (n) => n.nodeType === 1 && n.localName === "wrapNone"
            );
          }

          return {
            pIndex,
            rIndex,
            type: "image",
            text: "",
            rId: blip.getAttributeNS(R_NS, "embed") || blip.getAttribute("r:embed"),
            widthPx: cx ? Math.round(cx / 9525) : null,
            heightPx: cy ? Math.round(cy / 9525) : null,
            dataUrl: null,
            anchored,
            offsetXPx,
            offsetYPx,
            wrapNone,
            node: rNode,
          };
        }
        if (tabCount > 0) {
          // A run that's just tab stop(s) with no text of its own — still
          // real visual spacing (common in fee-breakdown-style columns
          // built with tabs rather than a table), not safe to drop.
          return { pIndex, rIndex, type: "tab", text: "", tabCount, node: rNode };
        }
        return null; // break-only runs etc.
      })
      .filter(Boolean);
    return {
      pIndex,
      runs,
      isEmpty: runs.length === 0,
      node: pNode,
      align,
      beforePx,
      afterPx,
      lineHeight,
      leftPx,
      rightPx,
      firstLinePx,
    };
  });
}

/**
 * Reads the page width and margins from the document's section properties
 * (twips, 1440 per inch) and returns the usable content width in px at
 * 96dpi — used to size the preview container so line-wrapping matches
 * what Word would actually do, instead of wrapping at an arbitrary panel
 * width.
 */
function getContentWidthPx(xmlDoc) {
  const sectPr = qAll(xmlDoc, "sectPr")[0];
  if (!sectPr) return null;
  const pgSz = qDirect(sectPr, "pgSz")[0];
  const pgMar = qDirect(sectPr, "pgMar")[0];
  const pageWidthTwips = pgSz ? parseInt(pgSz.getAttribute("w:w"), 10) : null;
  const leftTwips = pgMar ? parseInt(pgMar.getAttribute("w:left"), 10) : 1440;
  const rightTwips = pgMar ? parseInt(pgMar.getAttribute("w:right"), 10) : 1440;
  if (!pageWidthTwips) return null;
  const contentTwips = pageWidthTwips - leftTwips - rightTwips;
  return Math.round(contentTwips / 15); // twips -> px at 96dpi (1440 twips/in, 96px/in)
}

/**
 * Parses a docx ArrayBuffer into a structured, editable model:
 * { zip, xmlDoc, paragraphs: [{ pIndex, runs: [{rIndex, text, bold, underline, italic, node}] }] }
 * `node` is a live reference to the run's <w:t> element for later mutation.
 */
export async function parseDocx(arrayBuffer) {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXmlFile = zip.file("word/document.xml");
  if (!docXmlFile) throw new Error("Not a valid .docx (missing word/document.xml)");
  const xmlText = await docXmlFile.async("string");
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "application/xml");
  if (xmlDoc.getElementsByTagName("parsererror").length) {
    throw new Error("Could not parse document.xml — file may be corrupt");
  }

  mergeRunsInPlace(xmlDoc);

  const styleTable = await getStyleTable(zip);
  const paragraphs = deriveParagraphs(xmlDoc, styleTable);
  const contentWidthPx = getContentWidthPx(xmlDoc);

  return { zip, xmlDoc, paragraphs, contentWidthPx, styleTable };
}

function uint8ToBase64(bytes) {
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Resolves embedded images (crest/logo) for image-type runs into base64
 * data URLs, so a preview can actually display them — parsing/editing/
 * generating never need this, only the read-only preview UI does, so it's
 * kept as a separate opt-in step rather than baked into every parse.
 * Mutates the run objects in place (adds `.dataUrl`) and also returns the
 * model for convenience.
 */
export async function resolveImages(model) {
  const { zip, paragraphs } = model;
  const imageRuns = [];
  paragraphs.forEach((p) => p.runs.forEach((r) => r.type === "image" && imageRuns.push(r)));
  if (imageRuns.length === 0) return model;

  const relsDoc = await loadRelsDoc(zip);
  const relById = new Map(
    Array.from(relsDoc.getElementsByTagNameNS(REL_NS, "Relationship")).map((r) => [
      r.getAttribute("Id"),
      r,
    ])
  );

  for (const run of imageRuns) {
    const rel = run.rId && relById.get(run.rId);
    if (!rel) continue;
    const target = rel.getAttribute("Target");
    const normalized = target.replace(/^\/?word\//, "").replace(/^\.?\//, "");
    const mediaFile = zip.file(`word/${normalized}`) || zip.file(normalized);
    if (!mediaFile) continue;
    const bytes = await mediaFile.async("uint8array");
    const ext = (normalized.split(".").pop() || "png").toLowerCase();
    const mime = EXT_CONTENT_TYPES[ext] || "image/png";
    run.dataUrl = `data:${mime};base64,${uint8ToBase64(bytes)}`;
  }

  return model;
}

// ---------- public: field detection ----------

const MONTHS =
  "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE_RE = new RegExp(
  `\\b(?:(${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)\\s+(?:of\\s+)?(?:${MONTHS})\\s+\\d{4})\\b`,
  "i"
);
// Accepts a plain "$" as well as explicit currency codes/symbols common in
// Jamaican school correspondence (J$, US$, JMD, USD), and a bare number
// followed by the word "dollars" — school letters often write amounts either
// way depending on who typed them.
const MONEY_RE = /(?:\$|J\$|US\$|USD\s?|JMD\s?)\s?[\d,]+(?:\.\d{2})?|\b[\d,]+(?:\.\d{2})?\s?dollars\b/i;
// "Grade" is the common term, but Jamaican secondary schools also use
// "Form" (Form 1 - Form 6), and grade sometimes gets written reversed
// ("7th Grade") rather than "Grade 7".
const GRADE_RE =
  /\b(?:Grade|Form)\s+(?:One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|\d{1,2})\b|\b\d{1,2}(?:st|nd|rd|th)\s+Grade\b/i;
const DOB_LIKE_RE = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/;
const EMAIL_RE = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/;
// North American Numbering Plan format, which Jamaica also uses
// (876-xxx-xxxx) — covers dashes, dots, spaces, and optional parens/country code.
const PHONE_RE = /\b(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
// An honorific followed by a capitalized name — catches recipient/parent
// names mentioned in plain prose ("Dear Mr. Anderson", "...guardian, Mrs.
// Grant, ...") that the bold/underline-only name detection below would
// otherwise miss entirely.
const TITLE_NAME_RE = /\b(?:Mr|Mrs|Ms|Miss|Dr|Rev)\.\s+[A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+){0,2}\b/;
// A hand-written placeholder in a from-scratch template — "[Name]", "[Enter
// grade]" — unambiguous, so unlike the patterns above it doesn't need a
// length guard: any match becomes a field regardless of run length.
const PLACEHOLDER_RE = /\[([^[\]\n]{1,50})\]/g;

/** Best-effort field type guess from a hand-written placeholder's own text, e.g. "[Enter grade]" -> grade. */
function inferTypeFromLabel(label) {
  const l = label.toLowerCase();
  if (/\bbirth|\bborn\b/.test(l)) return "date";
  if (/\bdate\b/.test(l)) return "date";
  if (/\bgrade\b/.test(l)) return "grade";
  if (/\bamount|\bfee|\bcost|\$/.test(l)) return "amount";
  if (/\bname\b/.test(l)) return "name";
  if (/\baddress|\brecipient/.test(l)) return "address";
  return "custom";
}

// Boilerplate phrases that show up bold/underlined as part of the letterhead
// or standard closings — never real fields, so auto-detect skips them.
const BOILERPLATE = [
  "york castle high school",
  "methodist church",
  "board chairman",
  "principal",
  "bursar",
  "to whom it may concern",
  "p.o. box",
  "jamaica",
  "yours sincerely",
  "yours respectfully",
  "yours truly",
  "dear sir/madam",
  "total",
];

function isBoilerplate(text) {
  const t = text.trim().toLowerCase();
  if (t.length < 2) return true;
  return BOILERPLATE.some((b) => t === b || t.includes(b));
}

/**
 * Finds the last paragraph index that belongs to the letterhead — the
 * crest text, address, phone/email, board chairman/principal lines — by
 * locating the salutation ("Dear ..." or "TO WHOM IT MAY CONCERN") and
 * falling back to the date line itself if neither is present. Shared by
 * field detection (to exclude letterhead fragments) and the letterhead
 * capture UI (to suggest a sensible default boundary).
 */
export function detectLetterheadBoundary(paragraphs) {
  let dearIdx = -1;
  let dateLineIdx = -1;
  paragraphs.forEach(({ pIndex, runs }) => {
    const text = runs.map((r) => r.text).join("");
    if (dearIdx === -1 && (/^\s*dear\s/i.test(text) || /to whom it may concern/i.test(text))) {
      dearIdx = pIndex;
    }
    if (dateLineIdx === -1 && DATE_RE.test(text) && text.trim().length <= 40) {
      dateLineIdx = pIndex;
    }
  });
  if (dearIdx === -1) dearIdx = dateLineIdx;
  return dearIdx; // index of the boundary paragraph itself (Dear.../date line), not part of the letterhead
}

/**
 * Finds the last paragraph index that belongs to the actual letterhead —
 * just the crest/school-identity block (name, address, phone, board
 * chairman/principal) — stopping BEFORE the date line. This is narrower
 * than detectLetterheadBoundary on purpose: the date and recipient address
 * are per-letter content, not part of a reusable letterhead, even though
 * both come before "Dear ...". Falls back to detectLetterheadBoundary if no
 * date line is found (e.g. a letterhead-only capture with no date yet).
 */
export function detectLetterheadEnd(paragraphs) {
  let dateLineIdx = -1;
  paragraphs.forEach(({ pIndex, runs }) => {
    const text = runs.map((r) => r.text).join("");
    if (dateLineIdx === -1 && DATE_RE.test(text) && text.trim().length <= 40) {
      dateLineIdx = pIndex;
    }
  });
  if (dateLineIdx === -1) return detectLetterheadBoundary(paragraphs) - 1;
  return dateLineIdx - 1;
}

/**
 * Scans parsed paragraphs and returns suggested fields.
 * Each suggestion references a single run via {pIndex, rIndex}.
 */
export function detectFields(paragraphs) {
  const suggestions = [];
  let counter = 0;

  // Shared by date/amount/DOB/grade: a short/isolated match just tags the
  // whole run (simple, common case). A match embedded in a much longer
  // sentence ("...is presently a grade 7 student...", "...his Date of
  // Birth is August 23, 2010...") gets tagged as a substring field instead
  // — only that word becomes editable, findText-based, same trick used for
  // repeated names — so the field doesn't swallow the whole sentence.
  //
  // Whether a match is "the whole run" (simple, common case) or embedded in
  // more text is decided by comparing the match itself against the run's
  // full trimmed text — not an arbitrary length cutoff. A length threshold
  // mis-classified lines that use plain spaces (not tabs) for alignment,
  // e.g. "Parents Contribution          $ 15,000.00" as a single run under
  // the cutoff, swallowing the label into the field's value along with the
  // amount. Comparing the match itself catches that regardless of length.
  function pushMatches(regex, type, label, pIndex, run, text, trimmed, labelFn) {
    const matches = [...text.matchAll(new RegExp(regex.source, "gi"))];
    if (matches.length === 0) return;
    const isWholeRun = matches.length === 1 && matches[0][0].trim() === trimmed;
    matches.forEach((m, i) => {
      const lbl = labelFn ? labelFn(text) : label;
      if (isWholeRun) {
        suggestions.push(mkField(counter++, type, lbl, run));
        return;
      }
      suggestions.push({
        id: `f${counter++}`,
        type,
        label: matches.length > 1 ? `${lbl} ${i + 1}` : lbl,
        pIndex,
        rIndex: run.rIndex,
        originalText: m[0],
        findText: m[0],
      });
    });
  }

  const dearIdx = detectLetterheadBoundary(paragraphs);

  // Hand-written placeholders ("[Student Name]", "[Date]") are found first
  // and exhaustively, then grouped by their exact text — so the same
  // placeholder repeated several times in a from-scratch template links
  // together as one editable field, same as a real repeated name does.
  const placeholderOccurrences = [];
  const placeholderRunKeys = new Set();
  paragraphs.forEach(({ pIndex, runs }) => {
    runs.forEach((run) => {
      const text = run.text;
      if (!text || !text.trim()) return;
      const matches = [...text.matchAll(PLACEHOLDER_RE)];
      if (matches.length === 0) return;
      placeholderRunKeys.add(`${pIndex}-${run.rIndex}`);
      matches.forEach((m) => {
        const label = m[1].trim();
        if (!label) return;
        placeholderOccurrences.push({
          pIndex,
          rIndex: run.rIndex,
          matchText: m[0],
          label,
          isWholeRun: text.trim() === m[0] && matches.length === 1,
        });
      });
    });
  });

  // Unlike a real detected name (a specific string like "Kemar Robb" that's
  // very unlikely to coincidentally repeat with a different meaning), a
  // hand-written label like "[Name]" is a generic word you chose yourself —
  // reused labels are just as likely to mean two different things ("[Name]"
  // for the parent AND the student) as the same value repeated. So each
  // occurrence gets its own independent field by default; repeated labels
  // just get numbered ("Name 1", "Name 2") so they're easy to tell apart
  // and rename. Selecting/tagging text works the same way — no auto-linking
  // there either — so this stays consistent across both ways of tagging.
  const labelCounts = new Map();
  placeholderOccurrences.forEach((occ) => {
    labelCounts.set(occ.label, (labelCounts.get(occ.label) || 0) + 1);
  });
  const labelSeen = new Map();
  placeholderOccurrences.forEach((occ) => {
    const total = labelCounts.get(occ.label);
    const seenSoFar = (labelSeen.get(occ.label) || 0) + 1;
    labelSeen.set(occ.label, seenSoFar);
    const label = total > 1 ? `${occ.label} ${seenSoFar}` : occ.label;
    suggestions.push({
      id: `f${counter++}`,
      type: inferTypeFromLabel(occ.label),
      label,
      pIndex: occ.pIndex,
      rIndex: occ.rIndex,
      originalText: occ.matchText,
      ...(occ.isWholeRun ? {} : { findText: occ.matchText }),
    });
  });

  paragraphs.forEach(({ pIndex, runs }) => {
    runs.forEach((run) => {
      if (placeholderRunKeys.has(`${pIndex}-${run.rIndex}`)) return; // already handled above

      const text = run.text;
      const trimmed = text.trim();
      if (!trimmed) return;

      if (DATE_RE.test(text)) {
        pushMatches(DATE_RE, "date", "Date", pIndex, run, text, trimmed, (t) =>
          /\bbirth|\bborn\b/i.test(t) ? "Date of Birth" : "Date"
        );
        return;
      }
      if (MONEY_RE.test(text)) {
        pushMatches(MONEY_RE, "amount", "Amount", pIndex, run, text, trimmed);
        return;
      }
      if (DOB_LIKE_RE.test(text)) {
        pushMatches(DOB_LIKE_RE, "date", "Date of Birth", pIndex, run, text, trimmed);
        return;
      }
      if (GRADE_RE.test(text)) {
        pushMatches(GRADE_RE, "grade", "Grade", pIndex, run, text, trimmed);
        return;
      }
      if (EMAIL_RE.test(text)) {
        pushMatches(EMAIL_RE, "custom", "Email", pIndex, run, text, trimmed);
        return;
      }
      if (PHONE_RE.test(text) && !isBoilerplate(text)) {
        pushMatches(PHONE_RE, "custom", "Phone", pIndex, run, text, trimmed);
        return;
      }
      // Honorific + name in plain prose, body of the letter only — the
      // letterhead/signature block (before the salutation) often has its
      // own "Mr./Mrs. Principal Name" line that isn't a per-letter field.
      if ((dearIdx === -1 || pIndex > dearIdx) && TITLE_NAME_RE.test(text) && !isBoilerplate(text)) {
        pushMatches(TITLE_NAME_RE, "name", "Name", pIndex, run, text, trimmed);
        return;
      }
      // Bold or underlined standalone text that isn't boilerplate is very
      // likely a student name or subject line — this is how every sample
      // letter visually marks it. Only look after the salutation, and
      // require at least two words (or real length) to skip decorative
      // drop-cap-style single-letter/short fragments.
      if (
        (dearIdx === -1 || pIndex > dearIdx) &&
        (run.bold || run.underline) &&
        !isBoilerplate(text) &&
        trimmed.length > 2
      ) {
        const wordCount = trimmed.split(/\s+/).length;
        if (wordCount >= 2 || trimmed.length > 15) {
          suggestions.push(mkField(counter++, "name", "Name", run));
        }
      }
    });
  });

  // Second pass: a detected name/subject often repeats in plain prose too
  // (e.g. the underlined name at the top, then "This is to certify that
  // <name> is presently..." later in the same sentence-run). Find those
  // echoes as substring matches within other runs and link them to the
  // primary field so editing one value updates every mention on export.
  const nameFields = suggestions.filter(
    (f) => f.type === "name" && !f.echoOf && f.originalText.trim().length > 4
  );
  // Only whole-run suggestions make a run unavailable for further scanning —
  // substring-based ones (like an embedded "grade 7") can coexist with a
  // name echo in that same run, since they're different substrings of it.
  const usedKeys = new Set(
    suggestions.filter((f) => !f.findText).map((f) => `${f.pIndex}-${f.rIndex}`)
  );
  placeholderRunKeys.forEach((k) => usedKeys.add(k));

  paragraphs.forEach(({ pIndex, runs }) => {
    if (dearIdx !== -1 && pIndex <= dearIdx) return;
    runs.forEach((run) => {
      const key = `${pIndex}-${run.rIndex}`;
      if (usedKeys.has(key)) return;
      for (const primary of nameFields) {
        const needle = primary.originalText.trim();
        if (needle.length > 4 && run.text.includes(needle)) {
          suggestions.push({
            id: `f${counter++}`,
            type: "name-echo",
            label: primary.label,
            echoOf: primary.id,
            findText: needle,
            pIndex,
            rIndex: run.rIndex,
            originalText: run.text,
          });
          usedKeys.add(key);
          break;
        }
      }
    });
  });

  return suggestions;
}

function mkField(id, type, label, run) {
  return {
    id: `f${id}`,
    type,
    label,
    pIndex: run.pIndex,
    rIndex: run.rIndex,
    originalText: run.text,
  };
}

/**
 * True for a "date" field that represents the letter's own date line — as
 * opposed to a Date of Birth field, which also has type "date" but should
 * never be auto-filled with today's date.
 */
export function isLetterDateField(field) {
  return field.type === "date" && !/birth/i.test(field.label || "");
}

/** Today's date formatted the way these letters write dates, e.g. "August 25, 2026". */
export function todayFormatted() {
  return new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Checks a saved template's fields for the two easy-to-miss ones that
 * cause real mistakes if absent: a letter-date field (so every letter
 * doesn't silently keep the original upload's date) and a grade field (so
 * a student's grade doesn't stay whatever the template happened to say).
 * Returns the list of missing labels, e.g. ["Date", "Grade"].
 */
export function findMissingStandardFields(fields) {
  const missing = [];
  if (!fields.some((f) => isLetterDateField(f))) missing.push("Date");
  if (!fields.some((f) => f.type === "grade")) missing.push("Grade");
  return missing;
}

/**
 * A bracketed placeholder for a field, used to strip real student data out
 * of a template's underlying file (e.g. "[Date]", "[Grade 1]") so a
 * forgotten/unfilled field is obviously wrong in the output rather than
 * silently showing whoever's real information the template happened to be
 * made from.
 */
export function placeholderFor(field) {
  return `[${field.label || "Fill in"}]`;
}

/**
 * Finds the contiguous run of paragraphs between the first date-looking
 * paragraph and the first "Dear ..." salutation paragraph — this is the
 * recipient address block in every sample letter.
 */
export function detectAddressBlock(paragraphs) {
  let dateIdx = -1;
  let dearIdx = -1;
  paragraphs.forEach(({ pIndex, runs }) => {
    const text = runs.map((r) => r.text).join("");
    if (dateIdx === -1 && DATE_RE.test(text)) dateIdx = pIndex;
    if (dearIdx === -1 && /^\s*dear\s/i.test(text)) dearIdx = pIndex;
  });
  if (dateIdx === -1 || dearIdx === -1 || dearIdx <= dateIdx) return null;

  const blockParagraphs = paragraphs
    .filter((p) => p.pIndex > dateIdx && p.pIndex < dearIdx)
    .filter((p) => p.runs.some((r) => r.text.trim()));

  if (blockParagraphs.length === 0) return null;

  return {
    startP: blockParagraphs[0].pIndex,
    endP: blockParagraphs[blockParagraphs.length - 1].pIndex,
    lines: blockParagraphs.map((p) => p.runs.map((r) => r.text).join("")),
  };
}

// ---------- public: generate ----------

/**
 * Mutates a parsed model's live DOM nodes to reflect the given field edits.
 * Shared by generateDocx (export) and preview rendering (no zip/download),
 * so "what you'll get" is always derived from the exact same code path.
 */
export function applyEditsToModel({ paragraphs }, edits) {
  for (const edit of edits) {
    const para = paragraphs.find((p) => p.pIndex === edit.pIndex);
    if (!para || para.runs.length === 0) continue;

    if (edit.wholeParagraph) {
      // Put all the new text on the first run, blank the rest — used for
      // address-block lines where a paragraph's exact run split doesn't matter.
      para.runs.forEach((run, i) => {
        const newText = i === 0 ? edit.value : "";
        run.node.textContent = newText;
        run.node.setAttribute("xml:space", "preserve");
        run.text = newText; // keep the plain-JS copy in sync — this is what preview rendering reads
      });
    } else if (edit.findText) {
      // Substring replace within a run that also contains other static
      // text (e.g. a name repeated mid-sentence) — only that name's text
      // changes, the rest of the sentence is untouched.
      const run = para.runs.find((r) => r.rIndex === edit.rIndex);
      if (!run) continue;
      const newText = run.node.textContent.split(edit.findText).join(edit.value);
      run.node.textContent = newText;
      run.node.setAttribute("xml:space", "preserve");
      run.text = newText;
    } else {
      const run = para.runs.find((r) => r.rIndex === edit.rIndex);
      if (!run) continue;
      run.node.textContent = edit.value;
      run.node.setAttribute("xml:space", "preserve");
      run.text = edit.value;
    }
  }
}

/**
 * Applies field values back into the live XML DOM (mutates the parsed
 * model's nodes), then re-serializes and repackages as a .docx Blob.
 * `values` is [{pIndex, rIndex, value}] — for a multi-line address block,
 * pass one entry per line paragraph; extra lines beyond what the template
 * had are inserted as sibling paragraphs cloned from the last address line.
 */
export async function generateDocx(model, edits) {
  const { zip, xmlDoc } = model;
  applyEditsToModel(model, edits);

  const serializer = new XMLSerializer();
  const newXml = serializer.serializeToString(xmlDoc);

  zip.file("word/document.xml", newXml);
  const blob = await zip.generateAsync({
    type: "blob",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  return blob;
}

// ---------- public: letterhead library ----------

const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const IMAGE_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";

const EXT_CONTENT_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  emf: "image/x-emf",
  wmf: "image/x-wmf",
  tif: "image/tiff",
  tiff: "image/tiff",
};

async function loadRelsDoc(zip) {
  const relsFile = zip.file("word/_rels/document.xml.rels");
  const text = relsFile
    ? await relsFile.async("string")
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL_NS}"></Relationships>`;
  return new DOMParser().parseFromString(text, "application/xml");
}

async function loadContentTypesDoc(zip) {
  const ctFile = zip.file("[Content_Types].xml");
  const text = await ctFile.async("string");
  return new DOMParser().parseFromString(text, "application/xml");
}

/**
 * Captures a reusable letterhead from an already-parsed template: every
 * paragraph from the top of the document through `endPIndex` (inclusive),
 * plus any embedded images those paragraphs reference (crest, logo) and
 * enough relationship metadata to re-attach them to a different document
 * later. Everything returned is plain serializable data (strings + byte
 * arrays) so it's safe to store as-is in IndexedDB.
 */
export async function extractLetterhead({ zip, xmlDoc, paragraphs }, endPIndex) {
  const serializer = new XMLSerializer();
  const selected = paragraphs.filter((p) => p.pIndex <= endPIndex);
  if (selected.length === 0) throw new Error("Select at least one line for the letterhead.");

  const relsDoc = await loadRelsDoc(zip);
  const relById = new Map(
    Array.from(relsDoc.getElementsByTagNameNS(REL_NS, "Relationship")).map((r) => [
      r.getAttribute("Id"),
      r,
    ])
  );

  const mediaByRid = new Map(); // oldRid -> media record
  const paragraphsXml = [];

  for (const p of selected) {
    const pNode = p.node;
    const blips = Array.from(pNode.getElementsByTagNameNS("*", "blip")).filter(
      (b) => b.localName === "blip"
    );
    for (const blip of blips) {
      const rid = blip.getAttributeNS(R_NS, "embed") || blip.getAttribute("r:embed");
      if (!rid || mediaByRid.has(rid)) continue;
      const rel = relById.get(rid);
      if (!rel) continue;
      const target = rel.getAttribute("Target"); // e.g. "media/image1.png"
      const normalized = target.replace(/^\/?word\//, "").replace(/^\.?\//, "");
      const mediaFile = zip.file(`word/${normalized}`) || zip.file(normalized);
      if (!mediaFile) continue;
      const bytes = await mediaFile.async("uint8array");
      const ext = (normalized.split(".").pop() || "png").toLowerCase();
      mediaByRid.set(rid, {
        oldRid: rid,
        ext,
        contentType: EXT_CONTENT_TYPES[ext] || "image/png",
        bytes,
      });
    }
    paragraphsXml.push(serializer.serializeToString(pNode));
  }

  return {
    paragraphsXml,
    media: Array.from(mediaByRid.values()),
  };
}

/**
 * Applies a captured letterhead to a different (already-parsed) template:
 * strips whatever's currently at the top of that document (through its own
 * detected letterhead boundary), copies over the letterhead's images with
 * freshly assigned relationship IDs so they can't collide with the target
 * document's existing ones, remaps the paragraph XML to point at those new
 * IDs, and inserts it all at the top. Returns a fresh model — re-derive
 * fields/address block from its `paragraphs` afterward, since indices shift.
 */
export async function applyLetterhead({ zip, xmlDoc, paragraphs }, letterhead) {
  const body = xmlDoc.getElementsByTagNameNS(W_NS, "body")[0];
  const cutoff = detectLetterheadEnd(paragraphs);

  // Remove the target doc's current letterhead paragraphs.
  paragraphs
    .filter((p) => p.pIndex <= cutoff)
    .forEach((p) => {
      if (p.node && p.node.parentNode) p.node.parentNode.removeChild(p.node);
    });

  // Wire up media: assign each image a relationship ID guaranteed not to
  // collide with the target document's existing ones.
  const relsDoc = await loadRelsDoc(zip);
  const relsRoot = relsDoc.documentElement;
  const existingIds = Array.from(relsDoc.getElementsByTagNameNS(REL_NS, "Relationship")).map(
    (r) => parseInt((r.getAttribute("Id") || "").replace(/\D/g, ""), 10) || 0
  );
  let nextId = Math.max(0, ...existingIds) + 1;

  const ctDoc = await loadContentTypesDoc(zip);
  const ctRoot = ctDoc.documentElement;
  const existingDefaults = new Set(
    Array.from(ctDoc.getElementsByTagNameNS(CT_NS, "Default")).map((d) =>
      (d.getAttribute("Extension") || "").toLowerCase()
    )
  );

  const ridMap = new Map(); // oldRid -> newRid
  let mediaCounter = Date.now() % 100000;
  for (const m of letterhead.media || []) {
    const newRid = `rId${nextId++}`;
    ridMap.set(m.oldRid, newRid);
    const mediaFilename = `letterhead_${mediaCounter++}.${m.ext}`;
    zip.file(`word/media/${mediaFilename}`, m.bytes);

    const rel = relsDoc.createElementNS(REL_NS, "Relationship");
    rel.setAttribute("Id", newRid);
    rel.setAttribute("Type", IMAGE_REL_TYPE);
    rel.setAttribute("Target", `media/${mediaFilename}`);
    relsRoot.appendChild(rel);

    if (!existingDefaults.has(m.ext)) {
      const def = ctDoc.createElementNS(CT_NS, "Default");
      def.setAttribute("Extension", m.ext);
      def.setAttribute("ContentType", m.contentType);
      ctRoot.appendChild(def);
      existingDefaults.add(m.ext);
    }
  }

  const serializer = new XMLSerializer();
  zip.file("word/_rels/document.xml.rels", serializer.serializeToString(relsDoc));
  zip.file("[Content_Types].xml", serializer.serializeToString(ctDoc));

  // Parse each saved paragraph, remap any r:embed references to the new
  // relationship IDs, then import it into the target document and insert
  // at the very top of the body (before whatever paragraphs remain).
  // NOTE: remapping is done via namespace-aware DOM attribute access, not
  // string matching — serializing a paragraph in isolation can rename the
  // "r:" prefix to something auto-generated (e.g. "ns1:"), so looking for
  // the literal text `r:embed="..."` silently finds nothing.
  const parser = new DOMParser();
  const firstRemaining = qDirect(body, "p")[0] || null;
  for (const pXml of letterhead.paragraphsXml) {
    const parsed = parser.parseFromString(pXml, "application/xml");
    if (parsed.getElementsByTagName("parsererror").length) continue;

    const blips = Array.from(parsed.getElementsByTagNameNS("*", "blip")).filter(
      (b) => b.localName === "blip"
    );
    for (const blip of blips) {
      const attr = blip.getAttributeNodeNS(R_NS, "embed");
      if (attr && ridMap.has(attr.value)) {
        attr.value = ridMap.get(attr.value);
      }
    }

    const imported = xmlDoc.importNode(parsed.documentElement, true);
    body.insertBefore(imported, firstRemaining);
  }

  const styleTable = await getStyleTable(zip);
  const newParagraphs = deriveParagraphs(xmlDoc, styleTable);
  return { zip, xmlDoc, paragraphs: newParagraphs, contentWidthPx: getContentWidthPx(xmlDoc), styleTable };
}
