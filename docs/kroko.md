# Kroko: modelli e runtime locale

Il backend Go proviene da [dit-asrlib](https://github.com/bilo1967/dit-asrlib), fissato al commit `b60c26c2144f27d12725c59240eaf5442b650215`. LS.DIT usa le API desktop `StartProcess` e `RunAudio`; configurazione, editor e assemblaggio del testo rimangono applicativi. I default della libreria includono batch 1, warm-up 5 e 4 thread, modificabili in `config/parameters.json`.

LS.DIT usa un unico loader `.data` e un unico server WebSocket locale per i modelli Community e Pro. Nel Setup sono disponibili i modelli italiani Community 64-L, Community 128-L e Pro 32-L. Il modello predefinito è Community 64-L.

## Download e cache

| Selezione | File | Directory accanto all'eseguibile | Chiave |
| --- | --- | --- | --- |
| `64` | `Kroko-IT-Community-64-L-Streaming-001.data` | `models/kroko/` | Non richiesta |
| `128` | `Kroko-IT-Community-128-L-Streaming-001.data` | `models/kroko/` | Non richiesta |
| `pro32` | `Kroko-IT-Pro-32-L-Streaming-001.data` | `models/kroko-it/pro-32/` | Richiesta |

I file Community provengono da [Banafo/Kroko-ASR](https://huggingface.co/Banafo/Kroko-ASR); Pro da `https://download.kroko.ai/models/`. I pesi vengono scaricati al primo utilizzo del modello selezionato e conservati in formato `.data`.

Il download avviene in un file temporaneo, con cancellazione legata alla sessione e limite di 512 MiB. Il loader verifica dimensioni, completezza e intestazione del contenitore; per Community confronta anche SHA-256 con il valore fissato nel catalogo. Il file viene reso disponibile solo dopo i controlli. Un record `.verified` conserva dimensioni e hash del download per il riutilizzo della cache. Per Pro non è fissato un checksum ufficiale nel catalogo: l'hash registrato descrive il file ricevuto, mentre l'intestazione ne verifica il tipo di licenza.

## Processo e audio

Il pacchetto contiene il runtime in `kroko-pro/`, incluso `kroko-onnx-online-websocket-server.exe` e le DLL della stessa build. L'installer Microsoft `vc_redist.x64.exe` non viene distribuito: se sul PC manca il runtime Visual C++, installare [Microsoft Visual C++ Redistributable x64](https://aka.ms/vc14/vc_redist.x64.exe) dal sito ufficiale. L'installazione è di sistema e va eseguita una sola volta. Il nome della directory è condiviso anche dai modelli Community.

All'avvio del riconoscimento l'applicazione legge la configurazione, rende disponibile il modello, sceglie una porta locale e avvia il server. La build distribuita ascolta soltanto su `127.0.0.1`. Lo stop chiude lo stream di riconoscimento, non il processo. Il modello rimane residente fino alla chiusura dell'applicazione; al nuovo avvio viene riutilizzato se modello, soglie, licenza Pro, hotword e contenuto/presenza di parameters.json sono invariati. Altrimenti il processo precedente viene chiuso e ricreato. Un errore di trasporto invalida il processo. La memoria del modello resta occupata anche a riconoscimento fermo.

Il browser acquisisce il microfono dell'Interprete e invia PCM16 mono a 16 kHz tramite Wails. Il backend converte i campioni in float32 per Kroko e restituisce eventi `ready`, `interim` e `final`. Il testo finale conserva gli spazi prodotti dal motore, necessari per ricomporre parole e comandi vocali divisi fra segmenti.

Per il singolo flusso locale LS.DIT imposta `--max-batch-size=1` e `--warm-up=5`. Il warm-up esegue inferenze preliminari su feature sintetiche prima di accettare il riconoscimento, non secondi di audio. Il file opzionale `config/parameters.json` permette di modificare questi valori e sperimentare altri argomenti del runtime al successivo avvio; vedere [configuration.md](configuration.md).

Le soglie di endpoint sono condivise tra Community e Pro e provengono da `config/kroko.json`. Il cambio di modello o soglia ha effetto all'avvio successivo del riconoscimento.

## Vocabolario e hotword

All'avvio del modello LS.DIT recupera il vocabolario e lo conserva in `<modello>.data.vocabulary.json`, accanto all'archivio. La cache comprende dimensione, data di modifica e SHA-256 del modello. Per Community la tabella token/ID viene letta direttamente dal `.data`; per Pro viene esportata dal runtime con `--export-tokens`, usando la chiave e il normale controllo della licenza. L'esportazione è un processo monouso. Non servono Python o SentencePiece.

Le hotword intervengono nella decodifica, prima dei comandi vocali e della formattazione dei sottotitoli. Il testo viene normalizzato in Unicode NFC preservando maiuscole e minuscole; il marcatore `▁` rappresenta i confini di parola quando previsto dal vocabolario. Il metodo opzionale `greedy` sceglie da sinistra a destra il token valido più lungo e produce una sequenza quando completa tutta l'espressione. Se si blocca, riparte dall'intera frase con la programmazione dinamica: fino a tre scomposizioni ordinate per numero di token, somma degli ID e ordine lessicografico. Il fallback è segnalato in **Stato modello**. Il metodo predefinito **Dinamico** (`dynamic`) usa direttamente questa ricerca; la scelta esplicita di `greedy` in `config/hotwords.json` resta valida.

Questa scelta riguarda il codice Go e usa lo stesso runtime C++ già distribuito. Senza il tokenizer originale le sequenze rimangono un'approssimazione: i test di generazione e caricamento non dimostrano un miglioramento dell'accuratezza sull'audio.

Per una lista non vuota con sequenze utilizzabili, l'applicazione prepara un file temporaneo e passa al runtime `--decoding-method=modified_beam_search`, `--modeling-unit=tokens`, `--hotwords-file`, `--hotwords-score` e `--hotwords-report-file`. Il report JSON deve confermare il numero di sequenze caricate dal decoder. La sezione **Stato modello** mostra il risultato e le espressioni non rappresentabili. I file temporanei della sessione vengono eliminati alla chiusura del processo.

Le voci senza bias specifico usano il globale. Per le altre, ogni alternativa tokenizzata termina con `:SCORE`, anche quando il valore è negativo. Il punteggio è per token e sostituisce il globale per quella voce. Un override zero viene escluso dal file generato, perché il runtime interpreta `:0` come eredità del globale. Lo stato riporta il bias selezionato e la disattivazione; non misura il contributo contestuale totale durante il riconoscimento.

I pesi non sono completamente indipendenti quando le sequenze condividono un prefisso: il [grafo contestuale della versione Kroko utilizzata](https://github.com/kroko-ai/kroko-onnx/blob/f572b3b9494bef692142e05f3e1f0120845109b5/sherpa-onnx/csrc/context-graph.cc) conserva il massimo peso sugli archi comuni. Una frase con bias negativo può quindi ricevere anche contributi positivi dai token condivisi con una voce favorita. Per una prova come `Unione Ciechi`/`Unione Cechi`, ha senso favorire la frase corretta e penalizzare inizialmente la sola parola errata, rispettando la grafia effettivamente prodotta. Il risultato va verificato sullo stesso audio: un bias negativo non è un divieto assoluto.

Lista, bias globali e specifici e metodo sono salvati insieme in `config/hotwords.json` e riletti a ogni avvio. Il salvataggio durante il riconoscimento lascia attivo il decoder con le impostazioni precedenti; occorre interrompere e riavviare il riconoscimento per applicarle. **Sospendi invio** non ricarica il modello. Una lista vuota o interamente disattivata tramite zero esclude il bias gestito dall'editor. [configuration.md](configuration.md) descrive i file e i controlli.

## Chiave Pro

La chiave si inserisce nel Setup ed è conservata soltanto in `config/kroko-pro.key`. L'applicazione la passa al processo esclusivamente quando il modello selezionato è Pro. Community non richiede né usa questo file.

La chiave è salvata in chiaro e viene passata al server tramite l'argomento `--key`; va esclusa da repository, archivi distribuiti e segnalazioni di problemi. La validità della licenza viene verificata dal runtime Kroko.

## Build del runtime

Il [workflow applicativo](../.github/workflows/windows-prototype.yml) importa il runtime Windows x64 già compilato dalla prerelease dit-asrlib [`kroko-pro-1.12.9-hotwords-724f9d99a9f6`](https://github.com/bilo1967/dit-asrlib/releases/tag/kroko-pro-1.12.9-hotwords-724f9d99a9f6). L'archivio `Kroko-Pro-Windows-runtime-1.12.9-hotwords.tar.gz` è verificato contro questo SHA-256 fissato nel workflow:

```text
7d559f58cc9073d791cd4850aa608411c30acdafc26c5b23c968b355306ab6fd
```

La [patch del runtime](https://github.com/bilo1967/DIT.tafono/blob/f1fb6dd165bfc2bdf2d512ef2e70b774e00c6a1c/scripts/kroko-hotwords.patch) aggiunge esportazione dei token, sequenze precompilate e report del decoder, mantenendo il vincolo loopback. Il precedente [workflow di compilazione del runtime](../.github/workflows/kroko-pro-runtime.yml) rimane per la build storica senza queste estensioni; il suo archivio non sostituisce quello richiesto dalle hotword.

Il workflow applicativo conserva le DLL del runtime, esclude l'installer Visual C++ ed esegue smoke test reali Community con e senza hotword. Il modello e la cache creati dai test vengono rimossi prima dell'upload. La distribuzione non contiene modelli né chiavi. Le [attribuzioni](../licenses/KROKO-ATTRIBUTION.txt) accompagnano il pacchetto; per termini e licenze consultare le fonti dei rispettivi componenti.

Riferimenti tecnici: [kroko-onnx](https://github.com/kroko-ai/kroko-onnx), [documentazione on-premise](https://docs.kroko.ai/on-premise/), [procedura di verifica](../TESTING.md).
