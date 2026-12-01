/* ===== Shared Word (.docx) export engine — one OOXML builder, reused by every export =====

   Every generated notice/order/letter in this app funnels through the four
   primitives below (wPara, wTable, wKeepTogetherBlock, buildDocxBlob) instead
   of hand-rolling XML per document. Fix a formatting rule here and it applies
   to every current AND future document — that is the whole point of this
   file existing as a single shared module rather than one export function
   per document type re-implementing paragraphs/tables/page setup itself. */

function xmlEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* OOXML's w:jc uses "both" for full justification, not the CSS/HTML term "justify" —
   an invalid enum value here is a hard schema violation that made Word refuse to open
   the file ("found a problem with its contents"), unlike the python-docx/lxml checks
   used during development which don't validate enum values at all. */
function normJc(align) { return align === 'justify' ? 'both' : align; }

/* ===== Page geometry — A4, matching the office's own signed orders =====
   Twips (1/1440 inch). Left margin is wider than top/bottom/right (1260 vs
   1080) — the standard extra allowance for filing/binding on departmental
   letters — everything else is 0.75in. Header/footer sit at 0.33in from the
   page edge. Every document shares this — there is no per-document setup. */
var DOCX_PAGE_W = 11906, DOCX_PAGE_H = 16838;   // A4
var DOCX_MARGIN = 1080;                          // top/bottom/right — 0.75in
var DOCX_MARGIN_LEFT = 1260;                     // 0.875in — filing/binding allowance
var DOCX_HF_DIST = 480;                          // 0.33in
var DOCX_CONTENT_WIDTH = DOCX_PAGE_W - DOCX_MARGIN_LEFT - DOCX_MARGIN; // usable table width

/* One font, one baseline size, everywhere — no styles.xml-less theme fallback
   (Word's default Calibri) can leak through because every run below carries
   this explicitly. Times New Roman, matching the PDF's font (jsPDF's
   built-in "times") so the Word and PDF downloads of any document look the
   same rather than diverging on typeface. */
var DOCX_FONT_NAME = 'Times New Roman';
var DOCX_FONT = '<w:rFonts w:ascii="' + DOCX_FONT_NAME + '" w:hAnsi="' + DOCX_FONT_NAME + '" w:cs="' + DOCX_FONT_NAME + '"/>';
var DOCX_BODY_SIZE = 12;   // pt
var DOCX_TABLE_SIZE = 11;  // pt

/* 1.15 line spacing (276 = 1.15 x 240) with an 8pt (160 twip) paragraph gap —
   the office's own house style; single-spacing read as too cramped and
   1.5/double reads as a generic web printout rather than a typed order. */
var DOCX_LINE = 276;
var DOCX_SPACING_AFTER = 160;
var DOCX_FIRST_LINE_INDENT = 720; // 0.5in — narrative body paragraphs only
/* Set (via wStyled) while a notice / attachment document is being built: body
   paragraphs that don't name their own size then default to 14pt at 1.5 line
   spacing instead of the shared 12pt / 1.15. Paragraphs with an explicit size
   (letterheads, titles, table text) are untouched. */
var DOCX_STYLE = null;

function wRunProps(opts) {
  opts = opts || {};
  var bold = opts.bold ? '<w:b/>' : '';
  var italic = opts.italic ? '<w:i/>' : '';
  var color = opts.color ? '<w:color w:val="' + opts.color + '"/>' : '';
  var size = '<w:sz w:val="' + ((opts.size || DOCX_BODY_SIZE) * 2) + '"/>';
  var underline = opts.underline ? '<w:u w:val="single"/>' : '';
  return '<w:rPr>' + bold + italic + DOCX_FONT + size + color + underline + '</w:rPr>';
}

/* opts: align, bold, italic, size, spacingBefore, spacingAfter, line, color,
   keepNext (glue to the paragraph that follows — use on every heading so it
   never gets stranded alone at the bottom of a page), keepLines (don't let
   this paragraph's own wrapped lines split across a page break), runs
   (mixed bold/plain segments within one paragraph), firstLineIndent (0.5in
   indent on the first line only — the office's convention for numbered
   narrative body paragraphs, not for headings/labels/table cells),
   underline (all runs), shade (paragraph fill, hex), tabRight (right-aligned
   tab stop at this twip position — a tab character in the text jumps to it),
   hanging ({left, hang} twips — bullet paragraphs whose wrapped lines align
   under the text, not under the bullet). */
function wPara(text, opts) {
  opts = opts || {};
  var align = normJc(opts.align || 'left');
  var size = opts.size || (DOCX_STYLE ? DOCX_STYLE.size : DOCX_BODY_SIZE);
  var spacingAfter = opts.spacingAfter != null ? opts.spacingAfter : DOCX_SPACING_AFTER;
  var spacingBefore = opts.spacingBefore ? ' w:before="' + opts.spacingBefore + '"' : '';
  var line = opts.line || ((DOCX_STYLE && !opts.size) ? DOCX_STYLE.line : DOCX_LINE);
  var spacing = '<w:spacing w:after="' + spacingAfter + '"' + spacingBefore + ' w:line="' + line + '" w:lineRule="auto"/>';
  var keepNext = opts.keepNext ? '<w:keepNext/>' : '';
  var keepLines = opts.keepLines ? '<w:keepLines/>' : '';
  var indent = opts.hanging ? '<w:ind w:left="' + opts.hanging.left + '" w:hanging="' + opts.hanging.hang + '"/>'
    : (opts.firstLineIndent ? '<w:ind w:firstLine="' + DOCX_FIRST_LINE_INDENT + '"/>' : '');
  var shd = opts.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="' + opts.shade + '"/>' : '';
  var tabs = opts.tabRight ? '<w:tabs><w:tab w:val="right" w:pos="' + opts.tabRight + '"/></w:tabs>' : '';
  var runs = (opts.runs || [{ text: text, bold: opts.bold, italic: opts.italic }]).map(function (run) {
    var parts = String(run.text == null ? '' : run.text).split('\t').map(function (t) { return '<w:t xml:space="preserve">' + xmlEsc(t) + '</w:t>'; }).join('<w:tab/>');
    return '<w:r>' + wRunProps({ bold: run.bold, italic: run.italic, size: size, color: opts.color, underline: opts.underline }) + parts + '</w:r>';
  }).join('');
  return '<w:p><w:pPr>' + keepNext + keepLines + shd + tabs + indent + spacing + '<w:jc w:val="' + align + '"/></w:pPr>' + runs + '</w:p>';
}

/* A heading paragraph is just wPara with keepNext baked in — used for every
   section title (URGENT NOTICE, FORM GST DRC-13, etc.) so the title can
   never end up alone on the last line of a page with its content pushed to
   the next one. */
function wHeading(text, opts) {
  opts = opts || {};
  opts.keepNext = true;
  opts.bold = opts.bold !== false;
  return wPara(text, opts);
}

/* Explicit small spacer paragraph — replaces bare "<w:p/>" spacers, which
   carry no font/size and so pick up Word's theme default (Calibri) the
   instant a cursor or diff tool touches them. Every blank line in these
   documents goes through here instead of ad hoc empty paragraphs. */
function wSpacer(size) {
  return '<w:p><w:pPr><w:spacing w:after="0" w:line="' + DOCX_LINE + '" w:lineRule="auto"/></w:pPr><w:r>' + wRunProps({ size: size || 6 }) + '<w:t xml:space="preserve"></w:t></w:r></w:p>';
}

/* Forces a manual page break — used sparingly (keepNext/keepLines/cantSplit
   handle nearly everything automatically); reserved for spots where a fresh
   page is genuinely part of the document's layout (e.g. a very long
   document's signature page). */
function wPageBreak() {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}

/* Wraps arbitrary already-built paragraph/table XML in a single-cell,
   borderless table whose one row carries <w:cantSplit/>. Word will not break
   a "cantSplit" row across two pages, so this is the standard OOXML trick
   for "keep this whole block together" spanning MULTIPLE paragraphs (plain
   keepNext/keepLines only glue two paragraphs or one paragraph's own lines —
   neither covers a 4-line signature block or a From/To letterhead). */
function wKeepTogetherBlock(innerXml, width) {
  width = width || DOCX_CONTENT_WIDTH;
  /* A table cell (CT_Tc) whose content ends directly in a nested </w:tbl>
     with no trailing paragraph is a schema violation some validators (and
     older Word/LibreOffice builds) reject — every wTable() output already
     self-terminates with a spacer paragraph, but the plain wFromToGrid()
     letterhead table does not, so patch that case here rather than at every
     call site. */
  var needsTrailingPara = /<\/w:tbl>\s*$/.test(innerXml);
  return '<w:tbl><w:tblPr><w:tblW w:w="' + width + '" w:type="dxa"/>'
    + '<w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>'
    + '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="' + width + '"/></w:tblGrid>'
    + '<w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/><w:tcMar>'
    + '<w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/>'
    + '</w:tcMar></w:tcPr>' + innerXml + (needsTrailingPara ? wSpacer(2) : '') + '</w:tc></w:tr></w:tbl>';
}

/* ===== Content-fitted table columns =====
   Word lays out a fixed-width table exactly as told, so hand-picked column
   widths wrap real data badly (demand IDs and tax periods split mid-word,
   "ASSESSMENT" / "CESS" headers break). wFitColumns() estimates each
   column's text width in Times New Roman, then picks the largest font size
   (from the table's size down to 8pt) at which every column can hold its
   longest unbreakable word, and shares out the remaining width in
   proportion to what each column would like. The PDF does the same
   automatically through jspdf-autotable. */
