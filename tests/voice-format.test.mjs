import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const source = readFileSync(new URL("../frontend/voice-format.js", import.meta.url), "utf8");
const {reviewPunctuation, normalizeKrokoEllipsis, normalizeVoiceCommands, displayReplacement, parseReplacement} =
  await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

test("normalize spacing, newlines and sentence capitals", () => {
  assert.equal(reviewPunctuation("ciao,mondo;oggi:sera!bene?domani."), "ciao, mondo; oggi: sera! Bene? Domani.");
  assert.equal(reviewPunctuation("ciao,\n mondo"), "ciao,\nmondo");
  assert.equal(reviewPunctuation("una riga \r\n altra riga"), "una riga\naltra riga");
});

test("Kroko ellipsis preserves raw spacing and single periods", () => {
  assert.equal(normalizeKrokoEllipsis("  una... pausa  "), "  una… pausa  ");
  assert.equal(normalizeKrokoEllipsis("... niente"), "… niente");
  assert.equal(normalizeKrokoEllipsis("uno. due.. tre..."), "uno. due.. tre…");
});

test("opening and closing delimiters do not retain adjacent ASR spaces", () => {
  assert.equal(reviewPunctuation('Test (  prova ) e “  parole  ”'), 'Test (prova) e “parole”');
});

test("dictionary normalization preserves significant replacement whitespace", () => {
  assert.deepEqual(normalizeVoiceCommands([{t:"a capo", r:"\n"}, {t:"prova", r:" x "}]),
    [{t:"a capo", r:"\n"}, {t:"prova", r:" x "}]);
  assert.throws(() => normalizeVoiceCommands(null), /Comandi vocali/);
});

test("voice-command editor round-trips escaped controls and literal backslashes", () => {
  const cases = [
    ["\\n", "\n"],
    ["\\n\\n", "\n\n"],
    ["\\\\", "\\"],
    ["\\\\n", "\\n"],
    ["\\t", "\t"],
    ["\\r", "\r"],
  ];
  for (const [editor, actual] of cases) {
    assert.equal(parseReplacement(editor), actual);
    assert.equal(displayReplacement(actual), editor);
    assert.equal(parseReplacement(displayReplacement(actual)), actual);
    assert.equal(JSON.parse(JSON.stringify({r:actual})).r, actual);
  }
  assert.equal(parseReplacement("C:\\documenti"), "C:\\documenti");
  assert.equal(displayReplacement("C:\\documenti"), "C:\\\\documenti");
  assert.equal(parseReplacement(displayReplacement("C:\\documenti")), "C:\\documenti");
});
