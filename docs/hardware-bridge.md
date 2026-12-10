# CrateTrack Hardware Bridge & Defense Runbook

## Architecture

    CanMV K230 (OCR ROI JSON)
       |  Wi-Fi LAN -> MQTT QoS 0 (topic: canmv/ocr, port 1883)
       v
    Local PC Mosquitto Broker (0.0.0.0:1883)
       |
       +--> Option A: Node-RED flow (bridge/node-red-flow.json)
       |       OR
       +--> Option B: Zero-dependency Node bridge (bridge/mqtt-bridge.mjs)
               |
               v  HTTPS POST + x-ingest-secret header
         CrateTrack /api/scale/ingest (Vercel / Next.js)
               |
               v
         Supabase scale_telemetry -> Live Scale Telemetry UI

## 1. Local PC & Mosquitto Setup (Windows)

1. Confirm your PC LAN IPv4 address on the `<WIFI_SSID>` network:

    ipconfig

   Use the active Wi-Fi/LAN `IPv4 Address` as `<PC_LAN_IPV4>`.

2. Configure Mosquitto 2.x (`C:\Program Files\mosquitto\mosquitto.conf`) so LAN devices (the K230) can connect while local bridges connect via `127.0.0.1:1883`:

    listener 1883
    allow_anonymous true

   Restart the `mosquitto` service after editing `mosquitto.conf`.

3. Allow TCP port `1883` inbound in Windows Defender Firewall (run PowerShell as Administrator if blocked):

    New-NetFirewallRule -DisplayName "Mosquitto MQTT 1883" -Direction Inbound -Protocol TCP -LocalPort 1883 -Action Allow

## 2. CanMV K230 IDE Checklist

1. Set local-only placeholders in the K230 script (never commit real Wi-Fi credentials):
   - `WIFI_SSID = "<WIFI_SSID>"`
   - `WIFI_PASSWORD = "<WIFI_PASSWORD>"`
   - `BROKER_IP = "<PC_LAN_IPV4>"`
2. Ensure the entry guard reads `if __name__ == "__main__":`.
3. Ensure `publish_ocr_to_mqtt` clears `last_texts` and publishes `{"left": "", "right": ""}` once after consecutive blank frames so void-then-reweigh with the same crate/weight always re-triggers telemetry.

## 3. Running the Bridge

### Option A: Zero-Dependency Node.js Bridge (`bridge/mqtt-bridge.mjs`)

Requires Node.js 18+ (`node:net` + built-in `fetch`, no `npm install` needed).

In VS Code PowerShell 5.1 (pointing to Vercel):

    $env:MQTT_HOST = "127.0.0.1"
    $env:MQTT_PORT = "1883"
    $env:MQTT_TOPIC = "canmv/ocr"
    $env:CRATETRACK_INGEST_URL = "https://<YOUR_VERCEL_DOMAIN>/api/scale/ingest"
    $env:SCALE_INGEST_SECRET = "<YOUR_SCALE_INGEST_SECRET>"
    node bridge\mqtt-bridge.mjs

For local Next.js dev testing, set:

    $env:CRATETRACK_INGEST_URL = "http://localhost:3000/api/scale/ingest"

### Option B: Node-RED Flow (`bridge/node-red-flow.json`)

1. Start Node-RED (`node-red`) and open `http://127.0.0.1:1880`.
2. Open **Menu -> Import**, select `bridge/node-red-flow.json`, and click **Import**.
3. Open **Inject x-ingest-secret** and replace `<YOUR_SCALE_INGEST_SECRET>` with your real `SCALE_INGEST_SECRET` (or configure `SCALE_INGEST_SECRET` as a Node-RED environment variable).
4. Open **POST CrateTrack Ingest** and replace `<YOUR_VERCEL_DOMAIN>` with your deployed Vercel domain.
5. Click **Deploy** and verify the `mqtt in` node status shows **connected**.

## 4. Vercel Environment Checklist

Verify these server-side environment variables are configured in Vercel (**Project Settings -> Environment Variables**):
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SESSION_SECRET`
- `SCALE_INGEST_SECRET`

Redeploy after any environment variable change.

## 5. Defense Day Verification & Troubleshooting

Test the full local MQTT -> Bridge -> Ingest pipeline using `mosquitto_pub`:

    & "C:\Program Files\mosquitto\mosquitto_pub.exe" -h 127.0.0.1 -p 1883 -t "canmv/ocr" -m '{"left":"CR-0001","right":"18.45 kg"}'

Common failure modes:
- **HTTP 401 from `/api/scale/ingest`:** `SCALE_INGEST_SECRET` in the bridge/Node-RED does not match Vercel's `SCALE_INGEST_SECRET` (or Vercel was not redeployed after setting it).
- **K230 `MQTT error` / timeout:** `BROKER_IP` is stale (recheck `ipconfig`), `mosquitto.conf` lacks `listener 1883` + `allow_anonymous true`, Windows Firewall blocks TCP `1883`, or the Wi-Fi network enforces AP/client isolation (switch to a phone hotspot or dedicated router for defense).
- **Empty/stale scale telemetry after removing crate:** Confirm the K230 blank-frame clear patch is active so `{"left": "", "right": ""}` resets `scale_telemetry`.