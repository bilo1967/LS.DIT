# Configurazione di LS.DIT

Tutti i file di configurazione risiedono in `config/` accanto a `LS.DIT.exe`. Le configurazioni di base mancanti vengono create all'avvio; quelle presenti vengono conservate. Il file delle hotword viene creato al primo salvataggio. Un JSON presente ma non valido viene segnalato, senza sostituirlo con i valori iniziali. La cartella dell'applicazione deve essere scrivibile. Per trasferire le impostazioni copiare `config/`, tenendo conto delle credenziali che può contenere e dei dispositivi audio disponibili sul nuovo PC.

## Rete: signaling.json

```json
{
  "host": "0.peerjs.com",
  "port": 443,
  "path": "/",
  "secure": true,
  "iceServers": [
    {"urls": "stun:stun.l.google.com:19302"},
    {"urls": "stun:stun1.l.google.com:19302"}
  ]
}
```

Il Setup permette di cambiare server PeerJS, porta, percorso, TLS e lista ICE. Un server TURN può aggiungere `username` e `credential` alla voce con `urls`. La configurazione accetta al massimo 12 server ICE. Le modifiche alla rete valgono dalla connessione successiva.

Le credenziali sono memorizzate in chiaro. Non distribuire `signaling.json` con credenziali riservate e non inserire il segreto condiviso del server TURN nel client.

## Preferenze: preferences.json

```json
{
  "common": {"role": "interpreter"},
  "interpreter": {
    "outputDeviceId": "",
    "microphoneId": ""
  },
  "room": {
    "inputDeviceId": "",
    "hideProjectionTitlebar": false,
    "projectionAlwaysOnTop": false,
    "subtitleTransparency": 0
  }
}
```

| Campo | Significato |
| --- | --- |
| `common.role` | `interpreter` oppure `room` |
| `interpreter.outputDeviceId` | Cuffie o uscita audio della Sala ascoltata dall'Interprete |
| `interpreter.microphoneId` | Microfono locale usato da Kroko |
| `interpreter.voiceEditorTab` | Ultima scheda dell'editor: `voiceCommands` (predefinita) oppure `hotWords`; ricordata anche al riavvio |
| `room.inputDeviceId` | Ingresso audio trasmesso all'Interprete |
| `room.hideProjectionTitlebar` | Nasconde la cornice nativa e il bordo DWM della proiezione |
| `room.projectionAlwaysOnTop` | Mantiene la proiezione in primo piano |
| `room.subtitleTransparency` | Trasparenza dello sfondo testuale, da 0 (opaco) a 100 (invisibile) |
| `room.projection` | Geometria opzionale: `x`, `y`, `width`, `height` |

Una stringa vuota seleziona il dispositivo predefinito. Il cambio del microfono dell'Interprete riavvia il riconoscitore se attivo; il cambio dell'ingresso della Sala sostituisce la traccia audio senza disconnettere.

La geometria viene salvata dopo spostamenti/ridimensionamenti con un breve ritardo e alla chiusura dell'applicazione. Se cambia la disposizione dei monitor, a programma chiuso si può eliminare il campo `room.projection` per tornare alla posizione iniziale. La trasparenza riguarda soltanto il testo. Tema e dimensione del carattere sono controlli della finestra e non campi persistenti di questo file.

La finestra di lettura dell'Interprete conserva posizione, dimensioni e dimensione del carattere mentre viene nascosta e riaperta nella stessa esecuzione. Queste regolazioni rimangono in memoria; non aggiungono campi a `preferences.json`. La finestra usa lo stile chiaro dell'interfaccia principale, con cornice e permanenza in primo piano.

## Modello e segmentazione: kroko.json

```json
{
  "model": "64",
  "rule1MinTrailingSilence": 0.25,
  "rule2MinTrailingSilence": 0.125,
  "rule3MinUtteranceLength": 10
}
```

Il Setup seleziona `64` (Community 64-L, predefinito), `128` (Community 128-L) o `pro32` (Pro 32-L). Le tre soglie sono espresse in secondi, devono essere maggiori di zero e non superiori a 120, e valgono per tutti i modelli.

| Soglia | Effetto |
| --- | --- |
| `rule1MinTrailingSilence` | Silenzio che conclude un segmento senza parole riconosciute |
| `rule2MinTrailingSilence` | Silenzio che conclude un segmento contenente parole |
| `rule3MinUtteranceLength` | Durata che forza la chiusura del segmento anche senza una pausa sufficiente |

Soglie più brevi anticipano la finalizzazione ma possono frammentare la frase; non aumentano la velocità di inferenza. Per modificarle, interrompere il riconoscimento, salvare un JSON valido e avviarlo nuovamente. Le impostazioni vengono rilette a ogni avvio del riconoscitore.

