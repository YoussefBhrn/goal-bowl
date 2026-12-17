"use strict";

/* Accounts, goals that follow you to every device, and real friends. Runs on Supabase (see supabase/setup.sql).
   The key below is the public one, made to be seen. Never put a secret or service_role key in this project. */
const CLOUD = "https://prpjqavtmqzdrjtpfrch.supabase.co";
const CLOUD_KEY = "sb_publishable_VS61au8g4BTHnZV11xKWtg_Hjpkcvp2";
const SITE = "https://youssefbhrn.github.io/goal-bowl/";

/* ---------- What this device remembers ---------- */
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* full: it is fetched again next time */ } };
const ACCOUNT = "goalbowl.account", PEOPLE = "goalbowl.people", DIRTY = "goalbowl.dirty", ASKED = "goalbowl.asked";
// { uid, email, username, access, refresh, until, rev, seen, card, out }. "out" means the login ran out.
const account = () => read(ACCOUNT);
const signedIn = () => { const a = account(); return !!a && !a.out; };
const remember = (values) => write(ACCOUNT, { ...account(), ...values });

/* ---------- Talking to Supabase ---------- */
const TROUBLE = {
  invalid_credentials: "That email and password don't match.",
  email_not_confirmed: "Open the link in the email we sent you first, then sign in.",
  user_already_exists: "That email already has an account. Sign in instead.",
  email_exists: "That email already has an account. Sign in instead.",
  weak_password: "Choose a longer password, at least 8 characters.",
  same_password: "That's already your password.",
  email_address_invalid: "That email address doesn't look right.",
  email_address_not_authorized: "Emails aren't switched on for this app yet.",
  over_email_send_rate_limit: "Too many emails were sent. Try again in an hour.",
  over_request_rate_limit: "Too many tries. Wait a few minutes.",
  signup_disabled: "New accounts are closed right now.",
  PGRST202: "Accounts aren't switched on yet. Try again soon.",
  offline: "Can't reach the internet. Check your connection.",
};
const explain = (e) => TROUBLE[e.code] || "Something went wrong. Try again in a moment.";

