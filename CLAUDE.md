# Fire & Hydraulic Toolkit – notes for Claude

Installable web app (PWA) for fire protection and hydraulic design, built to grow one tool at a time.
Live at https://dartoutdoors.github.io/Fire/ – every push to `main` is tested and deployed by
`.github/workflows/deploy.yml`.

## Standards (Australia)
- Sprinklers: **AS 2118.1:2017**. Detection: **AS 1670.1:2018**. EWIS: **AS 1670.4:2018**.
- The user has supplied copies of these standards. When adding or changing rules, check them against the
  clause text and cite the clause next to the value (see `src/standards/*.js`).

## The user's design preferences (apply by default)
- **Light Hazard sprinklers: max 4.5 m between sprinklers, half that (2.25 m) to walls** – tighter than
  AS 2118.1 Cl 9.4.4 (4.8 m / 2.4 m). Keep the standard's limits for reference (`stdMaxSpacing`).
- Distance to walls is always half the spacing.
- Ceiling heights are entered in **mm**, default **2700**.
- Default EWIS speaker: **4 W ceiling speaker, 89 dB (1 W @ 1 m), 77 dB (1 W @ 4 m)**, selectable from
  `SPEAKER_CATALOGUE`.
- Layouts must pass a common-sense check, not just the rules: no devices tucked into corners, no bunched
  devices, regular rows, no redundant devices, and no over-design (e.g. speakers ~1 per 40–60 m² in offices).
- Sprinklers and Detection & EWIS are designed in separate tabs that share rooms and the floor plan.

## Code map
- `src/core/design.js` – layout engine, compliance checks, hydraulic / EWIS summaries (pure JS, tested).
- `src/core/geometry.js`, `src/core/roof.js` – polygons, coverage areas, roof slopes.
- `src/standards/` – rule tables with clause references.
- `src/modules/floorplan/` – the designer UI; `src/modules/calculators/` – calculators.

## Working on it
- `npm install` (copies pdf.js into `src/vendor`), `npm test`, `npm run serve` (http://localhost:8080).
- Add tests in `test/design.test.js` for any rule change, citing the clause. Check irregular rooms too.
- Bump `VERSION` in `src/app.js` for user-visible changes; the deployed app shows "Update now".
