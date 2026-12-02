# Ceylonry Print Helper

A small tray app (Windows notification area, Mac menu bar) that lets the POS print the **complete** receipt, logo and QR code included, on Wi-Fi and Ethernet receipt printers.

Why it exists: a web page cannot open a raw network connection, and the printer's own web page stops answering when it is sent pictures. The POS builds the finished receipt, hands it to this app on the same computer, and the app writes it to the printer's print port (9100).

## How the POS uses it

Nothing to set per printer. When the helper is running on the computer, receipts to a Wi-Fi or Ethernet printer print complete (logo and QR code included); when it is not running they print as text only through the printer's own web page, as before. Download links are in Settings > Device Manager.

On a Mac that blocks the app from the shop network (macOS 15 and later can do this without asking), the helper prints through a print queue it creates for the printer instead.

## Safety

- Listens on `127.0.0.1:9199` only.
- Answers only `https://ceylonrylabs.io` (and its subdomains) and `localhost` pages. Add exact extra origins, for example a deploy preview, with `CEYLONRY_HELPER_ORIGINS=https://preview.example.app`.
- Prints only to an address on the shop network (10.x, 172.16-31.x, 192.168.x, 169.254.x or a `.local` name), only on port 9100.

## Run and build

```bash
cd helper
npm install
npm start          # tray app for development
npm run dist       # .dmg for Mac (Intel and Apple Silicon) and the Windows installer .exe; output goes to helper/dist
npx electron-builder --win zip --x64   # Windows zip (no installer tool needed)
```

`server.js` is the whole service and is tested by `tests/print-helper.test.js`; `main.js` only adds the tray icon, start-at-login and Quit.

The Windows installer (.exe) is built by a tool that is Intel-only: build it on a Windows PC, or on an Apple Silicon Mac with Rosetta installed. Unsigned installers show a warning on first run (Mac Gatekeeper, Windows SmartScreen). Release builds should be signed.