async function ask(path, body, token, method = "POST") {
  let res;
  // Half an emoji, left behind when long text is cut, would be refused by the database
  const text = body && JSON.stringify(body).replace(/(?<!\\)((?:\\\\)*)\\u(?:d[89a-f][0-9a-f]{2}|0000)/g, "$1");
  try { res = await fetch(CLOUD + path, { method, body: text, headers: { apikey: CLOUD_KEY, "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) } }); }
  catch { throw Object.assign(new Error("offline"), { code: "offline" }); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.msg || data?.message || res.status), { code: data?.error_code || data?.code, status: res.status });
  return data;
}
const keepLogin = (s) => remember({ uid: s.user.id, email: s.user.email, access: s.access_token, refresh: s.refresh_token, until: Date.now() + s.expires_in * 1000, out: false });

// Only one window renews the login at a time, because each renewal uses up the last one
const alone = (name, job) => (navigator.locks ? navigator.locks.request(name, job) : job());
async function token() {
  return alone("goalbowl-login", async () => {
    const a = account();
    if (!a || a.out) throw Object.assign(new Error("signed out"), { code: "signed_out" });
    if (a.until - Date.now() > 60000) return a.access;
    try {
      const s = await ask("/auth/v1/token?grant_type=refresh_token", { refresh_token: a.refresh });
      if (account()?.uid !== a.uid) throw Object.assign(new Error("signed out"), { code: "signed_out" });
      keepLogin(s);
      return s.access_token;
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 429 && account()?.uid === a.uid) { remember({ out: true, access: "", refresh: "" }); refreshPage(); }
      throw e;
    }
  });
}
const rpc = async (name, args = {}) => ask(`/rest/v1/rpc/${name}`, args, await token());

/* ---------- Keeping goals in step ---------- */
// Every save marks this device as having something new to send
let syncTimer;
function noteChange() {
  if (!account()) return;
  write(DIRTY, uid()); // also while the login has run out, so it is sent after signing in again
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 1500);
}

// Everything with an id, tagged by where it lives, so a deletion on one device isn't undone by another
const listIds = (s) => [
  ...s.ideas.map((x) => `i:${x.id}`), ...s.past.map((x) => `p:${x.id}`), ...s.friends.map((x) => `f:${x.id}`), ...(s.active ? [`a:${s.active.id}`] : []),
  ...[...s.past, ...(s.active ? [s.active] : [])].flatMap((g) => [...g.sessions.map((x) => `s:${x.id}`), ...g.notes.map((x) => `n:${x.id}`)]),
];
// Joins what changed here with what changed elsewhere. "seen" is what both sides had last time.
function merge(mine, theirs, seen, preferMine) {
  const old = new Set(seen);
  const both = (a, b, tag, pick = (x) => x) => {
    const inA = new Map(a.map((x) => [x.id, x])), inB = new Set(b.map((x) => x.id));
    return [...b.filter((x) => inA.has(x.id) || !old.has(`${tag}:${x.id}`)).map((x) => (inA.has(x.id) ? pick(inA.get(x.id), x) : x)),
      ...a.filter((x) => !inB.has(x.id) && !old.has(`${tag}:${x.id}`))];
  };
  const join = (a, b) => ({ ...(preferMine ? a : b), sessions: both(a.sessions, b.sessions, "s"), notes: both(a.notes, b.notes, "n") });
  const past = both(mine.past, theirs.past, "p", join);
  let [a, b] = [mine.active, theirs.active], active = null;
  if (a && b && a.id === b.id) active = { ...join(a, b), end: Math.max(a.end, b.end) };
  else {
    const going = [a, b].filter(Boolean).filter((g) => {
      const at = past.findIndex((p) => p.id === g.id);
      if (at >= 0) past[at] = { ...past[at], sessions: join(past[at], g).sessions, notes: join(past[at], g).notes }; // wrapped up on the other device
      return at < 0 && !old.has(`a:${g.id}`);
    }).sort((x, y) => y.start - x.start);
    active = going[0] || null;
    if (going[1]) past.push({ ...going[1], timer: null });
  }
  const gone = new Set([...past, ...(active ? [active] : [])].map((g) => g.id)), words = new Set();
  const ideas = both(mine.ideas, theirs.ideas, "i", (x, y) => (preferMine ? x : y)).filter((i) => {
    const w = i.text.toLowerCase();
    return !gone.has(i.id) && !words.has(w) && words.add(w);
  });
  return clean({ ...(preferMine ? mine : theirs), ideas, past, active, friends: both(mine.friends, theirs.friends, "f"), nextDraw: Math.max(mine.nextDraw, theirs.nextDraw) });
}

// Never swaps the page out from under someone who is in the middle of something
const typing = () => { const el = document.activeElement; return !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName) && el.type !== "range" && !!el.value; };
const quiet = () => !busy && !sheet.open && $("#draw").hidden && !typing();
function refreshPage() { if (quiet()) render(false); }
function adopt(next) {
  undo = null; hideToast(); // an old undo would bring back the state from before this arrived
  state = next;
  try { localStorage.setItem(STORE, JSON.stringify(state)); return true; } catch { toast("This device is out of storage, so new changes may not be kept here."); return false; }
}

let people = (read(PEOPLE) || []).map(cleanPerson).filter(Boolean);
function cleanPerson(p) {
  if (!p?.id || typeof p.username !== "string") return null;
  const id = String(p.id), friend = p.status === "friend";
  return { id, username: short(p.username, 20), status: p.status, card: friend ? cleanCard({ ...p.card, id, at: p.at }) : null };
}
const friendCards = () => {
  const real = people.filter((p) => p.status === "friend").map((p) => ({ ...p.card, name: p.card.name || `@${p.username}`, username: p.username }));
  return [...real, ...state.friends];
};
const findFriend = (id) => friendCards().find((f) => f.id === id);

