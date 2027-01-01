// Every New Testament passage in the canon shows the whole text of exactly the
// verses it cites. Compared verse by verse with net.json, this catches text
// lost where a verse runs over a paragraph or chapter break (Luke 8:42, Mark
// 8:34–38) and text that leaks in from the verse before.
"use strict";

module.exports = {
  name: "Passage text",
  async run(t) {
    const p = await t.desktop();
    await t.open(p);

    const r = await p.evaluate(async () => {
      const KEYS = { matt: "matthew", "1cor": "1corinthians", "1thess": "1thessalonians" };
      const net = await (await fetch("net.json")).json();
      const letters = s => s.replace(/⟦[^⟧]*⟧/g, "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
      const problems = [];
      let verses = 0;
      let passages = 0;

      for (const section of window.BASILEIAN_DATA.sections) {
        for (const [book, ranges] of Object.entries(section.parallel_refs || {})) {
          for (const range of ranges) {
            passages++;
            const where = `${section.id} ${book} ${range.ch}:${range.from}-${range.to}`;
            const res = await window.NTReader.getRangeContent(book, range.ch, range.from, range.to);
            const box = document.createElement("div");
            box.innerHTML = res ? res.html : "";
            box.querySelectorAll(".paragraphtitle, sup").forEach(el => el.remove());

            const shown = new Map();
            let verse = "before the first verse";
            const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
              if (node.parentElement.closest(".verse")) {
                const num = node.nodeValue.trim();
                verse = `${KEYS[book] || book}.${(num.includes(":") ? num : `${range.ch}:${num}`).replace(":", ".")}`;
                if (shown.has(verse)) problems.push(`${where}: ${verse} appears twice`);
                shown.set(verse, "");
              } else {
                shown.set(verse, (shown.get(verse) || "") + node.nodeValue);
              }
            }
            for (let v = range.from; v <= range.to; v++) {
              const id = `${KEYS[book] || book}.${range.ch}.${v}`;
              if (!net[id]) continue; // verses the NET itself omits, e.g. Mark 15:28
              verses++;
              if (letters(shown.get(id) || "") !== letters(net[id])) problems.push(`${where}: ${id} is incomplete or wrong`);
              shown.delete(id);
            }
            for (const [id, text] of shown) {
              if (letters(text)) problems.push(`${where}: stray text (${id})`);
            }
          }
        }
      }
      return { problems, verses, passages };
    });
    t.check(r.verses > 3600 && !r.problems.length,
      `${r.verses} verses in ${r.passages} passages match the NET text${r.problems.length ? `: ${r.problems.slice(0, 12).join("; ")}` : ""}`);

    // Mark 8:34–38 is stored with chapter 9: its text, its footnotes and search.
    await t.open(p, "viii_2_passion_1");
    const mark = await p.evaluate(() => {
      const block = document.querySelector('.nt-source-block[data-book="mark"][data-chapter="8"]');
      return {
        text: block.textContent.includes("take up his cross"),
        verses: [...block.querySelectorAll(".verse-number")].map(el => el.dataset.verse).join(","),
      };
    });
    t.check(mark.text && mark.verses === "31,32,33,34,35,36,37,38", `VIII.2 shows Mark 8:31–38 (verses ${mark.verses})`);
    const note = await p.evaluate(async () =>
      (await window.NTReader.getRangeContent("mark", 8, 31, 38)).notes["n4100855"] || "");
    t.check(note.includes("cross"), "the footnotes of Mark 8:34–38 load");
    const searchable = await p.evaluate(() =>
      window.BASILEIAN_DATA.sections.find(s => s.id === "viii_2_passion_1").paragraphs
        .some(x => x.startsWith("[[SOURCE:Mark") && x.includes("take up his cross")));
    t.check(searchable, "Mark 8:34 is in the searchable text");
  },
};
