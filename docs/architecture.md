# Architettura di LS.DIT

LS.DIT è un'applicazione Go/Wails con frontend JavaScript incorporato nell'eseguibile. La stessa applicazione offre i ruoli Interprete e Sala; il riconoscimento integrato usa il server Kroko locale. La piattaforma di distribuzione è Windows x64 con WebView2.

## Organizzazione del repository

| Percorso | Responsabilità |
| --- | --- |
| `main.go` | Punto di ingresso, risorse frontend incorporate e numero build |
| `internal/desktop/` | Avvio Wails, servizi esposti al frontend, configurazione portatile, finestre, log e adattatore dello stream audio |
| [`dit-asrlib/kroko`](https://github.com/bilo1967/dit-asrlib/tree/b60c26c2144f27d12725c59240eaf5442b650215/kroko) | Catalogo e verifica dei modelli, download, vocabolario e hotword, processo locale e protocollo WebSocket |
| `internal/portable/` | Percorsi relativi all’eseguibile e lettura/scrittura condivisa dei file di configurazione |
| `frontend/` | Interfaccia, collegamenti PeerJS/WebRTC, acquisizione audio, sottotitoli e proiezione |
| `tests/` | Test JavaScript eseguiti con Node |
| `winres/` | Icone e metadati Windows |
| `portable/` | Guida inclusa nel pacchetto |
| `docs/` | Documentazione tecnica corrente |
| `.github/workflows/` | Verifiche, build e preparazione del runtime e della distribuzione |

I test Go sono accanto al modulo che verificano. Il pacchetto condiviso `dit-asrlib/kroko` non dipende da Wails: l'adattatore desktop gli fornisce lo stream e i callback diagnostici. Questo permette di verificare download e protocollo senza avviare una finestra.

## Moduli frontend

`app.js` coordina ruoli, sessione PeerJS, media e collegamento alla proiezione. `backend.js` centralizza i nomi dei servizi Wails, così i moduli dell'interfaccia condividono lo stesso punto di accesso al backend. `settings.js` e `voice-commands.js` gestiscono le rispettive finestre di configurazione. `audio-devices.js` sostituisce il microfono della Sala conservando le altre tracce e libera le acquisizioni che arrivano dopo la chiusura della sessione.

`session-log.js` gestisce visualizzazione, copia, pulizia e scritture ordinate del registro. `kroko-speech.js`, `kroko-worklet.js` e `kroko-assembler.js` separano ciclo del riconoscitore, campioni audio e testo. I moduli di proiezione distinguono controlli della finestra, rendering e geometria del ritaglio.

`interpreter-preview-window.js` collega l'icona della barra del riconoscimento alla finestra di lettura locale. `interpreter-preview.html`, `interpreter-preview.js` e `interpreter-preview.css` presentano il testo definitivo e i controlli del carattere, con lo stile chiaro della finestra principale.

## Backend desktop

I servizi Wails separano le responsabilità:

- `ConfigService`: lettura e salvataggio di rete, preferenze, modello e chiave Pro.
- `VoiceCommandsService`: dizionario delle espressioni pronunciate.
- `HotWordsService`: lista, bias e metodo di tokenizzazione delle hotword, con stato dell'avvio attivo o precedente e modifiche in attesa.
- `ProjectionService`: ciclo della finestra indipendente, geometria, cornice e trasparenza.
- `InterpreterPreviewService`: finestra di lettura dell'Interprete e ultimo snapshot locale, conservato anche prima dell'apertura.
- `LogService`: file del registro per ruolo e sessione, attivi solo se esiste `logs/`.
- `KrokoDiagnosticsService`: copia dei pacchetti testuali in uscita, attiva solo se esiste `debug/`.
- `FrontendDiagnosticsService`: errori JavaScript in `debug/js-errors.log`, creando la cartella quando necessario.

Le configurazioni risiedono soltanto in `config/` accanto all'eseguibile. All'avvio vengono inizializzati i file di base mancanti; il file unico `hotwords.json` viene creato al primo salvataggio. Il file opzionale `parameters.json` viene letto dal loader Kroko a ogni avvio del processo; il Setup non lo riscrive. Le scritture passano per un file temporaneo. Le modifiche alle preferenze condividono la sincronizzazione necessaria a conservare i valori aggiornati dalla finestra di proiezione. Il [riferimento della configurazione](configuration.md) descrive file e campi.

La finestra principale e quella di proiezione comunicano tramite eventi Wails con prefisso `sadit:projection:`. La proiezione viene nascosta e riutilizzata durante la sessione. `projection.js` gestisce la visibilità dei controlli tramite timer di inattività del puntatore (3 secondi), senza modificare il layout. La chiusura dell'applicazione notifica la controparte, salva la geometria e termina il runtime.

La finestra di lettura dell'Interprete riceve snapshot con revisione crescente tramite `InterpreterPreviewService` e gli eventi `lsdit:interpreter-preview:`. Il renderer recupera lo snapshot iniziale e conserva ritorni a capo e correzioni. È una finestra non modale, con cornice, ridimensionabile, opaca e sempre in primo piano. La X la nasconde e notifica lo stato al pulsante; la stessa finestra viene riutilizzata, conservando le regolazioni solo durante l'esecuzione dell'applicazione.

## Collegamento fra Interprete e Sala

PeerJS gestisce signaling, chat e collegamenti WebRTC. Il PIN a sei cifre forma l'identificatore del peer dell'Interprete; la Sala riceve la modalità attraverso il canale dati prima di impostare i flussi multimediali.

| Canale | Modalità integrata | Modalità esterna |
| --- | --- | --- |
| DataConnection PeerJS | Chat, stato del riconoscimento e snapshot dei sottotitoli | Chat e controllo della sessione |
| MediaConnection WebRTC | Audio Sala → Interprete | Audio Sala → Interprete e video Interprete → Sala |
| Finestra di proiezione | Testo attraverso eventi Wails | Video tramite una seconda connessione WebRTC locale |

Nella modalità esterna, la Sala riserva una sezione video nell'offerta WebRTC per negoziare la traccia dell'Interprete. Il collegamento locale alla proiezione usa solo signaling Wails e non richiede un secondo peer pubblico. Il cambio di finestra condivisa o di ingresso audio sostituisce la traccia del collegamento esistente.

Gli eventi e il prefisso peer `sadit-` sono identificatori di protocollo: restano coerenti sui due lati indipendentemente dal nome dei pacchetti Go.

## Riconoscimento e sottotitoli

`kroko-speech.js` controlla avvio, stop e microfono. `kroko-worklet.js` converte l'audio in PCM16 mono a 16 kHz e lo invia sullo stream Wails `kroko-audio`. Il backend converte i campioni in float32 per il WebSocket del server Kroko. Durante il riconoscimento il cambio di microfono sostituisce soltanto il MediaStreamAudioSourceNode: AudioContext, worklet, stream Wails, processo Kroko e stato del testo restano attivi. Il nuovo dispositivo viene acquisito prima di rilasciare il precedente; un errore di acquisizione lascia attivo il vecchio microfono. Modello, parametri e hotword salvati restano in attesa del successivo avvio esplicito.

Il loader condivide cache, download e validazione tra Community e Pro. Il server ascolta su loopback e riceve `--key` solo per i modelli Pro. Un processo residente, posseduto dall'applicazione, viene riutilizzato tra stream Wails successivi quando la configurazione del decoder coincide. La chiusura dell'applicazione cancella il suo contesto e attende la terminazione; uno stream fallito invalida il processo. Il confronto include modello risolto, soglie, chiave, hotword e file dei parametri. Percorsi e controlli sono descritti in [kroko.md](kroko.md).

Prima dell'avvio, il backend legge lista, bias e metodo di tokenizzazione delle hotword, recupera il vocabolario del modello e prepara le sequenze per il decoder. Il metodo opzionale `greedy` sceglie il token valido più lungo da sinistra a destra e produce una sola sequenza completa; se si blocca, la ricerca dinamica precedente riparte dall'intera frase e propone fino a tre alternative. Il metodo predefinito `dynamic` applica sempre quella ricerca. Entrambi conservano normalizzazione NFC, maiuscole/minuscole e convenzioni di spazi e `▁`; lista dell'utente e bias non vengono riscritti dalla tokenizzazione.

Il report del runtime conferma quante sequenze sono state caricate; **Stato modello** indica anche il metodo e gli eventuali fallback. Il salvataggio dall'editor conserva la scelta del metodo senza aggiungere un controllo dedicato. Le modifiche a lista, bias o metodo entrano in uso al successivo avvio del riconoscimento; la sospensione dell'invio non riavvia il processo. L'assemblaggio dei sottotitoli e il protocollo WebRTC rimangono indipendenti dalle hotword.

I risultati provvisori aggiornano una sola riga locale. Ogni segmento definitivo conserva gli spazi del motore: `kroko-assembler.js` ricompone il testo grezzo e applica comandi vocali e formattazione. I comandi testuali possono attraversare il confine fra segmenti; per questo una nuova finalizzazione può correggere anche la parte conclusiva già mostrata.

Il parser operativo in `kroko-assembler.js` separa le associazioni esatte `%CLS%`, `%PAUSE%` e `%RESUME%` dalle sostituzioni testuali, conserva un possibile prefisso di comando fra risultati definitivi e consuma le azioni in ordine senza reinserirle nel testo cumulativo. `kroko-speech.js` mantiene attivo il parser durante la sospensione, sigilla il testo già pubblicato al confine della pausa e scarta dall'assemblatore i frammenti sospesi. La pulizia azzera il testo cumulativo senza interrompere il riconoscimento; la ripresa non recupera il testo sospeso. I pulsanti e i comandi vocali condividono la gestione dello stato in `kroko-speech.js` e `app.js`.

Il canale dati trasmette uno **snapshot cumulativo** con revisione crescente, anziché far concatenare segmenti alla Sala:

```json
{"type":"transcript","revision":12,"final":"Testo consolidato della sessione."}
```

La Sala accetta soltanto revisioni più recenti e aggiorna la proiezione con `textContent`. I parziali non vengono proiettati. `subtitle-clear` svuota il testo senza azzerare la numerazione delle revisioni; `subtitle-state` comunica riconoscimento attivo e sospensione dell'invio. I segmenti pronunciati durante la sospensione non vengono aggiunti allo snapshot condiviso.

La lettura locale dell'Interprete segue gli stessi sottotitoli definitivi, compreso lo svuotamento richiesto durante la sospensione dell'invio. Usa snapshot privati con revisioni indipendenti e campi `notice` e `resumeHint`, distribuiti da `InterpreterPreviewService`; questi campi non vengono inviati alla Sala. L'avviso di pausa o pulizia durante la pausa viene renderizzato come testo separato e rimosso alla ripresa. Stop e disconnessione conservano l'ultimo testo; l'avvio di una nuova sessione integrata lo azzera. Il cambio di ruolo nasconde la finestra e la chiusura dell'applicazione la termina.

Il registro operativo riporta aggiunte e correzioni locali. Il JSONL diagnostico conserva invece gli snapshot cumulativi esatti per confrontare ciò che è stato riconosciuto con ciò che è stato inviato.

## Build e verifiche

Il workflow Windows genera i binding Wails nominativi, verifica Go e JavaScript, incorpora le risorse `winres` e compila `LS.DIT.exe`. Importa il runtime Kroko con supporto hotword dalla prerelease fissata di dit-asrlib, verifica il checksum incorporato nel workflow ed esegue smoke test con il modello Community reale, anche sul report del decoder. Il runtime rimane limitato a `127.0.0.1`. Il modello usato dai test viene rimosso prima di preparare il pacchetto: i pesi restano download al primo uso.

La versione visibile nella finestra usa il numero di esecuzione della CI; le risorse Windows contengono la stessa versione in quattro componenti, autore, compagnia e copyright.

[TESTING.md](../TESTING.md) raccoglie i comandi e le prove manuali. [TODO.txt](../TODO.txt) contiene le attività aperte e i cambiamenti storici significativi.