const sync = () => {
  if (!signedIn() || document.hidden && !read(DIRTY)) return Promise.resolve();
  return alone("goalbowl-sync", syncNow).catch((e) => { if (!["offline", "signed_out"].includes(e.code)) console.warn("Sync:", e.message); });
};
async function syncNow() {
  for (let tries = 0; tries < 4; tries++) {
    const who = account().uid, same = () => account()?.uid === who && !account().out;
    const me = await rpc("me");
    if (!same()) return;
    if (me.username !== account().username) remember({ username: me.username || "" });
    if (me.rev !== account().rev) {
      const saved = me.rev ? await rpc("get_save") : null;
      if (!same() || !quiet()) return; // tries again in a moment
      if (saveTimer) save();
      const first = !account().rev, theirs = saved && clean(saved.data);
      if (!theirs) write(DIRTY, uid());
      else {
        const mixed = first || read(DIRTY);
        if (!adopt(mixed ? merge(state, theirs, account().seen || [], !first) : theirs)) return;
        if (mixed) write(DIRTY, uid());
        refreshPage();
      }
      remember({ rev: saved?.rev || 0, ...(theirs && { seen: listIds(theirs) }) });
    }
    const mark = read(DIRTY);
    if (mark) {
      if (saveTimer) save();
      const sent = JSON.parse(JSON.stringify(state)), now = read(DIRTY);
      const rev = await rpc("push_save", { p_data: sent, p_rev: account().rev || 0 });
      if (!same()) return;
      if (!rev) continue; // another device got there first, so fetch that and join them
      remember({ rev, seen: listIds(sent) });
      if (read(DIRTY) === now) write(DIRTY, null);
    }
    await publishCard();
    await loadPeople();
    return;
  }
}
async function publishCard() {
  if (!account()?.username) return;
  const card = { ...myCard(), look: myLook() };
  if (JSON.stringify(card).length > 560000) { delete card.look.backdrop; card.look.scene = ""; }
  const { at, ...rest } = card, text = JSON.stringify(rest);
  let sum = text.length;
  for (let i = 0; i < text.length; i++) sum = (sum * 31 + text.charCodeAt(i)) | 0;
  if (account().card === sum) return;
  await rpc("publish_card", { p_card: card });
  if (signedIn()) remember({ card: sum });
}
async function loadPeople() {
  const list = await rpc("people");
  if (!signedIn()) return;
  const next = (Array.isArray(list) ? list : []).map(cleanPerson).filter(Boolean);
  if (JSON.stringify(next) === JSON.stringify(people)) return;
  people = next;
  fullCards.clear();
  write(PEOPLE, next);
  if (["friends", "friend", "profile", "settings"].includes(view)) refreshPage();
  markRequests();
}
// A friend's own background photo is big, so it is only fetched when their page is opened
const fullCards = new Map();
async function loadFriendPhoto(id) {
  const p = people.find((x) => x.id === id && x.status === "friend");
  if (!p || fullCards.has(id) || !signedIn()) return;
  fullCards.set(id, null);
  try {
    const card = cleanCard({ ...(await rpc("friend_card", { p_id: id })), id });
    if (!card?.look?.backdrop) return;
    fullCards.set(id, card.look);
    if (view === "friend" && friendId === id) paintApp();
  } catch { fullCards.delete(id); }
}
function markRequests() {
  const n = people.filter((p) => p.status === "asked").length;
  $$('[data-tab="friends"]').forEach((b) => { b.innerHTML = `Friends${n ? `<span class="count-dot" aria-label="${plural(n, "request")}">${n}</span>` : ""}`; });
}

/* ---------- Signing up and in ---------- */
const NAME_HINT = "3 to 20 letters, numbers or _";
function formSheet(title, body, submit, send) {
  openSheet(title, `${body}<p class="trouble" role="alert"></p><button class="btn">${submit}</button>`, async (data) => {
    const button = $(".btn", sheet), form = $("form", sheet);
    if (button.disabled) return;
    button.disabled = true;
    $(".trouble", sheet).textContent = "";
    try { await send(data); }
    catch (e) { if (sheet.contains(form)) $(".trouble", sheet).textContent = e.plain || explain(e); }
    finally { button.disabled = false; }
  });
}
const plainly = (text) => Object.assign(new Error(text), { plain: text });
const accountTabs = (on) => `<div class="segments"><button type="button" data-do="sign-up" aria-pressed="${on === "up"}">New account</button><button type="button" data-do="sign-in" aria-pressed="${on === "in"}">Sign in</button></div>`;
const emailField = (v = "") => `<div><label for="a-email">Email</label><input id="a-email" name="email" type="email" autocomplete="email" maxlength="200" required value="${esc(v)}"></div>`;

