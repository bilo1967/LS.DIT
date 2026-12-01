# Configurazione di LS.DIT

Tutti i file di configurazione risiedono in `config/` accanto a `LS.DIT.exe`. I file JSON mancanti vengono creati all'avvio; quelli presenti vengono conservati. Un JSON presente ma non valido viene segnalato, senza sostituirlo con i valori iniziali. La cartella dell'applicazione deve essere scrivibile. Per trasferire le impostazioni copiare `config/`, tenendo conto delle credenziali che può contenere e dei dispositivi audio disponibili sul nuovo PC.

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
| `room.inputDeviceId` | Ingresso audio trasmesso all'Interprete |
| `room.hideProjectionTitlebar` | Nasconde la cornice nativa e il bordo DWM della proiezione |
| `room.projectionAlwaysOnTop` | Mantiene la proiezione in primo piano |
| `room.subtitleTransparency` | Trasparenza dello sfondo testuale, da 0 (opaco) a 100 (invisibile) |
| `room.projection` | Geometria opzionale: `x`, `y`, `width`, `height` |

Una stringa vuota seleziona il dispositivo predefinito. Il cambio del microfono dell'Interprete riavvia il riconoscitore se attivo; il cambio dell'ingresso della Sala sostituisce la traccia audio senza disconnettere.

La geometria viene salvata dopo spostamenti/ridimensionamenti con un breve ritardo e alla chiusura dell'applicazione. Se cambia la disposizione dei monitor, a programma chiuso si può eliminare il campo `room.projection` per tornare alla posizione iniziale. La trasparenza riguarda soltanto il testo. Tema e dimensione del carattere sono controlli della finestra e non campi persistenti di questo file.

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

L'applicazione fornisce un dizionario iniziale e una finestra **Comandi vocali** per modificarlo. Gli spazi nelle sostituzioni sono significativi; `\n` rappresenta un ritorno a capo nel JSON e nell'editor. `#M` rende maiuscola la lettera successiva. Sono ammesse fino a 300 voci, con espressioni non vuote di massimo 160 byte e sostituzioni di massimo 300 byte.

## Log e diagnostica facoltativi

Le cartelle `logs/` e `debug/` vanno create dall'utente accanto all'eseguibile. LS.DIT non le crea automaticamente.

| Cartella/file | Contenuto |
| --- | --- |
| `logs/YYYYMMDD-HHMMSS-interpreter.log` o `-room.log` | Registro per ruolo e sessione, inclusi dettagli tecnici; un suffisso evita collisioni di nome |
| `debug/kroko-final-segments.txt` | Segmenti definitivi grezzi, uno per riga, prima di comandi vocali e formattazione |
| `debug/kroko-debug.jsonl` | Eventi ASR e snapshot/comandi consegnati al canale dati |

I segmenti grezzi conservano spazi iniziali e finali. Backslash e ritorni a capo interni vengono rappresentati con escape, così ogni risultato resta su una riga. I file in `debug/` vengono accodati tra sessioni; rinominarli prima di una prova consente di separarne i risultati.

Il JSONL include `asr-interim`, `asr-final` e `outgoing`. Gli eventi `outgoing` contengono lo snapshot cumulativo trasmesso: questo è il formato del protocollo, non una riga duplicata nel registro visibile. Non vengono registrati campioni audio.

Per disabilitare la raccolta, chiudere l'applicazione e rimuovere o rinominare le cartelle. **Pulisci** nel registro svuota solo il contenuto in memoria e non cancella i file. Log e diagnostica possono contenere testo riservato: verificarli prima di condividerli.
