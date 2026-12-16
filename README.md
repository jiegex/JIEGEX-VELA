# JIEGEX · VELA

A clean, TV-friendly video discovery and playback interface.

## Project principles

- Keep VELA separate from the JIEGEX-IPTV live-TV repository.
- Prioritize TV remote navigation, readable typography, and a calm dark interface.
- Keep source configuration local by default; never commit private tokens or credentials.
- Support adapters for compatible catalogue APIs only after their protocols are verified.
- Playback engines are platform-specific: web playback first, with native Android playback (Media3/libmpv) planned separately.

## Current status

This repository starts with the UI foundation only. No third-party video sources are bundled, and no playback availability is implied.

## Development

```bash
npm install
npm run dev
```

## Roadmap

1. Responsive VELA home screen and navigation.
2. Search, category browsing, detail and episode views.
3. Local source management with format validation.
4. Web playback capability detection and error handling.
5. Android TV application and native player integration.
