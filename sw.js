// Keeps a complete copy of one version on the device, so the app opens offline.
// A new version installs beside it and waits. install.js decides when to switch.
importScripts("version.js");
const CACHE = `goalbowl-${self.APP_VERSION}`;
const FILES = ["./", "index.html", "version.js", "styles.css", "colours.js", "social.js", "account.js", "install.js", "app.js", "manifest.webmanifest",
  "fonts/marcellus.woff2", "fonts/tenor-sans.woff2", "fonts/cormorant.woff2", "fonts/bodoni-moda.woff2", "fonts/hanken-grotesk.woff2",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((all) => Promise.all(all.filter((k) => k.startsWith("goalbowl") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("message", (e) => {
  if (e.data === "update") self.skipWaiting();
  if (e.data === "news") e.ports[0].postMessage({ version: self.APP_VERSION, news: self.APP_NEWS });
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
