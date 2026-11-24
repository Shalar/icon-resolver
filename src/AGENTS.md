Overview
- Source for the icon resolver: shared types, the IconResolver class, providers, safety helpers and data loaders.

Conventions
- Providers implement IconProvider and return ResolvedIcon, a ProviderFailure (via fail()), or null.
- Validate every input with src/safety helpers. Never put input text into SVG bodies or class names unvalidated.

File Index
- index.ts: Public API exports
- server/: Node-only entry (subpath ./server): IconFetcher, IconStore implementations, HostPolicy, icon link discovery, byte sniffing, SVG safety check and export-junk repair (svgSafety.ts: findSvgActiveContent, prepareSvg), local folder scan, fontAwesomeLicenseFromEnv()
- cacheKey.ts / sha256.ts: Collision-free cache key escaping and validation, and pure-JS SHA-256
- IconResolver.ts: Provider pipeline, fallback chain, explain()
- types.ts: ResolvedIcon, IconProvider, IconContext, FailureReason and options
- defaults.ts: getDefaultProviders()
- builtinIcon.ts: Built-in fallback SVG
- dashyForms.ts: Recognizes known icon forms, to report provider-disabled
- errors.ts / failure.ts: ConfigurationError, and helpers for ProviderFailure
- hash.ts: FNV-1a and seeded PRNG for generative icons
- safety/patterns.ts, safety/urlGuard.ts: Slug patterns, URL validation, base URL normalization
- providers/: CustomProvider, DirectUrlProvider, EmojiProvider, FaviconApiProvider, FaviconProvider, FontAwesomeProvider, GenerativeProvider, IconifyProvider, LocalImageProvider, RemoteIconSetProvider, SlugImageProvider (DashboardIconsProvider, SelfHstProvider)
- sets/: Lazy loaders for optional data packages (mdi, simpleIcons, emojiShortcodes)

Last Updated: 2026-11-23
