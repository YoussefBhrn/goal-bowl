// Keeps a complete copy of one version on the device, so the app opens offline.
// A new version installs beside it and waits. install.js decides when to switch.
importScripts("version.js");
const CACHE = `goalbowl-${self.APP_VERSION}`;
const FILES = ["./", "index.html", "version.js", "styles.css", "colours.js", "social.js", "account.js", "install.js", "notify.js", "settings.js", "app.js", "manifest.webmanifest",
  "fonts/marcellus.woff2", "fonts/tenor-sans.woff2", "fonts/cormorant.woff2", "fonts/bodoni-moda.woff2", "fonts/hanken-grotesk.woff2",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((all) => Promise.all(all.filter((k) => k.startsWith("goalbowl") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("message", (e) => {
  if (e.data === "update") self.skipWaiting();
  if (e.data === "news") e.ports[0].postMessage({ version: self.APP_VERSION, news: self.APP_NEWS });
});
// Notifications arrive here even when the app is closed
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* shows the plain one below */ }
  e.waitUntil(self.registration.showNotification(String(m.title || "Goal Bowl").slice(0, 120), {
    body: String(m.body || "").slice(0, 200), tag: String(m.tag || "goalbowl"), icon: "icons/icon-192.png",
    data: { go: String(m.url || "").replace(/^#go=/, "") },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const go = e.notification.data?.go || "";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
    if (open[0]) { open[0].postMessage({ go }); return open[0].focus(); }
    return self.clients.openWindow(go ? `./#go=${go}` : "./");
  }));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
