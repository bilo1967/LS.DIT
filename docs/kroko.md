# Kroko: modelli e runtime locale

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

All'avvio del riconoscimento l'applicazione legge la configurazione, rende disponibile il modello, sceglie una porta locale e avvia il server. La build distribuita ascolta soltanto su `127.0.0.1`. Il processo termina alla chiusura della sessione di riconoscimento; non rimane residente tra uno stop e un nuovo avvio.

Il browser acquisisce il microfono dell'Interprete e invia PCM16 mono a 16 kHz tramite Wails. Il backend converte i campioni in float32 per Kroko e restituisce eventi `ready`, `interim` e `final`. Il testo finale conserva gli spazi prodotti dal motore, necessari per ricomporre parole e comandi vocali divisi fra segmenti.

Le soglie di endpoint sono condivise tra Community e Pro e provengono da `config/kroko.json`. Il cambio di modello o soglia ha effetto all'avvio successivo del riconoscimento.

## Chiave Pro

La chiave si inserisce nel Setup ed è conservata soltanto in `config/kroko-pro.key`. L'applicazione la passa al processo esclusivamente quando il modello selezionato è Pro. Community non richiede né usa questo file.

La chiave è salvata in chiaro e viene passata al server tramite l'argomento `--key`; va esclusa da repository, archivi distribuiti e segnalazioni di problemi. La validità della licenza viene verificata dal runtime Kroko.

## Build del runtime

Il [workflow dedicato](../.github/workflows/kroko-pro-runtime.yml) compila il runtime Windows dal commit upstream `f572b3b9494bef692142e05f3e1f0120845109b5` con supporto Pro e applica il vincolo loopback. Pubblica i binari e il loro checksum nella release `kroko-pro-runtime-1.12.9-windows-x64-loopback`.

Il workflow del runtime esclude l'installer Visual C++ e quello applicativo lo elimina anche dagli archivi preesistenti, senza rimuovere le DLL effettivamente richieste dal server.

Il [workflow applicativo](../.github/workflows/windows-prototype.yml) riutilizza questo archivio, ne controlla SHA-256 e lo include nel pacchetto. La distribuzione non contiene modelli né chiavi. Le [attribuzioni](../licenses/KROKO-ATTRIBUTION.txt) accompagnano il pacchetto; per termini e licenze consultare le fonti dei rispettivi componenti.

Riferimenti tecnici: [kroko-onnx](https://github.com/kroko-ai/kroko-onnx), [documentazione on-premise](https://docs.kroko.ai/on-premise/), [procedura di verifica](../TESTING.md).
