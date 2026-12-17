"use strict";

/* Renaming the app: change this, plus the <title> in index.html and the names in manifest.webmanifest. */
const APP_NAME = "Goal Bowl";
const STORE = "goalbowl.v1"; // keep this the same even if the app is renamed, or saved data is lost
const VERDICTS = { kept: "Still doing it", glad: "Glad I tried", no: "Not for me" };
const SPARKS = {
  Creative: ["Photography", "Draw every day", "Film a short video", "Logo design", "Animation", "3D modelling", "Origami", "Pottery"],
  Music: ["Play a song on guitar", "Make a beat", "Learn piano basics", "Sing in tune", "DJ a short set", "Beatboxing"],
  Tech: ["Learn to code", "Build a website", "Make a small game", "Touch typing", "Electronics", "Spreadsheets"],
  Body: ["Learn to dance", "Calisthenics", "Skateboarding", "Yoga", "Boxing basics", "Run 5 km"],
  Food: ["Learn to cook five dishes", "Baking bread", "Make fresh pasta", "Latte art", "Knife skills"],
  Words: ["Basic Spanish", "Sign language", "Public speaking", "Write a short story", "Calligraphy", "Read four books"],
  "Just for fun": ["Magic tricks", "Chess", "Learn to juggle", "Solve a Rubik's cube", "Yo-yo tricks", "Learn the stars"],
};
const STARTERS = Object.values(SPARKS).flat();

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const rand = (a, b) => a + Math.random() * (b - a);
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/* ---------- Dates and time ---------- */
const DAY = 864e5;
const midnight = (t = Date.now()) => new Date(t).setHours(0, 0, 0, 0);
const isoDay = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dayGap = (a, b) => Math.round((midnight(b) - midnight(a)) / DAY);
function addMonth(t) {
  const d = new Date(midnight(t));
  const date = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}
const showDay = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "long" });
const showMonth = (t) => new Date(t).toLocaleDateString(undefined, { month: "long", year: "numeric" });
const clock = (secs) => {
  const h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = Math.floor(secs % 60);
  return (h ? `${h}:${String(m).padStart(2, "0")}` : m) + ":" + String(s).padStart(2, "0");
};
const duration = (secs) => {
  const mins = Math.round(secs / 60), h = Math.floor(mins / 60), m = mins % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
};

/* ---------- Saved data ---------- */
function clean(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
  const idea = (x) => ({ id: String(x.id || uid()), text: String(x.text || "Untitled"), color: Math.abs(Math.trunc(num(x.color))) % 5 });
  const goal = (x) => ({
    ...idea(x),
    start: num(x.start, Date.now()),
    end: num(x.end, Date.now()),
    sessions: list(x.sessions).map((s) => ({ id: String(s.id || uid()), at: num(s.at, Date.now()), secs: Math.max(0, num(s.secs)) })),
    notes: list(x.notes).map((n) => ({ id: String(n.id || uid()), at: num(n.at, Date.now()), text: String(n.text || "") })),
    timer: num(x.timer) || null,
    verdict: VERDICTS[x.verdict] ? x.verdict : "",
    reflection: String(x.reflection || ""),
  });
  const custom = r.custom && Object.keys(COLOURS).every((k) => isHex(r.custom[k])) ? Object.fromEntries(Object.keys(COLOURS).map((k) => [k, r.custom[k]])) : null;
  return {
    palette: r.palette === "custom" && custom ? "custom" : PALETTES[r.palette] ? r.palette : Object.keys(PALETTES)[0],
    custom,
    pattern: PATTERNS[r.pattern] ? r.pattern : "dots",
    backdrop: isPhoto(r.backdrop) ? r.backdrop : "",
    scene: r.scene === undefined ? "marble" : r.scene in SCENES || (r.scene === "photo" && isPhoto(r.backdrop)) ? r.scene : "",
    blur: within(r.blur, 0, 60, 24),
    fade: within(r.fade, 30, 95, 62),
    font: FONTS[r.font] ? r.font : "marcellus",
    profile: cleanProfile(r.profile),
    friends: list(r.friends).map(cleanCard).filter(Boolean),
    ideas: list(r.ideas).map(idea),
    active: r.active && typeof r.active === "object" ? goal(r.active) : null,
    past: list(r.past).map(goal),
    nextDraw: num(r.nextDraw),
    alerts: Object.fromEntries(Object.keys(ALERTS).map((k) => [k, r.alerts?.[k] !== false])),
  };
}
function load() {
  try { return clean(JSON.parse(localStorage.getItem(STORE))); } catch { return clean(null); }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try { localStorage.setItem(STORE, JSON.stringify(state)); noteChange(); return true; }
  catch { toast("Couldn't save. If you just added a picture, try a smaller one."); return false; }
}
let saveTimer; // for dragging on the colour wheel, where saving every step would be slow
addEventListener("pagehide", () => { if (saveTimer) save(); });
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 250); }
let state = load();
let view = state.active ? "month" : "bowl";
let busy = false;

