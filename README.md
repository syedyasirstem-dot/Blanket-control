# Relay — ESP32 dashboard starter

A responsive web dashboard and Vercel API for switching a NodeMCU ESP8266 relay on GPIO4 (D2 on standard NodeMCU boards). The relay is configured active HIGH. The web app stores the requested and reported relay state in Upstash Redis. The ESP8266 polls for desired state and reports the state it applied. The browser never receives the device token.

## Configure

1. Create a Redis database in Upstash and copy its REST URL and REST token.
2. Deploy this folder as a Vercel project. Add these environment variables in **Project Settings → Environment Variables** (Production and Preview as needed):
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
   - `CONTROL_TOKEN` — a long random secret used by the dashboard.
   - `DEVICE_TOKEN` — a different long random secret used only by the ESP32.
3. Redeploy after setting the variables. Open the site, click the gear, and paste the `CONTROL_TOKEN` to connect.
4. Open `esp8266_relay.ino` in Arduino IDE. Install ArduinoJson 7+, select a NodeMCU 1.0 (ESP-12E Module) board, and fill in the Wi-Fi name/password, Vercel hostname, and `DEVICE_TOKEN` in the sketch. Add the trusted root CA certificate for your deployed hostname in `ROOT_CA`; TLS certificate checks are enabled and the sketch will not connect until a valid root CA is provided. Upload the sketch to the NodeMCU.

The poll endpoint refreshes the online heartbeat and sends timer updates. The dashboard considers the device online for 30 seconds after its last poll/report. Keep the two tokens private. Add authentication/access protection to the Vercel site if anyone besides you can reach its URL.

## Dashboard features

- Live on/off state, last update, and a disconnected indicator after 30 seconds without a device heartbeat.
- Current run time, based on the ESP8266's reported on time.
- An auto-off timer from 5 to 60 minutes. Set it while the device is online and on; the ESP8266 keeps the countdown locally after receiving it, so a later Wi-Fi drop does not stop that countdown.
- A one-hour maximum run time enforced on the ESP8266 itself, even without Wi-Fi. The server also expires the one-hour command as a backup.

## Hardware and safety

GPIO4 is D2 on standard NodeMCU ESP8266 boards. The sketch uses active HIGH and starts the relay OFF. Confirm the board pin labels and relay input behavior before powering it. Test first with a low-voltage load. Relay wiring can expose dangerous mains voltage; do not connect household wiring yourself. Get a knowledgeable adult or qualified electrician to handle mains wiring and enclosure/safety checks.

The dashboard opens in preview mode without credentials. Preview clicks only change the display and do not send real commands. This project has no database migration or build step; Vercel serves the static files and `/api` functions.

