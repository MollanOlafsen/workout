# 28 dager – treningsapp

Personlig web-app for 28-dagersprogrammet i kalisthenics (armhevinger, knebøy, utfall, planke, høye kneløft).

## Hva appen gjør

- **I dag:** viser dagens økt med en liten animert figur som viser hver øvelse, med én knapp per sett som krysses av. Øvelser på tid (planke og høye kneløft) har en klokke som starter av seg selv når pausen før dem er over, teller ned og krysser av når tiden er ute. «Hopp over» i pausen gir 5 sekunder til å komme i posisjon før klokka starter. Etter hvert sett starter en pause på 45 sekunder med nedtelling (kan forlenges eller hoppes over). Skjermen holdes våken mens appen er åpen. Appen snakker norsk: den leser opp pauser, nedtelling (10, 3, 2, 1) og neste sett, og kan slås av med «Tale på/av» øverst. Dagen kan fullføres når alle sett er tatt.
- **Forklaringer:** hver øvelse har en stor animert figur. Musklene som jobber lyser oransje, og en merkelapp viser hva figuren gjør akkurat nå (for eksempel «Ned · pust inn»). Under står hvor du skal kjenne det, en huskeregel og hvorfor øvelsen er nyttig. «Slik gjør du det» er åpen første gang du møter en øvelse, og «For tungt?» viser den lette varianten.
- **Motivasjon:** toppfeltet viser uke, dager på rad, dagens mål og hvor mange sett som er tatt. Etter hvert sett kommer ros (også opplest), og når dagen er fullført vises en feiring med milepæler, hva du har gjort i dag og totalt, og hva som kommer neste gang. På testdagene vises tallet du skal slå.
- **iPad:** på brede skjermer (iPad liggende) vises én øvelse om gangen, med figur og forklaring side om side. Når alle settene i en øvelse er tatt, glir den ut til venstre og neste øvelse kommer inn fra høyre. Du kan også sveipe, trykke på pilene eller navnene øverst, eller bruke piltastene. Under Oversikt kan du velge Automatisk, Én kolonne eller To kolonner.
- **Hviledager og maks-tester:** hviledager markeres som fullført; på dag 7, 15 og 28 skriver du inn antall armhevinger.
- **Oversikt:** alle 28 dager i et rutenett, dager på rad, hvor mange repetisjoner du har tatt totalt og resultatene fra maks-testene.

Gjeldende dag er første dag som ikke er fullført, så en dag du hopper over forskyver bare resten.

## Filer

| Fil | Innhold |
| --- | --- |
| `index.html` | Sideskallet |
| `style.css` | Utseende |
| `plan.js` | Selve programmet: øvelser, sett, repetisjoner og tider |
| `figures.js` | De animerte figurene som viser hver øvelse |
| `app.js` | Logikk, visninger og lagring |
| `nosleep.mp4` | Liten stum video som holder skjermen våken i nettlesere uten Wake Lock |
| `manifest.webmanifest`, `icon-*.png` | Gjør at appen kan legges på hjemskjermen |

Ingen byggesteg og ingen avhengigheter utover skriftene fra Google Fonts.

## Kjøre lokalt

Åpne `index.html` i en nettleser, eller start en enkel server i mappen:

```
python -m http.server 8000
```

og gå til `http://localhost:8000`.

## På nett

Appen publiseres automatisk på GitHub Pages hver gang `main` oppdateres:
https://mollanolafsen.github.io/workout/

Første gang må Pages skrus på i repoet: Settings → Pages → Source: «GitHub Actions».

## Bruke på mobilen

Mappen må ligge på en webserver med HTTPS for å kunne åpnes på telefonen. Last opp alle filene til en undermappe på et nettsted du styrer, åpne adressen i Safari, og velg Del → Legg til på Hjem-skjerm.

## Lagring

Fremgangen lagres i `localStorage` under nøkkelen `kalisthenics28`, på den enheten og i den nettleseren du bruker. Den synkroniseres ikke mellom enheter.

## Ideer til videre arbeid

- Tidtaker for pauser
- Fransk språkvalg
- Eksport og import av fremgang
