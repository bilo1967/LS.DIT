import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const moduleURL=source=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
const formatter=moduleURL(readFileSync(new URL("../frontend/voice-format.js",import.meta.url),"utf8"));
const code=readFileSync(new URL("../frontend/kroko-assembler.js",import.meta.url),"utf8")
 .replace('"./voice-format.js"',JSON.stringify(formatter));
const {createKrokoAssembler,krokoSafeCut,krokoReplaceCommands}=await import(moduleURL(code));

const commands=[
 {t:"a capo",r:"\n"},{t:"due punti",r:": "},
 {t:"punto fermo",r:". "},{t:"punto interrogativo",r:"? "},
 {t:"virgola",r:", "},{t:"puntini di sospensione",r:"…"}
];
const newAssembler=()=>createKrokoAssembler(()=>commands);

test("native first-token whitespace joins separate or broken words",()=>{
 const a=newAssembler();
 a.push(" In mezzo a una immensa");
 a.push(" distesa di sterpaglie");
 assert.match(a.flush(),/immensa distesa di sterpaglie/u);
 const b=newAssembler();
 b.push(" i fiori ornavano i via");
 b.push("li d'ingresso");
 assert.match(b.flush(),/viali d'ingresso/u);
 const c=newAssembler();
 c.push(" per volte, centosettanto");
 c.push("tto a capo, e per le");
 assert.match(c.flush(),/centosettantotto\n/u);
});

test("punctuation on either side of explicit command loses precedence",()=>{
 const a=newAssembler();
 a.push(" Ci soffermammo su alcuni, due punti a capo");
 a.push(". Roberto De Pasquale");
 assert.match(a.flush(),/alcuni:\nRoberto/u);
 const b=newAssembler();
 b.push(" Vernacolone finì dimenticato. Punto fermo, a capo");
 b.push(". Nico Chiambrone");
 assert.match(b.flush(),/dimenticato\.\nNico/u);
 assert.doesNotMatch(b.text,/\. \./u);
});

test("split commands cannot be sent as ordinary words",()=>{
 const a=newAssembler();
 a.push(" Una storia. Punto");
 assert.doesNotMatch(a.text,/Punto/u);
 a.push(" fermo, a");
 a.push(" capo. Ora ricomincia");
 const out=a.flush();
 assert.match(out,/storia\.\nOra/u);
 assert.doesNotMatch(out,/punto fermo|a capo/iu);
});

test("isolated punctuation and ellipsis stay attached to previous words",()=>{
 const a=newAssembler();
 a.push(" Mi fermo");
 a.push("... ma proseguo");
 assert.match(a.flush(),/fermo… ma proseguo/u);
 const b=newAssembler();
 b.push(" concludo");
 b.push(". Ricomincio");
 assert.match(b.flush(),/Concludo\. Ricomincio/u);
});

test("raw buffering never changes whitespace before rendering",()=>{
 const a=newAssembler();
 a.push("di");
 assert.equal(a.pending,"di");
 a.push("se");
 assert.equal(a.flush(),"Dise");
 const b=newAssembler();
 b.push(" di");
 b.push(" se");
 assert.equal(b.flush(),"Di se");
});

test("safe cutoff holds a possible partial command",()=>{
 assert.equal(krokoSafeCut("Un esempio, a",commands),"Un esempio".length);
 assert.equal(krokoSafeCut("Un esempio. Punto",commands),"Un esempio".length);
 assert.equal(krokoReplaceCommands("saluti, a capo, ora",commands),"saluti\n ora");
 assert.equal(krokoReplaceCommands("saluti… a capo… ora",commands),"saluti\n ora");
});
