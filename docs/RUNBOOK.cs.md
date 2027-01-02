English version: [RUNBOOK.md](RUNBOOK.md)

# Provozní příručka (runbook) c123-server

Pro operátora na notebooku v areálu. Každá situace má tři věci: **co vidíte**, **co uděláte**, **jak poznáte, že to zabralo**. Názvy tlačítek a polí zůstávají anglicky, jak je ukazuje admin stránka (dashboard).

Adresa dashboardu: `http://localhost:27123` (na jiném zařízení `http://<IP notebooku>:27123`).

Obsah: 1 Instalace a start · 2 Kde co leží · 3 Event · 4 XML zdroj · 5 Tabule a tablety · 6 Když něco vypadá špatně · 7 Přijatá rizika · 8 Zpět na starou řadu · 9 Záznam dne · 10 Co v této verzi není.

---

## 1. Instalace a start

**Instalace.** Spusťte instalátor nové řady (potřebuje práva správce): `c123-server-setup-2.0.0.exe` z označeného vydání, nebo `c123-server-setup-2.0.0-preview.<commit>.exe` z `preview`. Pozdější vydání má vyšší číslo, nikdy nezačínající `0.`. Instalátor:
- ukončí běžící server (i starý) a případnou starou Windows službu `c123server.exe` odinstaluje,
- nainstaluje do `Program Files\C123 Server`,
- otevře ve Windows Firewallu příchozí TCP 27123,
- vytvoří v nabídce Start zástupce **C123 Server**, **C123 Server Dashboard** a **C123 Server README**.

