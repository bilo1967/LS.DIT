LS.DIT - Live Subtitles DIT
==========================

Sottotitolazione dal vivo e respeaking a distanza per Windows x64.
Autore e copyright: Gabriele Carioli
Compagnia: DIT - Università di Bologna
Repository: https://github.com/bilo1967/LS.DIT

AVVIO RAPIDO
------------

1. Estrarre tutto il pacchetto in una cartella scrivibile. Mantenere
   LS.DIT.exe insieme alle cartelle kroko-pro e licenses.
2. Avviare LS.DIT.exe su entrambi i PC; e' richiesto Microsoft WebView2.
   Se Kroko segnala librerie Visual C++ mancanti, installare Microsoft
   Visual C++ Redistributable x64 (una volta per PC) da:
   https://aka.ms/vc14/vc_redist.x64.exe
   L'installer vc_redist.x64.exe NON e' incluso nel pacchetto.
   Eseguire il download esclusivamente da Microsoft.
3. Scegliere Interprete su una postazione e Sala sull'altra.
4. Nell'Interprete aprire Setup e scegliere cuffie, microfono e modello.
5. Scegliere una modalità:
   - Riconoscimento voc. integrato: genera il PIN; premere poi
     Avvia riconoscimento per usare il microfono con Kroko locale.
   - Ric. vocale esterno (condividi finestra): scegliere la finestra
     dell'applicazione che produce i sottotitoli. La finestra deve
     essere aperta e non ridotta a icona.
6. Comunicare il PIN alla Sala. Nella Sala scegliere l'ingresso audio,
   inserire il PIN e premere Connettiti.
7. Verificare audio, chat e proiezione. Disconnettiti termina la
   sessione dopo conferma.

La Sala invia l'audio all'Interprete, che lo ascolta in cuffia.
L'Interprete invia testo definitivo in modalità integrata, oppure
video della finestra scelta in modalità esterna. La chat è bidirezionale.

RICONOSCIMENTO INTEGRATO
-----------------------

Il Setup offre Italiano Community 64-L (predefinito), Community 128-L
e Pro 32-L. Tutti usano il server locale nella cartella kroko-pro.
Solo Pro richiede una chiave: inserirla nel Setup. Il campo vuoto
conserva quella già salvata in config\kroko-pro.key.

I modelli non sono inclusi nel pacchetto. Al primo utilizzo vengono
scaricati e verificati; i successivi avvii usano la cache locale:
  Community: models\kroko\
  Pro:       models\kroko-it\pro-32\
I file restano in formato .data. Non separarli dagli eventuali file
.verified associati. L'inferenza avviene sul PC dell'Interprete e usa
il suo microfono; il server ascolta solo su 127.0.0.1.

Il registro mostra il testo provvisorio e i segmenti finali. La Sala
riceve soltanto il testo definitivo, con eventuali correzioni quando
una frase o un comando vocale viene completato da segmenti successivi.

- Comandi vocali: modifica espressioni pronunciate e sostituzioni per
  punteggiatura, testo e ritorni a capo. Nell'editor usare \n per a capo.
- Pulisci sottotitoli: svuota il testo della Sala senza fermare Kroko.
- Sospendi invio: lascia attivo il riconoscimento ma esclude dall'invio
  i segmenti pronunciati durante la sospensione. Riprendi invio
  prosegue con quelli successivi.
- Interrompi riconoscimento: arresta motore e microfono mantenendo
  disponibili chat e collegamento.

Pulizia, pausa e ripresa si possono anche pronunciare:
  pulisci sottotitoli  -> %CLS%
  sospendi invio       -> %PAUSE%
  riprendi invio       -> %RESUME%
Le espressioni si modificano nell'editor Comandi vocali. Funzionano
anche durante la pausa e non compaiono nei sottotitoli. Il dizionario
iniziale non modificato viene aggiornato automaticamente; nei dizionari
personalizzati aggiungere le associazioni desiderate dall'editor.

Il cambio di microfono dell'Interprete riavvia Kroko senza cancellare
il testo. Il cambio di modello vale dal successivo avvio del
riconoscimento. Cuffie e ingresso della Sala si possono cambiare
anche durante la sessione.

LETTURA DEI SOTTOTITOLI PER L'INTERPRETE
--------------------------------------

L'icona all'estrema destra della barra del riconoscimento apre una
finestra indipendente, con cornice, spostabile, ridimensionabile e
sempre in primo piano. Mostra il testo definitivo destinato alla Sala,
con ritorni a capo e correzioni. A− e A+ regolano il carattere;
lo stile chiaro è quello dell'interfaccia principale.

