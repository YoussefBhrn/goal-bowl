"use strict";

/* ---------- Updates ---------- */
// A new version downloads quietly. It switches over by itself when the app has just opened or is out of sight,
// and never while someone is using it. Until then the Update button lets them do it straight away.
const OPENED = Date.now();
let waiting = null, updating = false, touched = false, reg = null;
for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, () => { touched = true; }, { capture: true, once: true });

function offerUpdate(worker) {
  waiting = worker;
  if ((!touched && Date.now() - OPENED < 10000) || document.hidden) quietUpdate();
  $("#update").hidden = updating;
  if (view === "settings") render(false);
}
function quietUpdate() {
  if (!waiting || updating || !quiet()) return;
  updating = true;
  waiting.postMessage("update");
}
function updateSheet() {
  if (!waiting) return;
  const line = new MessageChannel();
  line.port1.onmessage = ({ data }) => {
    openSheet("Update ready", `<p class="soft">Version ${esc(data.version)}. Your goals and settings stay as they are.</p>
      <ul class="items">${data.news.map((n) => `<li><div class="txt">${esc(n)}</div></li>`).join("")}</ul>
      <button class="btn" data-do="update-now">Update now</button><button class="btn quiet" data-do="close">Later</button>`);
  };
  waiting.postMessage("news", [line.port2]);
}
async function watchForUpdates() {
  if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) return;
  const worker = navigator.serviceWorker;
  worker.addEventListener("controllerchange", () => { if (updating) location.reload(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) quietUpdate(); });
  try {
    reg = await worker.register("sw.js", { updateViaCache: "none" });
    if (reg.waiting && worker.controller) offerUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const fresh = reg.installing;
      fresh.addEventListener("statechange", () => { if (fresh.state === "installed" && worker.controller) offerUpdate(fresh); });
    });
    const check = () => { if (!document.hidden) reg.update().catch(() => {}); };
    document.addEventListener("visibilitychange", check);
    setInterval(check, 36e5);
  } catch { /* the app still works, just not offline */ }
}

// The button in Settings: asks the website for a newer version right now
async function checkForUpdate(el) {
  if (waiting) return updateSheet();
  if (!reg) return toast(location.protocol.startsWith("http") ? "Updates aren't available in this browser" : "Open the online version to get updates");
  el.disabled = true;
  el.textContent = "Checking…";
  try {
    await reg.update();
    const fresh = reg.installing;
    if (fresh) { // it downloads every file before it can be used
      await new Promise((done) => {
        const end = () => { if (fresh.state === "installed" || fresh.state === "redundant") done(); };
        fresh.addEventListener("statechange", end);
        setTimeout(done, 60000);
        end();
      });
    }
    if (reg.waiting && !waiting) offerUpdate(reg.waiting);
    if (waiting) return updateSheet();
    toast(fresh ? "The update didn't finish downloading. Try again in a moment." : `You have the latest version, ${APP_VERSION}`);
  } catch { toast("Can't reach the internet. Check your connection."); }
  finally { if (el.isConnected) { el.disabled = false; el.textContent = "Check for updates"; } }
}

/* ---------- What's new ---------- */
// After an update, a short page says what changed before the app carries on
const SEEN = "goalbowl.version";
function showNews(again) {
  let seen = null, used = false;
  try { seen = localStorage.getItem(SEEN); used = localStorage.getItem(STORE) !== null; localStorage.setItem(SEEN, APP_VERSION); } catch { if (!again) return; }
  if (!APP_NEWS.length || (!again && (seen === APP_VERSION || (!seen && !used)))) return; // nothing new, or a brand new person
  const box = document.createElement("dialog");
  box.className = "news";
  box.setAttribute("aria-labelledby", "news-title");
  box.innerHTML = `<div class="news-card"><small>Version ${esc(APP_VERSION)}</small><h2 id="news-title">What's new</h2>
    <ul class="news-list">${APP_NEWS.map((n, i) => `<li class="c${i % 5}" style="--n:${i};--r:${[-3, 2.5, -1.5, 3, -2][i % 5]}deg">${esc(n)}</li>`).join("")}</ul>
    <button class="btn" data-news-ok style="--n:${APP_NEWS.length}">Okay</button></div>`;
  document.body.append(box);
  const done = () => {
    if (box.classList.contains("leaving")) return;
    box.classList.add("leaving");
    setTimeout(() => box.remove(), calm() ? 0 : 450);
  };
  box.addEventListener("cancel", (e) => { e.preventDefault(); done(); });
  $("[data-news-ok]", box).addEventListener("click", done);
  box.showModal();
  $("[data-news-ok]", box).focus({ preventScroll: true });
}