Nastavení v `%APPDATA%\c123-server\` instalátor nikdy nemění. **Nastavení starého serveru se nepřebírá**: nová řada čte jen `%APPDATA%\c123-server\onsite` (viz 2 a 5).

**Instalátor neinstaluje tabuli ani tablet pro penalizace**; jak se dostanou do areálu, je v 5. Tuto příručku v obou jazycích dává do složky `docs` instalace, protože síť v areálu nemá internet.

**Verze `preview`** na GitHubu (`releases/tag/preview`) je poslední `main`, tedy nová řada. Není to cesta zpět na starou řadu (viz 8).

**Windows může instalátor zablokovat.** Není podepsaný: SmartScreen ho blokuje, dokud nezvolíte **Další informace** (More info). Je to očekávané.

**Instalace přes běžící starý server ho nahradí.** Instalátor starý server zastaví a zaujme jeho místo; potom na notebooku žádný starý server nezůstane. Cesta zpět (8) proto potřebuje instalátor staré řady a staré klienty na notebooku **před** dnem závodu, jako soubory.

**Která řada je nainstalovaná:** Nastavení Windows → Aplikace ukazuje u nové řady **C123 Server 2.0.0** (vydání) nebo **C123 Server 2.0.0 preview** (sestavení `preview`), u staré řady **C123 Server 0.12.2**. Stejné číslo nese název souboru instalátoru. `/api/discover` nové řady odpoví stejným číslem verze, ale i starý server 0.12.2 tam odpovídá 2.0.0, takže adresa řady nerozliší; rozliší je Nastavení → Aplikace nebo název souboru instalátoru.

**Start.** Nabídka Start, **C123 Server**. Okno se neotevře, objeví se ikona v oznamovací oblasti (tray).

| Barva ikony | Text | Význam |
|---|---|---|
| zelená | Connected to C123 | TCP spojení s Canoe123 běží |
| zelená | No C123 TCP source configured | spuštěno s `--no-discovery` a bez `--host`: není k čemu se spojit a nic není špatně |
| žlutá | Disconnected from C123 | spojení s Canoe123 není: Canoe123 neběží (také hned po startu, než se spojí), nebo běží a jeho vysílání UDP na portu 27333 se k notebooku nedostane (6) |
| červená | Server restarting | proces serveru spadl a dohlížeč ho za chvíli spustí znovu (6) |

Nabídka ikony (pravé tlačítko): **Open Dashboard**, **Quit**. Windows k tomu ukazuje oznámení (spojení, odpojení tabule, XML nesedí, restart serveru); po restartu se může „Connected to C123" ohlásit znovu.

**Jak poznáte, že to zabralo:** ikona je zelená a na dashboardu je v kartě **Sources** řádek `TCP (Canoe123)` se stavem `connected`.

**Síť v areálu.** Měřicí linka běží v izolované síti, ne ve veřejné, jak to vyžaduje už samotné Canoe123: jejími jedinými členy jsou měřicí notebook, tabule a tablety. Server na to nemá žádné nastavení.

**Druhý start** (třeba druhý dvojklik na zástupce), když server běží, nic neudělá: nový proces zapíše `already running, exiting` a skončí, zůstane jeden dohlížeč, jeden server a jedna ikona. Ikona se na okamžik může objevit dvakrát. Dva starty ve stejný okamžik při neběžícím serveru se nezkoušely.

**Zatím neověřeno na notebooku v areálu** (Canoe123 tam nemělo licenci): barva ikony a oznámení při spojení s Canoe123, banner o neshodě XML (4) a odinstalace. Popis těchto věcí je zamýšlené chování, ne něco, co se na notebooku vidělo.

**Quit.** Pravé tlačítko na ikoně, **Quit**: ikona zmizí a server se zastaví do 10 s. Quit hned po startu, ještě před prvním spojením, se může zastavit až po 10 s.

---

## 2. Kde co leží

Datový adresář: `%APPDATA%\c123-server\onsite` (do Průzkumníka vložte tuto cestu včetně `%APPDATA%`). Přežije aktualizaci i odinstalaci.

| Soubor | Co v něm je |
|---|---|
| `event.json` | aktuální event (`eventId`, případně jméno zadané operátorem) |
| `settings.json` | uložený zdroj XML (**Sources**, 4) a pro každý event adresa a klíč live (**klíč je v něm čitelně**) |
| `clients.json` | tabule: popisky, konfigurace, výchozí a vlastní obrázky (5); tablety pro penalizace se nezapisují |
| `checks-<eventId>.json` | kontroly a příznaky (checks, flags) jednoho eventu |
| `writes-<eventId>.json` | zápisy penalizací a jejich klíče, jeden soubor na event |
| `seq.json` | pojistka pořadí zpráv, nemazat |
| `onsite.log`, `onsite.log.1` | log serveru (také v kartě **Logs** na dashboardu) |
| `supervisor.log`, `supervisor.log.1` | log dohlížeče: starty, pády, restarty |
| `*.invalid-<číslo>` | soubor, který neprošel kontrolou, byl odložen a server začal s prázdným; důvod je v logu |

`<eventId>` je v názvu souboru zakódované (znaky jako `:` se přepíšou na `%3A`); běžné UUID se nemění.

**Když se po hlášení ptají**: zkopírujte adresář `onsite` (nebo aspoň `onsite.log*`, `supervisor.log*`, `event.json`, `settings.json`) a napište, co jste dělali a v kolik hodin. **`settings.json` obsahuje klíč live čitelně: před odesláním z něj odstraňte každou hodnotu `apiKey` a nikdy ho nezveřejňujte tak, jak je.**

---

## 3. Event

**Co vidíte.** Karta **Event**: **Name**, u něj `(xml)` nebo `(manual)` (odkud jméno je), a **Event id**.

### Nový event

Nikdy nevzniká sám. Změna XML souboru, dalšího dne ani nového závodu nový event nezaloží.

**Před kliknutím si opište nebo zkopírujte současné Event id** (viz „Vrátit se" níže).

**Co uděláte.** Do pole *Name of the new event* napište jméno, **Start a new event**.
**Jak poznáte:** zpráva `New event started: <jméno>` s novým **Event id**; karta **Event** ukazuje nový event. Server sestaví stav znovu z Canoe123; kontroly a příznaky starého eventu zůstávají v jeho souborech, nic se nesloučí.

**Potom pro live: zadejte adresu live a klíč eventu.** Nový event začíná bez nastavení live; dokud ho nemá, na live nic neodchází. Adresu live služby a klíč eventu dává ten, kdo live službu provozuje: držitel jejího hlavního hesla (master credential) založí živý event a klíč předá (viz [příručka c123-live-mini](https://github.com/OpenCanoeTiming/c123-live-mini/blob/main/docs/RUNBOOK.md), anglicky). Na kartě **Live** napište *Address of the live service* a *Key* tohoto eventu, **Save**, pak zaškrtněte **Send to live** (u nového souboru pro další den závodu až ve chvíli, kdy je seznam závodů správný, viz „Další den závodu“). **Jak poznáte:** `Key` ukazuje `set`, `State` přejde na `connected` a `Pending resources` na 0; `rejected` znamená odmítnutý klíč nebo špatnou adresu: opravte ji a znovu **Save**. Po restartu se na live pošle znovu celý event, což může trvat minuty; nerestartujte znovu a nezadávejte klíč znovu (viz 6, Restart). Návrat k dřívějšímu eventu vrátí jeho vlastní adresu a klíč. Live potřebuje, aby notebook dosáhl na veřejnou live službu, což síť areálu neposkytuje: použijte pro notebook samostatné připojení k internetu; bez něj zůstane `State` na `unreachable` a nic jiného to neovlivní.
Nový soubor měření pro další den závodu potřebuje nový živý event a jeho klíč (viz „Další den závodu" níže): založte je na live službě předem, ať je máte po ruce, když zakládáte nový event.

### Další den závodu (nový soubor)

Jeden XML soubor Canoe123 je jeden živý event s vlastním klíčem a tokenem. Když měření pro další den závodu otevře nový soubor, operátor založí nový event na admin stránce (**Start a new event**, viz výše) **dřív, než měření otevře nový soubor v Canoe123**: server změněný soubor načte do 30 s. První den si ponechá své výsledky pod prvním eventem; live ukazuje jednu položku kalendáře na soubor. Dokud měření nový soubor neotevře, nový event ukazuje závody prvního dne znovu načtené ze starého souboru. Při prvním načtení nového souboru nezmizí a **Re-baseline** je neodstraní. Zmizí při prvním uložení v Canoe123 po tomto načtení. Proto: otevřete nový soubor, počkejte, až se nové závody objeví v **Scope** na kartě **Re-baseline**, a pak **jednou uložte v Canoe123**. Jsou-li staré závody po minutě stále v seznamu, uložte znovu. Závod s jízdou, která je ještě na trati, zmizí při prvním uložení po uzavření té jízdy. Nový soubor načtený pod běžícím eventem odstraní závody prvního dne stejně, od dalšího uložení, i na live. **Send to live** zaškrtněte až ve chvíli, kdy je seznam závodů správný, jinak mohou závody prvního dne zůstat na veřejné stránce druhého dne (#633). Spouštíte-li server další den se stejným souborem, udělejte **Re-baseline** celého eventu, aby sportovci odhlášení za jeho vypnutí zmizeli z live (#633). Více souborů do jednoho eventu se nepodporuje.


### Přejmenovat

**Edit** u jména, napište jméno, **Save**. **Use the name from XML** vrátí jméno z XML. **Jak poznáte:** `Event name saved` a jméno se změní, `(manual)` / `(xml)` ukazuje zdroj. Event id se nemění. Prázdné **Save** ukáže `Please enter an event name`; jméno z XML vrací jen **Use the name from XML**. Dokud server žádné XML nepřečetl, ukazuje se místo jména `eventId`.

### Vrátit se k dřívějšímu eventu (založen omylem)

Admin stránka to neumí; je to jeden příkaz. Potřebujete **Event id** dřívějšího eventu:
1. Opsané z karty **Event** před omylem. Je to jistější.
2. Jinak z logu. Založení nového eventu zapíše jeden řádek do `onsite.log`, který ukazuje karta **Logs**: `new event id=<nové id> name="<nové jméno>" previous id=<dřívější id> name="<dřívější jméno>"`. Event, kam se vracíte, je `previous id=`. (Pokud jste event omylem založili dvakrát, jděte po řetězci `previous` zpět k tomu, který chcete.)

PowerShell (nahraďte `<eventId>`):

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:27123/api/admin/events `
  -ContentType 'application/json' -Body '{"name":"","eventId":"<eventId>"}'
