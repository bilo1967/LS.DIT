// Test Kroko subtitle state without microphone hardware or native DLLs.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const formatter = asModule(readFileSync(new URL("../frontend/voice-format.js",import.meta.url),"utf8"));
const assembler = asModule(readFileSync(new URL("../frontend/kroko-assembler.js",import.meta.url),"utf8")
 .replace('"./voice-format.js"',JSON.stringify(formatter)));
let stream;
const mockWails = asModule('export function Stream(){return globalThis.__mockKrokoStream()}');
const source = readFileSync(new URL("../frontend/kroko-speech.js",import.meta.url),"utf8")
  .replace('"/wails/runtime.js"',JSON.stringify(mockWails))
  .replace('"./voice-format.js"',JSON.stringify(formatter))
  .replace('"./kroko-assembler.js"',JSON.stringify(assembler));
const {initKrokoSpeech} = await import(asModule(source));

function makeRecognizer(commands=[],onListeningChange=()=>{}) {
 const messages=[];
 const lines=[];
 stream = {close(){},onmessage:null};
 globalThis.__mockKrokoStream = ()=>stream;
 const ui={button:{textContent:"",onclick:null},status:{textContent:""},interim:{textContent:""}};
 const speech=initKrokoSpeech({
  ...ui, getCommands:()=>commands, onListeningChange, log: (...args)=>lines.push(args),
  onTranscript: packet=>messages.push(packet)
 });
 const receive=(type,text,extra={})=>stream.onmessage({
  data:new TextEncoder().encode(JSON.stringify({type,text,...extra}))
 });
 return {speech,receive,messages,lines,ui};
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
