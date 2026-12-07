# Hand-Cranked Cart — Interactive 3D Drive Simulator

**ME EXPO | ME210 Cornerstone Design | Section #02 | Team 03 — Mechanical Engineering Department, KFUPM**

| Member | ID |
| --- | --- |
| Hassan Alshakhs | 202537610 |
| Reda Almulfi | 202454220 |
| Mohammed Alharbi | 202437080 |
| Abdulamlik Alshaalan | 202465920 |

A real-time 3D simulator of our cart, built from the team's SOLIDWORKS assembly. Visitors can drive the cart forward and in reverse, apply the foot brake, adjust the telescoping handle, load cargo, show a seated rider, and switch between nine views (realistic, mechanical, transparent, exploded, wireframe, power transmission, braking, handle adjustment, structural). Live telemetry shows distance, wheel revolutions, crank and lever angle, brake state and the static FEA results for the selected cargo. The structural section lets you hover the FEA plots to read values, compare load cases and pin points onto the 3D model.

## Live site

Served by GitHub Pages from the `docs/` folder: `https://<your-username>.github.io/hand-cranked-cart/`

## How it works

- **Geometry**: the display tessellation saved by SOLIDWORKS in each part file, placed with the component transforms of the top-level assembly (118 components, glTF 2.0 in `public/assets/cart.gltf.json`). Materials come from each part's material record.
- **Motion**: the drive is a four-bar crank–rocker (lever → connecting rod → crank pin on twin crank discs → front half-axles). `src/kin.js` solves it every frame. It reproduces the team's 12-frame motion study to within 0.5° of lever angle.
- **Rider**: an articulated mannequin posed with two-bone inverse kinematics (`src/rider.js`).
- **Structure**: values are read from the team's static FEA plots (`tools/feamaps.py` calibrates each colour bar).

## Limits

Speed is set by the operator's stroke rate; cargo and rider mass do not change it (no dynamic model). The stop after the brake shoe contacts the tyre is illustrative. The handle locking pin is not in the CAD. Rider masses are visual only; every FEA case uses a 77.3 kg person.

## Build

```bash
npm install
npm run dev      # local development
npm run build    # writes the site to docs/ for GitHub Pages
```

`tools/` holds the Python scripts used to extract geometry and calibrate the FEA plots from the SOLIDWORKS files; they expect local paths and are kept for reference.

## License

MIT — see `LICENSE`.
