// Test Kroko subtitle state without microphone hardware or native DLLs.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const formatter = asModule(readFileSync(new URL("../frontend/voice-format.js",import.meta.url),"utf8"));
const assembler = asModule(readFileSync(new URL("../frontend/kroko-assembler.js",import.meta.url),"utf8")
 .replace('"./voice-format.js"',JSON.stringify(formatter)));
const mockWails = asModule('export function Stream(){return globalThis.__mockKrokoStream()}');
const source = readFileSync(new URL("../frontend/kroko-speech.js",import.meta.url),"utf8")
  .replace('"/wails/runtime.js"',JSON.stringify(mockWails))
  .replace('"./voice-format.js"',JSON.stringify(formatter))
  .replace('"./kroko-assembler.js"',JSON.stringify(assembler));
const {initKrokoSpeech} = await import(asModule(source));

function makeRecognizer(commands=[],onListeningChange=()=>{}) {
 const messages=[], previews=[], publishing=[], clears=[];
 const lines=[];
 const streams=[];
 globalThis.__mockKrokoStream = ()=>{
  const stream={close(){},onmessage:null};
  streams.push(stream);
  return stream;
 };
 const ui={button:{textContent:"",onclick:null},status:{textContent:""},interim:{textContent:""}};
 const speech=initKrokoSpeech({
  ...ui, getCommands:()=>commands, onListeningChange, log: (...args)=>lines.push(args),
  onTranscript: packet=>messages.push(packet), onPreview: packet=>previews.push(packet),
  onPublishingChange: value=>publishing.push(value), onClear: revision=>clears.push(revision)
 });
 const receive=(type,text,extra={})=>streams.at(-1).onmessage({
  data:new TextEncoder().encode(JSON.stringify({type,text,...extra}))
 });
 return {speech,receive,messages,lines,ui,streams,previews,publishing,clears};
}

test("Kroko keeps recognition alive while subtitle transmission is suspended", async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.receive("final","primo segmento");
 assert.equal(r.messages.at(-1).final,"Primo segmento");
 const count=r.messages.length;
 r.speech.setPublishing(false);
 r.receive("final","testo riservato");
 assert.equal(r.messages.length,count);
 assert.equal(r.speech.active,true);
 r.speech.setPublishing(true);
 r.receive("final"," secondo segmento");
 assert.equal(r.messages.at(-1).final,"Primo segmento secondo segmento");
 assert(!r.messages.at(-1).final.includes("riservato"));
 r.speech.stop();
});

test("Kroko subtitle clearing keeps monotonically increasing revision",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.receive("final","ciao mondo");
 const old=r.speech.snapshot().revision;
 r.speech.clear();
 assert(r.speech.snapshot().revision>old);
 assert.equal(r.speech.snapshot().final,"");
 r.receive("final","nuovo testo");
 assert.equal(r.speech.snapshot().final,"Nuovo testo");
 assert(r.speech.snapshot().revision>old);
 r.speech.stop();
});

test("Kroko startup stays busy until the native ready message",async()=>{
 const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 Object.defineProperty(globalThis,"navigator",{
  configurable:true,
  value:{mediaDevices:{getUserMedia:()=>new Promise(()=>{})}}
 });
 try {
 const r=makeRecognizer();
 assert.equal(r.ui.button.textContent,"Avvia riconoscimento");
 await r.speech.start();
 assert.equal(r.ui.button.disabled,true);
 assert.equal(r.ui.button.textContent,"Caricamento Kroko...");
 r.receive("ready","");
 assert.equal(r.ui.button.disabled,false);
 assert.equal(r.ui.button.textContent,"Interrompi riconoscimento");
 r.speech.stop();
 assert.equal(r.ui.button.disabled,false);
 assert.equal(r.ui.button.textContent,"Avvia riconoscimento");
 } finally {
  if(navigatorDescriptor) Object.defineProperty(globalThis,"navigator",navigatorDescriptor);
  else delete globalThis.navigator;
 }
});

test("Kroko error during model loading restores the button",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.receive("error","model unavailable");
 assert.equal(r.ui.button.disabled,false);
 assert.equal(r.ui.button.textContent,"Avvia riconoscimento");
 assert.equal(r.speech.active,false);
});

test("Kroko normalizes literal dot-dot-dot before transcript formatting",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.receive("final","pensavo... ma no");
 assert.equal(r.speech.snapshot().final,"Pensavo… ma no");
 r.speech.stop();
});

