/* ============================= CONFIG (editable defaults) ============================= */

const CREST_IMG = "data:image/jpeg;base64,{{CREST_B64}}";

const DEFAULT_CONFIG = {
  crestImg: CREST_IMG,
  schoolName: "York Castle High School",
  schoolSub1: "METHODIST CHURCH JA. Dist.",
  schoolSub2: "P.O. BOX 77, BROWN'S TOWN, ST. ANN JAMAICA, W.I.",
  schoolSub3: "Tel: (876) 975-2217  Fax: (876) 917-6387",
  principal: "MR. RAYMON TREASURE",
  csecPoints: {"A+":4.0,"A":4.0,"A-":3.7,"B+":3.3,"B":3.0,"B-":2.7,"C+":2.3,"C":2.0,"C-":1.7,"D":1.0,"F":0},
  // Keyed by the raw CAPE grade number (1-5) directly, NOT by a letter —
  // see computeExamPseudoGPA's own comment for why this matters. Values
  // verified against a real published CAPE grade-to-points table: each
  // of the five passing grades has its OWN distinct point value, 4.0
  // down to 2.0 in steps of 0.5 — the same shape as CSEC's own scale,
  // just five points instead of eleven letter grades. Grades VI and VII
  // are below passing and simply have no entry here, same as how CSEC's
  // own scale has no entry below F.
  capePoints: {"1":4.0,"2":3.5,"3":3.0,"4":2.5,"5":2.0},
  // A genuinely SEPARATE table from capePoints above — that one is keyed
  // by the real external CAPE Unit exam grade (1-5) and must stay that
  // way, since computeExamPseudoGPA depends on it for the real Unit 1/
  // Unit 2 exam GPA. This one is for a CAPE-LEVEL SUBJECT'S OWN YEAR
  // MARK, which — confirmed against a real exported transcript, not
  // assumed — is a percentage just like any other subject's year mark
  // (47, 62, 84, etc.), never a raw CAPE grade number. It gets converted
  // to a letter the normal way, then the +/- is stripped (a CAPE-level
  // year mark doesn't distinguish B+ from B-), then scored here.
  // Conflating this with capePoints above was a real, confirmed bug: he
  // tried self-fixing it by editing capePoints from number-keys to
  // letter-keys in Settings, which silently broke the real Unit exam GPA
  // that table is actually for. Keeping these as two distinct tables,
  // and relabeling Settings clearly, is what actually fixes both.
  capeYearPoints: {"A":5,"B":4,"C":3,"D":2,"F":0},
  pctKey: [ // ordered high to low, [min, letter]
    {min:90,letter:"A+"},{min:80,letter:"A"},{min:75,letter:"A-"},{min:70,letter:"B+"},
    {min:65,letter:"B"},{min:60,letter:"B-"},{min:55,letter:"C+"},{min:50,letter:"C"},
    {min:45,letter:"C-"},{min:40,letter:"D"},{min:0,letter:"F"}
  ],
  csecPass: {"1":"I-A","2":"II-B","3":"III-C","4":"IV-F","5":"V-F"},
  // CAPE letter bands intentionally differ from CSEC's: grades I and II
  // both map to A, III to B, and IV and V both to C. Only the roman
  // numeral tracks the grade number. (Grade 2 previously read "I-A" here,
  // duplicating grade 1 — a typo that made a CAPE Unit graded 2 print on
  // the transcript as though it were a grade 1.)
  capePass: {"1":"I-A","2":"II-A","3":"III-B","4":"IV-C","5":"V-C"},
  // Controls the vertical density of subject rows on export — 0 is the
  // template's own compact baseline (minimal per-row height and spacing,
  // what makes a full multi-year transcript fit on one page), 100 is the
  // original, pre-tightening spacing. A continuous 0-100 scale, not a
  // fixed choice between the two — applied at export time (scaledRowXml
  // in templates-and-export.js), not baked into the template file
  // itself, so it can change per-download.
  rowDensity: 0,
  // Growing suggestion lists for the two Activities & Conduct fields
  // that genuinely vary school to school and grow over time rather than
  // being a small fixed set (unlike Punctuality/Attendance/Conduct/
  // Participation/Health below, which really only ever have a handful
  // of realistic answers) — seeded with common starting points, but
  // meant to be added to via the "+ add to suggestions" control next to
  // each field as real offices/clubs come up that aren't here yet.
  officeSuggestions: ["None","Prefect","Head Boy","Head Girl","Form Captain","Assistant Form Captain","House Captain","Assistant House Captain","Sports Captain","Librarian"],
  clubSuggestions: ["Basketball Team","Football Team","Netball Team","Track and Field","Debate Club","Drama Club","Tourism Action Club","4-H Club","Interact Club","Chess Club","Environmental Club","Choir","Cadet Corps"],
  // A fixed, small rating scale — not user-extendable via "+ add to
  // suggestions" the way offices/clubs are, since the realistic set of
  // answers here genuinely doesn't grow the way office/club names do.
  conductRatingSuggestions: ["Excellent","Very Good","Good","Fair","Poor"],
  // Subjects a school has added that weren't in DEFAULT_SUBJECTS —
  // prompted for and added at the moment someone adds a genuinely new
  // subject (see addSubjectByName in student-management.js), so it's
  // suggested automatically next time rather than needing to be typed
  // out again. Kept separate from DEFAULT_SUBJECTS itself since that
  // list is shared, built-in, and the same for every school; this one
  // is this school's own, growing addition to it.
  customSubjects: []
};