const total = (g) => g.sessions.reduce((sum, s) => sum + s.secs, 0);
const nextColor = () => (state.ideas.length ? (state.ideas[state.ideas.length - 1].color + 1) % 5 : 0);

/* ---------- Bowl drawing ---------- */
// Where each slip lies, filling from the bottom of the bowl up into a heap: x, y, rotation
const SLOTS = [
  [200, 114, -4], [142, 110, 11], [260, 110, -13], [94, 101, -9], [308, 101, 11], [202, 97, 6], [156, 89, -16],
  [250, 89, 14], [114, 82, 18], [288, 82, -12], [200, 78, -5], [162, 68, 12], [240, 68, -16], [202, 57, 5],
];
const slipArt = `
  <path d="M-40-9 38-13 41 8-37 12Z" fill="var(--p)"/>
  <path d="M-40-9 38-13 39.500-3-38.500 1Z" fill="#000" opacity=".1"/>
  <path d="M-37 12 41 8" stroke="#000" stroke-width=".8" opacity=".25"/>`;
const BODY = "M20 92A180 34 0 0 0 380 92C374 178 304 240 238 250H162C96 240 26 178 20 92Z";

function patternArt() {
  const arc = (y, w, extra = "") => `<path d="M20 ${y}A180 36 0 0 0 380 ${y}" stroke-width="${w}" ${extra}/>`;
  if (look().pattern === "plain") return "";
  if (look().pattern === "stripes") return [112, 119, 126, 152, 178, 185].map((y) => arc(y, 1.6)).join("");
  if (look().pattern === "waves") {
    return [122, 133, 144].map((top, n) => {
      const points = [];
      for (let x = 20; x <= 380; x += 3) points.push(`${x} ${(top + 35 * Math.sqrt(1 - ((x - 200) / 180) ** 2) + 5 * Math.sin(x / 7 + n)).toFixed(1)}`);
      return `<path d="M${points.join("L")}" stroke-width="1.6"/>`;
    }).join("") + arc(108, 1.6) + arc(162, 1.6);
  }
  return arc(112, 1.6) + arc(126, 5, 'stroke-linecap="round" stroke-dasharray="0 12.5"') + arc(140, 1.6);
}

function bowlArt() {
  const shown = state.ideas.slice(-SLOTS.length);
  return `<svg viewBox="0 0 400 284" aria-hidden="true">
    <defs>
      <clipPath id="body"><path d="${BODY}"/></clipPath>
      <linearGradient id="glaze" x1="0" x2="1" y2=".2"><stop stop-color="var(--bowl)"/><stop offset=".24" stop-color="var(--bowl-light)"/><stop offset=".55" stop-color="var(--bowl)"/><stop offset="1" stop-color="var(--bowl-dark)"/></linearGradient>
      <linearGradient id="well" y2="1" x2="0"><stop stop-color="var(--inside)"/><stop offset="1" stop-color="var(--bowl-dark)"/></linearGradient>
    </defs>
    <ellipse cx="222" cy="271" rx="150" ry="9" fill="#000" opacity=".26"/>
    <path d="M160 248h80l-5 22q-35 5-70 0Z" fill="var(--bowl-dark)"/>
    <ellipse cx="200" cy="92" rx="180" ry="34" fill="url(#well)" stroke="var(--bowl-light)" stroke-width="3"/>
    <g id="papers">${shown.map((idea, i) => {
      const [x, y, r] = SLOTS[i];
      return `<g transform="translate(${x} ${y})"><g class="hop c${idea.color}" data-id="${esc(idea.id)}"><g transform="rotate(${r})">${slipArt}</g></g></g>`;
    }).join("")}</g>
    <path d="${BODY}" fill="url(#glaze)"/>
    <g clip-path="url(#body)" fill="none" stroke="var(--paint)">${patternArt()}
      <path d="M384 80C376 190 306 244 226 254H400V80Z" fill="var(--bowl-dark)" stroke="none" opacity=".4"/></g>
    <path d="M20 92A180 34 0 0 0 380 92" fill="none" stroke="var(--bowl-light)" stroke-width="3"/>
    <path d="M20 94.500A180 34 0 0 0 380 94.500" fill="none" stroke="var(--bowl-dark)" stroke-width="1" opacity=".7"/>
  </svg>`;
}

function dropIn(hops) {
  if (calm()) return;
  hops.forEach((el, i) => el.animate(
    [{ transform: `translate(${rand(-30, 30)}px,-230px) rotate(${rand(-160, 160)}deg)`, opacity: 0 }, { opacity: 1, offset: .3 }, { transform: "translate(0,0) rotate(0deg)", opacity: 1 }],
    { duration: 700, delay: i * 55, easing: "cubic-bezier(.3,.8,.3,1)", fill: "backwards" }));
}

