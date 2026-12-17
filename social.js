"use strict";

/* Profiles and friends. Until there are online accounts, people swap profiles with a code
   (or a link, once the app is hosted). A "card" is the part of a profile others can see. */
const SECTIONS = { now: "What I'm learning now", stats: "My numbers", wall: "Goals I've explored" };
const AVATARS = {
  initial: "",
  spark: '<path d="M12 1 14 10 23 12 14 14 12 23 10 14 1 12 10 10Z"/>',
  gem: '<path d="M12 2 20 12 12 22Z"/><path d="M12 2 4 12 12 22Z" opacity=".55"/>',
  moon: '<path d="M16 2A10.5 10.5 0 1 0 16 22 13 13 0 0 1 16 2Z"/>',
  sun: '<path d="m12 1 2 6 5.800-2.800L17 10l6 2-6 2 2.800 5.800L14 17l-2 6-2-6-5.800 2.800L7 14l-6-2 6-2-2.800-5.800L10 7Z"/>',
  bowl: '<path d="M2 9h20c0 6-4 9.500-8 10.200V21h-4v-1.800C6 18.500 2 15 2 9Z"/>',
  peak: '<path d="M9 5 17 20H1Z"/><path d="m16.500 9 6.500 11h-5Z" opacity=".55"/>',
  flame: '<path d="M13 1c1 6 7 8 7 14a8 8 0 0 1-16 0c0-4 3-5 4-9 2 1 3 3 3 5 2-3 3-6 2-10Z"/>',
};

const short = (v, n) => String(v ?? "").slice(0, n);
function cleanProfile(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  return {
    id: short(p.id || uid(), 40), name: short(p.name, 40), bio: short(p.bio, 160),
    icon: p.icon in AVATARS ? p.icon : "initial",
    photo: isPhoto(p.photo) ? p.photo : "",
    hide: Array.isArray(p.hide) ? p.hide.filter((h) => h in SECTIONS) : [],
  };
}
// Cards come from other people, so every field is checked before it is kept
function cleanCard(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.min(v, 1e12) : 0);
  const { hide, ...base } = cleanProfile(raw);
  return {
    ...base, look: cleanLook(raw.look), at: Math.min(Number.isFinite(raw.at) && raw.at > 0 ? raw.at : Date.now(), Date.now()),
    now: raw.now?.text ? short(raw.now.text, 80) && { text: short(raw.now.text, 80), color: Math.trunc(n(raw.now.color)) % 5 } : null,
    stats: raw.stats && typeof raw.stats === "object" ? { goals: n(raw.stats.goals), secs: n(raw.stats.secs), days: n(raw.stats.days) } : null,
    wall: (Array.isArray(raw.wall) ? raw.wall : []).filter((g) => g?.text).slice(0, 24)
      .map((g) => ({ text: short(g.text, 80), color: Math.trunc(n(g.color)) % 5, verdict: VERDICTS[g.verdict] ? g.verdict : "" })),
  };
}

/* ---------- My card ---------- */
function myCard() {
  const { hide, ...p } = state.profile, now = state.active, all = now ? [...state.past, now] : state.past;
  const shows = (s) => !hide.includes(s);
  return {
    ...p, at: Date.now(),
    now: shows("now") && now ? { text: now.text, color: now.color } : null,
    stats: shows("stats") ? { goals: all.length, secs: Math.round(all.reduce((sum, g) => sum + total(g), 0)), days: new Set(all.flatMap((g) => [...g.sessions, ...g.notes].map((s) => isoDay(s.at)))).size } : null,
    wall: shows("wall") ? [...state.past].sort((a, b) => b.start - a.start).slice(0, 24).map((g) => ({ text: g.text, color: g.color, verdict: g.verdict })) : [],
  };
}

