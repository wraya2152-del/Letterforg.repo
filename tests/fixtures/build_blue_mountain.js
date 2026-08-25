// Builds tests/fixtures/blue_mountain_template.docx — a second, deliberately
// different school's template, complementary to mount_arlington_template.docx
// rather than duplicating it. Mount Arlington's template DOES include a
// phone number and the word "principal", so it exercises the upload
// heuristic's detection path. This one deliberately omits both (no phone
// number at all, "Head of School" instead of "Principal"), specifically to
// test the opposite case: fields the heuristic can't detect must stay
// BLANK on a newly uploaded school's config, not silently inherit York
// Castle's real phone number and real principal's name from
// DEFAULT_CONFIG. That exact leak was a real, confirmed bug — see
// BLANK_TEMPLATE_CONFIG's own comment in src/config.js.
//
// Regenerate with: node tests/fixtures/build_blue_mountain.js
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, BorderStyle, AlignmentType, HeadingLevel, ShadingType,
  VerticalAlign
} = require("docx");
const fs = require("fs");

// Deliberately DIFFERENT from York Castle's template in every way that
// could reveal hidden assumptions in the app's code:
//  - different school name, fictional (avoids implying any real
//    institution's actual documents)
//  - different colors (deep green/gold instead of York Castle's own scheme)
//  - different field ORDER and different label wording
//  - different table structure/column count for the grade table
//  - a genuinely different visual layout, not just re-skinned York Castle
const GREEN = "1B4332";
const GOLD  = "B08D57";

const cell = (text, opts={}) => new TableCell({
  width: opts.width ? { size: opts.width, type: WidthType.DXA } : undefined,
  shading: opts.shade ? { type: ShadingType.CLEAR, fill: opts.shade } : undefined,
  verticalAlign: VerticalAlign.CENTER,
  children: [new Paragraph({
    alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT,
    children: [new TextRun({ text, bold: !!opts.bold, size: opts.size||18, color: opts.color })],
  })],
});

const doc = new Document({
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 } } },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: "BLUE MOUNTAIN PREPARATORY ACADEMY", bold: true, size: 36, color: GREEN })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: "Est. 1962 — Newcastle, St. Andrew, Jamaica", italics: true, size: 18, color: GOLD })],
      }),
      new Paragraph({ text: "" }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun({ text: "OFFICIAL ACADEMIC TRANSCRIPT", bold: true, size: 28, color: GREEN })],
      }),
      new Paragraph({ text: "" }),

      // Student info — different field ORDER and LABEL WORDING than York
      // Castle's template on purpose
      new Table({
        width: { size: 10800, type: WidthType.DXA },
        rows: [
          new TableRow({ children: [
            cell("Full Name:", {bold:true, shade:"E8E4D8"}), cell("§NAME§"),
            cell("Date of Birth:", {bold:true, shade:"E8E4D8"}), cell("§DOB§"),
          ]}),
          new TableRow({ children: [
            cell("Home Address:", {bold:true, shade:"E8E4D8"}), cell("§ADDRESS§"),
            cell("Prior School:", {bold:true, shade:"E8E4D8"}), cell("§AFTER§"),
          ]}),
          new TableRow({ children: [
            cell("Admission Date:", {bold:true, shade:"E8E4D8"}), cell("§ENTERED§"),
            cell("Withdrawal Date:", {bold:true, shade:"E8E4D8"}), cell("§LEFT§"),
          ]}),
        ],
      }),
      new Paragraph({ text: "" }),

      // Grade table — DIFFERENT column labels/order than York Castle
      new Table({
        width: { size: 10800, type: WidthType.DXA },
        rows: [
          new TableRow({ children: [
            cell("COURSE OF STUDY", {bold:true, shade:GREEN, color:"FFFFFF", width:2800}),
            cell("YR1", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("YR2", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("YR3", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("YR4", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("YR5", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("YR6", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("YR7", {bold:true, shade:GREEN, color:"FFFFFF", center:true, width:900}),
            cell("CSEC", {bold:true, shade:GOLD, color:"FFFFFF", center:true, width:1000}),
            cell("CAPE U1", {bold:true, shade:GOLD, color:"FFFFFF", center:true, width:1000}),
            cell("CAPE U2", {bold:true, shade:GOLD, color:"FFFFFF", center:true, width:1000}),
          ]}),
          new TableRow({ children: [
            cell("§EXTRA_NAME§"), cell("§EXTRA_G7§", {center:true}), cell("§EXTRA_G8§", {center:true}),
            cell("§EXTRA_G9§", {center:true}), cell("§EXTRA_G10§", {center:true}), cell("§EXTRA_G11§", {center:true}),
            cell("§EXTRA_G12§", {center:true}), cell("§EXTRA_G13§", {center:true}),
            cell("§EXTRA_CSEC§", {center:true}), cell("§EXTRA_CAPE1§", {center:true}), cell("§EXTRA_CAPE2§", {center:true}),
          ]}),
          new TableRow({ children: [
            cell("YEAR LABEL", {bold:true}), cell("§YR_G7§", {center:true}), cell("§YR_G8§", {center:true}),
            cell("§YR_G9§", {center:true}), cell("§YR_G10§", {center:true}), cell("§YR_G11§", {center:true}),
            cell("§YR_G12§", {center:true}), cell("§YR_G13§", {center:true}),
            cell(""), cell(""), cell(""),
          ]}),
          new TableRow({ children: [
            cell("CUMULATIVE GPA", {bold:true, shade:"E8E4D8"}), cell("§GPA_G7§", {center:true}), cell("§GPA_G8§", {center:true}),
            cell("§GPA_G9§", {center:true}), cell("§GPA_G10§", {center:true}), cell("§GPA_G11§", {center:true}),
            cell("§GPA_G12§", {center:true}), cell("§GPA_G13§", {center:true}),
            cell(""), cell(""), cell(""),
          ]}),
        ],
      }),
      new Paragraph({ text: "" }),
      new Paragraph({ children: [new TextRun({ text: "Cumulative GPA (all years): ", bold: true }), new TextRun("§GPATOP§")] }),
      new Paragraph({ children: [new TextRun({ text: "Co-Curricular Involvement: ", bold: true }), new TextRun("§CLUBS§")] }),
      new Paragraph({ children: [new TextRun({ text: "Leadership Roles: ", bold: true }), new TextRun("§OFFICES§")] }),
      new Paragraph({ text: "" }),
      new Paragraph({ children: [new TextRun({ text: "Attendance: ", bold: true }), new TextRun("§ATTENDANCE§"),
        new TextRun({ text: "    Punctuality: ", bold: true }), new TextRun("§PUNCTUALITY§")] }),
      new Paragraph({ children: [new TextRun({ text: "Conduct: ", bold: true }), new TextRun("§CONDUCT§"),
        new TextRun({ text: "    Participation: ", bold: true }), new TextRun("§PARTICIPATION§")] }),
      new Paragraph({ children: [new TextRun({ text: "Health Notes: ", bold: true }), new TextRun("§HEALTH§")] }),
      new Paragraph({ text: "" }),
      new Paragraph({ children: [new TextRun({ text: "Issued: " }), new TextRun("§DATE§")] }),
      new Paragraph({ children: [new TextRun({ text: "Head of School: " }), new TextRun("§PRINCIPAL§")] }),
    ],
  }],
});

Packer.toBuffer(doc).then(buf => {
  const outPath = require("path").join(__dirname, "blue_mountain_template.docx");
  fs.writeFileSync(outPath, buf);
  console.log("built " + outPath);
});
