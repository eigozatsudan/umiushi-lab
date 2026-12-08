# Repository Guidelines

## Project Structure

Umiushi Lab is a Three.js aquarium written in TypeScript. Start in `src/main.ts`, which launches the scene. Edit `index.html` and `src/style.css` for the observation panel, and `src/scene.ts` for specimen selection, lighting, and the render loop.

The visual assets are procedural. Edit `src/aquarium.ts` for tank geometry, `src/seaSlug.ts` for body shape, and `src/slugDetails.ts` for markings and appendages. Species names and traits live in `src/species.ts`. Movement is split between `src/crawl.ts` for crawling and swimming and `src/surfaceDrift.ts` for surface drift.

When adding a user-facing feature, prepend a dated Japanese entry to the 更新履歴 list in `index.html`. Describe what the user can do and where to find it.

## Development Commands

Use the Node.js version in `.nvmrc` to run the TypeScript-backed tests directly. Run commands from the repository root.

- `npm ci` installs the versions recorded in `package-lock.json`.
- `npm run dev` starts Vite at `http://localhost:5173` with live updates.
- `npm run build` runs strict TypeScript checks and creates the production bundle in `dist/`.
- `npm run preview` serves the built bundle locally.
- `docker compose up --build -d dev` starts the development server in Docker.

## Coding Style

Follow the source files’ two-space indentation, single-quoted strings, and ES module imports. Use camelCase for functions and module filenames such as `createSeaSlug` and `seaSlug.ts`. Use PascalCase for types such as `Species` and `import type` for type-only dependencies. Match the surrounding formatting. The project has no configured linter or formatter.

## Testing Guidelines

Tests are standalone Node.js scripts using `node:assert/strict`. Name new scripts for the behavior they exercise, following `tests/ground-contact.mjs`. The project has no configured coverage threshold.

- `node tests/ground-contact.mjs` checks terrain contact, rest, and resumed crawling.
- `node tests/swimming.mjs` checks swimming, landing, tank bounds, and surface drift.

For rendering or input changes, follow the browser checks in `README.md`, including day/night lighting, specimen selection, and touch controls.

## Commits and Pull Requests

Use a short imperative commit subject that names the behavior changed, such as `Keep swimming slugs above the sand`. In a pull request, describe the visible effect, link any related issue, and list the checks you ran. Include a screenshot for appearance changes or a short recording for motion changes.
