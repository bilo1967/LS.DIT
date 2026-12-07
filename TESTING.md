# Verifica di LS.DIT

## Test automatici e build

La piattaforma di riferimento è Windows x64 con WebView2. Per compilare servono Go 1.26 e Wails 3.1.0; i test JavaScript richiedono Node.js (la CI usa Node 22).

Dalla root del repository, in PowerShell:

```powershell
gofmt -w (git ls-files '*.go')
go mod tidy
go mod verify
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
& "$(go env GOPATH)\bin\wails3.exe" generate bindings -names
node --test
go test ./...
go test github.com/bilo1967/dit-asrlib/kroko
go vet ./...
go install github.com/tc-hib/go-winres@v0.3.3
& "$(go env GOPATH)\bin\go-winres.exe" make --arch amd64
New-Item -ItemType Directory -Force dist | Out-Null
go build -tags production -trimpath -ldflags="-s -w -H=windowsgui" -o dist/LS.DIT.exe .
```

La CI controlla anche che formattazione e file delle dipendenze siano aggiornati, esegue il race detector su `github.com/bilo1967/dit-asrlib/kroko` e `internal/portable`, e verifica versione, compagnia e copyright nell’eseguibile prodotto.

La generazione delle risorse usa `winres/winres.json` e le icone nelle diverse risoluzioni presenti in `winres/`. Per eseguire il riconoscimento occorre anche il runtime nella cartella `dist/kroko-pro/`: il [workflow Windows](.github/workflows/windows-prototype.yml) ne gestisce download, verifica SHA-256 e inclusione nel pacchetto. Scaricare l'artefatto **LS.DIT-Windows-amd64** da una sua esecuzione riuscita è il percorso completo per ottenere la distribuzione portatile.

| Area | Verifica automatica |
| --- | --- |
| `internal/desktop/` | Configurazione, comandi vocali, salvataggio e stato delle hotword, diagnostica |
| `dit-asrlib/kroko` (dipendenza fissata) | Configurazione del motore, modelli, vocabolario, Greedy e fallback sull'intera frase, metodo Dynamic, downloader e protocollo audio; cancellazione normale distinta dagli errori di trasporto anche durante l'avvio |
| `internal/portable/` | Percorsi portatili e lettura/scrittura dei file |
| `tests/` | Assemblaggio sottotitoli, log, ciclo del riconoscitore, editor comandi vocali/hotword, lettura locale dell'Interprete e proiezione |

I test unitari senza dispositivi non dimostrano il funzionamento di microfoni, WebView2 e reti reali. Dopo l'estrazione del runtime, la CI esegue anche `TestCommunityRuntime` e `TestCommunityHotWordsRuntime` con il modello Community reale. Per ripeterli su Windows con un pacchetto portatile preparato:

```powershell
$env:DIT_ASRLIB_KROKO_SMOKE = 'C:\percorso\LS.DIT'
go test github.com/bilo1967/dit-asrlib/kroko -count=1 -timeout 10m -run '^(TestCommunityRuntime|TestCommunityHotWordsRuntime)$' -v
Remove-Item Env:DIT_ASRLIB_KROKO_SMOKE
```

Richiedono Windows e il runtime hotword; scaricano il modello Community se assente. Controllano avvio senza chiave, scambio audio/terminazione, cache del vocabolario, sequenze generate e conferma del decoder. Nelle due esecuzioni Greedy/Dynamic lo smoke include `Giuseppe` con bias ereditato, `Unione Ciechi` con +2, `Cechi` con −0,5 e `cechi` con zero (omessa dal decoder). Non misurano la qualità della trascrizione parlata. In CI il modello e la cache dei test vengono rimossi da `dist/` prima dell'upload; il pacchetto resta senza pesi. Questi test vengono saltati quando `DIT_ASRLIB_KROKO_SMOKE` non è impostata.

## Sessione su due postazioni

Usare due PC oppure due cartelle distinte sullo stesso PC, così configurazioni e diagnostica restano separate. Sullo stesso PC utilizzare cuffie per evitare feedback.

1. Estrarre il pacchetto e avviare le due istanze. Scegliere **Interprete** e **Sala**.
2. Nel Setup dell'Interprete selezionare cuffie e microfono; nella Sala scegliere l'ingresso audio.
3. Ripetere il collegamento prima in modalità integrata, poi esterna. Il PIN deve collegare la Sala all'Interprete corretto.
4. Verificare la chat in entrambe le direzioni e l'audio **Sala → Interprete** contemporaneamente ai sottotitoli o al video **Interprete → Sala**.
5. Cambiare cuffie e ingresso della Sala durante la sessione; verificare la continuità del collegamento.
6. Disconnettere prima un lato e poi l'altro, ripetendo il collegamento con un nuovo PIN. Chat, audio e proiezione devono ripartire.
7. Provare PIN inesistente, permesso microfono negato, annullamento della scelta finestra e dispositivo scollegato: l'errore deve essere comprensibile e consentire un nuovo tentativo.

