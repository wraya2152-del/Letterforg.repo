import JSZip from "jszip";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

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

  const body = xmlDoc.getElementsByTagNameNS(W_NS, "body")[0];
  const pNodes = qAll(body, "p");

  const paragraphs = pNodes.map((pNode, pIndex) => {
    const runNodes = runsInParagraph(pNode);
    const runs = runNodes
      .map((rNode, rIndex) => {
        const tNode = qAll(rNode, "t")[0];
        if (!tNode) return null; // skip drawing/tab/br-only runs
        const rPr = qDirect(rNode, "rPr")[0];
        const bold = !!(rPr && qDirect(rPr, "b").length);
        const underline = !!(rPr && qDirect(rPr, "u").length);
        const italic = !!(rPr && qDirect(rPr, "i").length);
        return {
          pIndex,
          rIndex,
          text: tNode.textContent,
          bold,
          underline,
          italic,
          node: tNode,
        };
      })
      .filter(Boolean);
    return { pIndex, runs, isEmpty: runs.length === 0 };
  });

  return { zip, xmlDoc, paragraphs };
}

// ---------- public: field detection ----------

const MONTHS =
  "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE_RE = new RegExp(
  `\\b(?:(${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)\\s+(?:of\\s+)?(?:${MONTHS})\\s+\\d{4})\\b`,
  "i"
);
const MONEY_RE = /\$\s?[\d,]+(?:\.\d{2})?/;
const GRADE_RE = /\bGrade\s+(?:Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|\d{1,2})\b/i;
const DOB_LIKE_RE = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/;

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
];

function isBoilerplate(text) {
  const t = text.trim().toLowerCase();
  if (t.length < 2) return true;
  return BOILERPLATE.some((b) => t === b || t.includes(b));
}

/**
 * Scans parsed paragraphs and returns suggested fields.
 * Each suggestion references a single run via {pIndex, rIndex}.
 */
export function detectFields(paragraphs) {
  const suggestions = [];
  let counter = 0;

  // Everything in the letterhead (crest text, address, phone/email, board
  // chairman/principal lines) sits before the salutation ("Dear ..."), and
  // is often split into oddly-sized run fragments for its decorative
  // styling. Restricting name-style detection to AFTER the salutation
  // avoids tagging letterhead fragments as fields — the body is where
  // real variable content (names, subject lines) actually lives.
  // Some letters skip a "Dear ..." salutation entirely and go straight to
  // "TO WHOM IT MAY CONCERN" as the opener — treat that the same way. Fall
  // back to the date line itself as the boundary if neither is present, so
  // the letterhead is always excluded from name-detection.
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

  paragraphs.forEach(({ pIndex, runs }) => {
    runs.forEach((run) => {
      const text = run.text;
      const trimmed = text.trim();
      if (!trimmed) return;

      // Guard long runs: a date/amount/grade token inside a much longer
      // sentence (e.g. "...his Date of Birth is August 23, 2010.") should
      // not swallow the whole sentence as the field's value.
      if (DATE_RE.test(text) && trimmed.length <= 40) {
        suggestions.push(mkField(counter++, "date", "Date", run));
        return;
      }
      if (MONEY_RE.test(text) && trimmed.length <= 60) {
        suggestions.push(mkField(counter++, "amount", "Amount", run));
        return;
      }
      if (DOB_LIKE_RE.test(text) && trimmed.length <= 30) {
        suggestions.push(mkField(counter++, "date", "Date of Birth", run));
        return;
      }
      if (GRADE_RE.test(text) && trimmed.length < 40) {
        suggestions.push(mkField(counter++, "grade", "Grade", run));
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
  const nameFields = suggestions.filter((f) => f.type === "name" && f.originalText.trim().length > 4);
  const usedKeys = new Set(suggestions.map((f) => `${f.pIndex}-${f.rIndex}`));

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
 * Applies field values back into the live XML DOM (mutates the parsed
 * model's nodes), then re-serializes and repackages as a .docx Blob.
 * `values` is [{pIndex, rIndex, value}] — for a multi-line address block,
 * pass one entry per line paragraph; extra lines beyond what the template
 * had are inserted as sibling paragraphs cloned from the last address line.
 */
export async function generateDocx({ zip, xmlDoc, paragraphs }, edits) {
  for (const edit of edits) {
    const para = paragraphs.find((p) => p.pIndex === edit.pIndex);
    if (!para || para.runs.length === 0) continue;

    if (edit.wholeParagraph) {
      // Put all the new text on the first run, blank the rest — used for
      // address-block lines where a paragraph's exact run split doesn't matter.
      para.runs.forEach((run, i) => {
        run.node.textContent = i === 0 ? edit.value : "";
        run.node.setAttribute("xml:space", "preserve");
      });
    } else if (edit.findText) {
      // Substring replace within a run that also contains other static
      // text (e.g. a name repeated mid-sentence) — only that name's text
      // changes, the rest of the sentence is untouched.
      const run = para.runs.find((r) => r.rIndex === edit.rIndex);
      if (!run) continue;
      run.node.textContent = run.node.textContent.split(edit.findText).join(edit.value);
      run.node.setAttribute("xml:space", "preserve");
    } else {
      const run = para.runs.find((r) => r.rIndex === edit.rIndex);
      if (!run) continue;
      run.node.textContent = edit.value;
      run.node.setAttribute("xml:space", "preserve");
    }
  }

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
