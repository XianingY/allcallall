# AllCallAll Desktop

Desktop uses Electron as a thin shell around the Web client.

The process implementation is organized by responsibility under `src/`:

- `src/main/index.cjs` owns the Electron main process, window lifecycle,
  permissions, downloads, and protocol handling.
- `src/preload/index.cjs` exposes the minimal isolated renderer bridge.
- `src/shared/route-utils.cjs` contains pure Web/deep-link normalization.

The root `main.cjs`, `preload.cjs`, and `route-utils.cjs` files are
compatibility loaders. Existing Electron entrypoints and local scripts can keep
using those paths while new code targets the responsibility-specific modules.

## Local development

Install workspace dependencies once from the repository root, then start the Web
client and Electron in separate terminals:

```bash
cd ..
pnpm install --frozen-lockfile
cd web
pnpm run dev
```

```bash
cd desktop
pnpm run dev
```

## Checks and packaging

```bash
cd desktop
pnpm run check
pnpm run lint
pnpm run build
```

`pnpm run build` creates an unpacked Electron app in `desktop/dist` for smoke testing. Use `pnpm run dist` only when you are ready to create platform installers.

`pnpm run check` also validates desktop deep-link normalization without starting Electron. This covers:

- `allcallall://rooms/:roomId`
- `allcallall://meetings/:roomId`
- `allcallall://conversations/:conversationId`
- `allcallall://meetings`
- Web routes such as `/meetings/:roomId`
- rejection of non-AllCallAll external route targets

## Notes

- Default web URL: `http://localhost:5173`
- Override with `ALLCALLALL_WEB_URL`
- Override the managed download folder with `ALLCALLALL_DOWNLOAD_DIR`
- Default managed download folder: `~/Downloads/AllCallAll`
- Desktop opens to `/meetings` and reuses the Web routes `/meetings/:roomId` and `/conversations/:conversationId`
- The Electron package registers the `allcallall://` scheme; legacy `allcallall://rooms/:roomId` links are normalized to `/meetings/:roomId`
- Auto-update and native screen sharing are intentionally out of scope for this thin shell. Billing and Web Push are handled by the loaded Web app when its runtime config is present.