Ripetere su reti differenti e, dove necessario, con TURN. Il PIN è un identificatore di abbinamento: queste prove non costituiscono una verifica dell'autenticazione.

## Riconoscimento integrato e log

1. Senza chiave Pro, provare Community 64-L e 128-L. Al primo avvio verificare download, messaggio di disponibilità e attivazione del microfono; al successivo stop/avvio, il modello deve restare residente (messaggio di riutilizzo, nessun warm-up); verificare un solo processo Kroko nel Task Manager. Modificare modello, hotword, soglie o parameters.json e verificare la sostituzione del processo. Chiudere LS.DIT e verificare che il processo figlio termini anche a riconoscimento fermo.
2. Se si dispone di una chiave Pro valida, ripetere con Pro 32-L. Una chiave mancante o non valida deve produrre un errore comprensibile.
3. Pronunciare alcune frasi, poi comandi vocali, inclusi `punto fermo`, `a capo`, `virgolette apri` e `virgolette chiudi`. Provare un comando diviso da una breve pausa: la Sala deve ricevere anche la correzione del testo già mostrato.
4. Controllare che il registro mostri solo il segmento aggiunto o la correzione interessata, senza ristampare l'intera trascrizione. Il provvisorio deve aggiornare una sola riga e sparire alla finalizzazione.
5. Durante il riconoscimento cambiare microfono nel Setup. Non devono ricomparire caricamento del modello, avvio/interruzione del riconoscimento o azzeramento dei sottotitoli; verificare che l'audio provenga dal nuovo dispositivo. Ripetere durante la sospensione dell'invio e con hotword salvate in attesa: la pausa e il report attivo devono restare invariati. Provare un dispositivo non disponibile: il precedente deve continuare a funzionare e il Setup non deve salvare la scelta fallita. Cambiare insieme modello e microfono: solo il microfono cambia subito, il nuovo modello richiede stop/avvio. Interrompere il riconoscimento durante un'acquisizione in attesa: la risposta tardiva deve rilasciare le tracce senza toccare la sessione successiva.
6. Durante **Sospendi invio**, pronunciare una frase; dopo **Riprendi invio**, pronunciarne un'altra. La frase sospesa deve restare esclusa dai sottotitoli della Sala.
7. Premere **Pulisci sottotitoli**: il testo della Sala deve svuotarsi; quello successivo deve apparire senza riaprire la sessione.
8. Provare **Copia** e **Pulisci** del registro. Con `logs/` e `debug/` assenti non devono essere creati log operativi o diagnostici Kroko. Fa eccezione `debug/js-errors.log`, creato automaticamente in caso di errori JavaScript. Con le cartelle presenti controllare i file descritti in [configuration.md](docs/configuration.md).

Per i problemi di trascrizione confrontare i segmenti grezzi in `debug/kroko-final-segments.txt` con gli eventi `asr-final` e `outgoing` del JSONL. Gli snapshot `outgoing` sono cumulativi per protocollo: la loro dimensione non indica una duplicazione nel registro visibile.

## Parametri avanzati Kroko

- Senza `config/parameters.json` verificare batch 1 e warm-up 5. Con un file contenente `{"--warm-up":0}` verificare il solo override del warm-up e confrontare il tempo di avvio e la latenza del primo risultato sullo stesso PC e modello.
- Provare un’opzione aggiuntiva come `--num-threads`, salvare il Setup e riavviare il riconoscimento: il file deve restare invariato. Un JSON non valido o un argomento riservato come `--port` deve produrre un errore senza avviare Kroko. Ripristinare il file e verificare la ripartenza.

## Comandi operativi

