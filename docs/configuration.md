# Configurazione LS.DIT

LS.DIT è portable: tutti i file JSON risiedono nella directory `config/` accanto a `LS.DIT.exe`. I file mancanti vengono creati al primo avvio; quelli presenti non vengono sovrascritti.

## preferences.json

Preferenze condivise e specifiche dei due ruoli:

```json
{
  "common": { "role": "interpreter" },
  "interpreter": {
    "outputDeviceId": "",
    "microphoneId": ""
  },
  "room": {
    "inputDeviceId": "",
    "hideProjectionTitlebar": false,
    "projectionAlwaysOnTop": false,
    "subtitleTransparency": 0,
    "projection": { "x": 100, "y": 100, "width": 960, "height": 240 }
  }
}
```

`room.subtitleTransparency` è la trasparenza percentuale (0 = sfondo opaco, 100 = sfondo completamente trasparente), applicata soltanto ai sottotitoli testuali. Con la barra del titolo nascosta viene disabilitato anche il bordo grafico DWM per ottenere una finestra frameless trasparente.

`room.projection` è opzionale: compare dopo il primo spostamento/ridimensionamento della finestra di proiezione. Il valore viene salvato automaticamente (con ritardo per evitare scritture continue) e ripristinato alla successiva apertura. Se cambia la disposizione dei monitor, è possibile eliminarlo per tornare alla posizione iniziale.

## kroko.json

```json
{
  "model": "64",
  "rule1MinTrailingSilence": 0.25,
  "rule2MinTrailingSilence": 0.125,
  "rule3MinUtteranceLength": 10
}
```

`model` può valere `64` (Community 64-L, predefinito), `128` oppure `pro32`. Le soglie sono in secondi e valgono sia per i modelli Community sia per Pro. Si applicano al prossimo avvio del riconoscimento.

## Altri file

- `signaling.json`: PeerJS e server STUN/TURN.
- `voice-commands.json`: sostituzioni vocali.
- `kroko-pro.key`: chiave locale del modello Pro, da proteggere.

## Log opzionali

LS.DIT non crea automaticamente le directory `logs/` e `debug/`.

- Creare `logs/` accanto all'eseguibile per registrare gli eventi del pannello (compresi i dettagli tecnici), con un file per ruolo e sessione: `YYYYMMDD-HHMMSS-interpreter.log` oppure `YYYYMMDD-HHMMSS-room.log`. In caso di collisione si aggiunge un suffisso numerico.
- Creare `debug/` accanto all'eseguibile per la diagnostica dettagliata di Kroko: `kroko-debug.jsonl` (ipotesi ASR e pacchetti inviati) e `kroko-final-segments.txt` (segmenti grezzi). I file vengono accodati fra le sessioni.

Le cartelle vengono controllate quando si scrive: non serve modificarne le impostazioni. Eliminandole o rinominandole a programma chiuso, la raccolta viene disabilitata. Attenzione: sia i log ordinari sia quelli di debug possono contenere testo riservato pronunciato durante la conferenza; non pubblicarli.

Il formato precedente di `preferences.json` non viene migrato.

L'opzione **Sottotitoli in primo piano** imposta il livello sempre-in-primo-piano della finestra di proiezione ed è salvata in `room.projectionAlwaysOnTop`.

I comandi predefiniti usano le virgolette tipografiche: `virgolette apri` → ` “` e `virgolette chiudi` → `”`. I due valori precedenti, se invariati, vengono aggiornati in memoria al caricamento. Gli spazi dopo i delimitatori di apertura e prima di quelli di chiusura sono eliminati nella trascrizione.