La chiave Pro è separata in `config/kroko-pro.key`. Il campo del Setup accetta 64 caratteri alfanumerici; lasciarlo vuoto conserva la chiave presente. Community funziona senza chiave. Non condividere il file della chiave.

## Comandi vocali: voice-commands.json

Il file è un array di oggetti con `t` (espressione pronunciata) e `r` (sostituzione):

```json
[
  {"t": "a capo", "r": "\n"},
  {"t": "punto fermo", "r": ". "},
  {"t": "lettera maiuscola", "r": "#M"},
  {"t": "virgolette apri", "r": " “"},
  {"t": "virgolette chiudi", "r": "”"}
]
```

L'applicazione fornisce un dizionario iniziale, modificabile nella scheda **Comandi vocali** aperta dal pulsante **Comandi vocali / hotwords**. Gli spazi nelle sostituzioni sono significativi; `\n` rappresenta un ritorno a capo nel JSON e nell'editor. `#M` rende maiuscola la lettera successiva. Sono ammesse fino a 300 voci, con espressioni non vuote di massimo 160 byte e sostituzioni di massimo 300 byte.

Le sostituzioni che corrispondono esattamente a una delle seguenti chiavi sono comandi operativi, non testo da inserire:

| Espressione iniziale | Sostituzione | Azione |
| --- | --- | --- |
| pulisci sottotitoli | `%CLS%` | Cancella i sottotitoli e il testo precedente al comando, anche durante la pausa |
| sospendi invio | `%PAUSE%` | Sospende la pubblicazione dopo il testo precedente, senza fermare il riconoscimento |
| riprendi invio | `%RESUME%` | Riprende la pubblicazione dal testo successivo, senza recuperare quello sospeso |

Le espressioni sono modificabili e si possono associare più espressioni alla stessa azione. I comandi vengono elaborati sui risultati definitivi prima delle sostituzioni testuali, anche durante la pausa; ripetere una richiesta di pausa o ripresa già soddisfatta non cambia lo stato. Il viewer privato mostra un avviso durante la pausa e suggerisce le espressioni associate a `%RESUME%` oppure il pulsante di ripresa. La cancellazione durante la pausa aggiorna l'avviso senza riattivare la trasmissione.

Il dizionario iniziale include queste tre voci. All'apertura viene aggiornato anche il precedente dizionario originale non modificato; per un dizionario personalizzato, aggiungere le associazioni dall'editor e salvare. I dizionari intenzionalmente vuoti sono conservati.

## Hotwords: hotwords.json

`config/hotwords.json` contiene la lista, il bias globale e il metodo di tokenizzazione. La lista è condivisa dai modelli; le sequenze di token vengono ricavate dal vocabolario del modello effettivamente avviato. In assenza del file, l'applicazione usa una lista vuota, bias 1,5 e metodo `dynamic`.

```json
{
  "boost": 1.5,
  "tokenization": "dynamic",
  "entries": [
    {"text": "Roberto Celo"},
    {"text": "Unione Ciechi"},
    {"text": "Cechi", "bias": -0.5},
    {"text": "cechi", "bias": -0.5},
    {"text": "Fiadda"},
    {"text": "Fiat", "bias": -0.5},
    {"text": "Callipo", "bias": 3},
    {"text": "Calippo", "bias": -2}
  ]
}
```

L'array `entries` è obbligatorio (anche vuoto). Ogni bias specifico sostituisce il globale e deve essere finito, tra −5 e 5. Una voce senza bias eredita `boost`; **0** esclude soltanto quella voce dal decoder. Il testo e il suo bias sono salvati insieme. Il confronto delle espressioni usa NFC e spazi singoli, preservando maiuscole e minuscole. I valori nell'esempio sono una possibile prova, non una taratura verificata sul riconoscimento. Il vecchio formato a due file non viene importato: sostituire il vecchio JSON con quello nuovo oppure rimuoverlo per ripartire da una lista vuota. Il file temporaneo tokenizzato destinato a Kroko resta separato dalla configurazione.


`tokenization` accetta `greedy` e `dynamic`; se manca, anche in un file precedente, viene usato `dynamic`. Il primo sceglie il token valido più lungo da sinistra a destra. Se completa la frase produce una sola sequenza; altrimenti riprova l'intera frase con la programmazione dinamica, fino a tre alternative. `dynamic` usa direttamente il metodo **Dinamico**. **Stato modello** mostra **Longest match** oppure **Dinamico** e segnala i fallback. Entrambi preservano normalizzazione NFC, maiuscole/minuscole e convenzioni di spazi e `▁`.

Per un confronto, impostare `"tokenization":"greedy"` nello stesso JSON, poi interrompere e riavviare il riconoscimento. Per tornare al default usare `dynamic`. La scelta non ha un controllo nell'interfaccia e viene conservata quando l'editor salva lista e bias. Cambiare metodo non modifica la lista né il bias e non forza un riavvio del motore.

