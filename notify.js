"use strict";

/* ---------- Notifications ---------- */
// The phone or computer shows them even when the app is closed. The server decides when (see supabase/setup.sql).
const VAPID_PUBLIC = "BFiNazsFyRdQaR9Lqmj-RXdWZvK_vzV8CnYEjIaCXVDV0cY10MzKTim1nT-bKwFZqjJybtxjV9066POb46RXTi4";
const ALERTS = { draw: "When it's almost time to draw", friends: "Friend requests", goals: "When a friend starts a new goal" };
let pushState = "checking"; // checking, unsupported, needs-home-screen, blocked, off, on

const pushWorker = () => (location.protocol.startsWith("http") && "serviceWorker" in navigator ? navigator.serviceWorker.ready : Promise.reject());
async function checkPush() {
  const before = pushState;
  if (!("PushManager" in window) || !("Notification" in window) || !location.protocol.startsWith("http")) {
    pushState = APPLE && !installed() ? "needs-home-screen" : "unsupported";
  } else if (Notification.permission === "denied") pushState = "blocked";
  else {
    const sub = await (await pushWorker()).pushManager.getSubscription().catch(() => null);
    pushState = sub && Notification.permission === "granted" ? "on" : "off";
    if (sub && signedIn()) sendSub(sub).catch(() => {}); // the address can change, so it is refreshed now and then
  }
  if (pushState !== before && view === "settings") refreshPage();
}
const sendSub = (sub) => {
  const { endpoint, keys } = sub.toJSON();
  return rpc("save_push", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
};
const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function pushOn() {
  if (!signedIn()) return signUpSheet();
  try {
    if ((await Notification.requestPermission()) !== "granted") { await checkPush(); return toast("Notifications weren't allowed"); }
    const reg = await pushWorker();
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) }));
    await sendSub(sub);
    pushState = "on";
    render(false);
    toast("Notifications are on");
  } catch (e) { toast(e instanceof DOMException ? "Notifications couldn't be turned on in this browser." : explain(e)); }
}
// Before signing out, so the next person on this device doesn't get someone else's reminders
async function pushOff(quietly) {
  const sub = await pushWorker().then((r) => r.pushManager.getSubscription()).catch(() => null);
  if (!sub) return;
  if (signedIn()) await rpc("drop_push", { p_endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
  pushState = "off";
  if (!quietly) { render(false); toast("Notifications are off on this device"); }
}

function alertsPart() {
  const say = {
    checking: "", unsupported: `<p class="soft">This browser can't show notifications. Try the installed app, or Chrome or Edge.</p>`,
    "needs-home-screen": `<p class="soft">On iPhone and iPad, add the app to your Home Screen first, then open it from there.</p>`,
    blocked: `<p class="soft">Notifications are blocked for this app. Allow them in your browser's site settings, then come back.</p>`,
    off: `<p class="soft">Get a nudge when it's almost time to draw, and when friends ask to join you.</p><div class="row tight"><button class="btn" data-do="push-on">Turn on notifications</button></div>`,
    on: `<fieldset><legend class="sr">What to be told about</legend>${Object.entries(ALERTS).map(([k, v]) => `<label class="switch">${v}<input type="checkbox" data-alert="${k}" ${state.alerts[k] ? "checked" : ""}><i></i></label>`).join("")}</fieldset>
      <div class="row tight"><button class="link" data-do="push-off">Turn off on this device</button></div>`,
  }[pushState];
  return say ? `<div class="part"><h2>Notifications</h2><div>${say}</div></div>` : "";
}
document.addEventListener("change", (e) => {
  const k = e.target.dataset?.alert;
  if (!k) return;
  state.alerts[k] = e.target.checked;
  save();
});

const notifyActions = { "push-on": pushOn, "push-off": () => pushOff(false) };

function startNotifications() {
  checkPush();
  // Tapping a notification while the app is already open
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.go) openPlace(e.data.go); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkPush(); });
}
function openPlace(place) {
  if (!["bowl", "month", "journey", "friends", "profile", "settings"].includes(place) || busy) return;
  closeSheet();
  go(place === "bowl" && state.active && state.active.end > Date.now() ? "month" : place);
}