function shake(strong) {
  if (calm()) return Promise.resolve();
  const time = strong ? 1500 : 520;
  const tilts = strong ? [0, -7, 8, -9, 9, -8, 7, -4, 0] : [0, -4, 4, -2, 0];
  const runs = [$(".bowl-btn svg").animate(tilts.map((d) => ({ transform: `rotate(${d}deg)` })), { duration: time, easing: "ease-in-out" })];
  $$(".bowl-btn .hop").forEach((el) => {
    const steps = strong ? 5 : 1;
    const frames = [{ transform: "translate(0,0) rotate(0deg)" }];
    for (let i = 0; i < steps; i++) {
      const side = rand(-46, 46), turn = rand(-70, 70);
      frames.push({ transform: `translate(${side}px,${strong ? rand(-110, -24) : rand(-26, -8)}px) rotate(${turn}deg)`, easing: "ease-in" });
      if (strong) frames.push({ transform: `translate(${side / 2}px,0) rotate(${turn / 2}deg)`, easing: "ease-out" });
    }
    frames.push({ transform: "translate(0,0) rotate(0deg)" });
    runs.push(el.animate(frames, { duration: time * rand(.85, 1), easing: "ease-out" }));
  });
  return Promise.all(runs.map((r) => r.finished)).catch(() => {});
}

/* ---------- Views ---------- */
let starterSet = [], cat = "Creative";
function shuffleStarters() {
  const have = new Set([...state.ideas, ...state.past, ...(state.active ? [state.active] : [])].map((x) => x.text));
  starterSet = STARTERS.filter((s) => !have.has(s)).sort(() => Math.random() - .5).slice(0, 3);
}