const CODE = "GB1.";
function encodeCard() {
  const { photo, ...card } = myCard(); // pictures would make the code far too long to paste
  card.look = lookToShare();
  let bytes = "";
  new TextEncoder().encode(JSON.stringify(card)).forEach((b) => { bytes += String.fromCharCode(b); });
  return CODE + btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeCard(text) {
  const found = String(text).match(/GB1\.([A-Za-z0-9_-]{20,40000})/);
  if (!found) return null;
  try {
    const bytes = atob(found[1].replace(/-/g, "+").replace(/_/g, "/"));
    return cleanCard(JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)))));
  } catch { return null; }
}
const shareText = () => (/^https?:$/.test(location.protocol) ? `${location.origin}${location.pathname}#add=${encodeCard()}` : encodeCard());

/* ---------- Pages ---------- */
function avatar(p) {
  const picture = (p.look?.c || currentColours()).p1;
  const art = p.photo ? `<img src="${p.photo}" alt="">` : p.icon === "initial" ? `<b>${esc([...(p.name || "?")][0].toUpperCase())}</b>` : `<svg viewBox="0 0 24 24" aria-hidden="true">${AVATARS[p.icon]}</svg>`;
  return `<span class="avatar" style="background:${picture};color:${textOn(picture)}">${art}</span>`;
}
function cardPage(p, mine) {
  const slip = (g) => `<button class="mini paper c${g.color}" ${mine ? `data-do="go-journey"` : `data-do="borrow" data-text="${esc(g.text)}"`}><span>${esc(g.text)}</span>${g.verdict ? `<small>${VERDICTS[g.verdict]}</small>` : ""}</button>`;
  return `<section class="profile wrap enter">
      <div class="who">${avatar(p)}<div><h1>${p.name ? esc(p.name) : mine ? "Your name" : "No name yet"}</h1>
        ${p.username && p.name !== "@" + p.username ? `<p class="soft">@${esc(p.username)}</p>` : ""}<p class="bio">${p.bio ? esc(p.bio) : mine ? "Add a picture and a few words about yourself." : ""}</p>
        <div class="who-do">${mine ? `<button class="btn" data-do="edit-profile">Edit profile</button><button class="btn quiet" data-do="share-code">Share</button>`
          : `<button class="btn quiet" data-do="go-friends">All friends</button><button class="link" data-do="${p.username ? "end-friend" : "del-friend"}" data-id="${esc(p.id)}">Remove</button>`}</div></div></div>
      ${p.stats ? `<dl class="stats"><div><dt>Goals explored</dt><dd>${p.stats.goals}</dd></div><div><dt>Time logged</dt><dd>${duration(p.stats.secs)}</dd></div><div><dt>Days shown up</dt><dd>${p.stats.days}</dd></div></dl>` : ""}
      ${p.now ? `<div class="part"><h2>Learning now</h2><div class="slips wide">${mine ? `<button class="mini paper c${p.now.color}" data-do="go-month"><span>${esc(p.now.text)}</span></button>` : slip(p.now)}</div></div>` : ""}
      ${p.wall.length ? `<div class="part"><h2>Explored</h2><div class="slips">${p.wall.map(slip).join("")}</div></div>` : ""}
      ${mine ? "" : `<p class="soft">${p.now || p.wall.length ? "Tap a goal to drop it in your own bowl. " : ""}As of ${showDay(p.at)}.</p>`}
      ${mine ? accountPart() + (signedIn() ? alertsPart() : "") + installPart() + `<div class="part"><h2>Backup</h2><div><p class="soft">${account() ? "Your goals are in your account. You can keep a copy of your own too." : "Everything is stored on this device only. Save a copy now and then."}</p>
        <div class="row tight"><button class="btn quiet" data-do="export">Save a copy</button><button class="btn quiet" data-do="import">Restore</button></div></div></div><p class="soft">Version ${APP_VERSION}</p>` : ""}
  </section>`;
}
const profileView = () => cardPage(myCard(), true);