1. Con un dizionario iniziale verificare le tre associazioni `%CLS%`, `%PAUSE%`, `%RESUME%`. Ripetere con il vecchio dizionario originale e con uno personalizzato: solo il primo deve ricevere automaticamente le nuove voci.
2. Pronunciare «prima sospendi invio testo riservato riprendi invio dopo», anche nello stesso segmento: la Sala deve vedere solo «Prima dopo», senza comandi né testo sospeso. Il microfono e Kroko devono rimanere attivi. Ripetere con comandi divisi fra segmenti definitivi e verificare che un risultato provvisorio non esegua azioni.
3. Pronunciare «testo da cancellare pulisci sottotitoli nuovo testo»: deve restare soltanto il testo successivo al comando. Ripetere durante la pausa: Sala vuota, viewer privato con avviso di cancellazione e sospensione, invio ancora sospeso.
4. Riprendere dopo la pulizia: entrambi i viewer ripartono da vuoto e l'avviso scompare. Senza pulizia, riprendere dal testo già pubblicato. Ripetere pausa e ripresa già attive e alternare comandi vocali e pulsanti: nessun comando deve entrare nel testo o essere eseguito una seconda volta per una correzione.
5. Personalizzare le espressioni di ripresa e riaprire il viewer durante la pausa: il suggerimento deve indicare le espressioni configurate; in loro assenza deve indicare il pulsante.

## Hotwords

1. Nell'Interprete premere **Comandi vocali / hotwords** e passare tra le due schede. Aggiungere nomi ed espressioni nelle righe, anche con **INVIO**: deve mantenere aperto l'editor e portare alla riga successiva; su una riga vuota non deve aggiungerne altre. Cambiare bias tra 0,1 e 5, provare **Elimina** e **Cancella tutte**, poi **Annulla**: alla riapertura devono ricomparire i valori salvati e l'ultima scheda visitata. La scheda deve essere ricordata anche al riavvio dell'applicazione. Il pulsante **Salva e chiudi** deve salvare entrambe le schede, preservando gli escape dei comandi vocali. Verificare che l'avviso del bias menzioni parole simili e allucinazioni.
2. Salvare `Giuseppe` e bias 1,5, poi avviare Community 64-L. In **Stato modello** verificare vocabolario, metodo salvato (Dinamico se non specificato), sequenze generate e conferma del caricamento; accanto al modello deve comparire `.vocabulary.json`. Ripetere l'avvio con un modello già presente prima dell'aggiornamento: anche in questo caso deve essere preparata la cache del vocabolario. Un `hotwords.json` con `entries` ma senza `tokenization` deve usare Dinamico.
3. Durante il riconoscimento modificare lista o bias e salvare. Il microfono deve continuare a funzionare e il report attivo deve restare distinto dalle modifiche in attesa. **Sospendi invio/Riprendi invio** non deve applicarle. Interrompere e riavviare il riconoscimento: il nuovo stato deve corrispondere ai valori salvati, conservando sottotitoli, chat e collegamento.
4. Cambiare modello e ripetere l'avvio; verificare che le sequenze provengano dal nuovo vocabolario. Ripetere con Pro 32-L e una chiave valida, verificando l'esportazione monouso dei token e il successivo riutilizzo della cache.
5. Provare un'espressione non rappresentabile e controllare il relativo messaggio nello stato. **Cancella tutte**, seguito da salvataggio e riavvio del riconoscimento, deve disattivare le hotword. Dopo lo stop il report conservato deve essere indicato come ultimo avvio, non come decoder ancora attivo.
6. Pronunciare un piccolo insieme ripetibile di nomi con e senza hotword. Annotare modello, lista e bias: il caricamento corretto delle sequenze non dimostra da solo un miglioramento del riconoscimento. Verificare anche la modalità esterna: Dragon, audio e video devono funzionare come prima.
7. Confrontare Greedy e Dynamic usando lo stesso audio, modello, lista e bias. Impostare `"tokenization":"dynamic"` in `config/hotwords.json`, poi interrompere e riavviare il riconoscimento; ripetere con `greedy`. Verificare che un successivo salvataggio dall'editor conservi il metodo e che il cambio non alteri le voci di `entries`. Annotare i risultati sull'audio separatamente dall'esito dei test di tokenizzazione e del report del runtime.
8. Verificare nei test algoritmici una voce in cui Greedy si blocca ma Dynamic completa la frase: il fallback deve ricominciare dall'intera espressione e non conservare il prefisso greedy. Per una voce che attiva il fallback nel modello usato, controllare la segnalazione in **Stato modello** e le alternative caricate.
9. Impostare un bias positivo, uno negativo e uno zero nelle singole righe, lasciandone una con campo vuoto. Salvare e riaprire: ogni campo deve restare associato alla propria voce. Dopo il riavvio del riconoscimento, **Stato modello** deve mostrare i bias scelti e la voce a zero come disattivata. Il campo vuoto deve seguire il globale; cancellare un bias specifico deve ripristinare tale eredità. Rinominare una voce deve mantenere il bias; **Elimina**, **Cancella tutte** e **Annulla** devono gestire anche i valori specifici. Verificare **INVIO** anche nel campo numerico, senza salvataggio o chiusura.
10. Per la prova su `Unione Ciechi`, confrontare lo stesso audio con il solo bias positivo sulla frase corretta e poi con una lieve penalità su `Cechi`/`cechi`, secondo la grafia errata prodotta. Annotare modello, metodo, bias e tokenizzazione delle voci. I prefissi condivisi possono far interagire i pesi: non dedurre l'efficacia o una penalità totale indipendente dal solo caricamento riuscito.