Nella scheda **Hotwords**, **+ Aggiungi** inserisce una riga; **INVIO** nel testo o nel bias di una voce compilata mantiene aperto l'editor e passa a una nuova riga. Il campo bias accanto al testo è facoltativo: vuoto usa il globale, positivo favorisce, negativo penalizza, 0 disattiva la voce. Espressioni duplicate con bias diversi vengono segnalate prima del salvataggio. **Elimina** rimuove la voce selezionata e il suo bias; **Cancella tutte** svuota la lista in corso di editing. Queste operazioni diventano persistenti con **Salva e chiudi**, comune alle due schede; **Annulla** scarta le modifiche. L'editor riapre l'ultima scheda utilizzata, anche dopo il riavvio dell'applicazione. Lo slider globale va da 0,1 a 5, con passo 0,1 e valore iniziale 1,5. Una lista vuota o con tutte le voci a zero disattiva le hotword. L'avviso dello slider è:

> Un valore alto dà più priorità alle voci, ma rischia di modificare il riconoscimento di parole simili o determinare allucinazioni

Il salvataggio non interrompe un riconoscimento attivo. Le nuove hotword e i bias entrano in uso al prossimo **Avvia riconoscimento**, anche quando si è cambiato modello. **Sospendi invio** non ricarica il decoder. **Stato modello** distingue le impostazioni salvate in attesa dal report del processo attivo o dell'ultimo avvio; mostra vocabolario, bias di ogni voce, voci disattivate, sequenze generate, parole non rappresentabili e conferma del caricamento. L'estrazione del vocabolario e il report richiedono l'avvio del modello: il solo salvataggio non scarica o avvia Kroko.

## Parametri avanzati del runtime: parameters.json

Il file facoltativo `config/parameters.json` permette di sperimentare opzioni CLI senza ricompilare. Anche in assenza del file, LS.DIT usa:

```json
{
  "--max-batch-size": 1,
  "--warm-up": 5
}
```

Le opzioni presenti sostituiscono i rispettivi default, quelle assenti li conservano. Sono ammessi valori JSON numerici, booleani o stringhe, con nomi canonici CLI in minuscolo e trattini. Ogni opzione diventa un argomento `--nome=valore`, senza shell. Il warm-up ammette interi da 0 a 99; il batch size interi positivi. Il file viene letto a ogni avvio del riconoscimento e non è modificato dal Setup.

Non sono sovrascrivibili le opzioni gestite dall'applicazione: modello, licenza, porta, indirizzi di ascolto, configurazioni CLI secondarie, formato audio, segmentazione, decoder e gestione delle hotword, esportazione dei token e stampa degli argomenti. Un JSON non valido o un'opzione riservata impedisce l'avvio e produce un errore, senza modificare il file. Le altre opzioni sono demandate alla validazione del runtime e non tutte le combinazioni sono necessariamente compatibili. Il file storico sotto `kroko-pro/` non viene letto.

Dettagli su cache, tokenizzazione e decoder in [kroko.md](kroko.md).

## Log e diagnostica facoltativi

La raccolta dei log operativi richiede `logs/` e quella della diagnostica Kroko richiede `debug/`, accanto all'eseguibile. Gli errori JavaScript costituiscono un'eccezione: LS.DIT crea `debug/` quando deve scrivere `js-errors.log`.

| Cartella/file | Contenuto |
| --- | --- |
| `logs/YYYYMMDD-HHMMSS-interpreter.log` o `-room.log` | Registro per ruolo e sessione, inclusi dettagli tecnici; un suffisso evita collisioni di nome |
| `debug/kroko-final-segments.txt` | Segmenti definitivi grezzi, uno per riga, prima di comandi vocali e formattazione |
| `debug/kroko-debug.jsonl` | Eventi ASR e snapshot/comandi consegnati al canale dati |
| `debug/js-errors.log` | Errori JavaScript del frontend, anche durante l'avvio; il file viene creato al primo errore |

I segmenti grezzi conservano spazi iniziali e finali. Backslash e ritorni a capo interni vengono rappresentati con escape, così ogni risultato resta su una riga. I file in `debug/` vengono accodati tra sessioni; rinominarli prima di una prova consente di separarne i risultati.

Il JSONL include `asr-interim`, `asr-final` e `outgoing`. Gli eventi `outgoing` contengono lo snapshot cumulativo trasmesso: questo è il formato del protocollo, non una riga duplicata nel registro visibile. Non vengono registrati campioni audio.

Per disabilitare log operativi e diagnostica Kroko, chiudere l'applicazione e rimuovere o rinominare le cartelle. Un successivo errore JavaScript può ricreare `debug/`. **Pulisci** nel registro svuota solo il contenuto in memoria e non cancella i file. Log e diagnostica possono contenere testo riservato: verificarli prima di condividerli.