```

Ekvivalent v `curl` (pro `curl.exe` ve Windows použijte uvozovky `"{\"name\":\"\",\"eventId\":\"<eventId>\"}"`):

```bash
curl -X POST http://localhost:27123/api/admin/events -H 'Content-Type: application/json' \
  -d '{"name":"","eventId":"<eventId>"}'
```

**Jak poznáte:** odpověď `201` s `event.eventId` rovným zadanému; po obnovení dashboardu ukazuje **Event id** to zadané a kontroly, příznaky a zápisy toho eventu jsou zpět. Chyba `400 validation-failed`, `is the event that is already current`: už v něm jste. Překlepnuté id také odpoví `201` a otevře **prázdný** event; pokud kontroly nejsou zpět, zopakujte příkaz se správným id. Windows PowerShell 5.1 (výchozí na notebooku) ukáže chybu jen jako `(400) Bad Request` bez textu a `Invoke-RestMethod` vypíše objekt `event`, ne `201`; text chyby a kód ukáže PowerShell 7 nebo `curl`.

Známý limit: **jméno zadané operátorem se nevrací**. Po návratu je jméno z XML (nebo `eventId`, než se XML přečte); zadejte ho znovu přes **Edit**.

---

## 4. XML zdroj

**Co vidíte.** Karta **Sources**: tabulka `TCP (Canoe123)`, `XML snapshot`, `Live` se stavem (`connected`, `reconnecting`, `unreachable`, `retrying`, `rejected`, `not configured`) a pod ní blok XML zdroje: `Current path: <cesta> (<zdroj>)`.

**Tři režimy** (na Windows; mimo Windows je jen ruční cesta):

| Režim | Čte | Kdy |
|---|---|---|
| **Auto - offline copy (recommended)** | automatickou offline kopii Canoe123, jinak hlavní soubor | **na závodě používejte tento** |
| **Auto - main event file** | hlavní soubor eventu, který má Canoe123 otevřený | když offline kopie chybí |
| **Manual path** | cestu, kterou zadáte (**Set Path**) | když automatika nenajde nic |

Na notebooku v areálu (Canoe123 nainstalované, bez licence) automatický režim našel obě cesty Canoe123 a vybral offline kopii. Použitá cesta je na řádku `Current path:`, v automatickém režimu s `(autodetect)` za ní.

U režimů je cesta a značka `(not found)` / `(not configured)`; zelená cesta existuje. Automatika hledá znovu každých 30 s. Změna režimu se ukládá a **nezakládá nový event**.

**Co uděláte při změně.** Zvolte režim; u **Manual path** napište cestu a **Set Path**. **Jak poznáte:** `Current path:` ukáže novou cestu a `XML snapshot` je `connected`. Cesta k neexistujícímu souboru se přijme a `XML snapshot` ukáže `unreachable`; červená chyba pod blokem je jen pro prázdnou cestu.

Pozor: automatika, která nic nenajde, ponechá předchozí soubor a ohlásí ho jako automatický.

**Několik závodů dne v jednom souboru Canoe123.** Když jeden soubor drží několik závodů dne jako podtřídy (například `K1M-HO` a `K1M-ST`), dejte každé podtřídě v Canoe123 vlastní název třídy a tabuli připněte celým kódem podtřídy (`?category=K1M-HO`). Systém ukazuje každou podtřídu jako samostatnou třídu s vlastními jízdami a výsledky; živý web je vypíše jako samostatné třídy, ne seskupené pod `K1M`. Mají-li dvě podtřídy stejný název třídy, seznam závodů na tabletu ani titulek tabule je od sebe nerozliší.

### Banner o neshodě XML

**Co vidíte.** Nahoře žlutý banner s textem serveru: soubor XML, který server čte, nepatří k závodu, který běží v Canoe123 (rozvrh z TCP a z XML se liší déle než 10 s). Totéž ohlásí oznámení **C123 Server — XML**. Server s tím nic nedělá, jen upozorní.

**Co uděláte.**
- V automatickém režimu: **Re-detect XML** (spustí hledání hned).
- V ručním: v bloku XML zdroje opravte cestu na soubor aktuálního závodu (**Set Path**).
- Pak zkontrolujte, že Canoe123 skutečně ukládá do toho souboru.

**Jak poznáte:** banner zmizí (do několika sekund), oznámení `XML mismatch resolved`.

Známý limit: po přepnutí na nečitelný soubor zůstane banner, dokud se nenačte správný; oprava je nastavit správnou cestu.

---

## 5. Tabule a tablety

**Jak se klienti dostanou do areálu.** Instalátor je neinstaluje. Každé vydání klienta nese hotový zip statických souborů: `c123-scoreboard-vX.Y.Z.zip` na [vydáních tabule](https://github.com/OpenCanoeTiming/c123-scoreboard/releases), `c123-penalty-check-vX.Y.Z.zip` na [vydáních penalty-check](https://github.com/OpenCanoeTiming/c123-penalty-check/releases). Tento server (2.x) potřebuje tabuli 4.x a penalty-check 2.x. Před dnem závodu, na počítači s internetem: stáhněte zip, rozbalte ho, složku zpřístupněte libovolným statickým webovým serverem v síti areálu a jeho adresu otevřete na tabuli nebo tabletu s přidaným `?server=<notebook>:27123` (notebook je ten, na kterém běží C123 Server). Bez `?server=` klient hledá jen v podsíti adresy, ze které byla stránka otevřena, takže stránka otevřená jménem počítače nebo server v jiné podsíti `?server=` potřebuje. Síť v areálu internet nemá, v areálu to udělat nejde.

Při **prvním** spuštění nové řady jsou konfigurace tabulí a obrázky prázdné: starý `settings.json` se nepřebírá. Zadají se jednou a uloží do `clients.json`.

**Co vidíte.** Karta **Clients**: `N online`, `N total` a dlaždice: popisek (nebo `(unnamed)`), `Online`/`Offline`, IP (nebo ID), případně Layout, Rows, Title. Tabule se objeví, když se připojí. **Tablety pro penalizace se tu nevypisují**: tablet se na této kartě nikdy neukáže, jeho nepřítomnost proto nepovažujte za odpojený tablet; ověřte ho na tabletu samotném (níže).

**Nastavení klienta.** **Edit** na dlaždici: **Label** (např. „Cíl"), **Client ID** (prázdné = podle IP), **Layout Type** (auto / Vertical / LED Wall), **Rows**, **Custom Title**, čtyři volby (**Scroll to finished competitor**, **Browse results after highlight**, **Show club**, **Show nation**), **Assets** (Logo, Partner logo, Footer banner: obrázek, **Clear** = na této tabuli nic, **Use default** = celoserverové nastavení). **Save Configuration**. **Jak poznáte:** `Config saved and pushed to N session(s)`; tabule se přenastaví. **Delete** klienta odstraní.

**Výchozí obrázky** pro všechny tabule: karta **Default assets** (Logo max 200×80, Partner logo max 300×80, Footer banner max 1920×200). Přetáhněte obrázek, vložte ho (Ctrl+V na zaostřené ploše) nebo klikněte; nahrání se uloží hned. Místo, které není nastavené, ukazuje neutrální výchozí grafiku. **Clear** nechá místo na tabulích prázdné: použijte ho, když pro dané místo nemáte logo. **Use default** výchozí grafiku vrátí. Vlastní obrázek klienta, nebo jeho vlastní **Clear**, má přednost.

Doporučení: obrázky **nahrávejte souborem**. Adresa (**Load**) se ověřuje jen v prohlížeči a cizí server musí povolit CORS; nesprávná adresa se na serveru nezkontroluje.

Na **LED Wall** je **Rows** (3 až 20) počet řádků výsledků, na který se rozložení přizpůsobí; tabule se přizpůsobí sama podle změřené výšky, vejde se tedy každé povolené číslo.

**Refresh.** Na dlaždici (jen online klient) **Refresh** přenačte jednu tabuli; **Refresh all** (hlavička karty) všechny. **Jak poznáte:** tabule se na okamžik přenačte a vrátí se (tabule zůstane `Online`).

Tabule bez `?server=` v adrese hledá jen v podsíti adresy, ze které byla stránka otevřena; stránka otevřená jménem počítače nehledá nic (`localhost` hledá jen na samotném počítači). Je-li server v té podsíti, ale ještě neběží, tabule hledá znovu sama, s pauzami rostoucími z 5 s nejvýše na minutu; nikdo ji nemusí přenačítat a přenačtení (F5 na zařízení) nebo `?server=` to jen urychlí. Byla-li stránka otevřena jménem počítače, nebo je server v jiné podsíti, hledáním ho tabule nikdy nenajde: přidejte do její adresy `?server=`.

Tablet s penalizacemi: pokud se točí `connecting`, ověřte adresu serveru a že notebook běží (zelená ikona), potom stránku přenačtěte. Uloženou adresu opravíte v Settings na tabletu (záložka Server, pak Save & Reconnect); je-li nějaká uložena, `?server=` v adrese stránky se ignoruje. Odeslání „send again", které nic neudělá, nebo příznak, který se po neúspěšném odeslání vrací jako dřívější: přenačtěte tablet.

---

## 6. Když něco vypadá špatně: re-baseline, restart nebo reload

Vždy od nejlehčího.

| Příznak | Co |
|---|---|
| jeden závod má starý nebo zaseknutý výsledek, který Canoe123 už opravil | **re-baseline** téhož závodu |
| po opravě v Canoe123 je víc závodů nebo celý event divný | **re-baseline** celého eventu |
| tabule ukazuje něco jiného než ostatní, nebo nereaguje | **reload** tabule |
| dashboard nenabízí nový závod ve volbě **Scope** | počkejte do 20 s: nabídka se obnovuje sama (otevřená nabídka se překreslí později); nebo scope **The whole event** |
| server nereaguje (nahoře na stránce admina je červený řádek „Server does not answer, data from HH:MM:SS“ s časem počítače, na kterém je stránka otevřená; hodnoty pod ním zůstávají, jak byly, a obnovení stránky selže), nebo ikona červená déle než minutu | **restart** |
| Canoe123 běží, ale ikona zůstává žlutá | ověřte, že oba počítače jsou ve stejné síti a že Windows Firewall pouští UDP 27333 pro `node.exe`; nebo server ukončete a spusťte z příkazového řádku s adresou Canoe123: `"C:\Program Files\C123 Server\runtime\node.exe" "C:\Program Files\C123 Server\app\dist\cli.js" --host <IP Canoe123>` |

### Re-baseline

**Co uděláte.** Karta **Re-baseline**: ve **Scope** vyberte **The whole event** nebo konkrétní závod (`Třída: název (phaseId)`), **Re-baseline**. Zahodí zadržené výsledky z TCP i XML pro daný rozsah a znovu je sestaví z aktuálního XML souboru. **Zůstává:** jména, pořadí, kontroly, příznaky a čekající zápisy. Je bezpečné opakovat.

**Jak poznáte:** `Re-baseline done for ...` s řádky `Snapshot file written at`, `Snapshot read at`, `Attempts in scope`. Pokud je `Snapshot file written at` **starší** než oprava v Canoe123, uložte v Canoe123 znovu a spusťte to ještě jednou.

Selhání: `The XML snapshot is not available, nothing was changed` a `Reason`: `not-configured` (nastavte zdroj, 4), `unreadable` (soubor nelze číst), `invalid` (soubor je rozepsaný nebo poškozený; zkuste za chvíli). Nic se nezměnilo.

### Restart

Po pádu ho udělá dohlížeč sám: po 1, 2, 5, 10 s a pak každých 30 s, bez vzdání; ikona je přitom červená a po návratu `listening` zase žlutá/zelená. Stav kontrol, příznaků, zápisů, event a pořadí zpráv zůstává. Důvody v `supervisor.log`.

**Ručně:** pravé tlačítko na ikoně, **Quit**, počkejte, až ikona zmizí (do 10 s), pak nabídka Start, **C123 Server**. **Jak poznáte:** ikona je zelená a `Sources` ukazuje `connected`.

**Live po restartu.** Server pošle na live znovu celý event; může to trvat minuty. Klesající `Pending resources` na kartě **Live** znamená, že to funguje. Nerestartujte znovu a nezadávejte klíč znovu.

Pokud po tvrdém ukončení (Správce úloh) start hlásí obsazený port 27123: ukončete zbylý `node.exe` v adresáři instalace (Správce úloh, `runtime\node.exe`) nebo restartujte notebook.

### Reload klienta

Z dashboardu **Refresh** (5). Na zařízení: F5 v prohlížeči. **Jak poznáte:** tabule znovu ukáže aktuální závod.

### Co v logu hledat

Karta **Logs** (a `onsite.log`): `tcp connected/disconnected`, `xml connected/reconnecting`, `xml torn read (N so far)` (soubor se četl za zápisu, počítá se, nic dělat), `xml read abandoned after retries`, `xml mismatch started/ended`, `tcp source connected to <host>:<port>`, `tcp source disconnected from <host>:<port> (<důvod>)` a po něm `tcp source reconnect in <n>ms` (spojení s Canoe123 selhalo a samo se opakuje), `discovery found C123 at <host>` / `discovery lost <host>, searching again`. `supervisor.log` nese i vlastní selhání lišty (`tray ...`, `notification failed: ...`); na měření nemají vliv. Karta **Diagnostics** ukazuje, co server nepochopil (`No diagnostics.` je v pořádku).

---

## 7. Přijatá rizika a jejich náprava

Každý řádek: **známý limit, jak se zotavit.** Nic se nepřidává jako nové pravidlo.

- **Výpadek proudu v notebooku.** Zápis na disk potvrzený těsně před výpadkem se může vrátit o krok zpět; nikdy nezůstane napůl zapsaný (DERIVATIONS §10, položka 34; ověření na notebooku je v #198). **Jeďte na nabité baterii.** Po výpadku: spustit server, **Re-baseline** celého eventu, zkontrolovat poslední kontroly a zápisy penalizací.
- **Pořadí jízdy (`run`) po restartu.** Neukládá se, server ho odvodí znovu z Canoe123 (položka 25). Opakovaná jízda (re-run) může po restartu ukazovat jízdu `1`. Nerestartujte uprostřed opakované jízdy.
- **Odložený soubor `*.invalid-<číslo>`.** Soubor store, který neprošel kontrolou, se odloží a server začne s prázdným (položka 33). Server klientům nic neposílá. Kontroly a příznaky z toho souboru jsou pryč a čekající zápisy penalizací se řeší ručně (v Canoe123); soubor uschovejte pro hlášení.
- **Zdvojená oprava penalizace.** Při ztraceném klíči se oprava může odeslat podruhé (položka 44 (a)). Zkontrolujte penalizaci v Canoe123 a opravte ručně.
- **Jméno eventu po návratu** a **nabídka závodů ve Scope**: viz 3 a 6.
- **Dohlížeč a špatné parametry.** Instalovaný zástupce žádné nepředává. Neznámý parametr skončí hlášením v konzoli a nic se nespustí. Špatná hodnota (například port, který není číslo) způsobí restart procesu serveru, důvod je v `supervisor.log`, a znovu a znovu po 30 s. Spusťte znovu bez nich.
- **Osiřelý proces drží port** po tvrdém ukončení: viz 6, Restart.
- **Zápis penalizace, který na tabletu při založení nového eventu ještě čeká,** se bez hlášení zahodí. Nový event zakládejte před závodem, ne za jízdy; stalo-li se to, tablet **přenačtěte** (reload) a penalizaci zkontrolujte v Canoe123.
- **Oprava penalizace, která zůstane čekat,** je uvedená jen na tabletu, který ji poslal; ostatní tablety ukazují buňku jako čekající, dokud je nepřenačtete. Zkontrolujte ji v Canoe123.
- **Živá aktualizace odmítnutá s 400** (nahrazení poslané po re-baseline) už nenese změny Attempt, které pohltila; na živém webu mohou chybět. Udělejte **Re-baseline** téhož rozsahu.
- **Titulek vepsaný ručně do adresy tabule** (`?customTitle=`) zmizí při dalším poslání konfigurace, která nese i jiná nastavení (klient se záznamem, nebo **Save** v dialogu klienta). Poslání jen se třemi obrázky, které dostane každá tabule při připojení, ji nechá být. Titulek nastavte v **Custom Title** na dlaždici klienta (5).
- **Ztracený nebo nečitelný `clients.json`, nebo nový datový adresář** vrátí obrázky uložené v tabulích při připojení na výchozí grafiku. Výchozí obrázky i vlastní obrázky klientů zadejte znovu (5).
- **Dlouhý výpadek Canoe123 zaplní log.** Zapisuje tři řádky na pokus o spojení a soubor 512 KB se přetočí zhruba za den; `onsite.log.1` drží jen předchozí část. Po dlouhém výpadku logy zkopírujte dřív, než se přetočí (2).

Ostatní poznámky z milníku `Hardening (after Jarní slalom)` se operátora netýkají.

---

## 8. Zpět na starou řadu

Kontrolní listina pro případ, že nová řada při závodě selže a správce rozhodne o návratu. Dobu, kterou to trvá, měří správce v #401 a pak ji sem zapíše; do té doby tento text žádné číslo netvrdí.

**Předpoklady, před dnem závodu** (nová instalace nenechá na notebooku žádný starý server, viz 1):
- [ ] Instalátor staré řady je na notebooku jako soubor: `c123-server-setup-0.12.2.exe` z vydání `v0.12.2` (`releases/tag/v0.12.2`), 23 909 461 bajtů. Ne `c123-server-setup-2.0.0.exe` ani `c123-server-setup-2.0.0-preview.<commit>.exe`, to je nová řada.
- [ ] Na notebooku jsou i staré klienty (scoreboard a tablet pro penalizace).
- [ ] Kde tyto soubory leží: složka, kterou správce zvolil (#401). Po zvolení ji sem zapište.

**Kroky, v tomto pořadí**
1. Zapište si, které penalizace se poslaly v posledních minutách, a **Event id** (3). Kontroly a příznaky nové řady se do staré nepřenášejí.
2. Pravé tlačítko na ikonu v tray, **Quit**; počkejte, až ikona zmizí (až 10 s).
3. Spusťte `c123-server-setup-0.12.2.exe` (práva správce). Nahradí novou řadu.
4. **Jak poznáte:** Nastavení → Aplikace ukazuje **C123 Server 0.12.2**.
5. Spusťte starý server a staré klienty, jak říkají dokumenty staré řady, a na nich otevřete tabule a tablet pro penalizace.
   **Ignorujte upozornění na novou verzi na admin stránce staré řady.** Po návratu nabízí znovu novou řadu (2.0.0); během závodu ji neinstalujte. Upozornění se vypíná pomocí `"updateCheck": false` ve starém `settings.json`; nastavte to před spuštěním starého serveru, který soubor čte jen při startu.
6. **Jak poznáte, že to zabralo:** tabule ukazují aktuální závod a výsledky ze stejného Canoe123.
7. V Canoe123 zkontrolujte penalizace zapsané v posledních minutách před přepnutím.

**Co se přepnutím ztratí.** Kontroly a příznaky nové řady zůstanou v `%APPDATA%\c123-server\onsite` a stará řada je nečte; čekající zápisy penalizací tam zůstanou také. Živý event nové řady už nedostává data a stará řada 0.12.x neumí posílat do live-mini 1.x: živé výsledky se vrátí jen se živým webem staré řady (v0.13.0). Kde živý web staré řady v den závodu běží a že data dostává, zapíše správce (#401); do té doby to tu není uvedeno.

Nový datový adresář zůstane; stará řada ho nečte a nic v něm nemění.

---

## 9. Záznam dne

Rekordér běží vedle nové řady na stejném notebooku: drží vlastní spojení s Canoe123 a oba čtou stejný soubor XML. Je v `c123-protocol-docs` (soukromý repozitář, jen pro správce; ostatní areály tuto část přeskočí; adresář `tools`; jednou tam spusťte `npm ci`, nástroj potřebuje `ws`). Z `c123-protocol-docs/`:

```bash
node tools/recorder.js <canoe123-host> --name "<event>" --xml-path "<cesta k souboru eventu .xml>"
```

- `<canoe123-host>`: IP počítače, na kterém běží Canoe123 (`127.0.0.1`, když rekordér běží na tom počítači).
- `--name`: název eventu; stane se součástí názvu adresáře.
- `--xml-path`: soubor XML, který Canoe123 zapisuje, tentýž, který čte server (řádek `Current path:` ve 4). Bez něj se XML snímky nezaznamenávají.
- Výstup: `recordings/{datum}-{název}/` vedle `tools/`: `manifest.json` a jeden soubor `NNN-*.jsonl` na 30 minut.

**Jak poznáte, že nahrává:** vlastní dashboard rekordéru vypisuje každý zdroj s počítadlem zpráv. `TCP:27333` musí být `connected` a jeho počítadlo musí růst; řádek XML musí po změně souboru XML ukázat snímky. `manifest.json` se aktualizuje při uzavírání souborů a první soubor během závodu roste. Pozastavení nebo konec: klávesa `[Q]` uzavře soubor a zapíše manifest.

---

## 10. Co v této verzi není

- **Upozornění na novou verzi (update banner)**: v této verzi není. Před akcí se podívejte na [stránku Releases](https://github.com/OpenCanoeTiming/c123-server/releases/latest).
- **Návrat k dřívějšímu eventu na admin stránce**: je jen příkaz ze 3.
- **Log přes WebSocket**: karta **Logs** se obnovuje čtením každých pár sekund.
