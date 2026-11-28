// NodeMCU ESP8266 polling firmware for the Relay Vercel dashboard.
// Requires ArduinoJson v7+ and the ESP8266 Arduino core with BearSSL.
#include <ESP8266WiFi.h>
#include <WiFiClientSecureBearSSL.h>
#include <ESP8266HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>

const char* WIFI_SSID = "YOUR_WIFI_NAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* APP_HOST = "YOUR-APP.vercel.app"; // Hostname only, no https://
const char* DEVICE_TOKEN = "YOUR_DEVICE_TOKEN";

// Paste the trusted root certificate PEM for APP_HOST here. TLS validation is required.
static const char ROOT_CA[] PROGMEM = R"CERT(
PASTE_ROOT_CA_PEM_HERE
)CERT";

constexpr int RELAY_PIN = 4; // GPIO4, labelled D2 on a standard NodeMCU board.
constexpr int RELAY_ON_LEVEL = HIGH; // User's relay module is active HIGH.
constexpr int RELAY_OFF_LEVEL = LOW;
constexpr uint32_t POLL_INTERVAL_MS = 4000;
constexpr uint32_t MAX_RUN_MS = 60UL * 60UL * 1000UL;

bool relayOn = false;
uint32_t relayStartedAt = 0;
uint32_t timerDeadline = 0;
uint32_t lastPollAt = 0;
uint32_t lastReportedVersion = UINT32_MAX;
bool hasTimer = false;

String endpoint(const char* path) {
  return String("https://") + APP_HOST + path;
}

void setRelay(bool on) {
  digitalWrite(RELAY_PIN, on ? RELAY_ON_LEVEL : RELAY_OFF_LEVEL);
  if (on && !relayOn) relayStartedAt = millis();
  if (!on) {
    timerDeadline = 0;
    hasTimer = false;
  }
  relayOn = on;
}

bool requestJson(const String& url, const String& method, const String& body, JsonDocument& result) {
  BearSSL::X509List trustAnchor(ROOT_CA);
  BearSSL::WiFiClientSecure client;
  client.setTrustAnchors(&trustAnchor);
  HTTPClient http;
  if (!http.begin(client, url)) return false;
  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  http.addHeader("Content-Type", "application/json");
  int code = method == "POST" ? http.POST(body) : http.GET();
  String response = code > 0 ? http.getString() : "";
  http.end();
  if (code < 200 || code >= 300) return false;
  return deserializeJson(result, response) == DeserializationError::Ok;
}

void reportState() {
  StaticJsonDocument<64> response;
  String body = String("{\"state\":") + (relayOn ? "true" : "false") + "}";
  requestJson(endpoint("/api/device/report"), "POST", body, response);
}

void pollCommand() {
  StaticJsonDocument<256> response;
  if (!requestJson(endpoint("/api/device/poll"), "GET", "", response)) return;
  bool wanted = response["state"] | false;
  uint32_t version = response["version"] | 0;
  if (wanted != relayOn) setRelay(wanted);

  // Convert server's absolute timer into a local millis deadline so it still works offline.
  uint64_t until = response["timerUntil"] | 0ULL;
  uint64_t serverNow = response["serverNow"] | 0ULL;
  if (version != lastReportedVersion) {
    if (relayOn && until > serverNow) {
      uint32_t remaining = (uint32_t)min((uint64_t)MAX_RUN_MS, until - serverNow);
      timerDeadline = millis() + remaining;
      hasTimer = true;
    } else {
      timerDeadline = 0;
      hasTimer = false;
    }
  }
  lastReportedVersion = version;
  reportState(); // refresh the online heartbeat and reported state
}

void setup() {
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF_LEVEL); // Fail safe: relay starts OFF after reset.
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  // NTP isn't needed for the local one-hour cutoff. The server supplies timer time.
}

void loop() {
  const uint32_t now = millis();
  if (relayOn && (uint32_t)(now - relayStartedAt) >= MAX_RUN_MS) {
    setRelay(false);
    reportState();
  }
  if (relayOn && hasTimer && (int32_t)(now - timerDeadline) >= 0) {
    setRelay(false);
    reportState();
  }
  if (WiFi.status() == WL_CONNECTED && (uint32_t)(now - lastPollAt) >= POLL_INTERVAL_MS) {
    lastPollAt = now;
    pollCommand();
  }
  delay(20);
}
