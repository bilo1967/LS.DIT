// Assembles native Kroko final segments using the original token whitespace.
// Hold the last word and incomplete spoken commands for the next segment.
import { normalizeVoiceCommands, normalizeKrokoEllipsis, reviewPunctuation } from "./voice-format.js";

const WORD = /[\p{L}\p{N}]+/gu;
const LEFT_PUNCTUATION = /[.,;:!?][ \t]*$/u;
const ADJACENT_COMMANDS = /^[.,;:!? \t]*$/u;

function escapeRegExp(text) {
  return text.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&");
}

function keywordPattern(commands) {
  const phrases=normalizeVoiceCommands(commands).map(({t})=>t.trim())
    .filter(Boolean).sort((a,b)=>b.length-a.length).map(escapeRegExp);
  return phrases.length
    ? new RegExp("(?<![\\p{L}\\p{N}])(?:" + phrases.join("|") +
        ")(?![\\p{L}\\p{N}])","giu")
    : null;
}

// Split before the last word, but retain an incomplete command suffix and any
// preceding chain of adjacent commands. Keep the punctuation immediately
// before the pending part, so a spoken command can override it.
export function krokoSafeCut(raw, commands) {
  const words=Array.from(String(raw).matchAll(WORD));
  if (!words.length) return 0;
  let cut=words.at(-1).index;
  const entries=normalizeVoiceCommands(commands).filter(item=>item.t.trim());
  const folded=raw.toLocaleLowerCase("it-IT");

  for(const {t} of entries) {
    const parts=t.trim().toLocaleLowerCase("it-IT").split(/\s+/u);
    for(let n=1;n<=parts.length;n++) {
      const prefix=parts.slice(0,n).map(escapeRegExp).join("[ \\t]+");
      const suffix=new RegExp("(?<![\\p{L}\\p{N}])" + prefix + "[ \\t]*$","u");
      const match=suffix.exec(folded);
      if(match) cut=Math.min(cut,match.index);
    }
  }

  const keyword=keywordPattern(entries);
  if(keyword) {
    const found=Array.from(raw.matchAll(keyword));
    while(true) {
      const adjacent=found.filter(match=>match.index<cut &&
        (match.index+match[0].length>=cut ||
          ADJACENT_COMMANDS.test(raw.slice(match.index+match[0].length,cut))));
      if(!adjacent.length) break;
      const start=Math.min(...adjacent.map(match=>match.index));
      if(start===cut) break;
      cut=start;
    }
  }
  const punctuation=LEFT_PUNCTUATION.exec(raw.slice(0,cut));
  if(punctuation) cut-=punctuation[0].length;
  return cut;
}

// An explicit command outranks one adjacent native punctuation character,
// either before or after it. Keep the complete command until this is decidable.
export function krokoReplaceCommands(raw, commands) {
  const rules=normalizeVoiceCommands(commands).filter(({t})=>t.trim());
  const regex=keywordPattern(rules);
  const source=normalizeKrokoEllipsis(raw);
  if(!regex) return source;
  const markers=[];
  let text=source.replace(regex,matched=>{
    const marker="\uE010"+markers.length+"\uE011";
    const rule=rules.find(({t})=>t.toLocaleLowerCase("it-IT")===matched.toLocaleLowerCase("it-IT"));
    markers.push({marker,spoken:matched,replacement:rule.r});
    return marker;
  });
  for(const {marker} of markers) {
    const literal=escapeRegExp(marker);
    text=text.replace(new RegExp("[.,;:!?][ \\t]*"+literal,"gu"),marker)
      .replace(new RegExp(literal+"[ \\t]*[.,;:!?]","gu"),marker);
  }
  // Replace protected markers directly: re-matching spoken keywords would fail
  // when removal of the preceding comma also removes the word separator.
  for(const {marker,replacement} of markers) text=text.replaceAll(marker,replacement);
  return text.replace(/#M[ \t]*([a-zà-ÿ])/giu,
    (_,letter)=>letter.toLocaleUpperCase("it-IT"));
}

function reviewKrokoText(text) {
  let value=reviewPunctuation(text).replace(/^[ \t]+/u,"");
  value=value.replace(/(^|\n)([ \t]*)([a-zà-ÿ])/giu,
    (_,prefix,spaces,letter)=>prefix+spaces+letter.toLocaleUpperCase("it-IT"));
  return value;
}

export function createKrokoAssembler(getCommands=()=>[]) {
  let pending="";
  let committed="";
  return {
    push(raw) {
      pending+=String(raw??"");
      const commands=getCommands();
      const cut=krokoSafeCut(pending,commands);
      if(cut>0) {
        committed+=krokoReplaceCommands(pending.slice(0,cut),commands);
        pending=pending.slice(cut);
      }
      return reviewKrokoText(committed);
    },
    flush() {
      if(pending) {
        committed+=krokoReplaceCommands(pending,getCommands());
        pending="";
      }
      return reviewKrokoText(committed);
    },
    discardPending(){pending="";},
    reset(){pending="";committed="";},
    get pending(){return pending;},
    get text(){return reviewKrokoText(committed);}
  };
}
