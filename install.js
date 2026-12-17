"use strict";

/* ---------- Updates ---------- */
// A new version downloads quietly and waits. Nothing changes until the person presses Update.
let waiting = null, updating = false;

function offerUpdate(worker) {
  waiting = worker;
  $("#update").hidden = false;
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
  try {
    const reg = await worker.register("sw.js", { updateViaCache: "none" });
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

/* ---------- Installing ---------- */
let installPrompt = null;
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; if (view === "profile" && !sheet.open) render(false); });
addEventListener("appinstalled", () => { installPrompt = null; if (view === "profile") render(false); });

function installPart() {
  if (installed() || !location.protocol.startsWith("http")) return "";
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!installPrompt && !apple) return "";
  return `<div class="part"><h2>Get the app</h2><div>${installPrompt
    ? `<p class="soft">Put it on your home screen or desktop. It opens full screen and works offline.</p><div class="row tight"><button class="btn" data-do="install">Install</button></div>`
    : `<p class="soft">In Safari, tap Share, then Add to Home Screen.</p>`}</div></div>`;
}

const installActions = {
  update: updateSheet,
  "update-now"() { updating = true; waiting.postMessage("update"); },
  async install() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    render(false);
  },
};
