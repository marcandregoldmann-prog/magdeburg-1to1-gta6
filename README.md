# MAGDEBURG 1:1 — Open-World 3D Mobile PWA

Maßstabsgetreues **1:1 Magdeburg** Open-World-3D-WebGL2-Erlebnis im cineastischen GTA-6-Stil auf Basis realer Geodaten (**LVermGeo Sachsen-Anhalt LoD2 + OpenStreetMap + LiDAR-DEM**), **Three.js + pmndrs/postprocessing** und **Rapier3D-WASM-Physik**.

## Startbefehle

```bash
npm install
npm run dev       # Lokaler Entwicklungsserver
npm run build     # TypeScript-Prüfung + Produktions-Build (dist/)
npm run preview   # Lokaler Preview-Server
```

Optionale Daten-/Asset-Regenerierung:
```bash
npm run fetch:data    # LVermGeo LoD2 WFS + OSM + DEM -> public/data/magdeburg_world.json
npm run fetch:assets  # Poly Haven CC0 PBR-Texturen, HDRIs, GLBs & Draco/Basis-Decoder
```

## Features

- **Reales 1:1 Magdeburg:** 6.334 LoD2-Gebäude mit Tangent-Space Parallax Interior Mapping, 3.497 Straßen, 474 MVB-Straßenbahngleis-Segmente, GLSL-Elbe-Wasser-Shader und 6 Hero-Wahrzeichen (*Magdeburger Dom*, *Grüne Zitadelle*, *Hasselbachplatz*, *Sternbrücke & Fürstenwall*, *Jahrtausendturm*, *Magdeburger Ring B71*) mit Schnellreise.
- **5 Wetter- & Tageszeit-Modi:** *Börde-Golden-Hour*, *Wechselhaft & Wind*, *Elbe-Morgennebel*, *Regen & Nasse Straßen* und *Nacht in Magdeburg* inkl. Tag-Nacht-Zyklus.
- **5 Fahrzeugklassen + Waffen:** *Polizei Sachsen-Anhalt* (Blau-Silber + LED-Blaulicht & Martinshorn), *Elbe GT Coupé*, *Börde Compact*, *Magdeburg Atlas SUV*, *Elbe Transporter*; Third-Person-Charakter mit *P99*, *MP5* und *G36*.
- **Mobile Landscape Touch-HUD & Debug-Konsole:** Dynamischer Floating-Joystick, Touch-Look & Feuern, Lenk-Umschalter, Vektor-Mini-Map und ein-/ausblendbare **`DBG`-Konsole** oben rechts (`console.error`, `window.onerror`, `webglcontextlost`, FPS, Draw-Calls, Gebäudezahl).

## Eigene `.glb`-Modelle per Drop-In ersetzen

Lege eigene `.glb`-Dateien in `public/assets/landmarks/` bzw. `public/assets/models/` ab und setze `enabled: true` in `src/config/assets.ts`.
