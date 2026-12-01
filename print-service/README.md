# Ceylonry Print Service

Lets the POS print on **Xprinter** (and other ESC/POS) receipt and kitchen printers over **Wi-Fi** or **Ethernet**. A web page cannot connect to a network printer itself, so one computer in the shop runs this service and sends the print jobs on. USB printers and the system print dialog do not need it.

## What you need

* A Windows, Mac or Linux computer that stays on while the shop is open.
* [Node.js](https://nodejs.org) (the "LTS" version) installed on it.
* `ceylonry-print.js` (download it from the POS: Settings > Device Manager > Printers > Print service on this device).
* The printer on the same network as that computer, with a fixed IP address.

## Set up

1. Put `ceylonry-print.js` in a folder of its own, for example `C:\ceylonry`.
2. Open a terminal (Windows: Command Prompt) in that folder and run `node ceylonry-print.js`.
   To let tablets and other registers print through this computer, run `node ceylonry-print.js --lan` once; it is remembered. If the computer asks, allow it through the firewall on private networks only.
3. The window shows the **service key** and the **address**. In the POS, open Settings > Device Manager > Printers, enter both under **Print service on this device** and press **Save and check**. Do this on every device that prints.
4. Add the printer: **Add device**, Connection **Xprinter Wireless (Wi-Fi)** or **Xprinter Ethernet (LAN)**, type its IP address (port 9100), then **Test print**.

Find the printer's IP address on its self-test page (on most Xprinters: hold FEED while switching it on).

## Start it with the computer

* **Windows:** press `Win + R`, type `shell:startup`, and in that folder create a shortcut with the target `node C:\ceylonry\ceylonry-print.js`.
* **Mac:** System Settings > General > Login Items, add a small `.command` file containing `node /path/to/ceylonry-print.js`.
* **Linux:** a systemd user service running the same command.

## Browsers

Use Chrome or Edge. The first time, the browser may ask to let the site reach devices on your local network: choose **Allow**. Safari, including every browser on iPad and iPhone, blocks this, so use the system print dialog there.

## Safety

Only the Ceylonry websites can call the service from a browser, every request needs the service key, and it only sends to private network addresses on printer ports (9100 to 9103). Keep the key to your staff. To change it, delete `ceylonry-print.config.json`, start the service again and enter the new key in the POS. Traffic between a tablet and this computer is not encrypted, so use `--lan` only on a private shop network, not on guest Wi-Fi.
