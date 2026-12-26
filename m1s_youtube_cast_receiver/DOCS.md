## 1.0.48 — Schimbarea sursei pe MP Group

Când grupul redă radio sau altă sursă, selectează MP Group și pornește piesa din YouTube sau YouTube Music. Grupul primește direct comanda de redare. Nu trebuie să oprești radioul în prealabil sau să modifici configurația.

Dacă alegi apoi o altă sursă în Home Assistant, grupul o preia. Add-on-ul verifică sursa și numărul ultimei comenzi HA înainte de a porni fluxul. O comandă mai nouă de redare sau oprire anulează cererea aflată în pregătire. Sesiunea Cast veche nu trebuie să oprească sursa nouă.

Regulile playerelor individuale, excluderea huburilor debifate și protecția pentru sunete prioritare se păstrează. Aplicațiile externe pot avea propriile reguli înainte de a trimite redarea către HA.

## 1.0.47 — Asocieri pe hub și notificări în Home Assistant

În **Nume Cast M1S** vezi grupul și huburile audio cunoscute de MP Group, inclusiv cele care nu pot fi publicate în Cast. Prefixul MP rămâne fix. Coordonatorul Zigbee dedicat nu este player audio.

### Cum corectezi un hub

1. Caută numele și IP-ul din notificarea Home Assistant. Verifică **Entitate media player** și **Comutator de grup**.
2. Lasă câmpul gol pentru Auto sau scrie ID-ul complet, ID-ul fără domeniu ori un nume HA exact și unic. La mai multe variante, alege ID-ul corect. Ambele entități trebuie să aparțină înregistrării M1S a hubului.
3. Salvează după încheierea sesiunii Cast și a restabilirii grupului. O asociere manuală incorectă anulează salvarea întregului formular. Poți păstra câmpul de nume gol. Salvarea modifică doar configurația add-on-ului. Lista Cast se actualizează automat, iar telefonul poate păstra lista veche în cache câteva momente.

Dacă două verificări succesive găsesc o asociere greșită, lipsă sau ambiguă, add-on-ul creează o notificare persistentă în HA pentru hubul respectiv. Aceasta indică numele, IP-ul, câmpurile afectate și, când există, ID-ul configurat și variantele verificate. Add-on-ul actualizează aceeași notificare la schimbarea problemei și o retrage când ambele asocieri sunt valide. O indisponibilitate temporară a unui hub cunoscut nu generează o alertă de asociere. Verificarea periodică are un interval de 10 secunde. Notificările apar în Home Assistant, fără configurarea unui serviciu mobil.

### Ce face bifa Activ

- Un player debifat este ascuns și nu primește redare individuală din acest add-on. Bifa de pe rândul grupului controlează separat publicarea grupului.
- Când pornești grupul din YouTube sau YouTube Music, huburile debifate care sunt încă selectate în HA ies temporar. Cele deja scoase din grup rămân așa. Grupul are nevoie de cel puțin un hub activ disponibil. Dacă ieșirea unui hub debifat nu poate fi confirmată, pornirea se anulează pentru a evita redarea accidentală.
- La Stop, add-on-ul readaugă numai huburile scoase de el, după verificarea sursei, selecției, stării și a ultimei modificări a comutatorului. O intervenție manuală, o sursă nouă, un sunet prioritar sau un Stop eșuat pot lăsa un hub în afara grupului. Verifică selecția în HA în aceste cazuri. Dacă readaugi manual un hub debifat în timpul redării grupului Cast, add-on-ul cere oprirea propriului flux pentru a proteja acel hub.

### Redarea individuală

Pentru o sesiune individuală, opțiunile `auto_remove_individual_from_group` și `auto_restore_individual_to_group` rămân independente. Cu desprinderea dezactivată, un hub selectat trebuie separat în HA înainte de Play. Pentru huburile debifate în Cast, excluderea temporară la redarea grupului și revenirea sigură se aplică separat de aceste două opțiuni.

După confirmarea ieșirii din MP Group, add-on-ul așteaptă `auto_remove_group_delay_ms` (implicit 300 ms) și verifică din nou apartenența înainte de redare. Pauza, reluarea, derularea și schimbarea pieselor folosesc același flux audio. La repornire, add-on-ul verifică operațiile întrerupte din jurnalul local. Dacă nu mai poate confirma că sursa și comutatorul îi aparțin, lasă selecția curentă din HA.

