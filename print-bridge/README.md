# TouchQR Local Print Bridge

Enables **1-click silent printing** from Chrome/Edge on your Counter PC directly to separate **Kitchen** and **Counter** LAN/Wi-Fi thermal printers (TCP port `9100`) without opening the browser print popup.

## Setup on Counter PC
1. Ensure **Node.js** (v18+) is installed on the Counter PC.
2. Double-click `Start-PrintBridge.bat` (or run `node print-bridge/server.mjs`).
3. In **TouchQR Admin -> Settings -> Orders & Devices -> Thermal Receipt Printer & Routing**:
   - Select **Advanced Routing**
   - Enter your Kitchen LAN Printer IP (e.g. `192.168.1.200`)
   - Enter your Counter LAN Printer IP (e.g. `192.168.1.201`)
   - Save Changes and click **Test Print Bridge** inside the Pairing Guide.