function signUpSheet() {
  formSheet("Your account", `${accountTabs("up")}
    <p class="soft">Keeps your goals safe and the same on every device, and lets friends find you.</p>
    <div><label for="a-user">Username</label><input id="a-user" name="username" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" title="${NAME_HINT}" placeholder="${NAME_HINT}" required></div>
    ${emailField()}
    <div><label for="a-pass">Password</label><input id="a-pass" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" placeholder="At least 8 characters" required></div>
    <p class="soft">Your email and goals are stored with Supabase, our database service. Only friends you accept can see your profile. You can delete your account at any time.</p>`, "Create my account", async (data) => {
    const username = data.get("username").trim().toLowerCase(), email = data.get("email").trim(), password = data.get("password");
    if (blockedByOther(email)) throw plainly(otherPerson());
    if (!(await ask("/rest/v1/rpc/username_free", { p_username: username }))) throw plainly("That username is taken. Try another.");
    const made = await ask(`/auth/v1/signup?redirect_to=${encodeURIComponent(SITE)}`, { email, password, data: { username } });
    if (made.access_token) return finishSignIn(made, username);
    if (made.identities && !made.identities.length) throw Object.assign(new Error("exists"), { code: "user_already_exists" });
    openSheet("Check your email", `<p>We sent a link to <strong>${esc(email)}</strong>. Open it, then come back and sign in.</p><button class="btn" data-do="sign-in">Sign in</button>`);
  });
}
function signInSheet() {
  const a = account();
  formSheet("Your account", `${accountTabs("in")}${emailField(a?.email)}
    <div><label for="a-pass">Password</label><input id="a-pass" name="password" type="password" autocomplete="current-password" maxlength="72" required></div>
    <button type="button" class="link" data-do="forgot" style="justify-self:start">Forgot your password?</button>`, "Sign in", async (data) => {
    const email = data.get("email").trim();
    if (blockedByOther(email)) throw plainly(otherPerson());
    const s = await ask("/auth/v1/token?grant_type=password", { email, password: data.get("password") });
    await finishSignIn(s, s.user?.user_metadata?.username);
  });
}
// When a login has run out, the goals here still belong to that person
const blockedByOther = (email) => { const a = account(); return !!a && a.email.toLowerCase() !== email.toLowerCase(); };
const otherPerson = () => `This device still holds the goals of ${account().email}. Sign in as them, or sign out in Settings first.`;

async function finishSignIn(s, wanted) {
  const had = account() || listIds(state).length;
  keepLogin(s);
  let username = "";
  try {
    username = (await rpc("me")).username || "";
    if (!username && wanted && (await rpc("start_profile", { p_username: wanted })) === "ok") username = wanted.toLowerCase();
  } catch (e) {
    if (e.code === "PGRST202") { write(ACCOUNT, null); throw e; }
  }
  remember({ username });
  closeSheet();
  if (sheet.open) await new Promise((r) => setTimeout(r, 260)); // goals only come in once the sheet is out of the way
  if (!state.profile.name && username) { state.profile.name = username; save(); }
  render(false);
  await sync();
  if (!username) return usernameSheet();
  toast(had ? "Signed in. Your goals are saved to your account." : `Welcome, ${state.profile.name || username}`);
  askPending();
}
function usernameSheet() {
  formSheet("Pick a username", `<div><label for="a-user">Username</label><input id="a-user" name="username" autofocus autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" title="${NAME_HINT}" placeholder="${NAME_HINT}" required></div>`, "Save", async (data) => {
    const answer = await rpc("start_profile", { p_username: data.get("username").trim() });
    if (answer === "taken") throw plainly("That username is taken. Try another.");
    if (answer !== "ok") throw plainly(`Use ${NAME_HINT}.`);
    remember({ username: data.get("username").trim().toLowerCase() });
    closeSheet(); render(false); sync(); toast("You're all set");
  });
}
function forgotSheet() {
  formSheet("Reset your password", `<p class="soft">We'll email you a link to choose a new one.</p>${emailField(account()?.email || $("#a-email")?.value)}`, "Send the link", async (data) => {
    await ask(`/auth/v1/recover?redirect_to=${encodeURIComponent(SITE)}`, { email: data.get("email").trim() });
    openSheet("Check your email", `<p>If that email has an account, a link is on its way.</p>`);
  });
}
// Links in emails lead back here. They never sign anyone in by themselves, so a stranger's link can't swap your account.
function openEmailLink() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has("access_token") && !p.has("error_code") && !p.has("error")) return false;
  history.replaceState(null, "", location.pathname);
  if (!p.has("access_token")) openSheet("That link didn't work", `<p>It may have been used already, or be too old. Try signing in, or ask for a new link.</p><button class="btn" data-do="sign-in">Sign in</button>`);
  else if (p.get("type") === "recovery") {
    formSheet("Choose a new password", `<div><label for="a-pass">New password</label><input id="a-pass" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required autofocus></div>`, "Save", async (data) => {
      await ask("/auth/v1/user", { password: data.get("password") }, p.get("access_token"), "PUT");
      signInSheet(); toast("Password changed. Now sign in.");
    });
  } else openSheet("Email confirmed", `<p>Your account is ready.</p><button class="btn" data-do="sign-in">Sign in</button>`);
  return true;
}