Detectarea folosește registrul HA al integrării `aqara_m1s_zigbee_router` și atributul `member_diagnostics_by_entry_id` al grupului. Filtrul implicit include și playere redenumite. Filtrele explicite separate prin virgulă restrâng doar lista playerelor individuale M1S verificate. Comutatorul Auto are ID standard sau numele original terminat în „Include in M1S Media Group” împreună cu pictograma `mdi:speaker-multiple`. O alegere manuală nu se mută automat pe o altă entitate.

Datele din `/data/cast-hubs.json`, `/data/cast-membership.json` și `/data/cast-notices.json` sunt locale. Păstrează-le private. Versiunea a fost testată cu date HA simulate. Home Assistant descarcă imaginea amd64 din GHCR la actualizare.

## Istoricul versiunilor

## 1.0.46 — Filtre multiple pentru playerele individuale

Opțiunea `individual_match` acceptă și o listă de valori separate prin virgulă. Exemplu pentru șase camere:

```yaml
include_individual: true
individual_match: "bucatarie,living,balcon,camera_de_oaspeti,baie,dormitor"
```

Este suficient ca o valoare să apară în identificatorul sau numele afișat al playerului. Literele mari și mici sunt echivalente. Spațiile de la capete și elementele goale sunt ignorate. Același player apare o singură dată. Un termen scurt precum `living` poate include și un televizor cu acest nume.

Filtrul implicit și filtrele cu o singură valoare rămân compatibile. Se păstrează regulile de disponibilitate din 1.0.45. Actualizarea nu schimbă redarea sau configurarea grupului.

## 1.0.45 — Disponibilitatea huburilor în Cast

- Un player individual cu starea Home Assistant `unavailable` sau `unknown` rămâne ascuns la pornire. Numele și portul său rămân rezervate.
- Add-on-ul verifică starea la fiecare 10 secunde. Retrage un receiver deja publicat după două citiri consecutive de indisponibilitate. O eroare de comunicare cu Home Assistant păstrează starea anterioară.
- La prima citire validă după revenire se încearcă automat reconectarea. Nu este necesar un restart. Actualizarea listei pe telefon depinde și de memoria cache Cast.
- `idle`, `off`, pauza și mute nu ascund un player disponibil. MP Group rămâne separat. Nu sunt necesare opțiuni noi.
- Monitorizarea acoperă entitățile descoperite la pornire. Pentru o entitate nou instalată, repornește add-on-ul.

## 1.0.44 — Conectarea YouTube Lounge și actualizarea pe amd64