test("split command revises previously transmitted subtitle snapshot",async()=>{
 const r=makeRecognizer([{t:"a capo",r:"\n"}]);
 await r.speech.start();
 r.receive("final","Riga da mandare a");
 const previous=r.messages.at(-1);
 assert.equal(previous.final,"Riga da mandare a");
 r.receive("final"," capo. Dopo");
 const next=r.messages.at(-1);
 assert.equal(next.final,"Riga da mandare\nDopo");
 assert(next.revision>previous.revision);
 r.speech.stop();
});

test("Kroko download and ready packets report the selected model",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.receive("download","",{phase:"start",model:"Community 128-L",bytes:0});
 assert(r.lines.some(row=>row[0]==="Scaricamento modello Kroko Community 128-L ..."));
 r.receive("download","",{phase:"progress",model:"Community 128-L",bytes:10485760});
 assert.match(r.ui.status.textContent,/10 MB/u);
 r.receive("download","",{phase:"complete",model:"Community 128-L",bytes:160000000});
 assert(r.lines.some(row=>row[0]==="Modello Kroko Community 128-L scaricato"));
 r.receive("ready","",{model:"Community 128-L",loadMs:123});
 assert(r.lines.some(row=>row[0]==="Kroko pronto (modello Community 128-L caricato)"));
 r.speech.stop();
});

// Recognition changes are logged only for actual transitions, not repeated cleanup.
test("Kroko logs clear recognition transitions",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.speech.stop();
 r.speech.stop();
 assert.deepEqual(r.lines.filter(([message,,level])=>level==="recognition-stopped"),[["Riconoscimento interrotto","","recognition-stopped"]]);
});

test("listening state reports actual microphone activation and interruption",async()=>{
 const events=[];
 const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 const oldAudioContext=globalThis.AudioContext;
 const oldAudioWorkletNode=globalThis.AudioWorkletNode;
 const node=()=>({connect(){return this},disconnect(){}});
 globalThis.AudioContext=class {
  audioWorklet={addModule:async()=>{}};
  destination=node();
  createGain(){return {...node(),gain:{value:1}}}
  createMediaStreamSource(){return node()}
  async resume(){}
  async close(){}
 };
 globalThis.AudioWorkletNode=class {
  port={onmessage:null};
  connect(){return this}
  disconnect(){}
 };
 Object.defineProperty(globalThis,"navigator",{
  configurable:true,
  value:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}}
 });
 try {
  const r=makeRecognizer([],value=>events.push(value));
  await r.speech.start();
  assert.deepEqual(events,[]);
  await r.receive("ready","");
  assert.deepEqual(events,[true]);
  r.speech.stop();
  r.speech.stop();
  assert.deepEqual(events,[true,false]);
 } finally {
  if(navigatorDescriptor) Object.defineProperty(globalThis,"navigator",navigatorDescriptor);
  else delete globalThis.navigator;
  if(oldAudioContext===undefined) delete globalThis.AudioContext;
  else globalThis.AudioContext=oldAudioContext;
  if(oldAudioWorkletNode===undefined) delete globalThis.AudioWorkletNode;
  else globalThis.AudioWorkletNode=oldAudioWorkletNode;
 }
});


test("corrected command suffix does not replay the transcript history in log",async()=>{
 const r=makeRecognizer([{t:"a capo",r:"\n"}]);
 await r.speech.start();
 r.receive("final","Una lunga trascrizione precedente. Riga da mandare a");
 r.receive("final"," capo. Dopo");
 assert.equal(r.speech.snapshot().final,"Una lunga trascrizione precedente. Riga da mandare\nDopo");
 assert.deepEqual(r.lines.filter(row=>row[2]==="transcript").map(row=>row[0]),[
  "Una lunga trascrizione precedente. Riga da mandare a","Dopo"
 ]);
 r.speech.stop();
});

test("native punctuation replacing trailing spacing logs only the changed tail",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 r.receive("final","Un intero paragrafo precedente. Finisco ");
 r.receive("final",". ricomincio");
 assert.equal(r.speech.snapshot().final,"Un intero paragrafo precedente. Finisco. Ricomincio");
 assert.equal(r.lines.filter(row=>row[2]==="transcript").at(-1)[0],". Ricomincio");
 r.speech.stop();
});

test("a deletion-only command correction updates the projection without an empty log row",async()=>{
 const r=makeRecognizer([{t:"elimina parola",r:""}]);
 await r.speech.start();
 r.receive("final","Una frase elimina");
 const count=r.lines.filter(row=>row[2]==="transcript").length;
 const revision=r.speech.snapshot().revision;
 r.receive("final"," parola");
 assert.equal(r.speech.snapshot().final,"Una frase ");
 assert(r.speech.snapshot().revision>revision);
 assert.equal(r.lines.filter(row=>row[2]==="transcript").length,count);
 r.speech.stop();
});

