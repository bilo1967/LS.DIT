# LS.DIT — Live Subtitles DIT

LS.DIT è un'applicazione portatile per Windows per la sottotitolazione dal vivo e il respeaking a distanza. Collega due postazioni: **Interprete**, che produce i sottotitoli e ascolta l'audio dell'evento, e **Sala**, che invia l'audio e proietta i sottotitoli. La chat consente ai due operatori di comunicare durante la sessione.

| Modalità | Dall'Interprete alla Sala | Dalla Sala all'Interprete |
| --- | --- | --- |
| Riconoscimento integrato | Testo definitivo riconosciuto localmente con Kroko | Audio dell'ingresso selezionato |
| Riconoscimento esterno | Video di una finestra scelta dall'operatore | Audio dell'ingresso selezionato |

## Avvio rapido

1. Scarica l'artefatto **LS.DIT-Windows-amd64** dall'ultima esecuzione riuscita di [Windows](https://github.com/bilo1967/LS.DIT/actions/workflows/windows-prototype.yml). Estrai tutto in una cartella scrivibile su ciascun PC, mantenendo `LS.DIT.exe`, `kroko-pro/` e `licenses/` insieme.
2. Avvia `LS.DIT.exe` e scegli il ruolo. È richiesto Microsoft WebView2; se il runtime Kroko segnala DLL Visual C++ mancanti, installa [Microsoft Visual C++ Redistributable x64](https://aka.ms/vc14/vc_redist.x64.exe) dal sito Microsoft. L'installer non è incluso nel pacchetto.
3. Nell'Interprete, apri **Setup** e scegli cuffie e microfono. Per il riconoscimento integrato scegli anche il modello Kroko.
4. Premi **Riconoscimento voc. integrato**, quindi **Avvia riconoscimento**; oppure **Ric. vocale esterno (condividi finestra)** e seleziona la finestra dell'applicazione di sottotitolazione. La finestra da condividere deve essere aperta e non ridotta a icona.
5. Comunica il PIN a sei cifre alla Sala. Nella Sala scegli l'ingresso audio, inserisci il PIN e premi **Connettiti**.
6. Verifica audio, chat e proiezione. Per terminare, premi **Disconnettiti** e conferma.

La Sala può cambiare ingresso audio durante la sessione. L'Interprete può cambiare cuffie e, in modalità esterna, sostituire o interrompere la finestra condivisa mantenendo il collegamento. In modalità integrata, cambiare microfono riavvia il riconoscitore conservando i sottotitoli; cambiare modello ha effetto al successivo avvio del riconoscimento.

## Riconoscimento integrato

Il Setup propone i modelli italiani **Community 64-L** (predefinito), **Community 128-L** e **Pro 32-L**. Tutti usano lo stesso loader dei file `.data` e lo stesso server Kroko locale, limitato a `127.0.0.1`. Solo Pro richiede una chiave, inserita nel Setup e conservata in `config/kroko-pro.key`.

I pesi non sono inclusi nel pacchetto: il modello selezionato viene scaricato e verificato al primo utilizzo, poi conservato in `models/`. L'inferenza usa il microfono dell'Interprete e avviene sul PC. Il server viene avviato con il riconoscimento e arrestato al termine. Dettagli su modelli, cache e runtime: [Kroko](docs/kroko.md).

I risultati provvisori compaiono solo nel registro dell'Interprete; la Sala riceve il testo definitivo. I **Comandi vocali** permettono di sostituire espressioni pronunciate con punteggiatura, testo e ritorni a capo. Le correzioni di punteggiatura e dei comandi completati in segmenti successivi aggiornano i sottotitoli già visualizzati.

- **Pulisci sottotitoli** svuota il testo condiviso senza fermare il riconoscimento.
- **Sospendi invio** lascia attivo il riconoscimento ma esclude dall'invio i segmenti pronunciati durante la sospensione. **Riprendi invio** prosegue con i segmenti successivi.
- **Interrompi riconoscimento** libera il microfono e arresta il motore locale; chat e collegamento con la Sala rimangono disponibili.

Le azioni di pulizia, pausa e ripresa possono essere eseguite anche pronunciando **pulisci sottotitoli**, **sospendi invio** e **riprendi invio**. Nell'editor dei comandi vocali corrispondono rispettivamente a `%CLS%`, `%PAUSE%` e `%RESUME%`; le espressioni sono personalizzabili. I comandi non entrano nei sottotitoli, vengono elaborati sui risultati definitivi e restano disponibili durante la pausa. Il dizionario originale non modificato viene aggiornato automaticamente; nei dizionari personalizzati aggiungere le associazioni desiderate dall'editor.

### Lettura dei sottotitoli per l'Interprete

L'icona all'estrema destra della barra del riconoscimento apre una finestra di lettura indipendente, con cornice, spostabile, ridimensionabile e sempre in primo piano. Mostra il testo definitivo destinato alla Sala, conservando ritorni a capo e correzioni dei segmenti precedenti. I pulsanti **A− / A+**, sempre visibili nell'angolo superiore destro dell'area del testo, regolano la dimensione del carattere senza occupare una barra separata; lo stile chiaro è quello dell'interfaccia principale.

Durante la pausa il testo rimane fermo e compare un avviso privato, in corpo e colore differenti, con le espressioni di ripresa configurate o il riferimento al pulsante **Riprendi invio**. **Pulisci sottotitoli** svuota entrambe le visualizzazioni anche durante la pausa e aggiorna l'avviso senza riattivare l'invio. Alla ripresa l'avviso scompare; le frasi pronunciate mentre l'invio è sospeso restano escluse. La **X** nasconde la finestra e aggiorna l'icona: riaprendola si ritrovano testo e regolazioni. Stop e disconnessione conservano l'ultimo testo; una nuova sessione integrata riparte dal testo vuoto. Cambiare ruolo nasconde la finestra; chiudere l'applicazione chiude anche la finestra di lettura.

### Hotwords

Il pulsante **Comandi vocali / hotwords** apre l'editor a due schede. **Hotwords** permette di indicare nomi, sigle o brevi espressioni da favorire o scoraggiare durante il riconoscimento Kroko. Ogni riga contiene un'espressione e un bias facoltativo; **+ Aggiungi**, **Elimina** e **Cancella tutte** modificano la lista in corso di editing. **INVIO** passa alla riga successiva senza chiudere. Solo **Salva e chiudi** conserva le modifiche; **Annulla** le scarta. L'editor ricorda l'ultima scheda utilizzata anche al riavvio.

Il **Bias globale** va da 0,1 a 5, con passo 0,1 e valore iniziale 1,5. Un campo bias vuoto eredita il globale; un valore specifico tra **−5 e 5** lo sostituisce per quella voce. Positivo favorisce, negativo penalizza, **0** disattiva la voce senza cancellarla. Per esempio, si può favorire `Unione Ciechi` e provare una lieve penalità su `Cechi` o `cechi`, secondo la grafia trascritta. Maiuscole e minuscole sono distinte. Una lista vuota o con tutte le voci a zero disattiva le hotword. Valori elevati possono alterare parole simili o produrre allucinazioni; una penalità non garantisce l'esclusione di una parola.

Le hotword salvate si applicano al prossimo **Avvia riconoscimento**. Durante una conferenza il salvataggio non riavvia Kroko: per applicare le modifiche premere **Interrompi riconoscimento**, poi **Avvia riconoscimento**. **Sospendi invio** mantiene il motore attivo e non ricarica la lista. **Stato modello** distingue le impostazioni in attesa dal report del riconoscimento attivo o dell'ultimo avvio, comprese sequenze caricate e parole non rappresentabili. Le hotword aiutano il decoder ma non garantiscono la trascrizione desiderata.

La tokenizzazione predefinita **Dinamico** cerca fino a tre scomposizioni complete. La tokenizzazione opzionale **Greedy** sceglie da sinistra a destra il token valido più lungo. Se non riesce a completare un'espressione, riprova tutta la frase con la precedente ricerca dinamica, segnalando il fallback in **Stato modello**. Per confrontare i due metodi si può impostare `"tokenization":"greedy"` in `config/hotwords.json` e riavviare il riconoscimento; [configuration.md](docs/configuration.md) descrive l'opzione.

## Proiezione e registro

La Sala dispone di una finestra di proiezione indipendente, spostabile e ridimensionabile. **Mostra/Nascondi** e la **X** della proiezione ne cambiano la visibilità senza interrompere la sessione. Minimizzare la finestra principale lascia attiva la proiezione; chiudere l'applicazione chiude entrambe.

I controlli della proiezione si nascondono dopo tre secondi di inattività del mouse e ricompaiono al movimento, senza spostare il testo; durante il ritaglio restano disponibili. Per il testo, la barra a comparsa regola colori, dimensione del carattere e trasparenza dello sfondo. **Nascondi barra titolo** rende disponibile una maniglia di trascinamento; **Sottotitoli in primo piano** mantiene la proiezione sopra le altre finestre. Posizione, dimensioni, trasparenza e opzioni native vengono salvate nelle preferenze.

Per il video, **Crop** seleziona l'area da mostrare, **OK** o Invio conferma, **Cancel** o Esc annulla e **Restore** ripristina immagine intera e dimensioni precedenti. Il ritaglio è locale alla Sala. La cattura privilegia la leggibilità del testo, con un obiettivo di 15 fps; la qualità effettiva dipende dalla rete e da WebRTC.

Il **Registro eventi** mostra messaggi operativi, trascrizioni ed errori. **Copia** include anche i dettagli tecnici nascosti; **Pulisci** svuota il registro in memoria. Creare `logs/` accanto all'eseguibile abilita i file di log per sessione; creare `debug/` abilita la diagnostica Kroko. Gli errori JavaScript del frontend vengono salvati automaticamente in `debug/js-errors.log`, anche se la cartella non esiste prima dell'avvio. I file possono contenere il testo pronunciato.

## Configurazione e rete

Le configurazioni iniziali vengono create in `config/` accanto all'eseguibile; il file delle hotword viene creato al primo salvataggio. I file presenti vengono conservati, salvo l'aggiornamento del dizionario vocale originale non modificato. La cartella dell'applicazione deve essere scrivibile.

| File | Contenuto |
| --- | --- |
| `config/signaling.json` | Server PeerJS e server ICE/STUN/TURN |
| `config/preferences.json` | Ruolo, dispositivi audio e preferenze di proiezione |
| `config/voice-commands.json` | Espressioni pronunciate, sostituzioni e comandi operativi |
| `config/hotwords.json` | Lista delle hotword, bias globale e specifici, metodo di tokenizzazione |
| `config/kroko.json` | Modello e soglie di fine segmento |
| `config/parameters.json` | Opzioni facoltative del runtime, lette al prossimo avvio; default batch 1 e warm-up 5 |
| `config/kroko-pro.key` | Chiave Pro, se inserita dall'utente |

Le impostazioni predefinite usano PeerJS su `0.peerjs.com:443`, TLS, due server STUN Google e nessun TURN. Per reti restrittive può servire un server TURN configurato nel Setup. La libreria PeerJS 1.5.5 viene caricata da jsDelivr; collegamento e caricamento dell'interfaccia richiedono quindi accesso ai servizi di rete. Il download iniziale dei modelli richiede accesso a Hugging Face o al server Kroko.

Il PIN identifica la sessione e non è una password. Le credenziali TURN e la chiave Pro sono salvate localmente in chiaro: escluderle da repository e pacchetti distribuiti. La configurazione completa è descritta in [docs/configuration.md](docs/configuration.md).

## Sviluppo e verifica

Il backend usa **Go 1.26** e **Wails 3.1.0**; il frontend è JavaScript senza fase di bundling. I sorgenti Go sono divisi fra `main.go`, `internal/desktop/`, `internal/kroko/` e `internal/portable/`. [docs/architecture.md](docs/architecture.md) descrive responsabilità, flussi e confini dei moduli.

La [procedura di verifica](TESTING.md) comprende test automatici, compilazione Windows e prove manuali su audio, riconoscimento, proiezione e riconnessione. Il [workflow Windows](.github/workflows/windows-prototype.yml) genera i binding Wails, esegue i test, incorpora icone e metadati da `winres/` e prepara il pacchetto con il runtime Kroko.

Le build CI riportano `2.0.<numero build>` nella finestra principale e `2.0.<numero build>.0` nelle proprietà dell'eseguibile Windows.

## Autore e riferimenti

**Autore e copyright:** Gabriele Carioli. **Compagnia:** DIT - Università di Bologna.

- [Kroko ASR](https://kroko.ai/) e [modelli Community](https://huggingface.co/Banafo/Kroko-ASR)
- [Runtime kroko-onnx](https://github.com/kroko-ai/kroko-onnx)
- [Attribuzioni](licenses/KROKO-ATTRIBUTION.txt)
- [TODO e cambiamenti significativi](TODO.txt)
