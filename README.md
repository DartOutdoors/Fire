# Fire & Hydraulic Toolkit

**Live app: https://dartoutdoors.github.io/Fire/**

A desktop calculator suite for fire protection and hydraulic design, built to grow one tool at a time.
Standards basis: **AS 2118.1:2017** (sprinklers), **AS 1670.1:2018** (detection) and **AS 1670.4:2018** (EWIS), checked clause by clause.

## What it does

### Floor Plan Designer
1. **Import a floor plan** – PDF (any page) or image (PNG/JPG/…), or skip it and draw on the grid.
2. **Set the scale** – type the PDF drawing scale (e.g. 1:100), or *Calibrate* by clicking two points a known distance apart.
3. **Draw rooms** over the plan – rectangles or polygons (snaps to grid, corners and walls).
4. **Describe each room** – room / occupancy type (sets defaults), ceiling height (mm), **roof slope** (flat, single pitch or gable, in degrees, on the room's own ceiling or the roof above the void) and **ceiling void depth** (mm).
5. **Design each system in its own tab** – *Sprinklers* and *Detection & EWIS* share the rooms and plan; each tab has its own tools, settings, results, rules, report, PNG and CSV. Devices are laid out automatically:
   - **Sprinklers** (AS 2118.1:2017): LH ≤ 21 m² / 4.8 m / 2.4 m to walls, or 12 m² / 4.2 m / 2.1 m reduced coverage (Cl 9.4); OH ≤ 12 m² / 4.2 m / 2.1 m (Cl 10.4); HH process ≤ 12 or 9 m² / 3.7 m (Cl 11.4); ≥ 2 m apart, ≥ 100 mm from walls.
   - **Smoke / heat detectors** (AS 1670.1:2018): smoke – every point within 7 m, ≤ 10 m apart, 0.3–5 m from walls; heat – 5 m, 7 m, 0.3–3.5 m. Sanitary spaces under 3.5 m² exempt.
   - **Ceiling voids**: sprinklers per AS 2118.1 Cl 5.8 (exempt < 200 mm or non-combustible; 200–800 mm skeleton QR LH at 42 m² / 6.0 × 7.0 m or fire & draft stops; deeper – QR Light Hazard; storage or deformable ceilings – the hazard below), calculated separately from the room (Cl 10.5.4). Detection per AS 1670.1 Cl 3.27.4 / 3.28(b), with 15 m / 10 m smoke spacing in voids up to 2 m (Cl 5.1.7).
   - **Sloping roofs**: sprinkler row within 750 mm of the apex above 1 in 3 (Cl 5.5.3(c)), OH arrays of Table 10.2.3 above 6°; detector row 0.5–1.5 m from the apex, rows ≤ 7 m (heat) / 10 m (smoke) apart (AS 1670.1 Cl 4.1.3, 5.1.3).
   - **Warning speakers** (AS 1670.4:2018 Cl 4.6–4.9, same as AS 1670.1 Cl 3.22) – default speaker 4 W, 89 dB (1 W @ 1 m) = 77 dB (1 W @ 4 m), selectable from a catalogue or edited to suit a product: ≥ 75 dB(A) and ≥ 10 dB above ambient, ≤ 105 dB(A), ≤ 15 dB variation, spaced ≤ 2 × ceiling height. Ceiling speakers in normal rooms; wall-mounted aimed horns in noisy, high-ceiling or large spaces; visual alarms flagged above 85 dB(A).
6. **Fine-tune** – drag, add or delete devices. The live checker flags anything non-compliant on the plan (red dots mark uncovered areas) and lists the issues.
7. **Results** – sprinkler design basis per hazard to the AS 2118.1:2017 method (LH 6 heads at 70 kPa; OH 6/12/18/30 heads at 60 L/min; HHP density over area), flow and pressure per head, demand, duration and storage (+20 %); amplifier load (+25 % spare); detector counts.
8. **Export** – printable design report (Print → Save as PDF), PNG plan image, CSV device schedule. Projects save as `.fhd` files (plan image included).

All rule values are editable per project (*Project & rules* tab), so the tool keeps up with new editions of the standards or project-specific requirements.

### Calculators
- **Pipe Friction Loss** – Hazen-Williams (AS 2118.1 form), pipe size tables, static head, velocity.
- **Sprinkler Flow & Pressure** – Q = K√P, density × area vs minimum pressure.
- **Speaker SPL** – EWIS speaker level at a listener and max reach against the AS 1670.4 target.
- **Unit Converter** – pressure, flow, length, area, density, volume, K-factor.

## Using it

**Web app (recommended):** open **https://dartoutdoors.github.io/Fire/** in Chrome or Edge and click **Install as app** in the sidebar (or the install icon in the address bar). It then runs in its own window, works offline, and updates itself: when a new version is published you'll see *"A new version of the toolkit is available – Update now"*.

Your floor plans and projects never leave your computer. The website only delivers the program; plans are processed in the browser and projects are saved as `.fhd` files wherever you choose. In Chrome / Edge, **Save** writes back to the same file, and double-clicking a `.fhd` file opens it in the installed app.

## How updates are published

```
change code → push to main → GitHub Actions runs the tests → builds the site → publishes to GitHub Pages
```

The workflow is `.github/workflows/deploy.yml`. If the tests fail, nothing is published. Each build is stamped with its date and commit (shown at the bottom of the sidebar).

**One-time setup:** in the GitHub repository go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.

## Developing

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
```

Run the app from source in a browser at http://localhost:8080:

```bash
npm run serve
```

Build and serve the website exactly as it will be deployed (offline caching and updates switched on):

```bash
npm run serve:site
```

Run the tests:

```bash
npm test
```

### Desktop (Electron) version

The same code also runs as a desktop app, which is useful if a feature ever needs deeper access to the computer:

```bash
npm start
```

```bash
npm run dist:win
```

## Keyboard shortcuts (Floor Plan Designer)

| Key | Action | Key | Action |
|---|---|---|---|
| V | Select / move | 1 | Place sprinkler |
| H / hold Space | Pan | 2 | Place smoke detector |
| R | Rectangle room | 3 | Place heat detector |
| P | Polygon room | 4 | Place EWIS speaker |
| C | Calibrate scale | Del | Delete selection |
| M | Measure | Arrows | Nudge 0.1 m (Shift = 1 m) |
| Enter | Close polygon | Esc | Cancel / deselect |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo | Ctrl+0 | Zoom to fit |
| Alt (while drawing) | Ignore snapping | Shift (polygon) | 90° lines |

Scroll to zoom; drag empty space to pan; Shift-click / Shift-drag to select several; double-click a selected room's edge to add a corner, or a corner to remove it.

## Design assumptions and limits

- Standard-coverage spray sprinklers and point detectors on **flat, unobstructed ceilings**. Beams, bulkheads, sloping ceilings, ceiling / floor voids, obstructions and concealed spaces are not modelled.
- The sprinkler demand is a **density/area estimate at the sprinklers**. It excludes imbalance, pipe friction, static head, hose / hydrant allowances and valve losses, so a full hydraulic calculation is still required.
- Speaker levels use a **direct-field** model (reflected sound ignored), which is normally conservative. Speech intelligibility (STI ≥ 0.5) must be verified at commissioning.
- Room-type hazard classes follow AS 2118.1 Appendix A. Confirm the classification for the actual use and fire load; the app warns where a room's hazard differs from its type's usual class.
- High Hazard storage needs a specialist storage design (AS 2118.1 Cl 11.5–11.6) and is not calculated. Detector clearances from air-supply openings (0.4 m heat / 0.9 m smoke) are not modelled.
- **Default rule values must be confirmed against the current editions of the standards.** This is a design aid; final designs need review by a competent fire protection designer.

## Project structure

```
src/                          The whole app – served as-is as the website
  index.html, styles.css
  manifest.webmanifest, sw.js Installable web app + offline / update service worker
  app.js                      Sidebar + module registry  ← add new tools here
  core/
    design.js                 Layout engine, compliance checks, summaries (pure JS, unit tested)
    geometry.js               Polygon maths
    platform.js, ui.js        File I/O (desktop, Chrome/Edge file access, or download), DOM + dialog helpers
  standards/                  Rule tables: sprinklers.js, detection.js, ewis.js, roomTypes.js
  modules/
    floorplan/                Floor Plan Designer (canvas, panels, import, report)
    calculators/              One file per calculator (common.js = shared page scaffold)
  vendor/pdfjs/               PDF engine – copied in by `npm install` (not committed)
scripts/                      vendor.mjs, build-web.mjs (→ _site/), serve.mjs (dev server)
test/                         node --test unit tests for the design engine
.github/workflows/deploy.yml  Test + publish to GitHub Pages on every push to main
main.js / preload.js          Optional Electron desktop shell
```

### Adding a new tool

Create a module that exports `{ id, title, group, icon, mount(el) }` and add it to the `MODULES` list in `src/app.js`. For a simple input → result calculator, copy `src/modules/calculators/kFactor.js`. The `calculator()` helper builds the page from a list of inputs and a `compute` function.