test("late close and error callbacks cannot stop a replacement stream",async()=>{
 const r=makeRecognizer();
 await r.speech.start();
 const old=r.streams.at(-1);
 r.speech.stop();
 await r.speech.start();
 old.onclose();
 old.onerror();
 assert.equal(r.speech.active,true);
 assert.equal(r.lines.filter(row=>row[2]==="error").length,0);
 r.receive("final","nuova sessione");
 assert.equal(r.speech.snapshot().final,"Nuova sessione");
 r.speech.stop();
});

test("a canceled microphone request releases its tracks after another session starts",async()=>{
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 let resolveCapture;
 let stopped=0;
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{mediaDevices:{
  getUserMedia:()=>new Promise(resolve=>{resolveCapture=resolve;})
 }}});
 try {
  const r=makeRecognizer();
  await r.speech.start();
  const activating=r.receive("ready","");
  r.speech.stop();
  await r.speech.start();
  resolveCapture({getTracks:()=>[{stop(){stopped++;}}]});
  await activating;
  assert.equal(stopped,1);
  assert.equal(r.speech.active,true);
  assert.equal(r.ui.button.textContent,"Caricamento Kroko...");
  assert.equal(r.lines.filter(row=>row[2]==="error").length,0);
  r.speech.stop();
 } finally {
  if(descriptor) Object.defineProperty(globalThis,"navigator",descriptor);
  else delete globalThis.navigator;
 }
});

test("rejection from a canceled microphone request cannot stop its replacement",async()=>{
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 let rejectCapture;
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{mediaDevices:{
  getUserMedia:()=>new Promise((resolve,reject)=>{rejectCapture=reject;})
 }}});
 try {
  const r=makeRecognizer();
  await r.speech.start();
  const activating=r.receive("ready","");
  r.speech.stop();
  await r.speech.start();
  rejectCapture(new Error("old request canceled"));
  await activating;
  assert.equal(r.speech.active,true);
  assert.equal(r.lines.filter(row=>row[2]==="error").length,0);
  r.speech.stop();
 } finally {
  if(descriptor) Object.defineProperty(globalThis,"navigator",descriptor);
  else delete globalThis.navigator;
 }
});

const operations=[{t:"pulisci sottotitoli",r:"%CLS%"},{t:"sospendi invio",r:"%PAUSE%"},{t:"riprendi invio",r:"%RESUME%"}];
test("operational commands are consumed in order, even while paused",async()=>{
 const r=makeRecognizer(operations);
 await r.speech.start();
 r.receive("final","prima sospendi invio. segreto riprendi invio, dopo");
 assert.equal(r.speech.snapshot().final,"Prima dopo");
 assert.deepEqual(r.publishing,[false,true]);
 assert.equal(r.previews.at(-1).notice,"");
 r.receive("final"," sospendi invio");
 r.receive("final"," pulisci sottotitoli. riservato");
 assert.equal(r.speech.snapshot().final,"");
 assert.match(r.previews.at(-1).notice,/ancora sospesi/);
 r.receive("final"," riprendi invio nuovo");
 assert.equal(r.speech.snapshot().final,"Nuovo");
 assert.equal(r.clears.length,1);
 r.speech.stop();
});
test("split operational prefixes stay out of captions and interim results cannot execute",async()=>{
 const r=makeRecognizer(operations);
 await r.speech.start();
 r.receive("interim","pulisci sottotitoli");
 assert.equal(r.clears.length,0);
 r.receive("final","prima sospendi");
 assert.equal(r.speech.snapshot().final,"Prima ");
 r.receive("final"," invio riservato");
 assert.deepEqual(r.publishing,[false]);
 r.receive("final"," riprendi");
 r.receive("final"," invio dopo");
 assert.equal(r.speech.snapshot().final,"Prima dopo");
 r.speech.stop();
});

test("a normal voice command cannot span a pause boundary",async()=>{
 const r=makeRecognizer([...operations,{t:"a capo",r:"\n"}]);
 await r.speech.start();
 r.receive("final","prima a sospendi invio");
 r.receive("final"," riservato riprendi invio capo dopo");
 assert.equal(r.speech.snapshot().final,"Prima a capo dopo");
 r.speech.stop();
});
