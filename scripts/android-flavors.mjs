// Run after "npx cap sync android": gives each NOHIVO Android application (product flavor) its own copy of the
// Capacitor configuration, with the name and the user agent that make nohivo.space open that application's space.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const APPS = {
  workers: { appId: "com.nohivo.workers", appName: "Nohivo Workers", userAgent: "NohivoProApp" },
  ride: { appId: "com.nohivo.ride", appName: "NOHIVO RIDE", userAgent: "NohivoRideApp" },
  store: { appId: "com.nohivo.store", appName: "NOHIVO STORE", userAgent: "NohivoStoreApp" },
  place: { appId: "com.nohivo.place", appName: "NOHIVO PLACE", userAgent: "NohivoPlaceApp" },
  lingo: { appId: "com.nohivo.lingo", appName: "NOHIVO LINGO", userAgent: "NohivoLingoApp" },
  lingerie: { appId: "com.nohivo.lingerie", appName: "NOHIVO LINGERIE", userAgent: "NohivoLingerieApp" },
  // NOHIVO ADMIN opens its own address, apart from the public site.
  admin: { appId: "com.nohivo.admin", appName: "NOHIVO ADMIN", userAgent: "NohivoAdminApp", url: "https://admin.nohivo.space" },
};

// Number of this build of the Android applications (android/apk-version.json), added to each user agent as
// "NohivoBuild/N": the site compares it with the newest number and asks for a reinstall when it is older.
const { build } = JSON.parse(readFileSync("android/apk-version.json", "utf8"));
const MARK = ` NohivoBuild/${build}`;

const mainPath = "android/app/src/main/assets/capacitor.config.json";
const base = JSON.parse(readFileSync(mainPath, "utf8"));
const clientAgent = String(base.appendUserAgent ?? "NohivoApp").replace(/ NohivoBuild\/\d+$/, "");
writeFileSync(mainPath, JSON.stringify({ ...base, appendUserAgent: clientAgent + MARK }, null, "\t") + "\n");
console.log(`client: ${base.appName} (${clientAgent}${MARK})`);
for (const [flavor, app] of Object.entries(APPS)) {
  const dir = `android/app/src/${flavor}/assets`;
  mkdirSync(dir, { recursive: true });
  const server = app.url ? { ...base.server, url: app.url } : base.server;
  const config = { ...base, appId: app.appId, appName: app.appName, appendUserAgent: app.userAgent + MARK, server };
  writeFileSync(`${dir}/capacitor.config.json`, JSON.stringify(config, null, "\t") + "\n");
  console.log(`${flavor}: ${app.appName} (${app.userAgent}${MARK})`);
}