/* ---------- Signing out ---------- */
function clearDevice() {
  clearTimeout(saveTimer); saveTimer = 0; clearTimeout(syncTimer);
  for (const k of [ACCOUNT, PEOPLE, DIRTY]) write(k, null);
  people = []; fullCards.clear();
  adopt(clean(null));
  markRequests();
  go("bowl");
}
async function signOut(sure) {
  if (!sure) {
    if (saveTimer) save();
    await sync();
    if (read(DIRTY)) {
      return openSheet("Sign out?", `<p>Some changes on this device haven't reached your account yet. Signing out now would lose them. ${account()?.out ? "Sign in again to keep them." : "Connect to the internet first to keep them."}</p>
        <button class="btn" data-do="close">Stay</button><button class="btn quiet" data-do="sign-out-anyway">Sign out anyway</button>`);
    }
  }
  await pushOff(true);
  const a = account();
  if (a?.access) ask("/auth/v1/logout?scope=local", {}, a.access).catch(() => {});
  closeSheet();
  clearDevice();
  toast("Signed out");
}

/* ---------- Pages ---------- */
function accountPart() {
  const a = account();
  if (!a) return `<div class="part"><h2>Your account</h2><div><p class="soft">Keep your goals safe, see them on every device, and add friends by name.</p><div class="row tight"><button class="btn" data-do="sign-up">Create an account</button><button class="btn quiet" data-do="sign-in">Sign in</button></div></div></div>`;
  if (a.out) return `<div class="part"><h2>Your account</h2><div><p class="soft">You've been signed out, so new changes stay on this device until you sign in again.</p><div class="row tight"><button class="btn" data-do="sign-in">Sign in</button><button class="btn quiet" data-do="sign-out">Remove from this device</button></div></div></div>`;
  return `<div class="part"><h2>Your account</h2><div><p>${a.username ? `<strong>@${esc(a.username)}</strong><br>` : ""}<span class="soft">${esc(a.email)}. Your goals save to your account by themselves.</span></p>
    <div class="row tight">${a.username ? "" : `<button class="btn" data-do="pick-username">Pick a username</button>`}<button class="btn quiet" data-do="change-password">Change password</button><button class="btn quiet" data-do="sign-out">Sign out</button><button class="link" data-do="delete-account">Delete account</button></div></div></div>`;
}
function peopleParts() {
  const asked = people.filter((p) => p.status === "asked"), sent = people.filter((p) => p.status === "sent"), blocked = people.filter((p) => p.status === "blocked");
  const rows = (list, buttons) => `<ul class="items">${list.map((p) => `<li><div class="txt">@${esc(p.username)}</div>${buttons(p)}</li>`).join("")}</ul>`;
  const b = (action, p, text, kind = "link") => `<button class="${kind}" data-do="${action}" data-id="${esc(p.id)}">${text}</button>`;
  return {
    asked: asked.length ? `<div class="part asks"><h2>Wants to be friends</h2>${rows(asked, (p) => b("accept-friend", p, "Accept", "btn small") + b("drop-friend", p, "Decline") + b("block", p, "Block"))}</div>` : "",
    rest: (sent.length ? `<div class="part asks"><h2>Waiting for an answer</h2>${rows(sent, (p) => b("drop-friend", p, "Take back"))}</div>` : "")
      + (blocked.length ? `<div class="part asks"><h2>Blocked</h2>${rows(blocked, (p) => b("unblock", p, "Unblock"))}</div>` : ""),
  };
}
const inviteLink = () => `${SITE}#friend=${account().username}`;

