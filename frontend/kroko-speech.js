// Kroko native ASR using the Wails binary stream and browser microphone.
import { Stream } from "/wails/runtime.js";
import { createKrokoAssembler } from "./kroko-assembler.js";

export function initKrokoSpeech({button,status={textContent:""},interim={textContent:""},log,getCommands=()=>[],onTranscript=()=>{},onInterim=()=>{},onListeningChange=()=>{}}) {
 let desired=false, finalText="",revision=0, socket=null, microphone=null, audio=null, worklet=null, mute=null, microphoneId="", publishing=true, sessionStart=0, loading=false, hasStarted=false, listening=false;
 const assembler=createKrokoAssembler(getCommands);
 const show=()=>{
  button.textContent=loading ? "Caricamento Kroko..." :
    desired ? "Interrompi riconoscimento" : "Avvia riconoscimento";
  button.disabled=loading;
  button.classList?.toggle("is-loading", loading);
  button.classList?.toggle("recognition-running", desired && !loading);
  button.classList?.toggle("recognition-stopped", !desired && !loading);
  button.setAttribute?.("aria-busy", String(loading));
 };
 const clearPartial=()=>{interim.textContent="";onInterim("");};
 const emit=()=>onTranscript({type:"transcript",revision:++revision,final:finalText});
 // Clearing does not reset revisions: the remote projection only accepts newer snapshots.
 function clear(){assembler.reset();finalText="";clearPartial();emit();}
 function setPublishing(enabled){publishing=!!enabled;assembler.discardPending();}

 function stop(){
  const wasActive=desired;
  if(listening){listening=false;onListeningChange(false);}
  desired=false;loading=false;show();clearPartial();status.textContent="Riconoscimento interrotto";
  if(wasActive) log("Riconoscimento interrotto","","recognition-stopped");
  worklet?.disconnect();worklet=null;mute?.disconnect();mute=null;
  audio?.close().catch(()=>{});audio=null;
  microphone?.getTracks().forEach(t=>t.stop());microphone=null;
  socket?.close();socket=null;
 }
 function commit(text) {
  const raw=String(text??"");
  if(!raw) return;
  // Publish every final segment now; later finals may revise the cumulative snapshot.
  if(!publishing) {
   log(raw,"","transcript");
   return;
  }
  const before=finalText;
  finalText=assembler.push(raw);
  if(finalText!==before) {
   const difference=finalText.startsWith(before) ? finalText.slice(before.length) : finalText;
   log(difference,"","transcript");
   emit();
  }
 }
 async function start() {
  if(desired) return;
  desired=true;loading=true;show();status.textContent="Caricamento Kroko…";
  try {
   sessionStart=performance.now();
   const stream=Stream("kroko-audio");
   socket=stream;
   stream.onmessage=async event=>{
    let packet;
    try { packet=JSON.parse(new TextDecoder().decode(event.data)); } catch { return; }
    if(!desired || socket!==stream) return;
    if(packet.type==="error"){log("Kroko: "+packet.message,"","error");stop();return;}
    if(packet.type==="download"){
     const model=String(packet.model ?? "?")+(String(packet.model||"").includes("Pro") ? "" : "-L");
     if(packet.phase==="start") log("Scaricamento modello Kroko "+model+" ...","","info");
     else if(packet.phase==="complete") log("Modello Kroko "+model+" scaricato","","info");
     else if(packet.phase==="cached") { log("Modello Kroko "+model+" già presente sul PC","","info"); status.textContent="Modello locale disponibile"; }
     else if(packet.phase==="starting") { log("Kroko Pro: avvio motore locale...","","info"); status.textContent="Avvio Kroko Pro..."; }
     else if(packet.phase==="initializing") { log("Kroko Pro: caricamento e inizializzazione modello...","","info"); status.textContent="Inizializzazione Kroko Pro..."; }
     else if(packet.phase==="waiting") { log("Kroko Pro: inizializzazione in corso ("+packet.bytes+" s)...","","info"); status.textContent="Inizializzazione Kroko Pro ("+packet.bytes+" s)..."; }
     else if(packet.phase==="connected") { log("Kroko Pro: motore locale collegato","","info"); status.textContent="Kroko Pro collegato"; }
     else status.textContent="Download Kroko "+model+": "+Math.round((packet.bytes||0)/1048576)+" MB";
     return;
    }
    if(packet.type==="final"){commit(packet.tokenText ?? packet.text);clearPartial();return;}
    if(packet.type==="interim"){interim.textContent=packet.text;onInterim(packet.text);return;}
    if(packet.type!=="ready" || !loading) return;
    loading=false;show();
    log("Kroko pronto (modello "+(packet.model ?? "?")+(String(packet.model||"").includes("Pro") ? "" : "-L")+" caricato)", "Caricamento modello e stream: " + (packet.loadMs ?? "?") +
      " ms · attesa totale: " + Math.round(performance.now()-sessionStart) + " ms", "info");
    try {
     status.textContent="Kroko: attivazione microfono...";
     microphone=await navigator.mediaDevices.getUserMedia({audio:{
       ...(microphoneId ? {deviceId:{exact:microphoneId}} : {}),
       echoCancellation:false,noiseSuppression:false,autoGainControl:false
     },video:false});
     if(!desired){microphone.getTracks().forEach(t=>t.stop());return;}
     audio=new AudioContext();
     await audio.audioWorklet.addModule("./kroko-worklet.js");
     worklet=new AudioWorkletNode(audio,"kroko-audio",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
     mute=audio.createGain();mute.gain.value=0;
     worklet.connect(mute).connect(audio.destination);
     worklet.port.onmessage=e=>{
      if(desired&&stream.readyState===stream.OPEN&&stream.bufferedAmount<256000)stream.send(e.data);
     };
     audio.createMediaStreamSource(microphone).connect(worklet);
     await audio.resume();
     if(!desired) return;
     listening=true;onListeningChange(true);
     log(hasStarted ? "Riconoscimento ripreso" : "Riconoscimento avviato","","recognition-running");
     hasStarted=true;
     log("Kroko: microfono attivo, riconoscimento in corso","","info");
     status.textContent="Kroko attivo · ascolto in corso";
    } catch(e){log("Microfono Kroko: "+e.message,"","error");stop();}
   };
   stream.onerror=()=>{if(desired){log("Connessione con Kroko interrotta","","error");stop();}};
   stream.onclose=()=>{if(desired){log("Stream Kroko chiuso","","error");stop();}};
  } catch(e){log("Kroko: "+e.message,"","error");stop();}
 }
 async function setMicrophoneId(id) {
  const next=String(id||"");
  if(microphoneId===next) return;
  microphoneId=next;
  // Changing capture device during a session restarts Kroko without clearing
  // the cumulative transcript or its revision counter.
  if(desired){stop();await start();}
 }
 button.onclick=()=>desired?stop():start();
 show();status.textContent="Pronto · Kroko italiano (locale)";
 return {start,stop,clear,setPublishing,setMicrophoneId,supported:true,get active(){return desired;},snapshot:()=>({final:finalText,revision})};
}