/** Starting config for a brand-new, unrelated school's uploaded template —
 *  deliberately NOT a copy of DEFAULT_CONFIG. DEFAULT_CONFIG serves two
 *  genuinely different purposes: it's the actual config for the built-in
 *  York Castle template (where having York Castle's real name, address,
 *  phone, principal, and crest is correct and intended), and it was ALSO
 *  being reused as the starting point for any new school's template —
 *  which meant a new school silently inherited York Castle's real contact
 *  information and principal's name for any field the upload heuristic
 *  didn't happen to detect. Found this directly: uploaded a genuinely
 *  different second school's template with no phone number and a
 *  deliberately different label ("Head of School" instead of "Principal"),
 *  and both of York Castle's real values came through untouched on the
 *  new school's own config.
 *
 *  The grading defaults (csecPoints, capePoints, etc.) are NOT the
 *  problem — those are reasonable generic starting points for any school
 *  and are meant to carry over, customizable later. Only the fields that
 *  identify a specific, real institution needed to stop defaulting to
 *  York Castle's own. */
const BLANK_TEMPLATE_CONFIG = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), {
  crestImg: "",
  schoolName: "",
  schoolSub1: "",
  schoolSub2: "",
  schoolSub3: "",
  principal: "",
});

const DEFAULT_SUBJECTS = [
  "Agricultural Science","Biology","Biology Unit 1","Business Basics","Business Entrepreneurship",
  "Caribbean Studies","Chemistry","Chemistry Unit 1","Civics","Clothing and Textile",
  "Communication Studies","Computer Science Unit 1","Consumer Science","Design Art","Digital Media Unit 1",
  "Drivers Education","E.D.P.M","English Language","English Literature","Family & Consumer Management",
  "French","Geography","H.F.L.E","History","Home and Family Mgmt",
  "Human and Social Biology","Industrial Techniques","Information Technology","Integrated Mathematics",
  "Integrated Science","Library Science","Mathematics","M.V.S City and Guilds","Music","Physical Education","Physics",
  "Principles of Accounts","Principles of Business","Pure Mathematics","Religious Education",
  "Social Studies","Spanish","Technical Drawing","Theatre Arts","Tourism Unit 1","Visual Arts"
];

const GRADES = [7,8,9,10,11,12,13];

const CAPE_ONLY_BY_NAME = ["caribbean studies","communication studies"];
function defaultLevelFor(name){
  const n = String(name).toLowerCase();
  if(n.includes("unit")) return "CAPE";
  if(CAPE_ONLY_BY_NAME.includes(n.trim())) return "CAPE";
  return "CSEC";
}

function todayFormatted(){
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const d = new Date();
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function blankStudent(){
  return {
    name:"", dob:"", address:"", entered:"", after:"", left:"", startYear:"",
    activeGrades:{7:true,8:true,9:true,10:true,11:true,12:false,13:false},
    yearLabels:{}, // grade -> label string
    // Used to always pre-fill every DEFAULT_SUBJECTS entry — changed after
    // real use showed the opposite was true: a student rarely takes more
    // than a dozen or so of the ~45 possible subjects, so starting with
    // all of them meant scrolling/scanning past irrelevant rows to find
    // the ones that actually applied. Now starts genuinely empty; DEFAULT_
    // SUBJECTS instead powers the add-subject autocomplete (see
    // suggestSubjectNames in render-forms.js), so typing is still fast
    // without every subject being pre-added whether it's relevant or not.
    subjects: [],
    other:{clubs:"",offices:"",punctuality:"",attendance:"",conduct:"",participation:"",health:"",date:todayFormatted()},
  };
}

let CONFIG = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
let students = [blankStudent()];
let currentIdx = 0;