async function requestFriend(name) {
  name = name.trim().replace(/^@/, "");
  if (!name) return;
  if (!account()?.username) return usernameSheet();
  try {
    const answer = await rpc("request_friend", { p_username: name });
    if ($("#friend-name")) $("#friend-name").value = "";
    await loadPeople();
    toast({ sent: `Request sent to @${name}`, accepted: `You and @${name} are friends now`, friends: "You're already friends", already: "They haven't answered yet", missing: `Nobody is called @${name}`, self: "That's you", full: "You have a lot of requests waiting. Take some back first." }[answer] || "Something went wrong");
  } catch (e) { toast(explain(e)); }
}
// Someone opened a friend's invite link
function askPending() {
  const name = read(ASKED);
  if (typeof name !== "string" || !/^[a-z0-9_]{3,20}$/.test(name)) return;
  if (!signedIn()) {
    return openSheet(`Add @${name}`, `<p>Make a free account to be friends with @${esc(name)} and see what they're learning.</p><button class="btn" data-do="sign-up">Create an account</button><button class="btn quiet" data-do="sign-in">I have one</button>`);
  }
  write(ASKED, null);
  if (name === account().username) return;
  openSheet(`Add @${name}?`, `<p class="soft">Once they accept, you can see each other's profiles.</p><button class="btn" data-do="ask-friend" data-id="${esc(name)}">Send a request</button><button class="btn quiet" data-do="close">Not now</button>`);
}
async function withPerson(el, fn, message, next) {
  if (el.disabled) return;
  el.disabled = true;
  try { await rpc(fn, { p_id: el.dataset.id }); if (next) view = next; await loadPeople(); closeSheet(); render(false); toast(message); sync(); }
  catch (e) { el.disabled = false; toast(explain(e)); }
}

const accountActions = {
  "sign-up": signUpSheet,
  "sign-in": signInSheet,
  forgot: forgotSheet,
  "pick-username": usernameSheet,
  "sign-out": () => signOut(false),
  "sign-out-anyway": () => signOut(true),
  "delete-account"() {
    formSheet("Delete your account?", `<p>This removes your account, your goals, your friends and everything on this device. It can't be undone.</p>
      <div><label for="a-sure">Type your ${account().username ? "username" : "email"} to confirm</label><input id="a-sure" name="sure" autocomplete="off" autocapitalize="none" spellcheck="false" required></div>`, "Delete everything", async (data) => {
      const a = account();
      if (data.get("sure").trim().replace(/^@/, "").toLowerCase() !== (a.username || a.email).toLowerCase()) throw plainly("That doesn't match.");
      await pushOff(true);
      await rpc("delete_account");
      closeSheet(); clearDevice(); toast("Your account is gone");
    });
  },
  "ask-friend": (el) => { closeSheet(); requestFriend(el.dataset.id); },
  "accept-friend": (el) => withPerson(el, "accept_friend", "You're friends now"),
  "drop-friend": (el) => withPerson(el, "remove_friend", "Done"),
  "end-friend"(el) {
    const p = people.find((x) => x.id === el.dataset.id);
    if (!p) return;
    openSheet(`Remove @${p.username}?`, `<p class="soft">You won't see each other's profiles any more. Blocking also stops them from asking again.</p>
      <button class="btn" data-do="remove-person" data-id="${esc(p.id)}">Remove</button><button class="btn quiet" data-do="block" data-id="${esc(p.id)}">Block</button>`);
  },
  "remove-person": (el) => withPerson(el, "remove_friend", "Friend removed", "friends"),
  block: (el) => withPerson(el, "block_person", "Blocked", "friends"),
  unblock: (el) => withPerson(el, "unblock_person", "Unblocked"),
  async invite() {
    if (!account()?.username) return usernameSheet();
    copyText(inviteLink(), "Invite link copied. Paste it to a friend.");
  },
};

function startAccount() {
  markRequests();
  if (read(ASKED)) askPending();
  sync();
  addEventListener("online", sync);
  document.addEventListener("visibilitychange", sync); // sends anything new when leaving, and fetches when coming back
  setInterval(sync, 45000);
  addEventListener("storage", (e) => { if (e.key === PEOPLE) { people = (read(PEOPLE) || []).map(cleanPerson).filter(Boolean); markRequests(); refreshPage(); } if (e.key === ACCOUNT) refreshPage(); });
}
