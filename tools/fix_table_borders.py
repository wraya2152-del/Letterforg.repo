"""
Makes the main table's borders explicit in the document instead of relying
on the "TableGrid" table STYLE to supply them.

THE PROBLEM
-----------
The grade table declares no borders of its own. It references the built-in
"TableGrid" style, and that style defines all six borders (top/left/bottom/
right/insideH/insideV). Word resolves style-inherited borders, so the table
looks fully ruled in Word and in the exported .docx.

docx-preview does not resolve them the same way. Measured in the rendered
preview, the last cell of every 13-cell grade row came back with
`border-right-width: 0px`, while rows whose cells carry their own explicit
borders came back `1px`. That is the missing right-hand rule: not a width
overflow, not a clipped page — the border was never drawn at all, because
nothing in the document itself said to draw it.

THE FIX
-------
Copy the exact border definition out of the referenced table style and write
it into the table's own <w:tblPr> as <w:tblBorders>. This changes nothing
about how Word renders the file (it's the same values Word was already
inheriting), and it gives docx-preview something concrete to draw.

Deliberately faithful rather than cosmetic: the values are read from the
style actually referenced by the table, not invented. A template that
genuinely wants no borders keeps having none.

Run:  python3 tools/fix_table_borders.py
"""
import zipfile, re, shutil, sys, os

SRC = "assets/york-castle-template.docx"
BACKUP = "assets/york-castle-template.before-borders-fix.docx"


def main():
    if not os.path.exists(SRC):
        sys.exit(f"can't find {SRC} — run this from the repo root")
    if not os.path.exists(BACKUP):
        shutil.copy2(SRC, BACKUP)
        print(f"backed up -> {BACKUP}")

    with zipfile.ZipFile(SRC) as z:
        names = z.namelist()
        contents = {n: z.read(n) for n in names}

    xml = contents["word/document.xml"].decode("utf-8")
    styles = contents["word/styles.xml"].decode("utf-8")

    fixed = 0

    def fix_tblpr(match):
        nonlocal fixed
        tblpr = match.group(0)

        if "<w:tblBorders>" in tblpr:
            return tblpr  # already explicit — leave it exactly as the designer set it

        style_ref = re.search(r'<w:tblStyle w:val="([^"]+)"', tblpr)
        if not style_ref:
            return tblpr  # no style to inherit from; nothing to make explicit

        style_id = style_ref.group(1)
        style_block = re.search(
            r'<w:style [^>]*w:styleId="' + re.escape(style_id) + r'".*?</w:style>',
            styles, re.S)
        if not style_block:
            return tblpr
        borders = re.search(r"<w:tblBorders>.*?</w:tblBorders>", style_block.group(0), re.S)
        if not borders:
            return tblpr  # the style defines no borders — so none are intended

        # <w:tblBorders> must sit in schema order: after tblStyle/tblW/tblInd,
        # before tblLayout/tblCellMar. Inserting right before tblLayout when
        # present, else appending, satisfies that for these documents.
        insert = borders.group(0)
        if "<w:tblLayout" in tblpr:
            out = tblpr.replace("<w:tblLayout", insert + "<w:tblLayout", 1)
        else:
            out = tblpr.replace("</w:tblPr>", insert + "</w:tblPr>", 1)

        fixed += 1
        print(f"  made borders explicit on a table using style '{style_id}'")
        return out

    xml = re.sub(r"<w:tblPr>.*?</w:tblPr>", fix_tblpr, xml, flags=re.S)

    if not fixed:
        print("nothing to change — every table already declares its own borders")
        return

    contents["word/document.xml"] = xml.encode("utf-8")
    with zipfile.ZipFile(SRC, "w", zipfile.ZIP_DEFLATED) as z:
        for n in names:
            z.writestr(n, contents[n])
    print("done")


if __name__ == "__main__":
    main()