- YouTube și YouTube Music folosesc fiecare câte o pereche de identificator și secret emisă de YouTube. Modificarea adaptează [propunerea upstream #12](https://github.com/patrickkfkan/yt-cast-receiver/pull/12).
- La prima conectare, add-on-ul păstrează identificatorul dispozitivului și înlocuiește identificatorul de ecran vechi după conectarea reușită. Dacă e nevoie, selectează din nou receiverul în Cast. Nu este necesară ștergerea datelor.
- Sesiunile se pot recupera separat. La oprire se închid fluxurile audio active și se anulează reîncercările.
- Redarea continuă, coada, sfârșitul piesei și reglarea volumului păstrează logica din 1.0.39.
- GitHub Actions construiește și verifică imaginea pentru amd64. Configurația Home Assistant folosește eticheta versiunii la descărcarea din GHCR.

## 1.0.43 — Pornire independentă a receiverelor

Bază 1.0.39. Dacă YouTube sau YouTube Music refuză conectarea la pornire,
cealaltă sesiune poate continua. La HTTP 403, add-on-ul cere din nou un
token pentru aceeași identitate la următoarea încercare. Dacă ambele
sesiuni eșuează sau portul DIAL este ocupat, celelalte playere pornesc.
Reîncercările automate încep după 60–75 secunde, apoi intervalul se dublează
până la aproximativ 15 minute. Un Retry-After mai lung are prioritate.
Un refuz permanent al serviciului poate împiedica în continuare conectarea.

Nu sunt necesare opțiuni noi. Pe portul audio, /health indică receiverele
DIAL pornite și stările YT și YTMUSIC. Un receiver online poate avea o
singură sesiune disponibilă. Verificați în jurnal mesajele de recuperare.
Redarea, coada, volumul și finalul piesei păstrează logica din 1.0.39.

## Volum inițial YouTube Music

La începutul unei sesiuni Cast noi de YouTube Music, add-on-ul citește starea
hubului individual din Home Assistant. Dacă hubul este pe mute, confirmă
nivelul de 2% înainte să îl facă audibil. Redarea următoarelor piese, pauza
și derularea păstrează setările de volum și mute ale utilizatorului. Regula
se aplică automat huburilor individuale și nu cere configurare.

## Corectie vizibilitate Cast — versiunea 1.0.36

Versiunea 1.0.36 pastreaza anunturile SSDP IPv4 din 1.0.35 si face accesibile pe
IPv4 si endpointurile HTTP DIAL corespunzatoare. Nu este necesara activarea IPv6.
Dupa actualizare, reporneste add-on-ul si redeschide meniul Cast din YouTube/YTM.
Nu exista nicio optiune noua de configurat.

## Nume Cast custom — versiunea 1.0.19

Versiunea 1.0.19 include automat coordinatorul și routerele prin filtrul
`aqara_m1s_zigbee`. Valoarea implicită veche este migrată la pornire. După
restart, pagina trebuie să afișeze șapte receivere: grupul, coordinatorul și
cele cinci routere.

Folosește versiunea 1.0.18. Aceasta corectează scriptul browserului care lăsa
lista huburilor goală în versiunile anterioare ale paginii de nume.

Folosește versiunea 1.0.17. Aceasta corectează URL-ul Home Assistant Ingress
prin definirea intrării `settings` fără slash inițial și acceptă defensiv atât
ruta rădăcină, cât și `/settings`.

Versiunea 1.0.16 trebuie folosită în locul versiunii 1.0.15. Aceasta mută
pagina de nume de pe portul `8100`, care se suprapunea cu primul receiver
individual DIAL, pe portul intern `18199`.

1. Instalează sau actualizează add-on-ul și pornește-l o dată, pentru ca acesta
   să descopere grupul și playerele individuale.
2. Deschide pagina add-on-ului și apasă `Open Web UI` / `Deschide interfața web`.
3. În `M1S Cast Names` sunt afișate automat toate receiverele detectate. Nu
   trebuie introdus niciun ID de entitate.
4. Modifică doar textul de după prefixul fix `MP`, apoi apasă `Salvează numele`.
5. Repornește add-on-ul. YouTube și YouTube Music vor vedea noile etichete.

Exemplu: valoarea `Living` este publicată ca `MP Living`. Dacă introduci deja
`MP Living`, prefixul nu este dublat. Un câmp lăsat fără nume custom revine la
numele descoperit în Home Assistant. `device_name` rămâne numai fallback-ul
grupului, pentru situația în care pagina nu are încă un nume salvat.

La upgrade de la 1.0.14, valorile din vechea opțiune
`individual_friendly_names` sunt migrate automat în noul fișier persistent și
opțiunea este eliminată din configurație. Ecranul de nume acceptă numai cereri
rutate prin Home Assistant Ingress.

Această funcție schimbă exclusiv etichetele DIAL. Nu schimbă PLAY, STOP, Pause,
Next, fluxul PCM, sincronizarea, volumul sau apartenența la grup.

## Mute individual — versiunea 1.0.12

Starea mute a unui membru se setează din tile-ul media playerului individual din Home Assistant. Add-on-ul nu apelează serviciul de mute din comenzile Cast. Telefonul poate modifica nivelul volumului cu pas de 1%, iar valoarea mute afișată expeditorului este recitită din Home Assistant după modificare.

## Titlul piesei — versiunea 1.0.11

Pentru actualizarea titlului în entitatea Home Assistant este necesară integrarea Aqara v0.20.8. Add-on-ul trimite metadata fără comenzi de transport, la aproximativ patru secunde după începutul piesei. URL-ul sesiunii este verificat înainte de aplicare, astfel încât o actualizare întârziată nu poate suprascrie o sursă nouă.

## 1.0.7 — Stare completă pentru YouTube Music

Înregistrează în add-on expeditorii YTM deja recunoscuți de bibliotecă la pornire, chiar dacă evenimentul senderConnect nu a fost emis. Registrul acesta condiționează actualizările periodice de progres. Pentru sesiuni identificate ca YTM, trimite starea completă a piesei, duratei, progresului și navigării, inclusiv în pauză. Respinge instantaneele depășite și nu forțează PLAYING când playerul este oprit.

Păstrează comportamentul YouTube și volumul din telefon cu pas 1. Integrarea Home Assistant și fluxul PCM rămân neschimbate. Înlocuiește sursele și reconstruiește add-on-ul. Testele locale au trecut; această corecție nu confirmă singură rezolvarea tuturor controalelor YTM pe telefon. Nu s-a făcut test live pe hub sau build Docker.

## 1.0.6 — Revizie volum telefon: pas 1

Comenzile Cast setVolume venite de pe telefon (YouTube și YouTube Music) modifică volumul cu un singur punct în direcția cerută: de exemplu, o solicitare 6 → 9 aplică 6 → 7. Comenzile rapide sunt procesate succesiv, iar valoarea aplicată este raportată telefonului. Această regulă se aplică comenzilor de volum din telefon, inclusiv selecțiilor absolute trimise de aplicație; protocolul nu distinge aici butoanele de glisorul telefonului. Mute și limitele 0–100 sunt păstrate.

Glisorul și codul integrării Home Assistant nu sunt modificate. Logica de redare este aceeași ca în 1.0.6 YTM-START-FIX. Versiunea rămâne 1.0.6 la cererea utilizatorului: înlocuiește sursele și reconstruiește explicit imaginea, nu doar reporni add-on-ul. Arhiva are sufixul VOLUME-STEP-1.

Testele locale pentru pas, comenzi rapide, mute, limite și volum absolut neprovenit de pe telefon au trecut, împreună cu regresiile de redare. Nu s-a efectuat un test pe telefon/hub sau un build Docker.

## 1.0.6 — Pornire protejată doar pentru YouTube Music

Identifică aplicația din clientul expeditorului (YTMUSIC), inclusiv atunci când mesajele circulă prin sesiunea etichetată YouTube. Doar pentru acești expeditori, pornirile identice împart operația în curs, Play în timpul încărcării așteaptă pornirea existentă, iar selecțiile diferite sunt pornite succesiv. Stop anulează cererile în așteptare. Protecțiile împotriva finalizării unei porniri vechi sunt limitate la modul YTM.

YouTube obișnuit ocolește noua coadă și păstrează comportamentul 1.0.5. Fluxul PCM, sincronizarea, integrarea HA și volumul nu sunt modificate. În sesiuni cu expeditori amestecați, protecția YTM nu se activează automat.

Înlocuiește sursele și reconstruiește imaginea add-on-ului; confirmă versiunea 1.0.6. Testele locale pentru porniri suprapuse, anulare și comportamentul YouTube au trecut. Nu s-a făcut test fizic cu telefonul/hubul sau build Docker. Păstrează arhiva 1.0.5 ca reper.

## Actualizare 1.0.5 — Next și continuarea listei

Corectează raportarea Next când există o piesă pentru autoplay, caută continuarea și în răspunsul WEB YouTube dacă răspunsul TV nu oferă una și elimină oprirea preliminară la înlocuirea listei cu o piesă validă. Păstrează corecțiile 1.0.4 pentru timp, derulare și Pauză/Play. Nu generează o listă aleatorie când continuarea nu este disponibilă.

Înlocuiește sursele add-on-ului și reconstruiește/reinstalează imaginea. Confirmă versiunea 1.0.5; simpla repornire nu aplică sursele noi. Patch-urile pentru biblioteca 2.1.0 se aplică automat la instalarea dependențelor. Păstrează integrarea HA și opțiunile actuale. Verifică Next în timpul piesei și trecerea automată la final în YouTube și YTM.

Testele locale au trecut, inclusiv păstrarea comportamentului pentru oprirea explicită. Validarea pe telefon/hub și construirea imaginii Docker nu au fost efectuate aici; continuarea reală depinde de răspunsul YouTube.

## Actualizare 1.0.4 — Tranziții Cast

Corectează oprirea intermediară anunțată telefonului la schimbarea piesei și reluarea redundantă după comenzi Play/Seek suprapuse. Starea de încărcare a piesei noi nu mai conține timpul de final al piesei vechi. Păstrează fluxul PCM continuu și restaurarea grupului. Playerul YouTube rămâne exclusiv în add-on; integrarea HA nu se modifică.

Înlocuiește sursele add-on-ului și reconstruiește/reinstalează imaginea; o simplă repornire nu aplică noul cod. Verifică versiunea 1.0.4. Păstrează configurația existentă. Verificarea pe dispozitive trebuie să includă două piese consecutive în YouTube și YTM, derulare, Pauză/Play și blocarea/deblocarea telefonului. Testele locale au trecut, dar nu confirmă singure comportamentul real al telefonului sau rezolvarea tuturor reconectărilor RPC.

## Actualizare 1.0.3

Arhiva modifică **doar add-on-ul YouTube Cast Receiver**. Integrarea Home Assistant rămâne la v0.20.7.

Corecții: navigare Previous/Next din lista primită de la telefon; eliminarea așteptării inutile de 15 secunde în starea de încărcare; golirea audio pregătit înainte de oprirea ultimei piese; actualizare periodică a progresului și după reconectarea telefonului. Arhitectura cu un singur flux continuu și restaurarea grupului sunt păstrate.

Înlocuiește sursele add-on-ului și reconstruiește/reinstalează add-on-ul pentru includerea codului nou. O simplă repornire a imaginii vechi nu aplică modificările. Păstrează opțiunile existente și testează un playlist, blocarea/deblocarea ecranului, Pauză/Next/Previous și finalul ultimei piese.

Validarea locală a trecut; nu s-a efectuat un test live cu telefonul și huburile. Problemele RPC sau comenzile care nu ajung de la telefon nu pot fi declarate rezolvate doar din testele locale.

# Installation and configuration — v1.0.1

Current build architecture: **amd64**.

## Cast targets

The add-on creates:

- one receiver for the configured group target, by default `media_player.m1s_media_group`;
- individual receivers discovered from Home Assistant when `include_individual: true`.

Individual discovery uses `individual_match` against the media player entity id and friendly name. Default: `aqara_m1s_zigbee`. Separate multiple substrings with commas. A case-insensitive match on any nonempty term is enough.

## Ports

- `audio_port`: continuous local audio bridge, default `8098`.
- `dial_port`: first DIAL receiver port, default `8099`.
- additional individual receivers use following DIAL ports.

## Audio behavior

YouTube/YTM opens one continuous Home Assistant transport for the active Cast session. Song boundaries are handled inside the add-on. Home Assistant does not need a new audio URL for every song.

## Individual M1S already in the group

With `auto_remove_individual_from_group: true`, an M1S selected directly can be removed temporarily from the M1S group before playback. With `auto_restore_individual_to_group: true`, it is restored after a real Stop only when it was originally a group member. In v1.0.2, the same restore also runs when the **same sender device** moves from that individual receiver to `M1S Media Group`; this rule applies only to Individual -> Group, never Individual -> Individual, and never to a different sender/phone.

## Options

- `target_entity`: group media player entity.
- `device_name`: fallback group receiver name before a custom name is saved in `M1S Cast Names`; the fixed `MP` prefix is added automatically.
- `audio_port`: continuous audio HTTP port.
- `dial_port`: first DIAL port.
- `stream_host`: blank uses automatic LAN IPv4 detection.
- `enable_tv_code`: enable manual TV pairing code for the group receiver.
- `include_individual`: discover individual M1S media players.
- `individual_match`: one substring or a comma-separated list for individual players.
- `max_receivers`: maximum number of receivers including the group.
- `resume_interrupted_stream`: preserved 0.3.52 option.
- `resume_interrupted_delay_ms`: preserved 0.3.52 option.
- `auto_remove_individual_from_group`: temporarily remove a directly cast individual from the group when necessary.
- `auto_restore_individual_to_group`: restore original group membership on real Stop.
- `auto_remove_group_delay_ms`: wait after group removal before direct playback.
- `log_level`: `error`, `warn`, `info`, or `debug`.

## First test

1. Start the add-on.
2. Confirm the group and expected individual receivers are discovered in the add-on log.
3. Open YouTube or YouTube Music on the phone.
4. Cast first to the group, then to one individual receiver.
5. Play several consecutive songs and verify that song changes occur without a new HA buffering cycle.

## Architecture rule

Do not add per-track STOP/PLAY, per-track group prebuffer, integration-side YTM EOF detection, artificial duration offsets, audio acceleration, or HTTP 410 replay blocking. The Cast session must remain one continuous HA audio transport.
