# Test della versione con PIN — LS.DIT

## Build

Apri **Actions → Windows prototype** e scarica `LS.DIT-Windows-amd64-prototype` dall'ultima esecuzione **riuscita**. Estrai e avvia `LS.DIT.exe` su Windows 11.

## Due istanze sullo stesso PC

1. Avvia due copie dell'eseguibile. Scegli **Interprete** nella prima e **Sala** nella seconda.
2. In **Interprete** premi **Condividi finestra e ottieni PIN** e seleziona una finestra diversa da LS.DIT.
3. In **Sala** scegli il microfono e inserisci il PIN. Premi **Connettiti**.
4. Verifica che la chat funzioni in entrambe le direzioni.
5. Verifica che la finestra di proiezione si apra **separatamente**, mostri il contenuto condiviso e sia ridimensionabile.
6. Verifica che l'interprete riceva l'audio. Sullo stesso PC sono consigliate cuffie per evitare feedback.
7. Verifica che la dialog Setup conservi le impostazioni e che la barra di stato e il log mostrino problemi leggibili.

## Due PC

Ripeti su due macchine, ciascuna con una sola istanza. La configurazione PeerJS/STUN deve essere compatibile su entrambi. Per reti con NAT/firewall restrittivi configura un server TURN.

## Limiti della versione sperimentale

- Il PIN di sei cifre identifica direttamente un peer e non è una credenziale sicura.
- La connessione si appoggia a PeerJS. L'uso del server pubblico può essere limitato dalla sua disponibilità.
- Per cambiare microfono durante la sessione occorre disconnettersi.
- Non sono ancora previsti registrazione, sottotitoli testuali, chat persistente o ripristino automatico.
- Anche una build riuscita non dimostra che i due flussi WebRTC funzionino su tutti i PC: servono test reali.

## Segnalazione problemi

Riporta il risultato di questi test: apertura dell'app, scelta ruolo, acquisizione finestra, PIN, chat, audio, finestra di proiezione, eventuali messaggi di errore nel log e versione del sistema operativo.

## Regressioni: proiezione e riconnessione

1. Connettiti come Interprete e Sala. Nella Sala verifica la riga di log **Video dell'interprete ricevuto** e poi **La finestra di proiezione ha accettato il collegamento video** / **Proiezione attiva**. Il video deve essere visibile nella finestra separata.
2. Riduci a icona la finestra principale della Sala. La proiezione deve rimanere aperta e utilizzabile, senza bloccare l'interfaccia principale.
3. A sessione attiva, apri la select degli ingressi della Sala e cambia microfono. L'interprete deve continuare a sentire il nuovo ingresso; la chat non deve scollegarsi.
4. Premi **Disconnettiti** e conferma, poi avvia una nuova sessione (nuovo PIN dell'Interprete). Verifica che la chat torni utilizzabile in entrambi i sensi e che audio e proiezione riprendano.
5. Disconnetti prima un lato, poi ripeti invertendo i ruoli. Verifica che nessun vecchio canale PeerJS impedisca il successivo collegamento.

La proiezione usa ora il bus eventi Wails per negoziare un secondo collegamento WebRTC **locale**. I messaggi tecnici nel log distinguono ricezione remota del video, negoziazione e riproduzione nella finestra separata. La build CI verifica compilazione e test Go, non il comportamento dei dispositivi su Windows.

## Log e qualità video

Il registro mostra soltanto gli eventi utili all'utente. Le righe di diagnostica WebRTC sono nascoste nell'interfaccia ma incluse integralmente premendo **Copia**. **Pulisci** elimina entrambe le categorie.

L'anteprima video di prova nella Sala è stata rimossa. I dati tecnici di risoluzione e frame ricevuti restano nel log completo.

La cattura dell'Interprete è configurata a **15 fps**, con priorità alla leggibilità del testo; si tenta di evitare la riduzione automatica della risoluzione dei flussi WebRTC, con bitrate massimo impostato a 6 Mbit/s. Il bitrate è un limite superiore, non una garanzia. Per verificare la qualità, osservare i frame e la risoluzione nelle righe diagnostiche copiate.

Il layout principale utilizza due colonne in proporzione **60/40**, a favore dei controlli e del registro.

## Ritaglio della proiezione

Passa il mouse sulla proiezione e premi **Crop**. Trascina un rettangolo sul video; puoi ridisegnarlo finché non premi **OK** (o Invio). La conferma mostra soltanto quell'area e riduce la finestra. **Cancel** (o Esc) annulla il tentativo. **Restore** ripristina immagine intera e dimensioni precedenti. Il ritaglio è locale: non modifica la cattura inviata dall'Interprete.

Verifica la selezione anche con bande nere, trascinando in entrambe le direzioni e ridimensionando la finestra dopo la conferma. Una nuova sessione riparte dall'immagine completa.

Chiudendo la finestra principale, anche la proiezione deve chiudersi. Riducendo a icona la principale, la proiezione deve rimanere utilizzabile. Chiudere la sola proiezione deve lasciare aperta l'applicazione.

## Barra titolo e visibilità della proiezione

Nella Sala, **Mostra/Nascondi finestra di proiezione** alterna la visibilità della stessa finestra: crop, dimensioni, posizione e video devono restare invariati. La X di sistema nasconde la proiezione; non interrompe la sessione.

**Nascondi barra titolo finestra di proiezione** cambia immediatamente la cornice nativa e conserva la preferenza per gli avvii successivi. Senza barra titolo, passa il mouse sulla proiezione e trascina l'icona con le quattro frecce per spostarla. I bordi restano ridimensionabili. Durante il crop, la maniglia di spostamento è nascosta per non interferire con la selezione.

Verifica anche che chiudere l'app principale chiuda entrambe le finestre, mentre minimizzarla lasci aperta la proiezione.
