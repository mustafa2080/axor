# Third-party notices

Open-source packages and assets that ship inside the AXOR web app (what a visitor's browser downloads). Build-time tools (Vite, TypeScript, Vitest, oxlint, type packages) are development dependencies and are not distributed; their licences are in `node_modules/<package>/LICENSE`.

| Package | Version | Licence | Used for | Licence text |
|---|---|---|---|---|
| `three` (three.js) | 0.187.0 (pinned) | MIT | Real-time 3D on the world pages and the guide robot: WebGL renderer, GLB loader (`GLTFLoader`), animation mixer, generated reflection environment (`RoomEnvironment`); `GLTFExporter` in `frontend/scripts/build-robot.mjs` to build the robot model. Loaded lazily, only by pages with a 3D scene. | `docs/brand/three-LICENSE.txt` |
| `lucide-react` (Lucide icons) | 1.88.0 (pinned) | ISC | The one icon set of the interface. | `docs/brand/lucide-LICENSE.txt` |
| `react`, `react-dom` | 19.x (see `pnpm-lock.yaml`) | MIT | UI library. | `node_modules/react/LICENSE` |
| `@fontsource/ibm-plex-sans-arabic` (IBM Plex Sans Arabic) | 5.3.x | OFL-1.1 (font), MIT (package) | Arabic and Latin text; font files served from the site itself. | `node_modules/@fontsource/ibm-plex-sans-arabic/LICENSE` |
| `@fontsource/ibm-plex-sans-condensed` (IBM Plex Sans Condensed) | 5.3.x | OFL-1.1 (font), MIT (package) | Numerals. | `node_modules/@fontsource/ibm-plex-sans-condensed/LICENSE` |

Type definitions used at build time for the 3D code: `@types/three` 0.187.0 (MIT, development only).

## Made in this project (no third-party licence)

- **Guide robot model** `frontend/public/models/guide-robot.glb`: built procedurally by `frontend/scripts/build-robot.mjs` from three.js primitive geometry. No third-party model, texture or scan is included.
- **Globe land mask** `frontend/src/public/world/land-mask.ts`: a hand-made low-resolution approximation of the continents written for this project. No map data set, tiles or library.
- **Reflection environment** of the 3D scenes: generated in the browser from code (`RoomEnvironment`, part of three.js). No HDR file is downloaded.

## Generated illustrations

The images under `frontend/public/images/ai/`, `frontend/public/images/world/` and `frontend/public/images/gallery/` are AI-generated illustrations (see `docs/brand/README.md`). Check the terms of use of generated images before commercial publication.

## Rules for adding a dependency

Permissive open-source licences only (MIT, Apache-2.0, BSD, ISC), from the npm registry, pinned to an exact version, recorded in this file with its licence text kept in the repository, loaded from the site itself (no CDN, no remote fonts, textures, decoders or workers), and compatible with the strict Content-Security-Policy (ADR-0014): no `eval`, no injected `<style>` or inline `style=""`.