let friendId = "";
function friendView() {
  const friend = findFriend(friendId);
  if (!friend) { view = "friends"; return friendsView(); }
  loadFriendPhoto(friendId);
  return cardPage(friend, false);
}
function friendsView() {
  const cards = friendCards(), { asked, rest } = peopleParts(), a = signedIn() && account();
  return `<section class="friends wrap enter">
    <header class="lead"><h1>Friends</h1><p class="soft">See what they're learning, and borrow a goal or two.</p></header>
    ${asked}${cards.length ? `<div class="people">${cards.map((f) => `<button data-do="open-friend" data-id="${esc(f.id)}">${avatar(f)}<strong>${esc(f.name || "No name yet")}</strong><span class="soft">${f.now ? esc(f.now.text) : `${plural(f.stats?.goals || f.wall.length, "goal")} explored`}</span></button>`).join("")}</div>` : ""}
    ${a ? `<div class="swap">
      <form data-form="person"><h2>Add a friend</h2><p class="soft">Type their username. They'll get a request.</p>
        <label class="sr" for="friend-name">Friend's username</label><div class="add"><input id="friend-name" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="21" placeholder="Their username"><button class="btn">Ask</button></div></form>
      <div><h2>Invite someone</h2><p class="soft">${a.username ? `You're <strong>@${esc(a.username)}</strong>. ` : ""}Send your link and they can add you in one tap.</p>
        <button class="btn" data-do="invite">Copy my invite link</button></div>
    </div>${rest}` : `<div class="part join"><h2>Find friends by name</h2><div><p class="soft">With an account, you add friends by username and their profiles stay up to date.</p><div class="row tight"><button class="btn" data-do="sign-up">Create an account</button><button class="btn quiet" data-do="sign-in">Sign in</button></div></div></div>
    <div class="swap">
      <form data-form="friend"><h2>Add a friend</h2><p class="soft">Paste the code they sent you. Paste a newer one any time to update them.</p>
        <label class="sr" for="friend-code">Friend's code</label><div class="add"><input id="friend-code" autocomplete="off" spellcheck="false" placeholder="Their code"><button class="btn">Add</button></div></form>
      <div><h2>Share yours</h2><p class="soft">Your code holds your profile and your look, without photos. Send it to people you trust.</p>
        <button class="btn" data-do="share-code">Copy my code</button></div>
    </div>`}
  </section>`;
}

function addFriend(text) {
  const card = decodeCard(text);
  if (!card) return toast("That code doesn't look right. Copy all of it and try again.");
  if (card.id === state.profile.id) return toast("That's your own code");
  const known = state.friends.findIndex((f) => f.id === card.id);
  if (known < 0) state.friends.push(card); else state.friends[known] = card;
  save();
  friendId = card.id;
  go("friend");
  toast(known < 0 ? `${card.name || "Friend"} added` : "Profile updated");
}

async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch {
    openSheet("Copy this", `<p class="soft">Copy all of this and send it to a friend.</p><textarea id="my-code" readonly rows="7">${esc(text)}</textarea>`);
    $("#my-code").select();
  }
}

const socialActions = {
  "go-friends": () => go("friends"),
  "go-journey": () => go("journey"),
  "open-friend": (el) => { friendId = el.dataset.id; go("friend"); },
  "del-friend"(el) {
    removeWithUndo("Friend removed", () => { state.friends = state.friends.filter((f) => f.id !== el.dataset.id); view = "friends"; });
  },
  borrow(el) {
    const text = el.dataset.text;
    if (state.ideas.some((i) => i.text.toLowerCase() === text.toLowerCase())) return toast("That one's already in your bowl");
    state.ideas.push({ id: uid(), text, color: nextColor() });
    save(); toast("Dropped in your bowl");
  },
  "share-code"() {
    if (signedIn()) return accountActions.invite();
    copyText(shareText(), "Copied. Paste it to a friend.");
  },
};
