# Scannen aanzetten: het doorgeefluik in Cloudflare

Het doorgeefluik is een kleine functie bij Cloudflare. Die bewaart je Anthropic API-sleutel, krijgt de foto van de maak-pagina, laat Claude de regels lezen en stuurt ze terug. De sleutel komt nergens anders te staan.

Je hebt nodig: een gratis Cloudflare-account en je Anthropic API-sleutel. Reken op een kwartier.

De namen van menu's in Cloudflare en de Anthropic Console kunnen iets afwijken van wat hier staat; ze veranderen af en toe.

## 1. De functie aanmaken

1. Log in op dash.cloudflare.com.
2. Ga naar **Workers & Pages** en kies **Create**, dan **Create Worker**.
3. Geef hem de naam `bon-scan` en kies **Deploy**. Er staat nu een voorbeeldfunctie.
4. Kies **Edit code**.
5. Verwijder alles wat er staat en plak de volledige inhoud van `bon-scan.js` (uit deze map).
6. Kies **Deploy**.

## 2. De teller koppelen

De teller zorgt dat er niet meer dan 30 keer per dag gescand kan worden.

1. Ga naar **Storage & Databases**, dan **KV**, en kies **Create**.
2. Geef hem de naam `bon-scans` en kies **Add**.
3. Ga terug naar je functie `bon-scan`, tabblad **Settings**, onderdeel **Bindings**.
4. Kies **Add**, dan **KV namespace**.
5. Vul bij **Variable name** exact `SCAN_KV` in, kies bij **KV namespace** `bon-scans` en kies **Deploy**.

## 3. De geheimen invullen

Blijf in **Settings** van de functie en ga naar **Variables and Secrets**. Voeg er twee toe, allebei met type **Secret**:

| Variable name | Waarde |
|---|---|
| `ANTHROPIC_API_KEY` | je Anthropic API-sleutel |
| `SCAN_CODE` | een code die je zelf verzint en deelt met wie mag scannen |

Kies daarna **Deploy**.

Wil je een andere daglimiet dan 30, voeg dan een derde toe met type **Text**: `DAY_LIMIT` met bijvoorbeeld `10`.

## 4. Een maandlimiet zetten bij Anthropic

1. Log in op platform.claude.com (de Anthropic Console).
2. Ga naar **Settings**, dan **Limits**.
3. Zet een maandelijkse uitgavenlimiet, bijvoorbeeld 5 dollar.

Het handigst is een aparte sleutel alleen voor deze functie, zodat je hem los kunt intrekken.

## 5. Het adres doorgeven

Bovenaan de pagina van je functie staat het adres, in de vorm `https://bon-scan.<jouw-naam>.workers.dev`. Dat adres is geen geheim. Geef het door, dan wordt het in `maak/config.js` gezet en gaat de scanknop aan.

## Controleren

- Open het adres in je browser. Je hoort `{"ok":false,"error":"fout"}` te zien. Dat is goed: de functie staat aan en weigert alles wat geen scan is.
- Maak daarna in de maak-pagina een foto van een bon en vul je code in.

## Als het niet werkt

| Wat je ziet | Wat er aan de hand is |
|---|---|
| "De code klopt niet." | De code in de maak-pagina is anders dan `SCAN_CODE`. |
| "Het lezen is mislukt." | Kijk in Cloudflare bij de functie onder **Logs**. Daar staat welke stap misging, zonder je sleutel of de foto. Vaak ontbreekt een geheim of de koppeling `SCAN_KV`. |
| "Vandaag is er al te vaak gescand." | De daglimiet is bereikt. Morgen staat de teller weer op nul. |

## De code vervangen of stoppen

- Andere code: pas `SCAN_CODE` aan en kies **Deploy**. De oude code werkt dan niet meer.
- Helemaal stoppen: verwijder de functie in Cloudflare, of trek de sleutel in bij Anthropic.