function docxTextWidth(str, size, bold) {
  var em = 0;
  String(str == null ? '' : str).split('').forEach(function (ch) {
    if (/[0-9]/.test(ch)) em += 0.5;
    else if (/[,.:;'|!]/.test(ch)) em += 0.27;
    else if (ch === ' ') em += 0.25;
    else if (/[-–]/.test(ch)) em += 0.33;
    else if (ch === '/') em += 0.28;
    else if (/[A-Z]/.test(ch)) em += bold ? 0.74 : 0.68;
    else if (/[a-z]/.test(ch)) em += bold ? 0.5 : 0.46;
    else em += 0.55;
  });
  return em * size * 20;   // twips
}

var DOCX_FIT_PAD = 160;    // left + right cell padding in a fitted table (80 each)

function wFitColumns(rows, n, startSize, total, headerBold) {
  function measure(size) {
    var min = [], ideal = [], c;
    for (c = 0; c < n; c++) { min[c] = 0; ideal[c] = 0; }
    rows.forEach(function (row, ri) {
      row.forEach(function (cell, ci) {
        if (ci >= n) return;
        var o = (cell && typeof cell === 'object') ? cell : { text: cell };
        var bold = (ri === 0 && headerBold) || o.bold;
        var text = String(o.text == null ? '' : o.text);
        var longest = 0;
        text.split(/\s+/).forEach(function (w) { longest = Math.max(longest, docxTextWidth(w, size, bold)); });
        min[ci] = Math.max(min[ci], longest * 1.06);   // 6% safety margin: Word's real glyph widths differ slightly from the estimate
        ideal[ci] = Math.max(ideal[ci], docxTextWidth(text, size, bold));
      });
    });
    for (c = 0; c < n; c++) { min[c] += DOCX_FIT_PAD; ideal[c] = Math.max(ideal[c] + DOCX_FIT_PAD, min[c]); }
    return { min: min, ideal: ideal };
  }
  var size = startSize, m = measure(size), sumMin = m.min.reduce(function (a, b) { return a + b; }, 0);
  while (sumMin > total && size > 8) { size -= 0.5; m = measure(size); sumMin = m.min.reduce(function (a, b) { return a + b; }, 0); }
  var sumIdeal = m.ideal.reduce(function (a, b) { return a + b; }, 0);
  var widths;
  if (sumMin >= total) {                       // even 8pt does not fit: shrink proportionally
    widths = m.min.map(function (w) { return w * total / sumMin; });
  } else if (sumIdeal <= total) {              // everything fits on one line: spread the spare width
    widths = m.ideal.map(function (w) { return w + (total - sumIdeal) * w / sumIdeal; });
  } else {                                     // give each column its minimum plus a share of the rest
    var want = m.ideal.map(function (w, i) { return w - m.min[i]; });
    var sumWant = want.reduce(function (a, b) { return a + b; }, 0), extra = total - sumMin;
    widths = m.min.map(function (w, i) { return w + extra * want[i] / sumWant; });
  }
  widths = widths.map(function (w) { return Math.floor(w); });
  widths[widths.length - 1] += total - widths.reduce(function (a, b) { return a + b; }, 0);
  return { widths: widths, size: size };
}

/* opts: noBorder, noHeaderShade, size/line (cell font pt / line spacing; default is the shared table size), borderColor (hex, default light blue-grey), colWidths given in dxa (the starting hint — bordered data tables are re-fitted to their content, see wFitColumns; autoFit:false opts out). Every table:
     - repeats its header row on every page it spans (w:tblHeader)
     - never splits a single row across a page break (w:cantSplit)
     - gets real cell padding (w:tcMar) instead of Word's bare default
     - auto-scales the given column widths to the shared content width, so a
       hardcoded set of widths from an older/narrower layout can never
       overflow the page — the single source of truth for "how wide is the
       page" lives in DOCX_CONTENT_WIDTH, not in each call site. */
function wTable(rows, colWidths, opts) {
  opts = opts || {};
  var rawTotal = colWidths.reduce(function (s, w) { return s + w; }, 0);
  var scale = rawTotal > DOCX_CONTENT_WIDTH ? (DOCX_CONTENT_WIDTH / rawTotal) : 1;
  var widths = colWidths.map(function (w) { return Math.round(w * scale); });
  var tblSize = opts.size || DOCX_TABLE_SIZE;
  var fitted = !opts.noBorder && opts.autoFit !== false && rows.length > 0;
  if (fitted) {
    var fit = wFitColumns(rows, colWidths.length, tblSize, DOCX_CONTENT_WIDTH, !opts.noHeaderShade);
    widths = fit.widths; tblSize = fit.size;
  }
  var totalWidth = widths.reduce(function (s, w) { return s + w; }, 0);
  var grid = widths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('');

  var cellMar = '<w:tcMar><w:top w:w="60" w:type="dxa"/><w:left w:w="' + (fitted ? DOCX_FIT_PAD / 2 : 120) + '" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="' + (fitted ? DOCX_FIT_PAD / 2 : 120) + '" w:type="dxa"/></w:tcMar>';

  var trs = rows.map(function (row, ri) {
    var isHeaderRow = ri === 0 && !opts.noHeaderShade;
    var tcs = row.map(function (cell, ci) {
      cell = typeof cell === 'object' ? cell : { text: cell };
      var bold = isHeaderRow || cell.bold ? true : false;
      var align = normJc(cell.align || (opts.noHeaderShade ? 'left' : (ci === 0 ? 'left' : 'center')));
      var shade = '';   // plain white header (bold text), black grid — same look as the notice's "To" box
      var vAlign = '<w:vAlign w:val="center"/>';
      return '<w:tc><w:tcPr><w:tcW w:w="' + widths[ci] + '" w:type="dxa"/>' + shade + cellMar + vAlign + '</w:tcPr>'
        + '<w:p><w:pPr><w:spacing w:after="0" w:line="' + (opts.line || DOCX_LINE) + '" w:lineRule="auto"/><w:jc w:val="' + align + '"/></w:pPr>'
        + '<w:r>' + wRunProps({ bold: bold, size: tblSize }) + '<w:t xml:space="preserve">' + xmlEsc(cell.text) + '</w:t></w:r></w:p></w:tc>';
    }).join('');
    var trPr = '<w:trPr><w:cantSplit/>' + (isHeaderRow ? '<w:tblHeader/>' : '') + '</w:trPr>';
    return '<w:tr>' + trPr + tcs + '</w:tr>';
  }).join('');

  var bc = opts.borderColor || '000000';
  var borders = opts.noBorder
    ? '<w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>'
    : '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="' + bc + '"/><w:left w:val="single" w:sz="4" w:color="' + bc + '"/>'
      + '<w:bottom w:val="single" w:sz="4" w:color="' + bc + '"/><w:right w:val="single" w:sz="4" w:color="' + bc + '"/>'
      + '<w:insideH w:val="single" w:sz="4" w:color="' + bc + '"/><w:insideV w:val="single" w:sz="4" w:color="' + bc + '"/></w:tblBorders>';
  return '<w:tbl><w:tblPr><w:tblW w:w="' + totalWidth + '" w:type="dxa"/>' + borders
    + '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' + grid + '</w:tblGrid>' + trs + '</w:tbl>' + wSpacer(4);
}

/* Field-code page-number footer, e.g. "Page 2 of 5" — computed by Word/
   LibreOffice at render time, not baked in as a static number. Centered,
   small, muted, with a thin rule separating it from the body text above. */
function docxFooterXml() {
  var rp = function () { return '<w:rPr>' + DOCX_FONT + '<w:sz w:val="18"/><w:color w:val="666666"/></w:rPr>'; };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="CCCCCC"/></w:pBdr><w:jc w:val="center"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>'
    + '<w:r>' + rp() + '<w:t xml:space="preserve">Page </w:t></w:r>'
    + '<w:r>' + rp() + '<w:fldChar w:fldCharType="begin"/></w:r>'
    + '<w:r>' + rp() + '<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
    + '<w:r>' + rp() + '<w:fldChar w:fldCharType="end"/></w:r>'
    + '<w:r>' + rp() + '<w:t xml:space="preserve"> of </w:t></w:r>'
    + '<w:r>' + rp() + '<w:fldChar w:fldCharType="begin"/></w:r>'
    + '<w:r>' + rp() + '<w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r>'
    + '<w:r>' + rp() + '<w:fldChar w:fldCharType="end"/></w:r>'
    + '</w:p></w:ftr>';
}

/* A quiet running header — a single rule near the top margin so a
   continuation page reads as part of the same letter rather than a bare
   page of text, plus (when given) a small identifying line such as the
   notice/reference number so a loose printed page 2 can still be matched
   back to its cover page. */
function docxHeaderXml(headerText) {
  var line = headerText
    ? ('<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="right"/></w:pPr>'
      + '<w:r><w:rPr>' + DOCX_FONT + '<w:i/><w:sz w:val="17"/><w:color w:val="808080"/></w:rPr><w:t xml:space="preserve">' + xmlEsc(headerText) + '</w:t></w:r></w:p>')
    : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + line
    + '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="CCCCCC"/></w:pBdr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>'
    + '</w:hdr>';
}

/* opts.headerText — short identifying line (e.g. "Notice No: NOT/2026/0004")
   shown in the running header on every page; omit for documents where the
   body's own letterhead already makes this obvious on page 1 and a repeat
   isn't meaningful. opts.noHeader omits the running header (text and rule)
   altogether. opts.image ({base64} JPEG) is stored as word/media/emblem.jpg and
   referenced from the body as r:embed="rIdEmblem". */
async function buildDocxBlob(bodyXml, opts) {
  opts = opts || {};
  await window.LibsReady;
  var zip = new JSZip();

  /* A document body ending directly in </w:tbl> right before <w:sectPr> (no
     trailing paragraph) is a well-known source of "Word found a problem
     with its contents" repair prompts — several builders' last element is a
     wKeepTogetherBlock() signature/closing table, so guard here once rather
     than remembering to append a spacer at the end of every builder. */
  if (/<\/w:tbl>\s*$/.test(bodyXml)) bodyXml += wSpacer(2);

  zip.file('[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + (opts.image ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : '')
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
    + (opts.noHeader ? '' : '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>')
    + '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
    + '</Types>');

  zip.folder('_rels').file('.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '</Relationships>');

  zip.folder('word').folder('_rels').file('document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'
    + (opts.noHeader ? '' : '<Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>')
    + '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
    + (opts.image ? '<Relationship Id="rIdEmblem" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/emblem.jpg"/>' : '')
    + '</Relationships>');

  zip.file('word/styles.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:docDefaults><w:rPrDefault><w:rPr>' + DOCX_FONT + '<w:sz w:val="' + (DOCX_BODY_SIZE * 2) + '"/><w:szCs w:val="' + (DOCX_BODY_SIZE * 2) + '"/></w:rPr></w:rPrDefault>'
    + '<w:pPrDefault><w:pPr><w:spacing w:after="' + DOCX_SPACING_AFTER + '" w:line="' + DOCX_LINE + '" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + '</w:styles>');

  zip.file('word/settings.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + '<w:updateFields w:val="true"/></w:settings>');

  if (!opts.noHeader) zip.file('word/header1.xml', docxHeaderXml(opts.headerText));
  zip.file('word/footer1.xml', docxFooterXml());
  if (opts.image) zip.file('word/media/emblem.jpg', opts.image.base64, { base64: true });

  zip.folder('word').file('document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
    + '<w:body>' + bodyXml
    + '<w:sectPr>'
    + (opts.noHeader ? '' : '<w:headerReference w:type="default" r:id="rIdHeader"/>')
    + '<w:footerReference w:type="default" r:id="rIdFooter"/>'
    + '<w:pgSz w:w="' + DOCX_PAGE_W + '" w:h="' + DOCX_PAGE_H + '"/>'
    + '<w:pgMar w:top="' + DOCX_MARGIN + '" w:right="' + DOCX_MARGIN + '" w:bottom="' + DOCX_MARGIN + '" w:left="' + DOCX_MARGIN_LEFT + '" w:header="' + DOCX_HF_DIST + '" w:footer="' + DOCX_HF_DIST + '" w:gutter="0"/>'
    + '</w:sectPr>'
    + '</w:body></w:document>');

  return zip.generateAsync({ type: 'blob' });
}

function downloadBlob(blob, filename) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
}

/* ===== Missing-field check — run before a document is actually generated =====
   These are legal documents; a blank GSTIN or amount should be a deliberate,
   visible decision by the officer, not something that silently prints "—"
   with nobody noticing until the notice is already served. fieldSpecs is an
   array of [recordKey, humanLabel] pairs. Returns true if it's fine to
   proceed (nothing missing, or the officer confirmed anyway). */
function findMissingFields(record, fieldSpecs) {
  return fieldSpecs.filter(function (f) {
    var v = record ? record[f[0]] : undefined;
    if (Array.isArray(v)) return v.length === 0;
    return v === undefined || v === null || String(v).trim() === '' || String(v).trim() === '—';
  }).map(function (f) { return f[1]; });
}

function confirmMissingFields(record, fieldSpecs, docLabel) {
  var missing = findMissingFields(record, fieldSpecs);
  if (!missing.length) return true;
  return confirm('⚠️ ' + docLabel + ' is missing the following:\n\n• ' + missing.join('\n• ')
    + '\n\nThese will print blank in the document. Generate it anyway?');
}

function officeHeaderBlock(cfg) {
  return wHeading('OFFICE OF THE ' + (cfg.desig || '').toUpperCase(), { align: 'center', size: 12 })
    + wHeading(cfg.circle || '', { align: 'center', size: 12 })
    + wPara((cfg.addr1 || '') + ' ' + (cfg.addr2 || ''), { align: 'center', size: 10, keepNext: true })
    + wSpacer(6);
}

function demandRowsForDocx(cases) {
  var rows = [['Tax Period', 'Demand ID', 'Section', 'Order Date', 'Pending (₹)']];
  var total = 0;
  cases.forEach(function (c) {
    total += Number(c.pend_total) || 0;
    rows.push([
      c.taxPeriod || '—', c.demandId || '—', c.section || '—', fmtDate(c.dcr_date || c.demandDate),
      { text: fmt0(c.pend_total), align: 'right' }
    ]);
  });
  rows.push([{ text: 'Total', bold: true }, '', '', '', { text: fmt0(total), bold: true, align: 'right' }]);
  return { rows: rows, total: total };
}

/* 8-column tax-head breakdown table, matching the office's DCR-style demand
   table (Assessment Year / Demand ID / Date / IGST / CGST / SGST / CESS / Total). */
function demandRowsForNoticeDocx(cases) {
  var rows = [['ASSESSMENT YEAR', 'DEMAND ID', 'DATE OF DEMAND ORDER', 'IGST', 'CGST', 'SGST', 'CESS', 'TOTAL']];
  var sums = { igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 };
  cases.forEach(function (c) {
    var igst = Number(c.pend_igst) || 0, cgst = Number(c.pend_cgst) || 0, sgst = Number(c.pend_sgst) || 0,
      cess = Number(c.pend_cess) || 0, total = Number(c.pend_total) || 0;
    sums.igst += igst; sums.cgst += cgst; sums.sgst += sgst; sums.cess += cess; sums.total += total;
    rows.push([
      c.taxPeriod || '—', c.demandId || '—', fmtDate(c.dcr_date || c.demandDate),
      { text: fmt0(igst), align: 'right' }, { text: fmt0(cgst), align: 'right' },
      { text: fmt0(sgst), align: 'right' }, { text: fmt0(cess), align: 'right' },
      { text: fmt0(total), align: 'right' }
    ]);
  });
  rows.push([
    { text: 'TOTAL', bold: true }, '', '',
    { text: fmt0(sums.igst), bold: true, align: 'right' }, { text: fmt0(sums.cgst), bold: true, align: 'right' },
    { text: fmt0(sums.sgst), bold: true, align: 'right' }, { text: fmt0(sums.cess), bold: true, align: 'right' },
    { text: fmt0(sums.total), bold: true, align: 'right' }
  ]);
  return { rows: rows, total: sums.total };
}

/* Notice "Dated" line uses zero-padded dot separators (DD.MM.YYYY) per the
   office format, not the slash-separated fmtDate() used elsewhere in the app. */
function fmtDateDot(d) {
  if (!d) return '—';
  var m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[3] + '.' + m[2] + '.' + m[1];
  var dt = new Date(d);
  if (isNaN(dt)) return fmtDate(d).replace(/\//g, '.');
  return String(dt.getDate()).padStart(2, '0') + '.' + String(dt.getMonth() + 1).padStart(2, '0') + '.' + dt.getFullYear();
}

/* Borderless 2-column header row — GSTIN (Urgent notice only) on the left,
   the office block right-aligned on the right, matching the letterhead
   layout. Kept together as one atomic block so Word can't split the
   letterhead's four lines across a page break. */
function noticeHeaderTable(cfg, leftText) {
  var rightParas = wPara('Office of the ' + (cfg.desig || ''), { align: 'right', bold: true, size: 11, spacingAfter: 20 })
    + wPara((cfg.circle || ''), { align: 'right', bold: true, size: 11, spacingAfter: 20 })
    + wPara(cfg.addr1 || '', { align: 'right', size: 10, spacingAfter: 20 })
    + wPara(cfg.addr2 || '', { align: 'right', size: 10, spacingAfter: 20 });
  var leftPara = wPara(leftText || '', { align: 'left', size: 10, spacingAfter: 20 });
  return wKeepTogetherBlock(wFromToGrid(leftPara, rightParas, 3200, 6106)) + wSpacer(4);
}

/* Shared borderless 2-column layout for From/To and side-by-side letterhead
   blocks. Cells hold already-built paragraph XML (from wPara()), not plain
   text — wTable() XML-escapes its cell content as text, which would dump
   literal "<w:p>..." markup onto the page if given raw XML here instead. */
function wFromToGrid(leftXml, rightXml, leftW, rightW) {
  leftW = leftW || Math.round(DOCX_CONTENT_WIDTH * 0.44);
  rightW = rightW || (DOCX_CONTENT_WIDTH - leftW);
  return '<w:tbl><w:tblPr><w:tblW w:w="' + (leftW + rightW) + '" w:type="dxa"/>'
    + '<w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>'
    + '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="' + leftW + '"/><w:gridCol w:w="' + rightW + '"/></w:tblGrid>'
    + '<w:tr><w:trPr><w:cantSplit/></w:trPr>'
    + '<w:tc><w:tcPr><w:tcW w:w="' + leftW + '" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>' + leftXml + '</w:tc>'
    + '<w:tc><w:tcPr><w:tcW w:w="' + rightW + '" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>' + rightXml + '</w:tc>'
    + '</w:tr></w:tbl>';
}

var noticeActionList = [
  'Attaching properties under section 79(d) of the GST act 2017.',
  'Detaining Properties under section 79(d) of the GST act 2017.',
  'Action will be taken under section 79(e) of the GST act 2017 & CRR Act 1890.',
  'Filing an application before the Court of Magistrate under section 79(f) of the GST act 2017.'
];

/* Shared signature block — Designation / Circle / City, right-aligned, kept
   together so it never splits across a page break with the office name on
   one page and the city on the next. */
function wSignatureBlock(cfg, opts) {
  opts = opts || {};
  if (DOCX_STYLE) {   // bold, centred, single-spaced, with signature room above
    var lines = [cfg.desig || '', (cfg.circle || '') + (opts.circleSuffix || '')];
    if (opts.showCity !== false) lines.push(cfg.city || '');
    var right = lines.map(function (t, i) {
      return wPara(t, { align: 'center', bold: true, line: 240, spacingAfter: 0, spacingBefore: i === 0 ? NOTICE_SIGN_GAP : 0, keepLines: true });
    }).join('');
    return wKeepTogetherBlock(wFromToGrid(wSpacer(2), right, 4300, DOCX_CONTENT_WIDTH - 4300)) + wSpacer(opts.spacingAfter != null ? Math.min(opts.spacingAfter, 14) : 8);
  }
  var inner = wPara((cfg.desig || ''), { align: 'right', keepLines: true })
    + wPara((cfg.circle || '') + (opts.circleSuffix || ''), { align: 'right', keepLines: true })
    + (opts.showCity !== false ? wPara(cfg.city || '', { align: 'right', keepLines: true }) : '');
  return wKeepTogetherBlock(inner) + wSpacer(opts.spacingAfter != null ? opts.spacingAfter : 8);
}

/* Notice typography — Times New Roman 14pt body at 1.5 line spacing (360 =
   1.5 x 240), set per paragraph so the other documents keep the shared
   12pt / 1.15 house style. The 8-column demand table stays at the shared
   table size: at 14pt its headers and amounts would not fit on one line. */
var NOTICE_SIZE = 14;
var NOTICE_LINE = 360;
function wStyled(build) {
  DOCX_STYLE = { size: NOTICE_SIZE, line: NOTICE_LINE };
  try { return build(); } finally { DOCX_STYLE = null; }
}
function nPara(text, opts) { return wPara(text, Object.assign({ size: NOTICE_SIZE, line: NOTICE_LINE }, opts)); }
function nHeading(text, opts) { return wHeading(text, Object.assign({ size: NOTICE_SIZE, line: NOTICE_LINE }, opts)); }

/* Financial year (April-March) a notice date falls in, e.g. 05.10.2026 -> "2026-27". */
function noticeFinancialYear(d) {
  var m = String(d || '').match(/^(\d{4})-(\d{2})/);
  var dt = null;
  if (m) dt = { y: +m[1], mo: +m[2] };
  else { var x = new Date(d); if (!isNaN(x)) dt = { y: x.getFullYear(), mo: x.getMonth() + 1 }; }
  if (!dt) return '';
  var start = dt.mo >= 4 ? dt.y : dt.y - 1;
  return start + '-' + String(start + 1).slice(-2);
}

/* Reference line: "GSTIN:<gstin>/<FY>" on the left, "dated:<DD.MM.YYYY>" flush
   right — replaces the old "Notice No / Dated" line. */
function noticeRefLeft(notice) {
  var fy = noticeFinancialYear(notice.date);
  return 'GSTIN:' + (notice.gstin || '—') + (fy ? '/' + fy : '');
}
function noticeRefBar(notice) {
  return nPara(noticeRefLeft(notice) + '\tdated:' + fmtDateDot(notice.date),
    { tabRight: DOCX_CONTENT_WIDTH, spacingAfter: 160, keepNext: true });
}

/* Numbered, justified paragraph with a hanging number ("1.", "2." ...). Text
   between ** markers prints bold (used for the amounts in words). */
function wNumPara(n, text, opts) {
  var runs = [{ text: n + '.\t' }].concat(String(text).split('**').map(function (t, i) { return { text: t, bold: i % 2 === 1 }; }).filter(function (r) { return r.text; }));
  return nPara('', Object.assign({ runs: runs, align: 'justify', hanging: { left: 540, hang: 540 }, spacingAfter: 120 }, opts));
}

/* Same reference line for the bank / third-party / property documents. */
function docRefLine(gstin, date) {
  var fy = noticeFinancialYear(date);
  return wPara('GSTIN:' + (gstin || '—') + (fy ? '/' + fy : '') + '\tdated:' + fmtDateDot(date), { tabRight: DOCX_CONTENT_WIDTH, spacingAfter: 160, keepNext: true });
}

var noticeNoteItems = [
  'If the tax has already been paid, you are requested to submit the payment details to this office immediately, otherwise it will be presumed that the balance still exists.',
  'If the case is pending before any appellate forum, you are requested to submit the details to this office immediately.',
  'Other than above no representation, in person or through postal.'
];

/* Arrow bullets with a hanging indent, justified — shared by the action list
   and the Note so both read the same. */
function noticeBulletList(items, spacingAfterLast) {
  return items.map(function (t, i) {
    return nPara('➢\t' + t, { align: 'justify', hanging: { left: 720, hang: 360 }, spacingAfter: i === items.length - 1 ? spacingAfterLast : 60, keepLines: true });
  }).join('');
}

/* "Note:" (bold, underlined) + its bullets. */
function noticeNoteBlock() {
  return nPara('Note:', { bold: true, underline: true, spacingAfter: 40, keepNext: true }) + noticeBulletList(noticeNoteItems, 60);
}

/* Officer block: bold, centred, single-spaced lines (no gaps between them)
   in a right-hand column, with blank room above for the signature. */
var NOTICE_SIGN_GAP = 1100; // twips (~0.75in) left blank for the officer's signature
function noticeSignatureBlock(cfg) {
  var right = ['desig', 'circle', 'city'].map(function (k, i) {
    return nPara(cfg[k] || '', { align: 'center', bold: true, line: 240, spacingAfter: 0, spacingBefore: i === 0 ? NOTICE_SIGN_GAP : 0, keepLines: true });
  }).join('');
  return wKeepTogetherBlock(wFromToGrid(wSpacer(2), right, 4300, DOCX_CONTENT_WIDTH - 4300)) + wSpacer(14);
}

/* Taxpayer box printed under "To": GSTIN, Legal Name, Trade Name (the register's
   business name, same lookup the Arrear Action Register uses) and Registration
   Status, read from the imported register at generation time. */
function noticeTaxpayerRows(notice) {
  var reg = (typeof AppState !== 'undefined' && AppState.addressCache && AppState.addressCache[notice.gstin]) || {};
  var legal = notice.legalName || '—';
  var trade = (typeof arGetTraderName === 'function' && arGetTraderName(notice.gstin)) || reg.tradeName || legal;
  return [['GSTIN', notice.gstin || '—'], ['Legal Name', legal], ['Trade Name', trade], ['Registration Status', reg.regStatus || '—']];
}

/* ===== 1. Arrear Notice (Intimation / Urgent) — matches the office's official
   "Urgent Notice Final Format" / "Intimation Notice Format" letterheads. ===== */
function buildNoticeDocx(notice, cfg) {
  var isUrgent = notice.noticeKind === 'urgent';
  var d = demandRowsForNoticeDocx(notice.cases || []);
  var legalName = notice.legalName || '—';
  var gstin = notice.gstin || '—';

  var subText = 'TNGST Act 2017 – ' + (cfg.circle || '') + ' – Tvl.' + legalName + ', GSTIN : ' + gstin
    + ' - Arrears of Tax outstanding – ' + (isUrgent ? 'Urgent' : 'Intimation') + ' Notice issued – Regarding.';
  var refText = isUrgent ? 'This Office DRC-07 issued' : 'Statutory Orders issued in form DRC 07';
  var actionList = noticeBulletList(noticeActionList, 160);
  var tableOpts = { noBorder: true, noHeaderShade: true, size: NOTICE_SIZE, line: NOTICE_LINE };

  var toBlock = wKeepTogetherBlock(
    nPara('To', { spacingAfter: 60 })
    + wTable(noticeTaxpayerRows(notice), [3000, DOCX_CONTENT_WIDTH - 3000],
      { noHeaderShade: true, size: NOTICE_SIZE, line: NOTICE_LINE, borderColor: '000000' })
  ) + wSpacer(4);

  var body = noticeHeaderTable(cfg, '')
    + noticeRefBar(notice)
    + nHeading(isUrgent ? 'URGENT NOTICE' : 'INTIMATION NOTICE', { align: 'center', spacingAfter: 20 })
    + nHeading('NON-PAYMENT OF GST ARREARS', { align: 'center', spacingAfter: 200 })
    + toBlock
    + wTable([[{ text: 'Sub', bold: true }, { text: subText, align: 'justify' }], [{ text: 'Ref', bold: true }, { text: refText, align: 'justify' }]], [900, 8806], tableOpts)
    + nPara('*******', { align: 'center', spacingAfter: 120 })
    + nPara('Tvl.' + legalName + ', registered with the office of the ' + (cfg.desig || '') + ', ' + (cfg.circle || '')
      + ' is hereby informed they are in arrears of Goods and Services Tax as detailed below:', { align: 'justify', firstLineIndent: true, spacingAfter: 120, keepNext: true })
    + nPara('(AMOUNT IN RS)', { align: 'right', size: 9, spacingAfter: 40, keepNext: true })
    + wTable(d.rows, [1700, 1700, 1000, 1050, 1150, 1150, 750, 1350])
    + wSpacer(6)
    + nPara('Total Amount Payable: ' + fmt(d.total) + ' (Rupees ' + numToWords(d.total) + ' Only)', { align: 'justify', bold: true, firstLineIndent: true, spacingAfter: 160 })
    + (notice.details ? nPara('Remarks: ' + notice.details, { align: 'justify', firstLineIndent: true, spacingAfter: 160 }) : '')
    + nPara((isUrgent
      ? 'The Taxpayer is informed that the arrears have not been paid even after the expiry of 90 days from the date of the order. If the above amount is not paid immediately on receipt of this notice, recovery action will be initiated to realise the arrears in accordance with the provisions of the GST Act, 2017 by:'
      : 'The taxpayer is hereby informed that arrears are pending. If the arrears remain unpaid after the expiry of 90 days from the date of the order and no appeal has been filed, recovery action will be initiated to realise the dues in accordance with the provisions of the GST Act, 2017, by:'), { align: 'justify', firstLineIndent: true, spacingAfter: 100, keepNext: true })
    + actionList
    + nPara('Payment Gateway:', { bold: true, spacingAfter: 40, keepNext: true })
    + nPara('The Taxpayer is advised to pay the above said arrears through GSTIN Portal by selecting the option "Payment towards demand".', { align: 'justify', firstLineIndent: true, spacingAfter: 160 })
    + noticeNoteBlock()
    + noticeSignatureBlock(cfg)
    + wKeepTogetherBlock(
      nPara('To,')
      + nPara(legalName, { bold: true })
      + (notice.address ? nPara(notice.address, { align: 'justify', keepLines: true }) : '')
    );
  return buildDocxBlob(body, { noHeader: true });
}

/* ===== 2. Bank Attachment — Release Order =====
   Matches the office's "Bank release Reference" letter: same From/To
   letterhead as the covering letter, a Sub/Ref block citing the original
   attachment and the taxpayer's petition date, a narrative paragraph
   (case-specific facts the officer enters on the Release Attachment tab,
   wrapped by the standard opening/closing sentences), and a "Copy to"
   footer addressed to the taxpayer — no separate Date/Place/Signature
   block, matching the sample exactly. Reads release fields directly off
   the saved bankAtt record (releasedReason/releasedDate/etc.) so the
   order can be regenerated later without re-asking the officer. */
var RELEASE_TEMPORARY_REASONS = ['First Appeal Filed', 'WP Filed & Stay Obtained'];
function buildBankReleaseDocxInner(b, cfg) {
  var isTemporary = RELEASE_TEMPORARY_REASONS.indexOf(b.releasedReason) !== -1;
  var fromText = wPara('From', { line: 240, spacingAfter: 0 })
    + wPara((cfg.officerName ? cfg.officerName + ', ' : '') + (cfg.desig || '') + ',', { line: 240, spacingAfter: 0 })
    + wPara(cfg.circle || '', { line: 240, spacingAfter: 0 })
    + wPara(cfg.city || '', { line: 240, spacingAfter: 0 });
  var toText = wPara('To', { line: 240, spacingAfter: 0 })
    + wPara('The Branch Manager', { line: 240, spacingAfter: 0 })
    + wPara(b.bankName || '—', { line: 240, spacingAfter: 0 })
    + (b.branchAddr ? wPara(b.branchAddr, { line: 240, spacingAfter: 0, keepLines: true }) : '');

  var subText = 'GST Act 2017 – Tvl. ' + (b.legalName || '—') + ' - Payment of GST Arrear - Arrears of Tax Recovery Under Section 145(1) – Notice in DRC-13 issued – Attachment ' + (isTemporary ? 'Temporarily Withdrawn' : 'Released') + ' - Regarding.';
  var refText = 'This office Ref in GSTIN. ' + (b.gstin || '—') + ', dt.' + fmtDate(b.date) + '.'
    + (b.releasedPetitionDate ? ' The Taxpayer\'s Petition Dated: ' + fmtDate(b.releasedPetitionDate) + '.' : '');
  var closing = isTemporary
    ? 'In view of the above, the Bank Attachment issued by this circle in the reference 1st cited is temporarily withdrawn and all action (lien, freeze, etc.) that has been imposed to withhold the account may be withdrawn.'
    : 'In view of the above, the Bank Attachment issued by this circle in the reference 1st cited is released and all action (lien, freeze, etc.) that has been imposed to withhold the account may be withdrawn.';

  var body = wHeading('COMMERCIAL TAXES DEPARTMENT', { align: 'center', size: 13, bold: false, underline: true, spacingAfter: 160 })
    + wKeepTogetherBlock(wFromToGrid(fromText, toText, 4300, 5406)) + wSpacer(4)
    + docRefLine(b.gstin, b.releasedDate || todayISO())
    + wPara('Sir/Madam,', { spacingAfter: 100, keepNext: true })
    + wTable([[{ text: 'Sub:-', bold: true }, { text: subText, align: 'justify' }], [{ text: 'Ref:', bold: true }, { text: refText, align: 'justify' }]], [900, 8806], { noBorder: true, noHeaderShade: true, size: NOTICE_SIZE, line: NOTICE_LINE })
    + wPara('*********', { align: 'center', spacingAfter: 160 })
    + wPara('Tvl. ' + (b.legalName || '—') + ' doing business at ' + (b.releasedAddr || '—').replace(/\.+\s*$/, '') + '. ' + (b.releasedNarrative || ''), { align: 'justify', firstLineIndent: true, spacingAfter: 120 })
    + wPara(closing, { align: 'justify', firstLineIndent: true, spacingAfter: 300 })
    + wSignatureBlock(cfg, { showCity: false, circleSuffix: '.', spacingAfter: 300 })
    + wKeepTogetherBlock(
      wPara('Copy to: ', { spacingAfter: 20 })
      + wPara(b.legalName || '—', { spacingAfter: 20 })
      + wPara(b.releasedAddr || '—', { spacingAfter: 20, keepLines: true })
    );
  return buildDocxBlob(body, { noHeader: true });
}

/* 9-column tax-head breakdown table for the DRC-13 bank notice — same shape
   as demandRowsForNoticeDocx but with a Section column, matching the
   office's official DRC-13 format (FORM GST DRC-13, Rule 145(1)). */
function demandRowsForBankDrc13(cases) {
  var rows = [['ASSESSMENT YEAR', 'DEMAND ID', 'DATE OF DEMAND ORDER', 'SEC', 'IGST', 'CGST', 'SGST', 'CESS', 'TOTAL']];
  var sums = { igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 };
  cases.forEach(function (c) {
    var igst = Number(c.pend_igst) || 0, cgst = Number(c.pend_cgst) || 0, sgst = Number(c.pend_sgst) || 0,
      cess = Number(c.pend_cess) || 0, total = Number(c.pend_total) || 0;
    sums.igst += igst; sums.cgst += cgst; sums.sgst += sgst; sums.cess += cess; sums.total += total;
    rows.push([
      c.fy || '—', c.demandId || '—', fmtDate(c.dcr_date || c.demandDate), c.section || '—',
      { text: fmt0(igst), align: 'right' }, { text: fmt0(cgst), align: 'right' },
      { text: fmt0(sgst), align: 'right' }, { text: fmt0(cess), align: 'right' },
      { text: fmt0(total), align: 'right' }
    ]);
  });
  rows.push([
    { text: 'TOTAL', bold: true }, '', '', '',
    { text: fmt0(sums.igst), bold: true, align: 'right' }, { text: fmt0(sums.cgst), bold: true, align: 'right' },
    { text: fmt0(sums.sgst), bold: true, align: 'right' }, { text: fmt0(sums.cess), bold: true, align: 'right' },
    { text: fmt0(sums.total), bold: true, align: 'right' }
  ]);
  return { rows: rows, total: sums.total };
}

/* Trade name isn't stored on the bank-attachment record itself — it lives in
   the address cache the same way every other module looks it up (see
   arGetTraderName in arrear-action-register.js). Falls back to legal name,
   same convention as elsewhere. */
function bankAttTradeName(b) {
  var addr = AppState.addressCache[b.gstin] || AppState.addressCache[(b.gstin || '').toUpperCase()];
  return (addr && (addr.tradeName || addr.legalName)) || b.legalName || '';
}

/* Shared closing block for the two statutory bank letters (Covering Letter
   and Form DRC-13) — Date / Signature / Place / Officer / Designation /
   Office Address, kept together as one unit. */
function wOfficerClosingBlock(b, cfg) {
  var P = function (t, o) { return wPara(t, Object.assign({ line: 240, spacingAfter: 0 }, o)); };
  var left = P('Date: ' + fmtDateDot(b.date), { spacingAfter: 360 })
    + P('Place : ' + (cfg.city || ''));
  var right = P('Signature:', { spacingAfter: 360 })
    + P('Name of Proper Officer: ' + (cfg.officerName || '_______________________'), { spacingAfter: 200 })
    + P('Designation: ' + (cfg.desig || ''))
    + P('Office Address: ' + (cfg.addr1 || '') + ' ' + (cfg.addr2 || ''), { keepLines: true });
  return wKeepTogetherBlock(wFromToGrid(left, right, 3400, DOCX_CONTENT_WIDTH - 3400));
}

/* ===== 2a. Bank Attachment — Covering Letter to Bank =====
   Matches the office's "Bank Attachment Reference to bank" letter format:
   a From/To letterhead table, a Sub/Ref block, then the statutory request
   to remit funds under Section 79(1)(c), with Form DRC-13 enclosed. */
function buildBankLetterDocxInner(b, cfg) {
  var tradeName = bankAttTradeName(b);
  var amountWords = numToWords(b.totalAmt) + ' Only';
  var fromLine = function (t) { return t ? wPara(t, { line: 240, spacingAfter: 0 }) : ''; };
  var fromText = fromLine('From')
    + fromLine(cfg.officerName ? cfg.officerName + ',' : '')
    + fromLine(cfg.desig ? cfg.desig + ',' : '')
    + fromLine(cfg.circle ? cfg.circle + ',' : '')
    + fromLine(cfg.addr1) + fromLine(cfg.addr2)
    + fromLine(cfg.email ? 'Mail : ' + cfg.email : '');
  var toText = wPara('To', { line: 240, spacingAfter: 0 })
    + wPara('THE BRANCH MANAGER,', { line: 240, spacingAfter: 0 })
    + wPara((b.bankName || '—').toUpperCase(), { line: 240, spacingAfter: 0 })
    + wPara('IFSC : ' + (b.ifsc || '—'), { line: 240, spacingAfter: 0 })
    + (b.branchAddr ? wPara(b.branchAddr, { line: 240, spacingAfter: 0, keepLines: true }) : '');

  var subText = 'GST Act, 2017 – ' + (cfg.circle || '') + ' – Tvl. ' + (b.legalName || '—') + ', GSTIN – ' + (b.gstin || '—')
    + ' – Arrear of Tax Rs. ' + fmt0(b.totalAmt) + ' – Arrears of Tax outstanding against the dealer – Form DRC-13 issued – Regarding.';

  var body = wHeading('COMMERCIAL TAXES DEPARTMENT', { align: 'center', size: 13, bold: false, underline: true, spacingAfter: 160 })
    + wKeepTogetherBlock(wFromToGrid(fromText, toText, 4300, 5406)) + wSpacer(4)
    + wPara('GSTIN: ' + (b.gstin || '—') + (noticeFinancialYear(b.date) ? '/' + noticeFinancialYear(b.date) : '') + ' dated: ' + fmtDateDot(b.date), { align: 'center', bold: true, underline: true, spacingAfter: 160, keepNext: true })
    + wPara('Sir / Madam,', { spacingAfter: 100, keepNext: true })
    + wTable([['Sub', { text: subText, align: 'justify' }], ['Ref', { text: 'This Office DRC-07 issued', align: 'justify' }]], [900, DOCX_CONTENT_WIDTH - 900], { noHeaderShade: true, autoFit: false, size: NOTICE_SIZE, line: 276 })
    + wPara('*******', { align: 'center', spacingAfter: 160 })
    + wNumPara(1, 'Tvl. ' + (b.legalName || '—') + (tradeName && tradeName !== b.legalName ? ' (' + tradeName + ')' : '') + ', having an Current Account / CC with your Bank, is an assessee on the file of the ' + (cfg.desig || '') + ', ' + (cfg.circle || '') + ' and is in arrears of tax of **Rs. ' + fmt0(b.totalAmt) + '/- (Rupees ' + amountWords + ')** under the GST Act.', { spacingAfter: 120 })
    + wNumPara(2, 'Under Section 79(1)(c) of the SGST Act, 2017 read with Section 142(7)(a) of the SGST Act, 2017 & Rule 145(1) of the SGST Rules, 2017, you are required to remit to me forthwith the sum of **Rs. ' + fmt0(b.totalAmt) + '/- (Rupees ' + amountWords + ')** from out of money you hold for or on account of the defaulter. If you do not hold money to that extent now, the amount available may be remitted now and the balance remitted as and when funds become available, as first charge to the Government. If the dealer is having an Overdraft account, you may require to remit the amount. A statutory demand notice in Form DRC-13 is enclosed.', { spacingAfter: 120 })
    + wNumPara(3, 'You are also prohibited from paying any money to the assessee from the Current Account (or) Overdraft Account, till the above notice is withdrawn.', { spacingAfter: 120 })
    + wNumPara(4, 'I request you to give the account balance as on today or on receiving the Form DRC-13, whichever is later.', { spacingAfter: 120 })
    + wNumPara(5, 'The above mentioned demand amount or the amount available in the taxpayer bank account has to be issued as a Demand Draft or Bank Cheque in favour of the undersigned.', { spacingAfter: 200, keepNext: true })
    + wPara('Encl: Form DRC-13.', { spacingAfter: 300 })
    + wOfficerClosingBlock(b, cfg);
  return buildDocxBlob(body, { noHeader: true });
}

/* ===== 2b. Bank Attachment — Form GST DRC-13 (Rule 145(1)) =====
   The statutory "Notice to a third person under Section 79(1)(c)" served on
   the bank, matching the office's DRC-13 format exactly. */
function buildBankDrc13DocxInner(b, cfg) {
  var tradeName = bankAttTradeName(b);
  var d = demandRowsForBankDrc13(b.cases || []);
  var amountWords = numToWords(b.totalAmt) + ' Only';

  var particulars = wPara('Particulars of defaulter:-', { bold: true, spacingAfter: 60, keepNext: true })
    + wPara('A/c No.  ' + (b.accno || '—'), { spacingAfter: 20 })
    + wPara('PAN No.:-  ' + (b.pan || '—'), { spacingAfter: 20 })
    + wPara('GSTIN.  ' + (b.gstin || '—'), { spacingAfter: 20 })
    + wPara('Legal Name - ' + (b.legalName || '—'), { spacingAfter: 20, keepLines: true })
    + wPara('Trade Name- ' + (tradeName || '—'), { spacingAfter: 20, keepLines: true })
    + wPara('Demand order No: ', { spacingAfter: 160 });

  var body = docRefLine(b.gstin, b.date)
    + wHeading('FORM GST DRC – 13', { align: 'center', size: 13, spacingAfter: 20 })
    + wPara('[See rule 145(1)]', { align: 'center', size: 10, spacingAfter: 20, keepNext: true })
    + wHeading('Notice to a third person under section 79(1)(c)', { align: 'center', size: 11, spacingAfter: 200 })
    + wKeepTogetherBlock(
      wPara('To', { line: 240, spacingAfter: 0 })
      + wPara('THE BRANCH MANAGER,', { line: 240, spacingAfter: 0 })
      + wPara((b.bankName || '—').toUpperCase(), { line: 240, spacingAfter: 0, keepLines: true })
      + wPara('IFSC : ' + (b.ifsc || '—'), { line: 240, spacingAfter: 160 })
    ) + wSpacer(4)
    + wKeepTogetherBlock(particulars) + wSpacer(4)
    + wPara('Amount in Rs', { align: 'right', size: 9, spacingAfter: 60 })
    + wTable(d.rows, [1600, 1600, 1000, 600, 1000, 1100, 1100, 700, 1200])
    + wPara('Whereas a sum of Rs. ' + fmt0(b.totalAmt) + '/- (Rupees ' + amountWords + ') on account of demand, is payable under the provisions of Sec 78 of the GST Act, 2017 by ' + (b.legalName || '—') + ', holding GSTIN: ' + (b.gstin || '—') + '. It is observed that a sum Rs. ' + fmt0(b.totalAmt) + '/- (Rupees ' + amountWords + ') is due or may become due to the said taxable person from you; or', { align: 'justify', firstLineIndent: true, spacingAfter: 80 })
    + wPara('It is observed that you hold or are likely to hold a sum Rs. ' + fmt0(b.totalAmt) + '/- (Rupees ' + amountWords + ') for or on account of the said person.', { align: 'justify', firstLineIndent: true, spacingAfter: 80 })
    + wPara('You are hereby directed to pay a sum of Rs. ' + fmt0(b.totalAmt) + '/- (Rupees ' + amountWords + ') to the Government forthwith or upon the money becoming due or being held in compliance of the provisions contained in clause (c)(i) of sub-section (1) of section 79 of the Act.', { align: 'justify', firstLineIndent: true, spacingAfter: 120 })
    + wPara('Please note that any payment made by you in compliance of this notice will be deemed under section 79 of the Act to have been made under the authority of the said taxable person and the certificate from the government in FORM GST DRC-14 will constitute a good and sufficient discharge of your liability to such person to the extent of the amount specified in the certificate.', { align: 'justify', firstLineIndent: true, spacingAfter: 120 })
    + wPara('Also, please note that if you discharge any liability to the said taxable person after receipt of this notice, you will be personally liable to the State/Central Government under section 79 of the Act to the extent of the liability discharged, or to the extent of the liability of the taxable person for tax, cess, interest and penalty, whichever is less.', { align: 'justify', firstLineIndent: true, spacingAfter: 120 })
    + wPara('Please note that, in case you fail to make payment in pursuance of this notice, you shall be deemed to be a defaulter in respect of the amount specified in the notice and consequences of the Act or the rules made thereunder shall follow.', { align: 'justify', firstLineIndent: true, spacingAfter: 120 })
    + wPara('The above mentioned demand amount or the amount available in the taxpayer bank account has to be issued as a Demand Draft or Bank Cheque in favour of the undersigned.', { align: 'justify', firstLineIndent: true, spacingAfter: 300, keepNext: true })
    + wOfficerClosingBlock(b, cfg);
  return buildDocxBlob(body, { noHeader: true });
}

/* ===== 3. Third-Party (Debtor) Notice — DRC-13 style ===== */
function buildThirdPartyDocxInner(tp, cfg) {
  var d = demandRowsForDocx(tp.cases || []);
  var toBlock = wKeepTogetherBlock(
    wPara('To,')
    + wPara(tp.debtorLegal || '—', { bold: true })
    + (tp.debtorTrade ? wPara(tp.debtorTrade) : '')
    + (tp.debtorGstin ? wPara('GSTIN: ' + tp.debtorGstin) : '')
    + (tp.debtorAddr ? wPara(tp.debtorAddr, { keepLines: true }) : '')
  );
  var body = officeHeaderBlock(cfg)
    + docRefLine(tp.defaulterGstin, tp.date)
    + wHeading('FORM GST DRC-13', { align: 'center', size: 13, spacingAfter: 0 })
    + wHeading('Notice to a Third Person under Section 79(1)(c)', { align: 'center', size: 11, spacingAfter: 160 })
    + toBlock + wSpacer(6)
    + wPara('Whereas ' + (tp.legalName || tp.defaulterGstin) + ' (GSTIN: ' + (tp.defaulterGstin || '—') + ') has failed to pay the tax dues detailed below, and whereas it appears that you owe / hold money for or on account of the said defaulter, you are hereby required, under Section 79(1)(c) of the GST Act, to pay to the Government the amount due to the defaulter, or up to the amount specified below, whichever is less.', { align: 'justify', firstLineIndent: true, spacingAfter: 160, keepNext: true })
    + wTable(d.rows, [2200, 2200, 1600, 1800, 2200])
    + wPara('Amount to be paid: ' + fmt(d.total), { bold: true, spacingAfter: 300 })
    + wSignatureBlock(cfg, { showCity: false });
  return buildDocxBlob(body, { noHeader: true });
}

/* ===== 3a. Third-Party Notice — Release Order =====
   Mirrors buildBankReleaseDocx() — tells the third party (debtor) that the
   DRC-13 notice served on them under Section 79(1)(c) is withdrawn/
   released, so they are no longer required to withhold or remit any
   amount on the defaulter's account. Reads release fields directly off
   the saved thirdPartyNotices record. */
function buildThirdPartyReleaseDocxInner(tp, cfg) {
  var isTemporary = RELEASE_TEMPORARY_REASONS.indexOf(tp.releasedReason) !== -1;
  var fromText = wPara('From', { line: 240, spacingAfter: 0 })
    + wPara((cfg.officerName ? cfg.officerName + ', ' : '') + (cfg.desig || '') + ',', { line: 240, spacingAfter: 0 })
    + wPara(cfg.circle || '', { line: 240, spacingAfter: 0 })
    + wPara(cfg.city || '', { line: 240, spacingAfter: 0 });
  var toText = wPara('To', { line: 240, spacingAfter: 0 })
    + wPara(tp.debtorLegal || '—', { line: 240, spacingAfter: 0 })
    + (tp.debtorAddr ? wPara(tp.debtorAddr, { line: 240, spacingAfter: 0, keepLines: true }) : '');

  var subText = 'GST Act 2017 – Tvl. ' + (tp.legalName || '—') + ' - Arrears of Tax Recovery Under Section 79(1)(c) – Notice in DRC-13 issued to third party – Attachment ' + (isTemporary ? 'Temporarily Withdrawn' : 'Released') + ' - Regarding.';
  var refText = 'This office Notice in FORM GST DRC-13, GSTIN. ' + (tp.defaulterGstin || '—') + ', dt.' + fmtDate(tp.date) + '.'
    + (tp.releasedPetitionDate ? ' The Taxpayer\'s Petition Dated: ' + fmtDate(tp.releasedPetitionDate) + '.' : '');
  var closing = isTemporary
    ? 'In view of the above, the notice issued to you in the reference 1st cited is temporarily withdrawn and you are no longer required to withhold any amount on account of the defaulter till further orders.'
    : 'In view of the above, the notice issued to you in the reference 1st cited is released and you are no longer required to withhold any amount on account of the defaulter.';

  var body = wHeading('COMMERCIAL TAXES DEPARTMENT', { align: 'center', size: 13, bold: false, underline: true, spacingAfter: 160 })
    + wKeepTogetherBlock(wFromToGrid(fromText, toText, 4300, 5406)) + wSpacer(4)
    + docRefLine(tp.defaulterGstin, tp.releasedDate || todayISO())
    + wPara('Sir/Madam,', { spacingAfter: 100, keepNext: true })
    + wTable([[{ text: 'Sub:-', bold: true }, { text: subText, align: 'justify' }], [{ text: 'Ref:', bold: true }, { text: refText, align: 'justify' }]], [900, 8806], { noBorder: true, noHeaderShade: true, size: NOTICE_SIZE, line: NOTICE_LINE })
    + wPara('*********', { align: 'center', spacingAfter: 160 })
    + wPara('Tvl. ' + (tp.legalName || '—') + ' being the defaulter referred to above. ' + (tp.releasedNarrative || ''), { align: 'justify', firstLineIndent: true, spacingAfter: 120 })
    + wPara(closing, { align: 'justify', firstLineIndent: true, spacingAfter: 300 })
    + wSignatureBlock(cfg, { showCity: false, circleSuffix: '.', spacingAfter: 300 });
  return buildDocxBlob(body, { noHeader: true });
}

/* ===== 4. Property Attachment — Reference letter to the Sub-Registrar +
   Form GST DRC-16 (Rule 147(1) & 151(1)), the same two-document pattern as
   the bank's covering letter + DRC-13. Wording follows the office's own
   property attachment formats. propertyDocData() is the single source of
   text for both the Word and PDF builders. ===== */
function propertyAssessmentYears(cases) {
  var years = {};
  (cases || []).forEach(function (c) {
    var t = String(c.taxPeriod || ''), m, y;
    if ((m = t.match(/(\d{2})[-\/](\d{2})[-\/](\d{4})/))) y = +m[3] - (+m[2] < 4 ? 1 : 0);
    else if ((m = t.match(/^(\d{2})\/(\d{4})/))) y = +m[2] - (+m[1] < 4 ? 1 : 0);
    else if ((m = t.match(/(\d{4})\s*-\s*\d{2,4}/) || String(c.fy || '').match(/(\d{4})\s*-\s*\d{2,4}/))) y = +m[1];
    if (y) years[y + '-' + (y + 1)] = true;
  });
  return Object.keys(years).sort().join(', ');
}

/* Attachments saved before the DRC-16 format only have a description and a
   location — they print as a single property with that text as its address. */
function propertyDocData(pa, cfg) {
  var reg = (AppState.addressCache && AppState.addressCache[pa.gstin]) || {};
  var gstin = pa.gstin || '—';
  var legal = pa.legalName || '—';
  var trade = pa.tradeName || reg.tradeName || legal;
  var pick = function (saved, fallback) { return saved != null ? saved : (fallback || ''); };
  var person = pick(pa.person, legal !== trade ? legal : '');
  var bizAddr = pick(pa.bizAddr, reg.address).replace(/[.,\s]+$/, '');
  var resAddr = pick(pa.resAddr, reg.address).replace(/[.,\s]+$/, '');
  var mobile = pick(pa.mobile, reg.mobile), email = pick(pa.email, reg.email);
  var pan = pick(pa.pan, String(pa.gstin || '').substring(2, 12));
  var properties = (pa.properties && pa.properties.length) ? pa.properties
    : [{ survey: '', docNo: '', plot: '', address: [pa.propertyDescription, pa.propertyLocation].filter(Boolean).join(', ') }];
  var propertyLines = properties.map(function (p) {
    return [p.survey ? 'Survey No: ' + p.survey : '', p.docNo ? 'Document No: ' + p.docNo : '', p.plot ? 'Plot No: ' + p.plot : '', p.address ? 'Address: ' + p.address : ''].filter(Boolean);
  });

  var sums = (pa.cases || []).reduce(function (s, c) {
    s.igst += Number(c.pend_igst) || 0; s.cgst += Number(c.pend_cgst) || 0; s.sgst += Number(c.pend_sgst) || 0;
    s.cess += Number(c.pend_cess) || 0; s.total += Number(c.pend_total) || 0;
    return s;
  }, { igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 });
  var acts = [['SGST', sums.sgst], ['CGST', sums.cgst], ['IGST', sums.igst], ['CESS', sums.cess]]
    .filter(function (h) { return h[1] > 0; }).map(function (h) { return h[0]; }).join('/') || 'SGST/CGST';

  var amount = fmt0(pa.totalAmt), words = numToWords(pa.totalAmt) + ' Only';
  var years = propertyAssessmentYears(pa.cases);
  var who = 'Tvl. ' + trade + ' (' + (person && person !== trade ? person + ', ' : '') + 'GSTIN: ' + gstin + ')';
  var isProprietor = /propriet/i.test(reg.constitution || '');
  var wasOrIs = isCollectible(pa.gstin) === false ? 'was' : 'is';

  return {
    who: who, gstin: gstin, legal: legal, trade: trade, person: person, bizAddr: bizAddr, resAddr: resAddr,
    mobile: mobile, email: email, pan: pan, propertyLines: propertyLines, sums: sums, date: pa.date,
    sroLines: String(pa.sroAddr || '').split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean),
    copyTo: String(cfg.copyTo || '').split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean),
    officeLines: ['O/o the ' + (cfg.desig || '') + ',', (cfg.circle || '') + ',', cfg.addr1, cfg.addr2, cfg.email ? 'Email: ' + cfg.email : ''].filter(Boolean),
    sub: 'GST Act 2017 – Arrears – Commercial Taxes Department – ' + who + ' – GST arrears – Rs. ' + amount + '/-'
      + (years ? ' for the assessment year(s) ' + years : '')
      + ' – Creation of Encumbrance in the name of “The ' + (cfg.desig || '') + ', ' + (cfg.circle || '') + ', ' + (cfg.city || '') + '” – Regarding.',
    paras: [
      who + (bizAddr ? ' with principal place of business at ' + bizAddr + ',' : '') + ' ' + wasOrIs
        + ' a registered taxpayer under TNGST Act 2017 in the Books of Accounts of ' + (cfg.circle || '') + ', ' + (cfg.division || '') + ', State Jurisdiction.',
      who + ' is a defaulter under the TNGST/CGST Act 2017 for **Rs. ' + amount + '/- (Rupees ' + words + ')**. The taxpayer is a defaulter on payment of arrears; further action taken under the Tamil Nadu Revenue Recovery Act 1864 to realize the arrears has proved to be futile.',
      'It has come to notice that the taxpayer has the immovable properties mentioned below. I request you to create an encumbrance on the following properties and not to entertain alienation of the property by the defaulter by way of sale or mortgage etc.'
    ],
    closingPara: 'I therefore request that after the encumbrance is created, the fact may please be informed to this office. Please oblige and do the needful.',
    residentialLines: [
      'Tvl. ' + (person || trade) + (isProprietor ? ' (Proprietor)' : '') + (resAddr ? ', ' + resAddr + '.' : ''),
      mobile ? 'Phone No: ' + mobile : '',
      pan ? 'PAN: ' + pan : ''
    ].filter(Boolean),
    toLines: [
      'GSTIN - ' + gstin, 'Legal Name - Tvl. ' + legal, 'Trade Name - Tvl. ' + trade,
      bizAddr ? 'Address: ' + bizAddr + '.' : '', email ? 'E-mail: ' + email : '', mobile ? 'Mobile : ' + mobile : ''
    ].filter(Boolean),
    drcTitle: 'Notice for attachment and sale of immovable/movable goods/shares/property under section 79',
    drcParas: [
      'Whereas you have failed to pay the amount of Rs. ' + amount + '/- being the arrears of tax/cess/interest/penalty/fee payable by you under the provisions of the ' + acts + ' Act.',
      'The immovable goods mentioned in the Table below are, therefore, attached and will be sold for the recovery of the said amount. You are hereby prohibited from transferring or creating a charge on the said goods in any way and any transfer or charge created by you shall be invalid.'
    ],
    scheduleHeads: ['Building No./ Flat No.', 'Floor No.', 'Name of the Premises /Building', 'Road/ Street', 'Locality / Village', 'District', 'State', 'PIN Code', 'Latitude (optional)', 'Longitude (optional)']
  };
}

/* Lines stacked single-spaced (address / "To" blocks). */
function wTight(lines, lastAfter, opts) {
  return lines.map(function (t, i) {
    return wPara(t, Object.assign({ line: 240, spacingAfter: i === lines.length - 1 ? (lastAfter || 0) : 0, keepLines: true }, opts));
  }).join('');
}

/* One black-bordered cell; span = gridSpan, vMerge = 'restart' | 'continue'. */
function wCellXml(inner, width, opts) {
  opts = opts || {};
  return '<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/>'
    + (opts.span > 1 ? '<w:gridSpan w:val="' + opts.span + '"/>' : '')
    + (opts.vMerge ? '<w:vMerge w:val="' + opts.vMerge + '"/>' : '')
    + '<w:tcMar><w:top w:w="40" w:type="dxa"/><w:left w:w="70" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tcMar>'
    + '<w:vAlign w:val="center"/></w:tcPr>' + inner + '</w:tc>';
}
function wCellText(text, size, bold, align) {
  return wPara(text, { size: size, bold: bold, align: align || 'center', line: 240, spacingAfter: 0 });
}
function wGridTable(widths, rowsXml) {
  var side = function (n) { return '<w:' + n + ' w:val="single" w:sz="4" w:color="000000"/>'; };
  return '<w:tbl><w:tblPr><w:tblW w:w="' + widths.reduce(function (s, w) { return s + w; }, 0) + '" w:type="dxa"/>'
    + '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side).join('') + '</w:tblBorders>'
    + '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>'
    + widths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>' + rowsXml + '</w:tbl>';
}

function drc16DemandRows(cases, sums) {
  var rows = (cases || []).map(function (c) {
    return [c.demandId || '—', fmtDateDot(c.dcr_date || c.demandDate).replace(/\./g, '-'), c.taxPeriod || '—', c.section || '—',
      fmt0(c.pend_igst), fmt0(c.pend_cgst), fmt0(c.pend_sgst), fmt0(c.pend_cess), fmt0(c.pend_total)];
  });
  return { rows: rows, total: [fmt0(sums.igst), fmt0(sums.cgst), fmt0(sums.sgst), fmt0(sums.cess), fmt0(sums.total)] };
}

/* DRC-16 demand table: two-row header ("Pending Demand" over the five tax
   heads) which wTable() cannot express. */
function wDrc16Table(data) {
  var t = drc16DemandRows(data.cases, data.sums);
  var head = ['Demand ID', 'Date of Demand', 'Period', 'Section', 'IGST', 'CGST', 'SGST', 'CESS', 'Total'];
  var fit = wFitColumns([head].concat(t.rows, [['', '', '', ''].concat(t.total)]), 9, 10.5, DOCX_CONTENT_WIDTH, true);
  var w = fit.widths, size = fit.size;
  var tr = function (cells, isHeader) { return '<w:tr><w:trPr><w:cantSplit/>' + (isHeader ? '<w:tblHeader/>' : '') + '</w:trPr>' + cells + '</w:tr>'; };
  var spanW = function (from, n) { return w.slice(from, from + n).reduce(function (s, x) { return s + x; }, 0); };
  var fixedHeads = ['Demand ID', 'Date of Demand Order', 'Tax Period (From - To)', 'Section/ Act'];

  var h1 = fixedHeads.map(function (h, i) { return wCellXml(wCellText(h, size, true), w[i], { vMerge: 'restart' }); }).join('')
    + wCellXml(wCellText('Pending Demand (₹)', size, true), spanW(4, 5), { span: 5 });
  var h2 = fixedHeads.map(function (h, i) { return wCellXml(wCellText('', size), w[i], { vMerge: 'continue' }); }).join('')
    + ['IGST', 'CGST', 'SGST', 'CESS', 'Total'].map(function (h, i) { return wCellXml(wCellText(h, size, true), w[4 + i]); }).join('');
  var body = t.rows.map(function (r) {
    return tr(r.map(function (v, i) { return wCellXml(wCellText(v, size, false, i >= 4 ? 'right' : 'center'), w[i]); }).join(''));
  }).join('');
  var total = tr(wCellXml(wCellText('TOTAL', size, true), spanW(0, 4), { span: 4 })
    + t.total.map(function (v, i) { return wCellXml(wCellText(v, size, true, 'right'), w[4 + i]); }).join(''));
  return wGridTable(w, tr(h1, true) + tr(h2, true) + body + total);
}

/* "Schedule (Immovable)": the ten statutory column headings, then the
   property details written as one block beneath them. */
function wDrc16Schedule(data) {
  var col = Math.floor(DOCX_CONTENT_WIDTH / 10);
  var w = data.scheduleHeads.map(function () { return col; });
  w[9] += DOCX_CONTENT_WIDTH - col * 10;
  var row = function (cells) { return '<w:tr><w:trPr><w:cantSplit/></w:trPr>' + cells + '</w:tr>'; };
  var heads = row(data.scheduleHeads.map(function (h, i) { return wCellXml(wCellText(h, 9), w[i]); }).join(''));
  var nums = row(w.map(function (x, i) { return wCellXml(wCellText(String(i + 1), 9), x); }).join(''));
  var details = data.propertyLines.map(function (lines, n) {
    return lines.map(function (t, i) {
      return wPara((i === 0 ? (n + 1) + '.\t' : '') + t, { size: 12, line: 240, spacingAfter: i === lines.length - 1 ? 120 : 0, hanging: { left: 540, hang: i === 0 ? 540 : 0 } });
    }).join('');
  }).join('');
  return wGridTable(w, heads + nums + row(wCellXml(details, DOCX_CONTENT_WIDTH, { span: 10 })));
}

/* Emblem + office address across the top of the DRC-16. The emblem is the
   officer's own upload from Settings; without one the cell stays empty. */
function wEmblemLetterhead(data, cfg) {
  var left = wSpacer(2), image = null;
  if (cfg.emblem && cfg.emblemW && cfg.emblemH) {
    var cx = 914400, cy = Math.round(cx * cfg.emblemH / cfg.emblemW);   // 1 inch wide
    image = { base64: String(cfg.emblem).split(',')[1] };
    left = '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
      + '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="1" name="Emblem"/>'
      + '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      + '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="emblem.jpg"/><pic:cNvPicPr/></pic:nvPicPr>'
      + '<pic:blipFill><a:blip r:embed="rIdEmblem"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
      + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
      + '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }
  return { xml: wKeepTogetherBlock(wFromToGrid(left, wTight(data.officeLines), 3600, DOCX_CONTENT_WIDTH - 3600)) + wSpacer(6), image: image };
}

function buildPropertyLetterDocxInner(pa, cfg) {
  var d = propertyDocData(pa, cfg);
  var fromLines = ['From', cfg.officerName ? cfg.officerName + ',' : '', cfg.desig ? cfg.desig + ',' : '', cfg.circle ? cfg.circle + ',' : '',
    cfg.addr1, cfg.addr2, cfg.email ? 'Mail : ' + cfg.email : ''].filter(Boolean);
  var fy = noticeFinancialYear(d.date);
  var underHead = function (t) { return wPara(t, { bold: true, underline: true, spacingAfter: 60, keepNext: true }); };

  var properties = d.propertyLines.map(function (lines, n) {
    return lines.map(function (t, i) {
      return wPara((i === 0 ? (n + 1) + '.\t' : '') + t, { line: 240, spacingAfter: i === lines.length - 1 ? 120 : 0, hanging: { left: 540, hang: i === 0 ? 540 : 0 }, keepNext: i < lines.length - 1 });
    }).join('');
  }).join('');

  var body = wHeading('COMMERCIAL TAXES DEPARTMENT', { align: 'center', size: 13, bold: false, underline: true, spacingAfter: 160 })
    + wKeepTogetherBlock(wFromToGrid(wTight(fromLines), wTight(['To', 'The Sub-Registrar,'].concat(d.sroLines)), 4300, 5406)) + wSpacer(4)
    + wPara('GSTIN: ' + d.gstin + (fy ? '/' + fy : '') + ' dated: ' + fmtDateDot(d.date), { align: 'center', bold: true, underline: true, spacingAfter: 160, keepNext: true })
    + wPara('Madam / Sir,', { spacingAfter: 100, keepNext: true })
    + wTable([['Sub', { text: d.sub, align: 'justify' }]], [900, DOCX_CONTENT_WIDTH - 900], { noHeaderShade: true, autoFit: false, size: NOTICE_SIZE, line: 276 })
    + wPara('*******', { align: 'center', spacingAfter: 160 })
    + d.paras.map(function (t, i) { return wNumPara(i + 1, t, { spacingAfter: 120 }); }).join('')
    + underHead('Property Details:') + properties
    + underHead('Residential Address:') + wTight(d.residentialLines, 160)
    + wNumPara(d.paras.length + 1, d.closingPara, { spacingAfter: 160 })
    + wPara('Encl: FORM GST DRC – 16.', { spacingAfter: 0, keepNext: true })
    + wSignatureBlock(cfg, { showCity: false })
    + (d.copyTo.length ? wTight(['Copy submitted to:'].concat(d.copyTo), 0, { keepNext: false }) : '');
  return buildDocxBlob(body, { noHeader: true });
}

function buildPropertyDrc16DocxInner(pa, cfg) {
  var d = propertyDocData(pa, cfg);
  d.cases = pa.cases || [];
  var head = wEmblemLetterhead(d, cfg);
  var body = head.xml
    + docRefLine(pa.gstin, d.date)
    + wHeading('FORM GST DRC – 16', { align: 'center', size: 13, spacingAfter: 20 })
    + wPara('[See rule 147(1) & 151(1)]', { align: 'center', size: 12, spacingAfter: 120, keepNext: true })
    + wTight(['To'].concat(d.toLines), 160)
    + wPara('Demand Details:', { bold: true, underline: true, spacingAfter: 80, keepNext: true })
    + wDrc16Table(d) + wSpacer(8)
    + wPara(d.drcTitle, { align: 'center', underline: true, spacingAfter: 120, keepNext: true })
    + d.drcParas.map(function (t) { return wPara(t, { align: 'justify', firstLineIndent: true, spacingAfter: 120 }); }).join('')
    + wPageBreak()
    + wHeading('Schedule (Immovable)', { align: 'center', spacingAfter: 160 })
    + wDrc16Schedule(d) + wSpacer(14) + wSpacer(14)
    + wOfficerClosingBlock(pa, cfg);
  return buildDocxBlob(body, { noHeader: true, image: head.image });
}

/* ===== 4a. Property Attachment — Release =====
   A letter to the same Sub-Registrar asking for the encumbrance to be removed
   (or, for an appeal / writ stay, lifted temporarily), in the same style as
   the attachment Reference letter. propertyReleaseData() is shared by the
   Word and PDF builders. */
function propertyReleaseData(pa, cfg) {
  var d = propertyDocData(pa, cfg);
  var isTemporary = RELEASE_TEMPORARY_REASONS.indexOf(pa.releasedReason) !== -1;
  var date = pa.releasedDate || todayISO();
  var office = '“The ' + (cfg.desig || '') + ', ' + (cfg.circle || '') + ', ' + (cfg.city || '') + '”';
  var fy = noticeFinancialYear(pa.date);
  /* attachments saved before the DRC-16 format had no Sub-Registrar letter */
  var cited = (pa.properties && pa.properties.length)
    ? 'This office letter in GSTIN: ' + d.gstin + (fy ? '/' + fy : '') + ' dated ' + fmtDateDot(pa.date) + ' with FORM GST DRC – 16.'
    : 'This office attachment order in GSTIN: ' + d.gstin + ' dated ' + fmtDateDot(pa.date) + '.';

  var paras = [
    'In the reference cited, the immovable properties mentioned below, belonging to ' + d.who + ', were attached towards GST arrears of **Rs. ' + fmt0(pa.totalAmt) + '/- (Rupees ' + numToWords(pa.totalAmt) + ' Only)** and an encumbrance was requested in the name of ' + office + '.',
    String(pa.releasedNarrative || '').trim(),
    isTemporary
      ? 'In view of the above, I request you to temporarily lift the encumbrance created on the following properties till further orders.'
      : 'In view of the above, the attachment is released and I request you to remove the encumbrance created on the following properties.'
  ].filter(Boolean);

  var releasedAddr = String(pa.releasedAddr || d.resAddr || '').replace(/[.,\s]+$/, '');
  return {
    base: d, date: date,
    sub: 'GST Act 2017 – Arrears – Commercial Taxes Department – ' + d.who + ' – ' + (isTemporary ? 'Temporary lifting' : 'Removal') + ' of Encumbrance created in the name of ' + office + ' – Regarding.',
    ref: cited + (pa.releasedPetitionDate ? ' The Taxpayer’s petition dated ' + fmtDateDot(pa.releasedPetitionDate) + '.' : ''),
    paras: paras,
    closingPara: 'I request that after the encumbrance is ' + (isTemporary ? 'lifted' : 'removed') + ', the fact may please be informed to this office. Please oblige and do the needful.',
    copyTaxpayer: ['Copy to:', 'Tvl. ' + d.trade].concat(releasedAddr ? [releasedAddr + '.'] : [])
  };
}

function buildPropertyReleaseDocxInner(pa, cfg) {
  var r = propertyReleaseData(pa, cfg), d = r.base;
  var fromLines = ['From', cfg.officerName ? cfg.officerName + ',' : '', cfg.desig ? cfg.desig + ',' : '', cfg.circle ? cfg.circle + ',' : '',
    cfg.addr1, cfg.addr2, cfg.email ? 'Mail : ' + cfg.email : ''].filter(Boolean);
  var fy = noticeFinancialYear(r.date);

  var body = wHeading('COMMERCIAL TAXES DEPARTMENT', { align: 'center', size: 13, bold: false, underline: true, spacingAfter: 160 })
    + wKeepTogetherBlock(wFromToGrid(wTight(fromLines), wTight(['To', 'The Sub-Registrar,'].concat(d.sroLines)), 4300, 5406)) + wSpacer(4)
    + wPara('GSTIN: ' + d.gstin + (fy ? '/' + fy : '') + ' dated: ' + fmtDateDot(r.date), { align: 'center', bold: true, underline: true, spacingAfter: 160, keepNext: true })
    + wPara('Madam / Sir,', { spacingAfter: 100, keepNext: true })
    + wTable([['Sub', { text: r.sub, align: 'justify' }], ['Ref', { text: r.ref, align: 'justify' }]], [900, DOCX_CONTENT_WIDTH - 900], { noHeaderShade: true, autoFit: false, size: NOTICE_SIZE, line: 276 })
    + wPara('*******', { align: 'center', spacingAfter: 160 })
    + r.paras.map(function (t, i) { return wNumPara(i + 1, t, { spacingAfter: 120 }); }).join('')
    + wPara('Property Details:', { bold: true, underline: true, spacingAfter: 60, keepNext: true })
    + d.propertyLines.map(function (lines, n) {
      return lines.map(function (t, i) {
        return wPara((i === 0 ? (n + 1) + '.\t' : '') + t, { line: 240, spacingAfter: i === lines.length - 1 ? 120 : 0, hanging: { left: 540, hang: i === 0 ? 540 : 0 }, keepNext: i < lines.length - 1 });
      }).join('');
    }).join('')
    + wNumPara(r.paras.length + 1, r.closingPara, { spacingAfter: 160, keepNext: true })
    + wSignatureBlock(cfg, { showCity: false })
    + wTight(r.copyTaxpayer, 160)
    + (d.copyTo.length ? wTight(['Copy submitted to:'].concat(d.copyTo)) : '');
  return buildDocxBlob(body, { noHeader: true });
}

/* ===== House style for the bank / third-party / property documents =====
   Times New Roman 14pt, 1.5 line spacing, justified body, centred officer block,
   GSTIN/FY + dated reference line, no running header — same look as the notice. */
function buildBankReleaseDocx(a, cfg) { return wStyled(function () { return buildBankReleaseDocxInner(a, cfg); }); }
function buildBankLetterDocx(a, cfg) { return wStyled(function () { return buildBankLetterDocxInner(a, cfg); }); }
function buildBankDrc13Docx(a, cfg) { return wStyled(function () { return buildBankDrc13DocxInner(a, cfg); }); }
function buildThirdPartyDocx(a, cfg) { return wStyled(function () { return buildThirdPartyDocxInner(a, cfg); }); }
function buildThirdPartyReleaseDocx(a, cfg) { return wStyled(function () { return buildThirdPartyReleaseDocxInner(a, cfg); }); }
function buildPropertyLetterDocx(a, cfg) { return wStyled(function () { return buildPropertyLetterDocxInner(a, cfg); }); }
function buildPropertyDrc16Docx(a, cfg) { return wStyled(function () { return buildPropertyDrc16DocxInner(a, cfg); }); }
function buildPropertyReleaseDocx(a, cfg) { return wStyled(function () { return buildPropertyReleaseDocxInner(a, cfg); }); }
