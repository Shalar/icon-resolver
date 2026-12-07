# Changelog

## 0.4.0

### Changed
- **Custom icons are `custom-<name>`** (was `custom:<name>`), so every prefix ends in `-` like `fa-`, `mdi-`, `si-`, `hl-` and `sh-`. The old `custom:` form is no longer recognised; apps that stored it should rewrite it.

## 0.3.4

- First release published from GitHub Actions with npm trusted publishing (provenance attached). No code changes.

## 0.3.3

First public release on npmjs.

- `publishConfig` no longer points at a private registry; the package is published with `access: public`.
- `@iconify/utils` and `@iconify/types` are now caret ranges (`^3.1.7`, `^2.0.0`), so apps get their fixes without waiting for a release.
- Declares `engines.node >=22`, and adds a changelog, keywords, homepage and issue links.

## 0.3.2

- Fetched SVGs that contain active content (scripts, event handlers, external references) are rejected; harmless export-tool leftovers are repaired first, then checked again.

## 0.3.0

- Rebuilt resolver with grab-and-cache server support (`/server`: `IconFetcher`, file-system and memory stores, host policy, discovery).
- Renamed to `@diademwom/icon-resolver`.
