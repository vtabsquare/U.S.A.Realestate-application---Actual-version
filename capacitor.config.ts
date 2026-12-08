import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env["CAPACITOR_SERVER_URL"] || "http://192.168.1.6:8081";

const config: CapacitorConfig = {
  appId: "com.openbid.marketplace",
  appName: "OpenBid",
  webDir: ".output/public",
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
  },
  android: {
    allowMixedContent: serverUrl.startsWith("http://"),
  },
};

export default config;
