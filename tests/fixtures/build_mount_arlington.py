from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

doc = Document()

# ---- LANDSCAPE orientation — York Castle's is portrait. This alone
# changes the sectPr block at the end of the document XML, which is
# exactly the region the old splice bug corrupted.
section = doc.sections[0]
section.orientation = WD_ORIENT.LANDSCAPE
new_w, new_h = section.page_height, section.page_width
section.page_width, section.page_height = new_w, new_h
section.left_margin = Inches(0.6)
section.right_margin = Inches(0.6)
section.top_margin = Inches(0.5)

def set_cell_bg(cell, hex_color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:fill'), hex_color)
    tcPr.append(shd)

# ============ SCHOOL LETTERHEAD (merged cells — York Castle's uses plain paragraphs) ============
head = doc.add_table(rows=2, cols=3)
head.alignment = WD_TABLE_ALIGNMENT.CENTER

# merge the top row across all three columns for the school name
top = head.rows[0].cells[0].merge(head.rows[0].cells[1]).merge(head.rows[0].cells[2])
p = top.paragraphs[0]
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('MOUNT ARLINGTON COMPREHENSIVE HIGH SCHOOL')
r.bold = True
r.font.size = Pt(16)

sub = head.rows[1].cells[0].merge(head.rows[1].cells[1]).merge(head.rows[1].cells[2])
p = sub.paragraphs[0]
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('Ministry of Education — Region 3  |  Arlington Road, Mandeville, Manchester, Jamaica W.I.\n'
              'Tel: (876) 962-0044   |   Fax: (876) 962-0198   |   admin@mountarlington.edu.jm')
r.font.size = Pt(8)

p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('OFFICIAL ACADEMIC TRANSCRIPT')
r.bold = True
r.underline = True
r.font.size = Pt(13)

# ============ STUDENT PARTICULARS — 4-column grid, label/value alternating.
# York Castle's puts these in a different arrangement entirely.
info = doc.add_table(rows=4, cols=4)
info.style = 'Table Grid'

rows = [
    ('SURNAME / GIVEN NAMES:', '§NAME§', 'DATE OF BIRTH:', '§DOB§'),
    ('RESIDENTIAL ADDRESS:', '§ADDRESS§', 'DATE ENROLLED:', '§ENTERED§'),
    ('PREVIOUS INSTITUTION:', '§AFTER§', 'DATE SEPARATED:', '§LEFT§'),
    ('CUMULATIVE G.P.A.:', '§GPATOP§', 'TRANSCRIPT ISSUED:', '§DATE§'),
]
for ri, (l1, v1, l2, v2) in enumerate(rows):
    cells = info.rows[ri].cells
    cells[0].text = l1
    cells[1].text = v1
    cells[2].text = l2
    cells[3].text = v2
    for i in (0, 2):
        set_cell_bg(cells[i], 'E8E8F0')
        for para in cells[i].paragraphs:
            for run in para.runs:
                run.bold = True
                run.font.size = Pt(8)
    for i in (1, 3):
        for para in cells[i].paragraphs:
            for run in para.runs:
                run.font.size = Pt(9)

doc.add_paragraph()

p = doc.add_paragraph()
r = p.add_run('SECTION A — INTERNAL ACADEMIC RECORD BY YEAR OF STUDY')
r.bold = True
r.font.size = Pt(10)

# ============ MAIN GRADES TABLE ============
# Deliberately different from York Castle's:
#  - an extra leading "CODE" column before the subject name
#  - an extra trailing "CREDITS" column AFTER the exam columns
#  - the academic-year label row is INSIDE this same table (York Castle
#    keeps year labels in a separate structure)
#  - TWO header rows before the marker row (a merged banner + column heads)
COLS = 13
# code | subject | G7..G13 (7) | CSEC | CAPE1 | CAPE2 | credits = 1+1+7+3+1 = 13
grades = doc.add_table(rows=5, cols=COLS)
grades.style = 'Table Grid'

# --- merged banner row spanning the year columns only (partial merge —
# harder case than a full-width merge)
banner = grades.rows[0].cells
merged_years = banner[2]
for i in range(3, 9):
    merged_years = merged_years.merge(banner[i])
merged_years.text = 'YEAR-END ATTAINMENT (Grades 7-13)'
merged_exams = banner[9].merge(banner[10]).merge(banner[11])
merged_exams.text = 'EXTERNAL EXAMINATIONS'
banner[0].text = ''
banner[1].text = ''
banner[12].text = ''
for c in (merged_years, merged_exams):
    set_cell_bg(c, 'D6D6E8')
    for para in c.paragraphs:
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in para.runs:
            run.bold = True
            run.font.size = Pt(8)

# --- column headers
hdr = grades.rows[1].cells
hdr[0].text = 'CODE'
hdr[1].text = 'SUBJECT OF STUDY'
for i, g in enumerate([7, 8, 9, 10, 11, 12, 13]):
    hdr[2 + i].text = f'GR {g}'
hdr[9].text = 'CSEC'
hdr[10].text = 'CAPE I'
hdr[11].text = 'CAPE II'
hdr[12].text = 'CR.'
for c in hdr:
    set_cell_bg(c, 'F0F0F5')
    for para in c.paragraphs:
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in para.runs:
            run.bold = True
            run.font.size = Pt(7)

# --- ACADEMIC YEAR row (uses §YR_Gn§ tokens) — placed between the header
# and the marker row, which York Castle's template does NOT do
yr = grades.rows[2].cells
yr[0].text = ''
yr[1].text = 'ACADEMIC YEAR'
for i, g in enumerate([7, 8, 9, 10, 11, 12, 13]):
    yr[2 + i].text = f'§YR_G{g}§'
yr[9].text = ''
yr[10].text = ''
yr[11].text = ''
yr[12].text = ''
for c in yr:
    set_cell_bg(c, 'FAFAFC')
    for para in c.paragraphs:
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in para.runs:
            run.italic = True
            run.font.size = Pt(7)

# --- THE CLONEABLE MARKER ROW (row index 3)
mk = grades.rows[3].cells
mk[0].text = '—'                      # a static column Transcripta never fills
mk[1].text = '§EXTRA_NAME§'
for i, g in enumerate([7, 8, 9, 10, 11, 12, 13]):
    mk[2 + i].text = f'§EXTRA_G{g}§'
mk[9].text = '§EXTRA_CSEC§'
mk[10].text = '§EXTRA_CAPE1§'
mk[11].text = '§EXTRA_CAPE2§'
mk[12].text = '1'                     # another static column
for c in mk:
    for para in c.paragraphs:
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in para.runs:
            run.font.size = Pt(8)

# --- GPA ROW (the splice anchor, row index 4)
gp = grades.rows[4].cells
gp[0].text = ''
gp[1].text = 'GRADE POINT AVERAGE'
for i, g in enumerate([7, 8, 9, 10, 11, 12, 13]):
    gp[2 + i].text = f'§GPA_G{g}§'
gp[9].text = ''
gp[10].text = ''
gp[11].text = ''
gp[12].text = ''
for c in gp:
    set_cell_bg(c, 'E8E8F0')
    for para in c.paragraphs:
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in para.runs:
            run.bold = True
            run.font.size = Pt(8)

doc.add_paragraph()

p = doc.add_paragraph()
r = p.add_run('SECTION B — CONDUCT, ATTENDANCE & CO-CURRICULAR PARTICIPATION')
r.bold = True
r.font.size = Pt(10)

# ============ CONDUCT TABLE — a completely separate table, 2x4 grid.
# York Castle's arranges these fields differently again.
cond = doc.add_table(rows=4, cols=4)
cond.style = 'Table Grid'
cond_rows = [
    ('PUNCTUALITY:', '§PUNCTUALITY§', 'ATTENDANCE:', '§ATTENDANCE§'),
    ('GENERAL CONDUCT:', '§CONDUCT§', 'CLASS PARTICIPATION:', '§PARTICIPATION§'),
    ('HEALTH RECORD:', '§HEALTH§', 'OFFICES HELD:', '§OFFICES§'),
    ('CLUBS / SOCIETIES:', '§CLUBS§', '', ''),
]
for ri, (l1, v1, l2, v2) in enumerate(cond_rows):
    cells = cond.rows[ri].cells
    cells[0].text = l1
    cells[1].text = v1
    cells[2].text = l2
    cells[3].text = v2
    for i in (0, 2):
        set_cell_bg(cells[i], 'F0F0F5')
        for para in cells[i].paragraphs:
            for run in para.runs:
                run.bold = True
                run.font.size = Pt(8)
    for i in (1, 3):
        for para in cells[i].paragraphs:
            for run in para.runs:
                run.font.size = Pt(8)

doc.add_paragraph()

# ============ GRADING KEY — static explanatory text with NO tokens at all.
# Verifies untokenised content survives the splice untouched.
p = doc.add_paragraph()
r = p.add_run('GRADING KEY:  A+ (95-100) · A (90-94) · A- (85-89) · B+ (80-84) · B (75-79) · '
              'B- (70-74) · C+ (65-69) · C (60-64) · D (50-59) · F (below 50)')
r.font.size = Pt(7)
r.italic = True

p = doc.add_paragraph()
r = p.add_run('CSEC pass codes are reported as Grade I-A through V-F. CAPE Units are reported independently. '
              'This transcript is invalid without the embossed seal of the institution.')
r.font.size = Pt(7)
r.italic = True

doc.add_paragraph()

# ============ SIGNATURE BLOCK — 3 columns, borderless (no Table Grid
# style). York Castle's signature area is a plain paragraph.
sig = doc.add_table(rows=2, cols=3)
sig.rows[0].cells[0].text = '_______________________'
sig.rows[0].cells[1].text = '_______________________'
sig.rows[0].cells[2].text = '_______________________'
sig.rows[1].cells[0].text = '§PRINCIPAL§\nPrincipal'
sig.rows[1].cells[1].text = 'Registrar'
sig.rows[1].cells[2].text = 'Date: §DATE§'
for row in sig.rows:
    for c in row.cells:
        for para in c.paragraphs:
            para.alignment = WD_ALIGN_PARAGRAPH.CENTER
            for run in para.runs:
                run.font.size = Pt(8)

doc.save('/home/claude/template-test/mount_arlington_template.docx')
print('built Mount Arlington Comprehensive High School template')
