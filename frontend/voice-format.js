// Text normalization shared by Kroko assembly and the voice-command editor.
// Raw recognizer segments keep their token spacing until assembly is complete.

// Encode control characters and literal backslashes for one-line editing.
// displayReplacement and parseReplacement are inverse operations.
export function displayReplacement(value) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r").replace(/\t/g, "\\t");
}

// Decode editor escape sequences left to right. A doubled slash is literal,
// so a literal double slash followed by n stays backslash and the letter n.
export function parseReplacement(value) {
  return String(value ?? "").replace(/\\([\\nrt])/g, (_, symbol) => {
    if (symbol === "\\") return "\\";
    if (symbol === "n") return "\n";
    if (symbol === "r") return "\r";
    return "\t";
  });
}

// Collapse literal runs of periods before applying spoken punctuation commands.
export function normalizeKrokoEllipsis(text) {
  return String(text ?? "").replace(/\.{3,}/gu, "…");
}

// Read the portable dictionary without trimming significant replacement spacing.
export function normalizeVoiceCommands(input) {
  if (!Array.isArray(input)) throw new TypeError("Comandi vocali non validi");
  return input.map(item => ({t: String(item.t ?? ""), r: String(item.r ?? "")}));
}

// Normalize spacing and sentence case after explicit command substitution.
export function reviewPunctuation(value) {
  let text = String(value ?? "").replace(/\r\n?/g, "\n");
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n");
  text = text.replace(/[ \t]+([.,;:!?])/g, "$1");
  text = text.replace(/([.,;:!?])[ \t]*(?=[^\s.,;:!?])/g, "$1 ");
  // Opening and closing delimiters should hug their enclosed text, even
  // when the ASR provides an extra whitespace token.
  text = text.replace(/([\(“])[ \t]+/gu, "$1");
  text = text.replace(/[ \t]+([\)”])/gu, "$1");
  text = text.replace(/[ \t]{2,}/g, " ");
  text = text.replace(/([.!?][ \t]+)([a-zà-ÿ])/giu,
    (_, punctuation, letter) => punctuation + letter.toLocaleUpperCase("it-IT"));
  return text;
}