/* ---------- Window ---------- */
// On a computer the installed app runs right up to the top edge, with the window buttons over its background
function fitWindow() {
  document.documentElement.classList.toggle("wco", !!navigator.windowControlsOverlay?.visible);
}
navigator.windowControlsOverlay?.addEventListener("geometrychange", fitWindow);
fitWindow();

/* ---------- Installing ---------- */
let installPrompt = null;
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; showInstall(); });
addEventListener("appinstalled", () => { installPrompt = null; $("#get-app").hidden = true; if ($("#install-way")) closeSheet(); toast("Installed. Look for it with your other apps."); });

const APPLE = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const ANDROID = /Android/.test(navigator.userAgent), WINDOWS = /Windows/.test(navigator.userAgent);
const brands = () => (navigator.userAgentData?.brands || []).map((b) => b.brand).join() + navigator.userAgent;
// What to do in browsers that don't hand us an install button
function installHelp() {
  const b = brands();
  if (!location.protocol.startsWith("http") && /Chrome|Edg/.test(b) && !/DuckDuckGo|Ddg|OPR/i.test(b)) return `<p>Open the online version, then press Install there.</p><a class="btn" href="${SITE}#install">Open it</a>`;
  if (APPLE) return `<ol class="steps"><li>Open this page in Safari.</li><li>Tap Share.</li><li>Tap Add to Home Screen.</li></ol>`;
  if (/DuckDuckGo|Ddg|Firefox|OPR|Opera/i.test(b) || !/Chrom/i.test(b)) {
    return WINDOWS ? `<p>This browser can't install apps, but Edge can, and it's already on your computer.</p><a class="btn" href="microsoft-edge:${SITE}#install">Open in Edge</a><p class="soft">Then press Install there.</p>`
      : `<p>This browser can't install apps. Open the link in Chrome${ANDROID ? "" : " or Edge"} and press Install there.</p><button class="btn" data-do="copy-install">Copy the link</button>`;
  }
  if (ANDROID) return `<ol class="steps"><li>Open the browser menu at the top right.</li><li>Tap Install app, or Add to Home screen.</li></ol>`;
  return /Edg/.test(b) ? `<ol class="steps"><li>Open the … menu at the top right.</li><li>Choose More tools, then Apps.</li><li>Choose Install this site as an app.</li></ol><p class="soft">Already installed? It's in your Start menu.</p>`
    : `<ol class="steps"><li>Open the ⋮ menu at the top right.</li><li>Choose Cast, save and share.</li><li>Choose Install page as app.</li></ol><p class="soft">Already installed? Look for it with your other apps.</p>`;
}
function installSheet() {
  if (installed()) return toast("You already have the app");
  openSheet(`Get ${APP_NAME}`, `<p>It gets its own icon and window, works offline and keeps itself up to date.</p><div id="install-way" class="way">${installWay()}</div>
    <button class="link" data-do="copy-install" style="justify-self:start">Copy the link for a friend</button>`);
}
const installWay = () => (installPrompt ? `<button class="btn" data-do="install">Install</button>` : installHelp());
function showInstall() {
  $("#get-app").hidden = installed();
  if ($("#install-way")) $("#install-way").innerHTML = installWay();
}
function installPart() {
  if (installed()) return "";
  return `<div class="part"><h2>Get the app</h2><div><p class="soft">Put it on your desktop or home screen. It opens in its own window and works offline.</p><div class="row tight"><button class="btn" data-do="get-app">Install</button><button class="link" data-do="copy-install">Copy the link for a friend</button></div></div></div>`;
}

const installActions = {
  update: updateSheet,
  "update-now"() { updating = true; waiting.postMessage("update"); },
  "get-app"() { if (installPrompt) installActions.install(); else installSheet(); },
  "copy-install": () => copyText(SITE + "#install", "Link copied. Paste it to a friend."),
  async install() {
    if (!installPrompt) return installSheet();
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    showInstall();
  },
};
