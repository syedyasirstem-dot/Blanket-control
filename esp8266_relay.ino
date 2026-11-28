// Cozy blanket controller for a NodeMCU ESP8266.
// Relay: GPIO4 (D2 on standard NodeMCU boards), active HIGH.
// Requires the ESP8266 Arduino core and ArduinoJson 7.x.

#include <ESP8266WiFi.h>
#include <WiFiClientSecureBearSSL.h>
#include <ESP8266HTTPClient.h>
#include <ArduinoJson.h>

// Fill these in locally. Do not commit real credentials to GitHub.
const char* WIFI_SSID = "YOUR_WIFI_NAME";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* APP_HOST = "toasty-blanket.vercel.app"; // Hostname only; no https://
const char* DEVICE_TOKEN = "YOUR_DEVICE_TOKEN";

// Replace this placeholder with the trusted root CA PEM for APP_HOST.
// TLS certificate validation stays enabled; do not use setInsecure().
static const char ROOT_CA[] PROGMEM = R"CERT(
PASTE_ROOT_CA_PEM_HERE
)CERT";

constexpr uint8_t RELAY_PIN = 4; // GPIO4, labelled D2 on a standard NodeMCU.
constexpr uint8_t RELAY_ON_LEVEL = HIGH;
constexpr uint8_t RELAY_OFF_LEVEL = LOW;
constexpr uint32_t POLL_INTERVAL_MS = 4000;
constexpr uint32_t MAX_CONTINUOUS_RUN_MS = 60UL * 60UL * 1000UL;
constexpr uint32_t HTTP_TIMEOUT_MS = 6000;

bool relayIsOn = false;
bool hasLocalTimer = false;
uint32_t relayStartedAt = 0;
uint32_t timerDeadline = 0;
uint32_t lastPollAt = 0;
uint32_t lastCommandVersion = UINT32_MAX;

String endpoint(const char* path) {
  return String("https://") + APP_HOST + path;
}

bool postJson(const String& url, const String& body, JsonDocument& response) {
  BearSSL::X509List trustAnchor(ROOT_CA);
  BearSSL::WiFiClientSecure client;
  client.setTrustAnchors(&trustAnchor);

  HTTPClient http;
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(client, url)) return false;

  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  http.addHeader("Content-Type", "application/json");
  const int status = http.POST(body);
  const String payload = status > 0 ? http.getString() : String();
  http.end();

  if (status < 200 || status >= 300) return false;
  return deserializeJson(response, payload) == DeserializationError::Ok;
}

bool getJson(const String& url, JsonDocument& response) {
  BearSSL::X509List trustAnchor(ROOT_CA);
  BearSSL::WiFiClientSecure client;
  client.setTrustAnchors(&trustAnchor);

  HTTPClient http;
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(client, url)) return false;

  http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
  const int status = http.GET();
  const String payload = status > 0 ? http.getString() : String();
  http.end();

  if (status < 200 || status >= 300) return false;
  return deserializeJson(response, payload) == DeserializationError::Ok;
}

void setRelay(bool turnOn) {
  digitalWrite(RELAY_PIN, turnOn ? RELAY_ON_LEVEL : RELAY_OFF_LEVEL);

  if (turnOn && !relayIsOn) relayStartedAt = millis();
  if (!turnOn) {
    hasLocalTimer = false;
    timerDeadline = 0;
  }
  relayIsOn = turnOn;
}

void reportRelayState() {
  StaticJsonDocument<64> response;
  const String body = String("{\"state\":") + (relayIsOn ? "true}" : "false}");
  postJson(endpoint("/api/device/report"), body, response);
}

void pollForCommand() {
  StaticJsonDocument<256> response;
  if (!getJson(endpoint("/api/device/poll"), response)) return;

  const bool requestedState = response["state"] | false;
  const uint32_t version = response["version"] | 0;
  const uint64_t timerUntil = response["timerUntil"] | 0ULL;
  const uint64_t serverNow = response["serverNow"] | 0ULL;

  if (requestedState != relayIsOn) setRelay(requestedState);

  // Convert the server timer to a millis() deadline so it keeps running offline.
  if (version != lastCommandVersion) {
    if (relayIsOn && timerUntil > serverNow) {
      uint64_t remaining = timerUntil - serverNow;
      if (remaining > MAX_CONTINUOUS_RUN_MS) remaining = MAX_CONTINUOUS_RUN_MS;
      timerDeadline = millis() + static_cast<uint32_t>(remaining);
      hasLocalTimer = true;
    } else {
      hasLocalTimer = false;
      timerDeadline = 0;
    }
    lastCommandVersion = version;
  }

  reportRelayState(); // Also refreshes the dashboard's online heartbeat.
}

void setup() {
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_OFF_LEVEL); // Fail safe: start with the blanket OFF.
  relayIsOn = false;

  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void loop() {
  const uint32_t now = millis();

  // These safety cutoffs work even when Wi-Fi or the Vercel service is unavailable.
  if (relayIsOn && static_cast<uint32_t>(now - relayStartedAt) >= MAX_CONTINUOUS_RUN_MS) {
    setRelay(false);
    reportRelayState();
  }

  if (relayIsOn && hasLocalTimer && static_cast<int32_t>(now - timerDeadline) >= 0) {
    setRelay(false);
    reportRelayState();
  }

  if (WiFi.status() == WL_CONNECTED &&
      static_cast<uint32_t>(now - lastPollAt) >= POLL_INTERVAL_MS) {
    lastPollAt = now;
    pollForCommand();
  }

  delay(20);
}

