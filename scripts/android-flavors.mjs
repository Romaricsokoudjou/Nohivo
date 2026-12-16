// Run after "npx cap sync android": gives each NOHIVO Android application (product flavor) its own copy of the
// Capacitor configuration, with the name and the user agent that make nohivo.space open that application's space.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const APPS = {
  workers: { appId: "com.nohivo.workers", appName: "NOHIVO WORKERS", userAgent: "NohivoProApp" },
  ride: { appId: "com.nohivo.ride", appName: "NOHIVO RIDE", userAgent: "NohivoRideApp" },
  store: { appId: "com.nohivo.store", appName: "NOHIVO STORE", userAgent: "NohivoStoreApp" },
  place: { appId: "com.nohivo.place", appName: "NOHIVO PLACE", userAgent: "NohivoPlaceApp" },
  admin: { appId: "com.nohivo.admin", appName: "NOHIVO ADMIN", userAgent: "NohivoAdminApp" },
};

const base = JSON.parse(readFileSync("android/app/src/main/assets/capacitor.config.json", "utf8"));
for (const [flavor, app] of Object.entries(APPS)) {
  const dir = `android/app/src/${flavor}/assets`;
  mkdirSync(dir, { recursive: true });
  const config = { ...base, appId: app.appId, appName: app.appName, appendUserAgent: app.userAgent };
  writeFileSync(`${dir}/capacitor.config.json`, JSON.stringify(config, null, "\t") + "\n");
  console.log(`${flavor}: ${app.appName} (${app.userAgent})`);
}
