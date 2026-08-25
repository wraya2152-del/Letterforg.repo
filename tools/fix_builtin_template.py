"""
Fixes three formatting issues in the built-in York Castle template, at the
source (the .docx itself) rather than by overriding them in code.

That distinction matters: the export deliberately treats a template's own
formatting as authoritative, so that an uploaded school's template renders
the way that school designed it. Patching these in code would mean
Transcripta silently overruling every school's formatting choices. Fixing
the template file fixes York Castle's transcript and leaves everyone
else's alone.

Issues fixed:
  1. Year-label row (§YR_G7§ ... §YR_G13§) had <w:b w:val="0"/> — bold
     explicitly switched OFF — so year labels exported un-bolded.
  2. Empty <w:p/> paragraphs padding the Student's Name row and the
     Offices/Punctuality rows, each adding a blank line's worth of dead
     vertical space inside the cell.
  3. Forced row heights (<w:trHeight w:val="312"/>) on those same rows,
     which hold the row open even after the empty paragraphs are gone.

Run:  python3 tools/fix_builtin_template.py
"""
import zipfile, re, shutil, sys, os

SRC = "assets/york-castle-template.docx"
BACKUP = "assets/york-castle-template.before-formatting-fix.docx"


def paragraph_is_empty(p: str) -> bool:
    """A paragraph with no text run at all. Deliberately conservative: a
    paragraph holding a placeholder token, a space, an image or a page
    break is NOT empty and must be left alone."""
    if "<w:t" in p:
        return False
    for keep in ("<w:drawing", "<w:pict", "<w:br", "<w:tab"):
        if keep in p:
            return False
    return True


def strip_empty_paragraphs_in_row(row: str) -> tuple[str, int]:
    """Remove empty paragraphs from a row, but never leave a table cell
    with zero paragraphs — Word requires at least one <w:p> per cell and
    the file becomes invalid without it."""
    removed = 0
    cells = re.split(r"(</w:tc>)", row)
    out = []
    for chunk in cells:
        paras = re.findall(r"<w:p[ >].*?</w:p>|<w:p/>", chunk, re.S)
        if len(paras) > 1:
            keep_any = False
            for p in paras:
                if paragraph_is_empty(p) and (len(paras) - removed) > 1:
                    # keep at least one paragraph in this cell
                    remaining = [x for x in paras if x in chunk]
                    if len(remaining) <= 1:
                        break
                    chunk = chunk.replace(p, "", 1)
                    removed += 1
                else:
                    keep_any = True
        out.append(chunk)
    return "".join(out), removed


def main():
    if not os.path.exists(SRC):
        sys.exit(f"can't find {SRC} — run this from the repo root")

    if not os.path.exists(BACKUP):
        shutil.copy2(SRC, BACKUP)
        print(f"backed up original -> {BACKUP}")

    with zipfile.ZipFile(SRC) as z:
        names = z.namelist()
        contents = {n: z.read(n) for n in names}

    xml = contents["word/document.xml"].decode("utf-8")
    original_len = len(xml)

    # ---- 1. bold the year-label runs ----------------------------------
    bolded = 0
    for g in range(7, 14):
        token = f"§YR_G{g}§"
        idx = xml.find(token)
        if idx == -1:
            continue
        start = xml.rfind("<w:r>", 0, idx)
        if start == -1:
            start = xml.rfind("<w:r ", 0, idx)
        end = xml.find("</w:r>", idx) + len("</w:r>")
        run = xml[start:end]
        if '<w:b w:val="0"/>' in run:
            fixed = run.replace('<w:b w:val="0"/>', "<w:b/>", 1)
            xml = xml[:start] + fixed + xml[end:]
            bolded += 1
        elif "<w:b/>" not in run:
            # no bold property at all — add one inside the run properties
            fixed = run.replace("<w:rPr>", "<w:rPr><w:b/>", 1)
            if fixed != run:
                xml = xml[:start] + fixed + xml[end:]
                bolded += 1
    print(f"year-label runs bolded: {bolded}")

    # ---- 2 & 3. de-pad the rows that had blank filler ------------------
    total_removed = 0
    heights_removed = 0
    for token in ("§NAME§", "§OFFICES§", "§PUNCTUALITY§"):
        idx = xml.find(token)
        if idx == -1:
            continue
        start = xml.rfind("<w:tr", 0, idx)
        end = xml.find("</w:tr>", idx) + len("</w:tr>")
        row = xml[start:end]

        new_row, removed = strip_empty_paragraphs_in_row(row)
        total_removed += removed

        # drop the forced row height so the row can shrink to its content
        before = new_row
        new_row = re.sub(r"<w:trHeight[^/]*/>", "", new_row)
        if new_row != before:
            heights_removed += 1

        xml = xml[:start] + new_row + xml[end:]

    print(f"empty padding paragraphs removed: {total_removed}")
    print(f"forced row heights removed: {heights_removed}")

    contents["word/document.xml"] = xml.encode("utf-8")

    with zipfile.ZipFile(SRC, "w", zipfile.ZIP_DEFLATED) as z:
        for n in names:
            z.writestr(n, contents[n])

    print(f"document.xml: {original_len} -> {len(xml)} chars")
    print("done")


if __name__ == "__main__":
    main()
