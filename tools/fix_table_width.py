"""
Fixes the main grade table overflowing the page in the built-in York Castle
template.

THE PROBLEM
-----------
The page is US Letter (12240 twips) with 720-twip left/right margins, so the
usable content width is 10800 twips (7.50in). The main grade table's own
column grid declares 11521 twips (8.00in) — half an inch wider than the page
can hold.

The right-hand edge of the table therefore falls outside the printable area
and its final vertical border is cut off. This is not a preview artifact:
the table genuinely doesn't fit, so Word clips it too.

THE FIX
-------
Scale every column in that table proportionally so the total lands exactly
on the usable width. Proportional scaling keeps the relative column widths
the designer chose (the wide SUBJECTS column stays wide, the narrow grade
columns stay narrow) rather than redistributing space evenly, which would
visibly redesign the table.

Also sets the table's own preferred width to match, since a <w:tblW> left
declaring the old oversized value would fight the corrected grid.

Run:  python3 tools/fix_table_width.py
"""
import zipfile, re, shutil, sys, os

SRC = "assets/york-castle-template.docx"
BACKUP = "assets/york-castle-template.before-width-fix.docx"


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

    pg_sz = re.search(r"<w:pgSz[^/]*/>", xml).group(0)
    pg_mar = re.search(r"<w:pgMar[^/]*/>", xml).group(0)
    page_w = int(re.search(r'w:w="(\d+)"', pg_sz).group(1))
    left = int(re.search(r'w:left="(\d+)"', pg_mar).group(1))
    right = int(re.search(r'w:right="(\d+)"', pg_mar).group(1))
    usable = page_w - left - right
    print(f"usable content width: {usable} twips ({usable/1440:.2f}in)")

    changed = 0

    # This template has a NESTED table (the student-info block sits inside a
    # cell of the main grade table), and that nesting broke two earlier
    # attempts at this fix:
    #   1. Scaling only <w:tblGrid> changed nothing visible — Word and
    #      docx-preview lay tables out from each cell's own <w:tcW>.
    #   2. A plain `<w:tbl>.*?</w:tbl>` regex stopped at the INNER table's
    #      closing tag, so it scaled the nested info table (squashing the
    #      Student's Name row) and never reached the grade rows at all.
    #
    # So: walk the tag stream tracking nesting depth, and only rescale
    # widths that belong to the OUTER table. The nested table already fits
    # the page and is left exactly as its designer set it. A single uniform
    # factor preserves every relative column width, which is the whole point
    # — those proportions are the layout.
    grid_match = re.search(r"<w:tblGrid>(.*?)</w:tblGrid>", xml, re.S)
    cols = [int(x) for x in re.findall(r'w:w="(\d+)"', grid_match.group(1))]
    total = sum(cols)

    if total > usable:
        scale = usable / total
        print(f"  outer table: {total} -> {round(total*scale)} twips "
              f"({total/1440:.2f}in -> {total*scale/1440:.2f}in), scale {scale:.4f}")

        # map out which character ranges sit inside a NESTED table
        depth = 0
        nested_spans = []
        span_start = None
        for m in re.finditer(r"<w:tbl>|</w:tbl>", xml):
            if m.group(0) == "<w:tbl>":
                depth += 1
                if depth == 2:
                    span_start = m.start()
            else:
                if depth == 2 and span_start is not None:
                    nested_spans.append((span_start, m.end()))
                    span_start = None
                depth -= 1

        def inside_nested(pos):
            return any(a <= pos < b for a, b in nested_spans)

        def scale_width(m):
            if inside_nested(m.start()):
                return m.group(0)  # nested table keeps its own widths
            return f'{m.group(1)}{max(1, round(int(m.group(2)) * scale))}{m.group(3)}'

        # <w:tcW w:w="N" w:type="dxa"/> and <w:tblW w:w="N" w:type="dxa"/>
        xml = re.sub(r'(<w:tcW w:w=")(\d+)("\s+w:type="dxa"/>)', scale_width, xml)
        xml = re.sub(r'(<w:tblW w:w=")(\d+)("\s+w:type="dxa"/>)', scale_width, xml)
        # the outer column grid itself
        new_grid = re.sub(r'w:w="(\d+)"',
                          lambda m: f'w:w="{max(1, round(int(m.group(1)) * scale))}"',
                          grid_match.group(1))
        xml = xml.replace(grid_match.group(0), f"<w:tblGrid>{new_grid}</w:tblGrid>", 1)
        changed += 1

    if not changed:
        print("nothing to fix — every table already fits")
        return

    contents["word/document.xml"] = xml.encode("utf-8")
    with zipfile.ZipFile(SRC, "w", zipfile.ZIP_DEFLATED) as z:
        for n in names:
            z.writestr(n, contents[n])
    print("done")


if __name__ == "__main__":
    main()
