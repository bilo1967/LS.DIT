// Assembles native Kroko final segments using the original token whitespace.
// Publish each segment immediately; later segments may revise its ending.
import { normalizeVoiceCommands, normalizeKrokoEllipsis, reviewPunctuation } from "./voice-format.js";

// Quote user-defined spoken phrases before building the keyword matcher.
function escapeRegExp(text) {
  return text.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&");
}

// Longest phrases win when one command is the prefix of another.
function keywordPattern(commands) {
  const phrases=commands.map(({t})=>t.trim())
    .filter(Boolean).sort((a,b)=>b.length-a.length).map(escapeRegExp);
  return phrases.length
    ? new RegExp("(?<![\\p{L}\\p{N}])(?:" + phrases.join("|") +
        ")(?![\\p{L}\\p{N}])","giu")
    : null;
}

// An explicit command outranks one adjacent native punctuation character,
// either before or after it. Keep the complete command until this is decidable.
export function krokoReplaceCommands(raw, commands) {
  const rules=normalizeVoiceCommands(commands).filter(({t,r})=>t.trim() && !isOperationalCommand(r));
  const regex=keywordPattern(rules);
  const source=normalizeKrokoEllipsis(raw);
  if(!regex) return source;
  const markers=[];
  let text=source.replace(regex,matched=>{
    const marker="\uE010"+markers.length+"\uE011";
    const rule=rules.find(({t})=>t.toLocaleLowerCase("it-IT")===matched.toLocaleLowerCase("it-IT"));
    markers.push({marker,replacement:rule.r});
    return marker;
  });
  for(const {marker} of markers) {
    const literal=escapeRegExp(marker);
    text=text.replace(new RegExp("\\p{P}[ \\t]*"+literal,"gu"),marker)
      .replace(new RegExp(literal+"[ \\t]*\\p{P}","gu"),marker);
  }
  // Replace protected markers directly: re-matching spoken keywords would fail
  // when removal of the preceding comma also removes the word separator.
  for(const {marker,replacement} of markers) text=text.replaceAll(marker,replacement);
  return text.replace(/#M[ \t]*([a-zà-ÿ])/giu,
    (_,letter)=>letter.toLocaleUpperCase("it-IT"));
}

// Apply shared punctuation rules and capitalize the first subtitle character.
function reviewKrokoText(text) {
  // An explicit newline is not necessarily a sentence boundary.
  let value=reviewPunctuation(text).replace(/^[ \t]+/u,"");
  return value.replace(/^([ \t]*)([a-zà-ÿ])/iu,
    (_,spaces,letter)=>spaces+letter.toLocaleUpperCase("it-IT"));
}

// Send every complete recognition result immediately. Reprocess the cumulative
// native text when later segments supply punctuation or finish a voice command:
// the Room already replaces the previous subtitle snapshot by revision number.
export function createKrokoAssembler(getCommands=()=>[]) {
  let rawText="", sealed="";
  let rendered="";
  return {
    push(raw) {
      // Token spacing is significant: never trim or insert separators here.
      rawText+=String(raw??"");
      rendered=reviewKrokoText(sealed+krokoReplaceCommands(rawText,getCommands()));
      return rendered;
    },
    seal(){sealed=rendered;rawText="";},
    reset(){rawText="";sealed="";rendered="";},
    get text(){return rendered;}
  };
}


// Operational actions are consumed once, separately from cumulative formatting.
export function isOperationalCommand(value) {
  return ["%CLS%", "%PAUSE%", "%RESUME%"].includes(value);
}

// Keep only the uncommitted suffix that could complete an operational command.
// This parser runs even while publication is suspended.
export function createOperationalParser(getCommands, onText, onAction) {
  let pending = "", suppressPunctuation = false;
  function feed(raw) {
    pending += String(raw ?? "");
    const rules = normalizeVoiceCommands(getCommands())
      .filter(({t,r})=>t.trim() && isOperationalCommand(r))
      .map(({t,r})=>({t:t.trim(),r}));
    const regex = keywordPattern(rules);
    while (pending) {
      if (suppressPunctuation) {
        if (!pending.trim()) return;
        pending = pending.replace(/^[ \t]*[.,;:!?…]/u, "");
        suppressPunctuation = false;
      }
      const match = regex?.exec(pending);
      if (regex) regex.lastIndex = 0;
      if (match) {
        const rule = rules.find(({t})=>t.toLocaleLowerCase("it-IT") === match[0].toLocaleLowerCase("it-IT"));
        const before = pending.slice(0, match.index);
        pending = pending.slice(match.index + match[0].length);
        if (rule.r !== "%CLS%") onText(before);
        onAction(rule.r);
        suppressPunctuation = true;
        continue;
      }
      const lower = pending.toLocaleLowerCase("it-IT");
      let hold = pending.length;
      for (let i=0; i<pending.length; i++) {
        if (i && /[\p{L}\p{N}]/u.test(pending[i-1])) continue;
        const suffix = lower.slice(i).trimEnd();
        if (suffix && rules.some(({t})=>t.toLocaleLowerCase("it-IT").startsWith(suffix))) {
          hold = i;
          break;
        }
      }
      const text = pending.slice(0, hold);
      pending = pending.slice(hold);
      if (text) onText(text);
      break;
    }
  }
  return {push:feed, reset(){pending="";suppressPunctuation=false;}};
}