Le frasi pronunciate durante Sospendi invio restano escluse anche qui.
Durante la pausa compare un avviso privato, con il comando di ripresa
configurato o il riferimento al pulsante Riprendi invio. Pulisci
sottotitoli svuota entrambe le visualizzazioni anche con l'invio sospeso
e aggiorna l'avviso senza riprendere. Alla ripresa l'avviso scompare.
La X la nasconde e aggiorna l'icona; riaprirla conserva testo e
regolazioni finché l'applicazione rimane aperta. Stop e disconnessione
conservano l'ultimo testo. Una nuova sessione integrata riparte da vuoto;
cambiare ruolo nasconde la finestra. Chiudere l'applicazione la chiude.

HOTWORDS
--------

Il pulsante Comandi vocali / hotwords apre un editor a due schede. Hotwords
permette di favorire o penalizzare nomi, sigle o brevi espressioni durante il
riconoscimento Kroko, con una voce per riga.

+ Aggiungi inserisce una riga; Elimina rimuove la relativa voce;
Cancella tutte svuota la lista in corso di editing. Solo Salva e chiudi
conserva le modifiche di entrambe le schede. Annulla le scarta.
Il bias globale vale da 0,1 a 5, passo 0,1, inizialmente 1,5.
Ogni voce può avere un bias specifico da -5 a 5: vuoto eredita il
globale, positivo favorisce, negativo penalizza, zero disattiva.
Una lista vuota o con tutte le voci a zero disattiva le hotword. L'avviso dello slider ricorda:
Un valore alto dà più priorità alle voci, ma rischia di modificare il riconoscimento di parole simili o determinare allucinazioni

Se il riconoscimento è attivo, salvare non lo riavvia. Per applicare
le modifiche premere Interrompi riconoscimento e poi Avvia riconoscimento.
Sospendi invio mantiene il motore attivo e non ricarica le hotword.
Stato modello distingue le modifiche in attesa dal report del processo
attivo o dell'ultimo avvio; mostra sequenze caricate e parole non
rappresentabili. Il bias aiuta il decoder ma non garantisce il risultato.

Il metodo predefinito Dinamico cerca fino a tre scomposizioni complete.
Il metodo opzionale Greedy sceglie da sinistra a destra il token valido
più lungo e produce una sola sequenza completa. Se si blocca, riprova
l'intera frase con la precedente ricerca dinamica, fino a tre alternative.
Stato modello segnala questo fallback. La lista inserita, il bias e le
maiuscole/minuscole rimangono invariati.

Al primo avvio viene preparato un file .data.vocabulary.json accanto
al modello; contiene il vocabolario per generare le sequenze di token.
Per Pro l'esportazione usa la chiave già inserita. La cache viene
riutilizzata negli avvii successivi.

PROIEZIONE
----------

La proiezione della Sala è una finestra separata, spostabile e
ridimensionabile. Mostra/Nascondi e la sua X la nascondono o mostrano
senza interrompere la sessione. Minimizzare la principale lascia
attiva la proiezione; chiudere l'applicazione chiude entrambe.

Muovere il mouse sulla proiezione per mostrare i comandi. Dopo tre
secondi di inattività scompaiono senza spostare il testo:
- Testo: colori, dimensione carattere e trasparenza dello sfondo
  (0% opaco, 100% invisibile).
- Video: Crop seleziona un rettangolo; OK/Invio conferma, Cancel/Esc
  annulla, Restore ripristina immagine intera e dimensioni precedenti.

Nascondi barra titolo rimuove la cornice e rende disponibile una
maniglia per spostare la finestra. Sottotitoli in primo piano mantiene
la finestra sopra le altre. Posizione, dimensioni, trasparenza e
opzioni della cornice vengono salvate nelle preferenze.

Nella modalità esterna, Cambia condivisione sostituisce la finestra
trasmessa; Interrompi ferma il video mantenendo chat e audio.

CONFIGURAZIONE
--------------

I file si trovano in config accanto a LS.DIT.exe. Le configurazioni
di base mancanti vengono create all'avvio; quelle presenti vengono
conservate. Il file delle hotword è creato al primo salvataggio.

config\signaling.json
  PeerJS (host, port, path, secure) e server ICE/STUN/TURN (iceServers).
  Il Setup permette di modificarli; valgono dalla connessione successiva.

config\preferences.json
  common.role: ruolo.
  interpreter.outputDeviceId: cuffie.
  interpreter.microphoneId: microfono per Kroko.
  room.inputDeviceId: audio della Sala.
  room.hideProjectionTitlebar: cornice della proiezione.
  room.projectionAlwaysOnTop: proiezione in primo piano.
  room.subtitleTransparency: trasparenza dello sfondo testuale.
  room.projection: x, y, width, height della proiezione, se presenti.

config\voice-commands.json
  Array di oggetti con t (espressione pronunciata) e r (sostituzione).
  Esempio: {"t":"punto fermo","r":". "}
  Azioni: {"t":"pulisci sottotitoli","r":"%CLS%"}, e analogamente
  %PAUSE% e %RESUME% per sospensione e ripresa.

