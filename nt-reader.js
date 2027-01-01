/**
 * nt-reader.js — fetches and parses NT-Material XHTML files for passage display.
 *
 * Maps NT book keys + chapter numbers to the numbered XHTML files in NT-Material/,
 * extracts verse ranges with footnote buttons, and parses note content from the
 * corresponding _notes.xhtml files.
 *
 * Exposes window.NTReader = { getRangeContent, getFileNum, BOOK_DISPLAY }
 */
(function () {
  'use strict';

  // Book key (as used in data.js parallel_refs) → file number for chapter 1.
  // File number for chapter N = offset + N - 1.
  const OFFSETS = {
    matt: 970, matthew: 970,
    mark: 999,
    luke: 1016,
    john: 1041,
    acts: 1063,
    rom: 1092, romans: 1092,
    '1cor': 1109, '1corinthians': 1109,
    '2cor': 1126, '2corinthians': 1126,
    gal: 1140, galatians: 1140,
    eph: 1147, ephesians: 1147,
    phil: 1154, philippians: 1154,
    col: 1159, colossians: 1159,
    '1thess': 1164, '1thessalonians': 1164,
    '2thess': 1170, '2thessalonians': 1170,
    '1tim': 1174, '1timothy': 1174,
    '2tim': 1181, '2timothy': 1181,
    titus: 1186,
    phlm: 1190, philemon: 1190,
    heb: 1192, hebrews: 1192,
    jas: 1206, james: 1206,
    '1pet': 1212, '1peter': 1212,
    '2pet': 1218, '2peter': 1218,
    '1john': 1222, '1jn': 1222,
    '2john': 1228, '2jn': 1228,
    '3john': 1230, '3jn': 1230,
    jude: 1232,
    rev: 1234, revelation: 1234,
  };

  // Human-readable display names for source labels.
  const BOOK_DISPLAY = {
    mark: 'Mark', matt: 'Matthew', matthew: 'Matthew', luke: 'Luke', john: 'John',
    acts: 'Acts', rom: 'Romans', '1cor': '1 Corinthians', '2cor': '2 Corinthians',
    gal: 'Galatians', eph: 'Ephesians', phil: 'Philippians', col: 'Colossians',
    '1thess': '1 Thessalonians', '2thess': '2 Thessalonians', '1tim': '1 Timothy',
    '2tim': '2 Timothy', titus: 'Titus', phlm: 'Philemon', heb: 'Hebrews',
    jas: 'James', '1pet': '1 Peter', '2pet': '2 Peter',
    '1john': '1 John', '2john': '2 John', '3john': '3 John', jude: 'Jude',
    rev: 'Revelation',
  };

  // Document cache: url → Promise<Document>
  const _cache = Object.create(null);

  function getFileNum(bookKey, chapter) {
    const offset = OFFSETS[String(bookKey).toLowerCase()];
    return offset != null ? offset + parseInt(chapter, 10) - 1 : null;
  }

  function fetchAndParse(url) {
    if (!_cache[url]) {
      _cache[url] = fetch(url)
        .then(r => {
          if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + url);
          return r.text();
        })
        .then(text => new DOMParser().parseFromString(text, 'text/html'));
    }
    return _cache[url];
  }

  // Parse a verse span's text content like "2:1" or "1" into {ch, v}.
  function parseRef(text, defaultCh) {
    const t = String(text).trim();
    if (t.includes(':')) {
      const parts = t.split(':');
      return { ch: parseInt(parts[0], 10), v: parseInt(parts[1], 10) };
    }
    return { ch: defaultCh, v: parseInt(t, 10) };
  }

  // Split a paragraph's innerHTML at its verse numbers. Each piece carries the
  // verse it belongs to; text before the first number continues `current`, the
  // verse the previous paragraph ended in.
  function splitByVerse(innerHTML, chapter, current) {
    const segs = [];
    const re = /<span\s+class="verse">([^<]+)<\/span>/g;
    let verse = current;
    let start = 0;
    let m;
    while ((m = re.exec(innerHTML)) !== null) {
      if (m.index > start) segs.push({ verse: verse, html: innerHTML.slice(start, m.index) });
      verse = parseRef(m[1], chapter);
      start = m.index;
    }
    if (start < innerHTML.length) segs.push({ verse: verse, html: innerHTML.slice(start) });
    return { segs: segs, last: verse };
  }

  function hasText(html) {
    return html.replace(/<[^>]*>/g, '').trim() !== '';
  }

  // Build the passage HTML for a verse range. `pages` is a list of
  // {doc, chapter}: normally just the chapter's own file, plus the next one
  // when the chapter's last verses are stored there (see getRangeContent).
  // Returns an HTML string (may be empty if no matching verses found).
  function extractVerseRange(pages, chapter, fromV, toV) {
    const inRange = ref => !!ref && ref.ch === chapter && ref.v >= fromV && ref.v <= toV;
    const parts = [];

    for (const page of pages) {
      const body = page.doc.querySelector('body');
      if (!body) continue;
      let current = null; // verse the text so far ended in
      let titles = [];    // headings waiting for the passage's first paragraph

      for (const child of body.children) {
        if (child.tagName.toLowerCase() === 'h1') continue;
        if (child.classList.contains('paragraphtitle')) {
          titles.push(child.outerHTML);
          continue;
        }

        const split = splitByVerse(child.innerHTML, page.chapter, current);
        current = split.last;
        const kept = split.segs.filter(seg => inRange(seg.verse)).map(seg => seg.html).join('');
        if (hasText(kept)) {
          const classAttr = child.getAttribute('class') || '';
          if (!parts.length) parts.push(...titles);
          parts.push('<p class="' + classAttr + '">' + kept + '</p>');
        }
        titles = [];
      }
    }

    if (!parts.length) return '';

    // Rewrite footnote anchors → interactive buttons for in-app note display.
    let html = parts.join('');
    html = html.replace(
      /<sup><a(?:[^>]*)href="[^"]*_notes\.xhtml#([^"]+)"[^>]*>(\d+(?:[a-z])?)<\/a><\/sup>/g,
      function (_, noteId, num) {
        return '<sup><button class="nt-note-btn" data-note-id="' + noteId +
               '" aria-label="Note ' + num + '">' + num + '</button></sup>';
      }
    );

    return html;
  }

  // Parse all notes from a _notes.xhtml document.
  // Returns a plain object: { [noteId]: innerHtmlContent }
  function extractNotes(doc) {
    const result = Object.create(null);
    doc.querySelectorAll('p[id]').forEach(function (p) {
      const clone = p.cloneNode(true);
      // Remove the back-link anchor (first <a> element in each note paragraph).
      const anchor = clone.querySelector('a');
      if (anchor) anchor.remove();
      let content = clone.innerHTML.trim();
      // The notes files use nested <p> elements, which the HTML parser splits into
      // siblings: the id'd <p> gets only the anchor, and the body lands in the next <p>.
      if (!content) {
        const next = p.nextElementSibling;
        if (next && next.tagName === 'P' && !next.id) {
          content = next.innerHTML.trim();
        }
      }
      result[p.id] = content;
    });
    return result;
  }

  function fileUrl(n, suffix) {
    return 'NT-Material/file' + n + (suffix || '') + '.xhtml';
  }

  // "NET Bible 2.1 Mark 9" → "NET Bible 2.1 Mark"
  function bookTitle(doc) {
    return doc.title.trim().replace(/\s+\d+$/, '');
  }

  function hasVerse(doc, chapter, verse) {
    return [...doc.querySelectorAll('span.verse')].some(function (span) {
      const ref = parseRef(span.textContent, chapter);
      return ref.ch === chapter && ref.v === verse;
    });
  }

  /**
   * Fetch verse-range HTML and notes for one parallel ref entry.
   *
   * @param {string} bookKey  - e.g. "mark", "matt", "1cor"
   * @param {number} chapter  - chapter number
   * @param {number} fromV    - first verse (inclusive)
   * @param {number} toV      - last verse (inclusive)
   * @returns {Promise<{html: string, notes: object}|null>}
   */
  async function getRangeContent(bookKey, chapter, fromV, toV) {
    const n = getFileNum(bookKey, chapter);
    if (n == null) return null;

    const pages = [{ doc: await fetchAndParse(fileUrl(n)), chapter: chapter }];
    const noteFiles = [n];

    // NET paragraphs that run over a chapter break are stored whole in the next
    // chapter's file: Mark 8:34–38 sits with 9:1. Look there when the range
    // isn't complete.
    if (!hasVerse(pages[0].doc, chapter, toV)) {
      const nextDoc = await fetchAndParse(fileUrl(n + 1)).catch(function () { return null; });
      if (nextDoc && bookTitle(nextDoc) === bookTitle(pages[0].doc)) {
        pages.push({ doc: nextDoc, chapter: chapter + 1 });
        noteFiles.push(n + 1);
      }
    }

    const notesDocs = await Promise.all(noteFiles.map(function (num) {
      return fetchAndParse(fileUrl(num, '_notes')).catch(function () { return null; });
    }));

    const html = extractVerseRange(pages, chapter, fromV, toV);
    const notes = Object.assign({}, ...notesDocs.filter(Boolean).map(extractNotes));

    return { html: html, notes: notes };
  }

  window.NTReader = {
    getRangeContent: getRangeContent,
    getFileNum: getFileNum,
    BOOK_DISPLAY: BOOK_DISPLAY,
  };
})();
