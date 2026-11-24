Overview
- Logic-only, framework-agnostic icon resolver: Dashy-style icon strings in, typed ResolvedIcon metadata out.

Conventions
- No React or DOM dependencies, and no Node-only APIs outside src/server/. Emits typed metadata only.
- Classes, explicit types, no `any`, no I-prefixed interfaces. Lint: `npm run lint` (typescript-eslint strictTypeChecked).
- Keep provider lists alphabetized where prefixes don't overlap; expose defaults via `getDefaultProviders()`.
- `resolve()` stays synchronous and offline. Anything needing data or the network loads in an async factory first.
- Grab-and-cache: providers attach `remote` to images, and only src/server/IconFetcher.warm() fetches. get() never fetches.
- Optional peer data packages are imported only from src/sets/* (subpath exports), never from the core.

File Index
- package.json: Package manifest for @diademwom/icon-resolver, with subpath exports (., ./server, ./mdi, ./simple-icons, ./emoji-shortcodes)
- LICENSE: MIT, © Shalar
- README.md: Usage, string forms, Font Awesome licence, safety, bundle sizes, licences
- src/AGENTS.md: Index for source files and providers
- test/: vitest suites; networkGuard.ts blocks fetch/XHR/WebSocket for every test
- scripts/measure-bundles.mjs: esbuild bundle size report per provider
- tsconfig.json (core, no Node types) / src/server/tsconfig.json / test/tsconfig.json / tsconfig.build.json: strict typechecks and the build to dist/
- eslint.config.js: lint rules

Last Updated: 2026-11-23