config\hotwords.json
  Lista, bias e metodo in un unico file JSON. Esempio:
  {"boost":1.5,"tokenization":"dynamic","entries":[{"text":"DIT"},{"text":"Cechi","bias":-0.5}]}
  Il bias di una voce, se assente, eredita quello globale. Zero disattiva
  la voce. Il campo tokenization assente equivale a dynamic; greedy
  seleziona il metodo Longest match. L'editor conserva il metodo scelto.
  Il salvataggio non forza un riavvio. Senza il file vengono usati
  lista vuota, bias 1,5 e dynamic. Il vecchio formato non viene importato.

config\kroko.json
  {
    "model": "64",
    "rule1MinTrailingSilence": 0.25,
    "rule2MinTrailingSilence": 0.125,
    "rule3MinUtteranceLength": 10
  }
  model: 64, 128 oppure pro32.
  Le soglie sono in secondi: rule1 conclude i segmenti senza parole,
  rule2 quelli con parole dopo il silenzio indicato, rule3 forza la
  fine del segmento raggiunta la durata indicata.
  Valori più brevi anticipano la finalizzazione ma possono frammentare
  le frasi; non rendono più veloce il calcolo del modello.
  Per modificarli: interrompere il riconoscimento, salvare il file
  con numeri maggiori di zero e non superiori a 120, riavviare Kroko.

config\parameters.json (facoltativo)
  Opzioni avanzate CLI di Kroko, per esempio:
  {"--max-batch-size":1,"--warm-up":5}
  Questi valori sono anche i default senza file. Si possono aggiungere
  altre opzioni con valori numerici, booleani o stringhe. Gli argomenti
  interni (modello, porta, chiave, endpoint, hotword ecc.) sono riservati.
  Modificare a riconoscimento fermo; il file è letto al prossimo avvio.
  Non viene modificato dal Setup. Un file non valido impedisce l’avvio.

config\kroko-pro.key
  Chiave Pro locale di 64 caratteri alfanumerici. Non è richiesta
  per Community e non deve essere distribuita con il pacchetto.

REGISTRO E DIAGNOSTICA
---------------------

Copia include anche i dettagli tecnici nascosti del registro;
Pulisci svuota solo il registro in memoria.

Per salvare gli eventi creare logs accanto all'eseguibile. Ogni
ruolo/sessione usa un file YYYYMMDD-HHMMSS-interpreter.log o -room.log.

Errori JavaScript (anche durante l'avvio): debug\js-errors.log.
La cartella debug viene creata automaticamente al primo errore JS.
Il registro include messaggi console.error, eccezioni e promise non gestite.

Per la diagnostica Kroko creare debug accanto all'eseguibile:
- kroko-final-segments.txt: segmenti grezzi definitivi, uno per riga,
  con spazi originali; a capo e backslash interni sono rappresentati
  con escape.
- kroko-debug.jsonl: eventi ASR e pacchetti di sottotitoli inviati.
  Gli snapshot outgoing contengono intenzionalmente tutto il testo
  condiviso, così la Sala può applicare anche correzioni precedenti.

LS.DIT non crea logs automaticamente. La cartella debug viene creata
soltanto quando occorre registrare un errore JavaScript; per la
diagnostica Kroko la cartella deve già esistere. I file di debug vengono
accodati tra sessioni; rinominarli prima di una prova per separarla.
Non vengono registrati campioni audio. Per disabilitare la raccolta,
chiudere l'applicazione e rimuovere o rinominare le cartelle.
I file possono contenere testo riservato: controllarli prima di inviarli.

RETE E NOTE D'USO
----------------

Il riconoscimento avviene localmente dopo il download del modello.
L'applicazione carica PeerJS da jsDelivr e usa i servizi PeerJS e
STUN/TURN configurati per collegare le postazioni. Queste operazioni
richiedono accesso alla rete.

Il PIN identifica la sessione; non è una password. Le credenziali
TURN e la chiave Pro sono memorizzate in chiaro: non pubblicarle e
non includerle negli archivi distribuiti.

Non avviare LS.DIT.exe dentro l'archivio compresso. Per trasferire
l'applicazione copiare la cartella completa. Verificare i dispositivi
salvati se il PC di destinazione è diverso.

Per segnalare un problema indicare numero build, versione Windows,
ruolo, modalità, modello e passaggi per riprodurlo. Allegare il
registro solo dopo aver eliminato eventuali informazioni riservate.

RIFERIMENTI
-----------

Kroko: https://kroko.ai/
Modelli Community: https://huggingface.co/Banafo/Kroko-ASR
Runtime: https://github.com/kroko-ai/kroko-onnx
Build runtime hotword: https://github.com/bilo1967/DIT.tafono/releases/tag/kroko-pro-1.12.9-hotwords-724f9d99a9f6
Attribuzioni: licenses\KROKO-ATTRIBUTION.txt
Guida tecnica e test: https://github.com/bilo1967/LS.DIT