## Lettura dei sottotitoli per l'Interprete

1. In modalità integrata premere l'icona all'estrema destra della barra del riconoscimento. Verificare su Windows apertura non modale, cornice, spostamento, ridimensionamento e permanenza in primo piano. La finestra deve usare il tema chiaro principale, con i soli controlli **A− / A+** per il carattere, senza trasparenza o ritaglio. I controlli devono restare sovrapposti in alto a destra, anche durante lo scorrimento, senza una barra che sottragga altezza al testo.
2. Aprirla dopo alcune frasi: deve mostrare subito il testo definitivo già prodotto, conservando ritorni a capo e correzioni retroattive. I provvisori restano nel registro; nuove frasi e comandi vocali devono aggiornare lo stesso testo destinato alla Sala.
3. Durante **Sospendi invio** pronunciare una frase: deve rimanere esclusa anche dalla lettura locale. Premere **Pulisci sottotitoli** mentre l'invio è sospeso: entrambe le visualizzazioni devono svuotare il testo; la finestra privata deve mostrare l'avviso specifico di cancellazione durante la pausa. Riprendere l'invio e controllare che l'avviso scompaia e il testo successivo parta da vuoto.
4. Cambiare dimensione del carattere e geometria, chiudere con la **X** e riaprire dall'icona: testo e regolazioni devono essere conservati, e l'icona deve riflettere la visibilità effettiva.
5. Interrompere il riconoscimento e disconnettere: l'ultimo testo deve restare leggibile. Una nuova sessione integrata deve ripartire dal testo vuoto. Cambiare ruolo deve nascondere la finestra; chiudere l'applicazione deve chiuderla.

## Proiezione

| Prova | Risultato atteso |
| --- | --- |
| Minimizzare la finestra principale | Proiezione utilizzabile e collegamento attivo |
| Mostra/Nascondi e X della proiezione | Stessa finestra riutilizzata, testo/video e selezione conservati |
| Chiudere l'applicazione principale | Chiusura anche della proiezione e arresto delle acquisizioni |
| Testo, comandi di a capo e cambio dimensione carattere | Formattazione conservata e ultime righe visibili |
| Puntatore fermo per tre secondi e successivo movimento | Controlli nascosti e poi visibili senza spostare il testo; ritaglio e interazione restano utilizzabili |
| Tema chiaro/scuro e trasparenza 0/50/100% | Sfondo testuale aggiornato; proiezione video invariata |
| Nascondere la barra titolo e trascinare la maniglia | Finestra spostabile e ridimensionabile |
| Sottotitoli in primo piano | Livello della finestra coerente con la selezione |
| Riavviare l'app dopo spostamento/ridimensionamento | Geometria e preferenze salvate ripristinate |

In modalità esterna, verificare leggibilità, bande nere e ridimensionamento. Provare **Crop** trascinando in entrambe le direzioni, conferma con **OK/Invio**, annullamento con **Cancel/Esc** e **Restore**. Il ritaglio deve seguire l'immagine anche dopo il ridimensionamento; una nuova sessione deve ripartire dall'immagine intera. Provare **Cambia condivisione** e **Interrompi** senza perdere chat e audio.

## Segnalazione di un problema

Indicare numero build, versione di Windows, ruolo, modalità, modello, sequenza riproducibile e comportamento atteso. Aggiungere il registro copiato e, se utili, i file diagnostici dopo aver rimosso informazioni riservate. Non allegare chiavi Pro o credenziali TURN.

## Controlli di sessione

- Verificare che il riconoscimento integrato preceda quello esterno. Premere Cambia ruolo durante una sessione: Annulla non deve modificare collegamenti o riconoscimento; confermare deve tornare alla scelta del ruolo.
- Sospendi invio deve essere disabilitato prima dell'attivazione del microfono e dopo lo stop. Durante l'ascolto, Riprendi invio deve avere sfondo ambra. Interrompere il riconoscimento con invio sospeso: il pulsante torna a Sospendi invio disabilitato, l'avviso nella finestra interprete scompare, il testo resta. Al nuovo avvio l'invio deve essere attivo.