function bowlView() {
  const n = state.ideas.length;
  const opens = state.active ? state.active.end : state.nextDraw;
  const drawBtn = (label) => `<button class="btn draw-btn" data-do="draw" ${n < 2 ? "disabled" : ""}>${label}</button>`;
  let title = "What will you learn next?", action = drawBtn("Draw my month");
  if (opens > Date.now()) {
    title = `Next draw opens ${showDay(opens)}`;
    action = state.active ? `<button class="btn draw-btn" data-do="go-month">Back to my month</button>` : drawBtn("Draw early");
  } else if (state.active) {
    title = "Your month is up";
    action = `<button class="btn draw-btn" data-do="wrap">Wrap up to draw again</button>`;
  }
  const count = n > 1 ? `<button class="link" data-do="ideas">See ${plural(n, "idea")} in the bowl</button>`
    : `<p class="soft">${n ? "One more idea and you can draw." : "Drop in anything you've wanted to try."}</p>`;
  return `<div><section class="hero enter">
    <div class="say"><h1>${title}</h1><div class="count">${count}</div></div>
    <button class="bowl-btn" data-do="shake" aria-label="Shake the bowl">${bowlArt()}</button>
    <div class="bowl-actions">
      ${action}
      <form class="add" data-form="idea">
        <label class="sr" for="idea-input">Add an idea</label>
        <input id="idea-input" maxlength="80" autocomplete="off" placeholder="Add something to learn">
        <button class="plus" aria-label="Drop it in">+</button>
      </form>
      ${n < 2 && starterSet.length ? `<div class="chips">${starterSet.map((s) => `<button class="chip" data-do="starter" data-text="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
    </div>
  </section>
  <div class="below wrap">
    ${n ? `<section id="inside"><h2>In the bowl</h2><p class="soft">Tap a slip to reword it or take it out.</p>
      <div class="slips">${[...state.ideas].reverse().map((i) => `<button class="mini paper c${i.color}" data-do="edit-idea" data-id="${esc(i.id)}"><span>${esc(i.text)}</span></button>`).join("")}</div></section>` : ""}
    <section><h2>Need a spark?</h2>
      <div class="cats" role="group" aria-label="Kinds of ideas">${Object.keys(SPARKS).map((c) => `<button class="chip" data-do="cat" data-id="${c}" aria-pressed="${c === cat}">${c}</button>`).join("")}</div>
      <div class="sparks">${SPARKS[cat].map((s) => {
        const added = state.ideas.some((i) => i.text === s);
        return `<button data-do="starter" data-text="${esc(s)}" ${added ? "disabled" : ""}><span>${esc(s)}</span><b aria-hidden="true">${added ? "In" : "+"}</b></button>`;
      }).join("")}</div>
    </section>
    <section><h2>How it works</h2>
      <ol class="how">
        <li><strong>Fill the bowl</strong>Anything you've ever wanted to try, big or small.</li>
        <li><strong>Draw one a month</strong>The bowl picks, so you don't have to.</li>
        <li><strong>Go as deep as you like</strong>Keep it, or wrap it up and draw again.</li>
      </ol>
    </section>
  </div></div>`;
}

function monthView() {
  const g = state.active;
  if (!g) return `<section class="empty wrap enter">
    <h1>Nothing drawn yet</h1>
    <p class="soft">Draw a slip from the bowl and it becomes your month.</p>
    <button class="btn" data-do="go-bowl">Go to the bowl</button>
  </section>`;

  const length = Math.max(1, dayGap(g.start, g.end));
  const day = dayGap(g.start, Date.now()) + 1;
  const over = Date.now() >= g.end;
  const did = new Set([...g.sessions, ...g.notes].map((s) => isoDay(s.at)));
  const days = Array.from({ length }, (_, i) => {
    const date = new Date(g.start);
    date.setDate(date.getDate() + i);
    const kind = did.has(isoDay(date)) ? "did" : i < day - 1 ? "past" : "";
    return `<i class="${kind} ${i === day - 1 ? "today" : ""}" style="--n:${i}"></i>`;
  }).join("");
  const active = did.size;

  return `<section class="month wrap enter">
    <div><h1>${over ? "Your month is up" : `Day ${day} of ${length}`}</h1>
      <p class="soft">${over ? `It ran until ${showDay(g.end)}.` : `Yours until ${showDay(g.end)}. Go as deep as you like.`}</p></div>
    ${over ? `<div class="done-banner"><p>How did it go? Wrap it up to draw your next one, or stay with it for another month.</p>
      <div class="row"><button class="btn" data-do="wrap">Wrap it up</button><button class="btn" data-do="extend">Keep going</button></div></div>` : ""}
    <div class="month-cols">
      <div class="stack">
        <div class="goal-card paper c${g.color}"><p>${esc(g.text)}</p>
          <button class="icon-btn" data-do="goal-menu" aria-label="Goal options"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/></svg></button></div>
        <div class="panel"><div class="between"><h2>Days you showed up</h2><span>${active}</span></div><div class="days" role="img" aria-label="${plural(active, "active day")} so far">${days}</div></div>
      </div>
      <div class="stack">
        <div class="panel ${g.timer ? "running" : ""}">
          <div class="between"><h2>${g.timer ? "Session running" : "Time spent"}</h2>${g.timer ? "" : `<button class="link" data-do="time">Add or edit</button>`}</div>
          <div class="clock" id="clock">${g.timer ? clock((Date.now() - g.timer) / 1000) : duration(total(g))}</div>
          <button class="btn wide" data-do="timer">${g.timer ? "Stop and save" : "Start a session"}</button>
        </div>
        <div class="panel"><h2>Things I've learned</h2>
          <form class="add" data-form="note"><label class="sr" for="note-input">Add a note</label>
            <input id="note-input" maxlength="300" autocomplete="off" placeholder="A trick, a link, a win"><button class="plus" aria-label="Save note">+</button></form>
          ${g.notes.length ? `<ul class="items">${[...g.notes].reverse().map((n) => `<li><div class="txt">${esc(n.text)}<small>${showDay(n.at)}</small></div>${removeBtn("del-note", n.id, "Delete note")}</li>`).join("")}</ul>` : ""}
        </div>
      </div>
    </div>
  </section>`;
}

const removeBtn = (action, id, label) => `<button class="icon-btn" data-do="${action}" data-id="${esc(id)}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg></button>`;

function journeyView() {
  const past = [...state.past].sort((a, b) => b.start - a.start);
  if (!past.length) return `<section class="empty wrap enter">
    <h1>Your journey starts here</h1>
    <p class="soft">Every month you finish is kept on this page. Already learned something this way? Add it first.</p>
    <button class="btn" data-do="add-past">Add a past goal</button>
  </section>`;
  const time = past.reduce((sum, g) => sum + total(g), 0);
  const kept = past.filter((g) => g.verdict === "kept").length;
  const facts = [time ? `${duration(time)} logged` : "", kept ? `${kept} you still do` : ""].filter(Boolean).join(", ");
  return `<section class="journey wrap enter">
    <header class="lead"><h1>${plural(past.length, "thing")} explored</h1>${facts ? `<p class="soft">${facts}</p>` : ""}</header>
    <div class="ledger">${past.map((g, i) => `<button class="memory c${g.color}" style="--n:${Math.min(i, 10)}" data-do="memory" data-id="${esc(g.id)}">
      <i></i><strong>${esc(g.text)}</strong><span>${[showMonth(g.start), total(g) ? duration(total(g)) : "", VERDICTS[g.verdict] || ""].filter(Boolean).join(", ")}</span></button>`).join("")}</div>
    <button class="btn quiet" data-do="add-past">Add a past goal</button>
  </section>`;
}

function render(animate = true) {
  const main = $("#view");
  main.innerHTML = { bowl: bowlView, month: monthView, journey: journeyView, friends: friendsView, friend: friendView, profile: profileView, settings: settingsView }[view]();
  paintApp(); // after the page, because a friend's page brings its own colours
  const me = $("#me"), p = state.profile;
  me.innerHTML = `${avatar(p)}<span><strong>${esc(p.name || "Your name")}</strong><small>${state.active ? esc(state.active.text) : "Your profile"}</small></span>`;
  if (view === "profile") me.setAttribute("aria-current", "page"); else me.removeAttribute("aria-current");
  if (!animate) $$(".enter", main).forEach((el) => el.classList.remove("enter"));
  const tabs = $$(".tabs [data-tab]"), here = view === "friend" ? "friends" : view;
  tabs.forEach((t) => (t.dataset.tab === here ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
  $(".tab-line").style.transform = `translateX(${tabs.findIndex((t) => t.dataset.tab === here) * 100}%)`;
}

function go(next) {
  if (busy) return;
  view = next;
  if (view === "bowl") shuffleStarters();
  render();
  $("#view").scrollTop = 0;
  if (view === "bowl") dropIn($$(".bowl-btn .hop"));
}

/* ---------- The draw ---------- */
async function draw() {
  if (busy || state.ideas.length < 2) return;
  busy = true;
  const idea = state.ideas[Math.floor(Math.random() * state.ideas.length)];
  navigator.vibrate?.([30, 60, 30, 60, 50]);
  await shake(true);

  const hops = $$(".bowl-btn .hop");
  const paper = hops.find((h) => h.dataset.id === idea.id) || hops[hops.length - 1];
  const still = calm();
  if (!still) {
    await paper.animate([{ transform: "translate(0,0) rotate(0deg)" }, { transform: "translate(0,-170px) rotate(12deg)" }],
      { duration: 620, easing: "cubic-bezier(.3,1.2,.5,1)", fill: "forwards" }).finished;
  }

  const from = paper.getBoundingClientRect();
  const stage = $("#draw");
  stage.innerHTML = `<div class="flood"></div>
    <div class="slip c${idea.color}">
      <div class="mid"><p class="goal ${idea.text.length > 38 ? "long" : ""}">${esc(idea.text)}</p></div>
      <div class="flap top"><span>Your next month</span><i class="back"></i></div>
      <div class="flap bot"><span>${showDay(Date.now())} to ${showDay(addMonth(Date.now()))}</span><i class="back"></i></div>
    </div>
    <div class="draw-actions"><button class="btn" data-do="accept" data-id="${esc(idea.id)}">Start this one</button><button class="link" data-do="put-back">Put it back</button></div>`;
  stage.hidden = false;
  $("#app").inert = true;
  paper.style.visibility = "hidden";

  const slip = $(".slip", stage), flood = $(".flood", stage), actions = $(".draw-actions", stage);
  const [top, bottom] = $$(".flap", stage);
  if (!still) {
    const box = { w: slip.offsetWidth, x: innerWidth / 2, y: innerHeight * .43 };
    const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
    const small = `translate(${cx - box.x}px,${cy - box.y}px) scale(${from.width / box.w}) rotate(-8deg)`;
    stage.small = small;
    stage.origin = `${cx}px ${cy}px`;
    actions.style.opacity = 0;
    top.style.transform = "rotateX(-179deg)";
    bottom.style.transform = "rotateX(179deg)";
    flood.animate([{ clipPath: `circle(0 at ${stage.origin})` }, { clipPath: `circle(150% at ${stage.origin})` }], { duration: 850, easing: "cubic-bezier(.5,0,.2,1)", fill: "backwards" });
    await slip.animate([{ transform: small }, { transform: "translate(0,0) scale(.86) rotate(360deg)" }], { duration: 950, easing: "cubic-bezier(.3,1,.4,1)", fill: "forwards" }).finished;
    const open = { duration: 620, easing: "cubic-bezier(.3,.9,.3,1)", fill: "forwards" };
    await top.animate([{ transform: "rotateX(-179deg)" }, { transform: "rotateX(0deg)" }], open).finished;
    confetti(stage);
    navigator.vibrate?.(40);
    slip.animate([{ transform: "scale(.86)" }, { transform: "scale(1)" }], { duration: 900, easing: "cubic-bezier(.16,1,.3,1)", fill: "forwards" });
    await bottom.animate([{ transform: "rotateX(179deg)" }, { transform: "rotateX(0deg)" }], open).finished;
    actions.style.opacity = "";
    actions.animate([{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
  $(".btn", actions).focus({ preventScroll: true });
  busy = false;
}

function confetti(stage) {
  const slip = $(".slip", stage);
  for (let i = 0; i < 46; i++) {
    const bit = document.createElement("i");
    bit.className = `bit c${i % 5}`;
    stage.insertBefore(bit, slip);
    const x = rand(-1, 1) * Math.min(innerWidth * .6, 520), y = rand(-380, -60), spin = rand(-720, 720);
    bit.animate([
      { transform: "translate(0,0) rotate(0deg)", easing: "cubic-bezier(.1,.8,.4,1)" },
      { transform: `translate(${x}px,${y}px) rotate(${spin / 2}deg)`, offset: .32, easing: "cubic-bezier(.5,0,.9,.6)" },
      { transform: `translate(${x * 1.25}px,${innerHeight * .75}px) rotate(${spin}deg)` },
    ], { duration: rand(1700, 2900), fill: "forwards" }).finished.then(() => bit.remove(), () => {});
  }
}

async function closeDraw(putBack) {
  const stage = $("#draw");
  busy = true;
  if (!calm()) {
    $(".draw-actions", stage).style.opacity = 0;
    const slip = $(".slip", stage), flood = $(".flood", stage);
    if (putBack) {
      const [top, bottom] = $$(".flap", stage);
      const shut = { duration: 300, easing: "ease-in", fill: "forwards" };
      top.animate([{ transform: "rotateX(0deg)" }, { transform: "rotateX(-179deg)" }], shut);
      await bottom.animate([{ transform: "rotateX(0deg)" }, { transform: "rotateX(179deg)" }], shut).finished;
      flood.animate([{ clipPath: `circle(150% at ${stage.origin})` }, { clipPath: `circle(0 at ${stage.origin})` }], { duration: 600, easing: "cubic-bezier(.5,0,.2,1)", fill: "forwards" });
      await slip.animate([{ transform: "scale(1)" }, { transform: stage.small }], { duration: 600, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" }).finished;
    } else {
      await stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-in" }).finished;
    }
  }
  stage.hidden = true;
  stage.innerHTML = "";
  $("#app").inert = false;
  busy = false;
}

/* ---------- Sheets and toasts ---------- */
const sheet = $("#sheet");
let onSubmit = null;
function openSheet(title, body, submit) {
  onSubmit = submit || null;
  rescueToast(); // replacing the sheet contents would destroy it
  const tag = submit ? "form" : "div";
  sheet.classList.remove("closing", "look");
  sheet.innerHTML = `<${tag} class="body"><div class="sheet-head"><h2 id="sheet-title" tabindex="-1">${esc(title)}</h2>${removeBtn("close", "", "Close")}</div>${body}</${tag}>`;
  sheet.setAttribute("aria-labelledby", "sheet-title");
  if (!sheet.open) sheet.showModal();
  ($("[autofocus]", sheet) || $("#sheet-title")).focus();
}
function closeSheet() {
  if (!sheet.open || sheet.classList.contains("closing")) return;
  if (calm()) return sheet.close();
  sheet.classList.add("closing");
  setTimeout(() => { if (sheet.classList.contains("closing")) { sheet.close(); sheet.classList.remove("closing"); } }, 220);
}
sheet.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });

let toastTimer, undo = null;
function toast(text, onUndo) {
  const el = $("#toast");
  undo = onUndo || null;
  el.innerHTML = `<span>${esc(text)}</span>${undo ? `<button class="link" data-do="undo">Undo</button>` : ""}`;
  // A modal sheet covers everything outside it, so the toast has to sit inside while one is open
  (sheet.open && !sheet.classList.contains("closing") ? sheet : document.body).append(el);
  requestAnimationFrame(() => el.classList.add("on"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 5500 : 2600);
}
function hideToast() { $("#toast")?.classList.remove("on"); }
function rescueToast() { const el = $("#toast"); if (sheet.contains(el)) document.body.append(el); }
sheet.addEventListener("close", () => { rescueToast(); if (!sheet.open) sheet.innerHTML = ""; });

function removeWithUndo(message, change, after) {
  const before = JSON.stringify(state);
  change();
  save(); render(false); after?.();
  toast(message, () => { state = clean(JSON.parse(before)); save(); render(false); after?.(); });
}

const choices = (picked) => `<fieldset><legend class="sr">How did it go?</legend><div class="choices">${Object.entries(VERDICTS)
  .map(([k, v]) => `<label><input type="radio" name="verdict" value="${k}" ${k === picked ? "checked" : ""}><span>${v}</span></label>`).join("")}</div></fieldset>`;

function renameSheet(item, done, extra = "") {
  openSheet("Reword it", `<div><label for="rename">Goal</label><input id="rename" name="text" maxlength="80" required autofocus value="${esc(item.text)}"></div><button class="btn">Save</button>${extra}`, (data) => {
    const text = data.get("text").trim();
    if (!text) return;
    item.text = text;
    save(); render(false); done();
  });
}

function timeSheet(preset = 30) {
  const g = state.active;
  openSheet("Time spent", `
    <div class="chips">${[15, 30, 60, 120].map((m) => `<button type="button" class="chip" data-do="preset" data-min="${m}">${duration(m * 60)}</button>`).join("")}</div>
    <div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="mins">Minutes</label><input id="mins" name="mins" type="number" inputmode="numeric" min="1" max="1440" required value="${preset}"></div>
    <div style="flex:1.4"><label for="when">Day</label><input id="when" name="when" type="date" required value="${isoDay()}" min="${isoDay(g.start)}" max="${isoDay()}"></div></div>
    <button class="btn">Add time</button>
    ${g.sessions.length ? `<ul class="items">${[...g.sessions].sort((a, b) => b.at - a.at).map((s) => `<li><div class="txt">${duration(s.secs)}<small>${showDay(s.at)}</small></div>${removeBtn("del-session", s.id, "Delete session")}</li>`).join("")}</ul>` : ""}`,
  (data) => {
    const [y, m, d] = data.get("when").split("-").map(Number);
    g.sessions.push({ id: uid(), at: new Date(y, m - 1, d, 12).getTime(), secs: Number(data.get("mins")) * 60 });
    save(); render(false); closeSheet(); toast("Time added");
  });
}

function wrapSheet() {
  const g = state.active;
  openSheet("How did it go?", `<p class="soft">${esc(g.text)}, ${duration(total(g) + (g.timer ? (Date.now() - g.timer) / 1000 : 0))} logged</p>${choices("glad")}
    <div><label for="reflection">What will you remember?</label><textarea id="reflection" name="reflection" maxlength="1000" placeholder="Optional"></textarea></div>
    <button class="btn">Add it to my journey</button>`, (data) => {
    if (g.timer) stopTimer();
    state.past.push({ ...g, verdict: data.get("verdict") || "", reflection: data.get("reflection").trim() });
    state.nextDraw = g.end;
    state.active = null;
    save(); closeSheet(); go("journey"); toast("Added to your journey");
  });
}

function pastSheet() {
  openSheet("Add a past goal", `<div><label for="past-text">What did you learn?</label><input id="past-text" name="text" maxlength="80" required autofocus placeholder="Video editing"></div>
    <div><label for="past-month">When did you start?</label><input id="past-month" name="day" type="date" required max="${isoDay()}" value="${isoDay()}"></div>
    ${choices("kept")}<div><label for="past-note">What do you remember most?</label><textarea id="past-note" name="reflection" maxlength="1000" placeholder="Optional"></textarea></div>
    <button class="btn">Add it</button>`, (data) => {
    const text = data.get("text").trim();
    if (!text) return;
    const [y, m, d] = data.get("day").split("-").map(Number);
    const start = new Date(y, m - 1, d).getTime();
    state.past.push(clean({ past: [{ text, color: state.past.length, start, end: addMonth(start), verdict: data.get("verdict"), reflection: data.get("reflection").trim() }] }).past[0]);
    save(); closeSheet(); go("journey");
  });
}

function memorySheet(g) {
  openSheet(g.text, `<p class="soft">Started ${showDay(g.start)} ${new Date(g.start).getFullYear()}${total(g) ? `, ${duration(total(g))} logged` : ""}</p>${choices(g.verdict)}
    <div><label for="reflection">What you remember</label><textarea id="reflection" name="reflection" maxlength="1000" placeholder="Add a thought">${esc(g.reflection)}</textarea></div>
    ${g.notes.length ? `<div><h2>Things you learned</h2><ul class="items">${g.notes.map((n) => `<li><div class="txt">${esc(n.text)}<small>${showDay(n.at)}</small></div></li>`).join("")}</ul></div>` : ""}
    <button class="btn">Save</button>
    <div class="row"><button type="button" class="link" data-do="again" data-id="${esc(g.id)}">Put back in the bowl</button><button type="button" class="link" data-do="del-memory" data-id="${esc(g.id)}">Delete</button></div>`, (data) => {
    g.verdict = data.get("verdict") || "";
    g.reflection = data.get("reflection").trim();
    save(); render(false); closeSheet(); toast("Saved");
  });
}

function exportData() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
  a.download = `${APP_NAME.toLowerCase().replace(/\s+/g, "-")}-${isoDay()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function importData() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    try {
      const raw = JSON.parse(await input.files[0].text());
      if (!raw || !Array.isArray(raw.ideas) || !Array.isArray(raw.past)) throw new Error("not a backup");
      closeSheet();
      removeWithUndo("Backup restored", () => { state = clean(raw); });
    } catch { toast("That file isn't a backup from this app."); }
  };
  input.click();
}

/* ---------- Actions ---------- */
function addIdea(text) {
  text = text.trim();
  if (!text || busy) return;
  if (state.ideas.some((i) => i.text.toLowerCase() === text.toLowerCase())) return toast("That one's already in the bowl");
  state.ideas.push({ id: uid(), text, color: nextColor() });
  starterSet = starterSet.filter((s) => s !== text);
  if (!starterSet.length) shuffleStarters();
  save(); render(false);
  dropIn($$(".bowl-btn .hop").slice(-1));
}

function stopTimer() {
  const g = state.active;
  const secs = (Date.now() - g.timer) / 1000;
  g.sessions.push({ id: uid(), at: g.timer, secs });
  g.timer = null;
  return secs;
}

const actions = {
  ...colourActions,
  ...socialActions,
  ...installActions,
  ...accountActions,
  ...notifyActions,
  ...settingsActions,
  ideas: () => $("#inside")?.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" }),
  cat(el) {
    const left = $(".cats").scrollLeft;
    cat = el.dataset.id;
    render(false);
    $(".cats").scrollLeft = left;
    $('.cats [aria-pressed="true"]').focus({ preventScroll: true });
  },
  close: closeSheet,
  draw,
  wrap: wrapSheet,
  time: () => timeSheet(),
  "add-past": pastSheet,
  export: exportData,
  import: importData,
  shake: () => { if (!busy) shake(false); },
  "go-month": () => go("month"),
  "go-bowl": () => go("bowl"),
  starter: (el) => addIdea(el.dataset.text),
  undo: () => { const fn = undo; undo = null; hideToast(); fn?.(); },
  preset: (el) => { $("#mins").value = el.dataset.min; },
  async accept(el) {
    if (busy) return;
    const idea = state.ideas.find((i) => i.id === el.dataset.id);
    const now = Date.now();
    state.ideas = state.ideas.filter((i) => i !== idea);
    state.active = { ...idea, start: now, end: addMonth(now), sessions: [], notes: [], timer: null, verdict: "", reflection: "" };
    state.nextDraw = 0;
    save();
    view = "month";
    render();
    await closeDraw(false);
  },
  async "put-back"() {
    if (busy) return;
    await closeDraw(true);
    render(false);
    $(".draw-btn")?.focus({ preventScroll: true });
  },
  timer() {
    const g = state.active;
    if (!g.timer) { g.timer = Date.now(); save(); return render(false); }
    const secs = (Date.now() - g.timer) / 1000;
    if (secs > 4 * 3600) { // probably left running by accident, so ask instead of logging it
      g.timer = null; save(); render(false); timeSheet(60);
      return toast(`The timer ran for ${duration(secs)}. How long was it really?`);
    }
    if (secs < 30) { g.timer = null; save(); render(false); return toast("Too short to save"); }
    stopTimer(); save(); render(false); toast(`${duration(secs)} saved`);
  },
  extend() { state.active.end = addMonth(Math.max(state.active.end, Date.now())); save(); render(); toast("One more month"); },
  "goal-menu"() {
    openSheet("This goal", `<button class="btn quiet" data-do="rename-goal">Reword it</button><button class="btn quiet" data-do="wrap">Wrap up now</button><button class="btn quiet" data-do="return-goal">Put it back in the bowl</button><p class="soft">Putting it back clears the time and notes from this month.</p>`);
  },
  "rename-goal": () => renameSheet(state.active, closeSheet),
  "return-goal"() {
    closeSheet();
    removeWithUndo("Back in the bowl", () => {
      state.ideas.push({ id: uid(), text: state.active.text, color: state.active.color });
      state.active = null;
      view = "bowl";
    });
  },
  "edit-idea": (el) => renameSheet(state.ideas.find((i) => i.id === el.dataset.id), closeSheet, `<button type="button" class="link" data-do="del-idea" data-id="${esc(el.dataset.id)}">Take it out of the bowl</button>`),
  "del-idea": (el) => { closeSheet(); removeWithUndo("Idea removed", () => { state.ideas = state.ideas.filter((i) => i.id !== el.dataset.id); }); },
  "del-note": (el) => removeWithUndo("Note deleted", () => { state.active.notes = state.active.notes.filter((n) => n.id !== el.dataset.id); }),
  "del-session": (el) => removeWithUndo("Session deleted", () => { state.active.sessions = state.active.sessions.filter((s) => s.id !== el.dataset.id); }, () => timeSheet()),
  memory: (el) => memorySheet(state.past.find((g) => g.id === el.dataset.id)),
  "del-memory": (el) => { closeSheet(); removeWithUndo("Deleted from your journey", () => { state.past = state.past.filter((g) => g.id !== el.dataset.id); }); },
  again(el) {
    const text = state.past.find((g) => g.id === el.dataset.id).text;
    closeSheet();
    if (state.ideas.some((i) => i.text === text)) return toast("That one's already in the bowl");
    state.ideas.push({ id: uid(), text, color: nextColor() });
    save(); toast("Back in the bowl");
  },
};

document.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-tab]");
  if (tab) return go(tab.dataset.tab);
  const el = e.target.closest("[data-do]");
  if (el) actions[el.dataset.do]?.(el);
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  const kind = e.target.dataset.form;
  if (kind === "idea") {
    addIdea($("#idea-input").value);
    $("#idea-input")?.focus({ preventScroll: true });
  } else if (kind === "note") {
    const text = $("#note-input").value.trim();
    if (!text) return;
    state.active.notes.push({ id: uid(), at: Date.now(), text });
    save(); render(false);
    $("#note-input").focus({ preventScroll: true });
  } else if (kind === "friend") addFriend($("#friend-code").value);
  else if (kind === "person") requestFriend($("#friend-name").value);
  else if (onSubmit) onSubmit(new FormData(e.target));
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#draw").hidden) actions["put-back"]();
});

setInterval(() => {
  const el = $("#clock");
  if (el && state.active?.timer) el.textContent = clock((Date.now() - state.active.timer) / 1000);
}, 500);

// Another window changed the data, or the app was reopened on a new day
addEventListener("storage", (e) => { if (e.key === STORE && !busy && $("#draw").hidden) { state = load(); render(false); } });
let lastDay = isoDay();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && isoDay() !== lastDay && !busy && $("#draw").hidden) { lastDay = isoDay(); render(false); }
});

$("#app-name").textContent = document.title = APP_NAME;
go(view);
// A friend's link opens the app with their profile attached
function openLink() {
  if (openEmailLink()) return;
  const place = location.hash.match(/^#go=(\w+)$/);
  if (place) { history.replaceState(null, "", location.pathname); return openPlace(place[1]); }
  const name = location.hash.match(/^#friend=([a-z0-9_]{3,20})$/i), getApp = location.hash === "#install";
  if (name || getApp) {
    history.replaceState(null, "", location.pathname);
    if (getApp) return installSheet();
    write(ASKED, name[1].toLowerCase());
    return askPending();
  }
  if (!location.hash.startsWith("#add=")) return;
  const code = location.hash.slice(5);
  history.replaceState(null, "", location.pathname);
  addFriend(code);
}
addEventListener("hashchange", openLink);
startAccount();
startNotifications();
openLink();
showInstall();
showNews();
watchForUpdates();
