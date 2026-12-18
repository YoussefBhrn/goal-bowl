"use strict";

/* Every colour in the app starts here. A palette is ten colours; everything else
   (text, lines, shading) is worked out from them, so it always stays readable.
   To add a ready-made palette, copy a line. The first one is the default. */
const PALETTES = {
  bordeaux: { name: "Bordeaux", c: { bg: "#e6d3d4", table: "#561023", bowl: "#fcfafa", paint: "#561023", btn: "#561023", p0: "#ffffff", p1: "#e2b4b3", p2: "#c3cfca", p3: "#e0cb98", p4: "#b4bfd3" } },
  cobalt: { name: "Cobalt", c: { bg: "#ffffff", table: "#1b37a0", bowl: "#f6f8ff", paint: "#1b37a0", btn: "#1b37a0", p0: "#ffffff", p1: "#c5d2fb", p2: "#f1cfd6", p3: "#dde4c3", p4: "#f3e0a2" } },
  pine: { name: "Pine", c: { bg: "#d3dac8", table: "#1d382b", bowl: "#f4f6f0", paint: "#1d382b", btn: "#1d382b", p0: "#ffffff", p1: "#c8d6a8", p2: "#e6b9a6", p3: "#e9d9a0", p4: "#b7cdd0" } },
  onyx: { name: "Onyx", c: { bg: "#141416", table: "#222226", bowl: "#e6e1ea", paint: "#141416", btn: "#e6e1ea", p0: "#ffffff", p1: "#cfc3dc", p2: "#b9c9c6", p3: "#dcc7c0", p4: "#a9b0c4" } },
  pop: { name: "Pop", c: { bg: "#f9c5d1", table: "#f39fb5", bowl: "#2746e0", paint: "#ffffff", btn: "#2746e0", p0: "#ffffff", p1: "#ffd24a", p2: "#ff8266", p3: "#bfe6ff", p4: "#ffb3cd" } },
};
const COLOURS = { bg: "Background", table: "Accent", bowl: "Bowl", paint: "Pattern", btn: "Buttons", p0: "Paper 1", p1: "Paper 2", p2: "Paper 3", p3: "Paper 4", p4: "Paper 5" };
const PATTERNS = { dots: "Beads", stripes: "Lines", waves: "Waves", plain: "Plain" };
const FONTS = {
  marcellus: { name: "Classic", css: '"Marcellus", Georgia, serif' },
  tenor: { name: "Modern", css: '"Tenor Sans", "Gill Sans", sans-serif' },
  cormorant: { name: "Delicate", css: '"Cormorant", Garamond, serif' },
  bodoni: { name: "Magazine", css: '"Bodoni Moda", Didot, serif' },
};
const SCENES = { marble: "Marble", peaks: "Peaks", facets: "Facets", rays: "Rays" };
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v);

/* ---------- Colour maths ---------- */
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const light = (h) => rgb(h).map((v) => v / 255).map((v) => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
function contrast(a, b) {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + .05) / (y + .05);
}
function textOn(back, dark = "#141014") {
  const best = (a) => (contrast(a, back) >= contrast("#ffffff", back) ? a : "#ffffff");
  const pick = best(dark);
  return contrast(pick, back) >= 4.5 ? pick : best("#000000");
}
function fromHsv(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
  return toHex([f(5), f(3), f(1)]);
}
function toHsv(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max];
}

function derive(c) {
  // the darkest colour in the palette, deepened, makes a softer ink than plain black
  const deepest = [c.bowl, c.table, c.btn].sort((a, b) => light(a) - light(b))[0];
  const dark = mix(deepest, "#0b0a10", .72);
  const ink = textOn(c.bg, dark), night = ink === "#ffffff";
  const surface = !night ? mix(c.bg, "#ffffff", .6) : light(c.bg) < .05 ? mix(c.bg, "#ffffff", .09) : mix(c.bg, "#000000", .24);
  const pale = light(c.bowl) > .6;
  const vars = {
    ...c, ink, surface,
    "on-btn": textOn(c.btn, dark), "paper-ink": dark,
    "table-ink": textOn(c.table, dark),
    "bowl-dark": mix(c.bowl, dark, pale ? .34 : .42), "bowl-light": mix(c.bowl, "#ffffff", pale ? .8 : .34), inside: mix(c.bowl, dark, pale ? .46 : .7),
  };
  for (let i = 0; i < 5; i++) vars[`ink${i}`] = textOn(c[`p${i}`], dark);
  return Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(";") + `;color-scheme:${night ? "dark" : "light"}`;
}

/* ---------- Backgrounds ---------- */
// Ready-made ones are drawn from the current palette, so they always match it.
function sceneArt(id, c) {
  const tones = [c.table, c.p1, c.btn, c.p3, c.p4, c.p2], at = (i) => tones[i % tones.length];
  const noise = (i) => { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); }; // the same picture every time
  let art = "";
  if (id === "marble") {
    const [r, g, b] = rgb(c.table).map((v) => (v / 255).toFixed(3));
    art = `<filter id="v" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".0022 .0065" numOctaves="5" seed="11"/><feColorMatrix values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 1 0 0 0 0"/><feComponentTransfer><feFuncA type="table" tableValues="0 0 0 .1 .95 .1 .3 0 0 0"/></feComponentTransfer></filter>
      <rect width="1600" height="1000" fill="${mix(c.p1, "#ffffff", .6)}"/><rect width="1600" height="1000" filter="url(#v)"/>`;
  } else if (id === "peaks") {
    art = `<rect width="1600" height="1000" fill="${c.p1}"/>` + [0, 1, 2, 3].map((row) => {
      let d = `M-50 1000V${420 + row * 140}`;
      for (let x = 0, i = 0; x <= 1700; x += 130 + noise(row * 9 + i) * 120, i++) d += `L${x} ${(330 + row * 165 - (i % 2 ? 190 : 0) * (1 - row * .14) + noise(row * 31 + i) * 90).toFixed()}`;
      return `<path d="${d}L1750 1000Z" fill="${mix(c.p4, c.table, .22 + row * .26)}"/>`;
    }).join("");
  } else if (id === "facets") {
    const point = (x, y) => `${(x * 200 + (noise(x * 7 + y * 13) - .5) * 130).toFixed()} ${(y * 200 + (noise(x * 17 + y * 5 + 3) - .5) * 130).toFixed()}`;
    for (let y = -1; y < 6; y++) for (let x = -1; x < 9; x++) [[[x, y], [x + 1, y], [x, y + 1]], [[x + 1, y], [x + 1, y + 1], [x, y + 1]]].forEach((t, k) => {
      const n = noise(x * 3 + y * 11 + k * 5), tone = mix(at(Math.floor(n * 6)), c.table, n * .5);
      art += `<path d="M${t.map((p) => point(...p)).join("L")}Z" fill="${tone}" stroke="${tone}"/>`;
    });
  } else {
    for (let i = 0; i < 26; i++) {
      const p = (k) => { const a = k / 26 * Math.PI * 2; return `${(1150 + Math.cos(a) * 2200).toFixed()} ${(330 + Math.sin(a) * 2200).toFixed()}`; };
      art += `<path d="M1150 330L${p(i)}L${p(i + 1)}Z" fill="${i % 2 ? mix(c.p1, "#ffffff", .35) : at(i / 2)}"/>`;
    }
  }
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000" preserveAspectRatio="xMidYMid slice">${art}</svg>`);
}

/* ---------- The look ---------- */
// There is one look for everything: the app, your profile, and what friends see when they open it.
// While you visit a friend, the app wears theirs.
function look() {
  const friend = view === "friend" && findFriend(friendId);
  return (friend && (fullCards.get(friendId) || friend.look)) || { ...state, c: state.palette === "custom" ? state.custom : PALETTES[state.palette].c };
}
const currentColours = () => ({ ...look().c });
// My own look, whichever page is open, with the photo if there is one
const myLook = () => {
  const { scene, font, pattern, blur, fade } = state;
  return { c: state.palette === "custom" ? state.custom : PALETTES[state.palette].c, scene, font, pattern, blur, fade, ...(scene === "photo" && { backdrop: state.backdrop }) };
};
const lookToShare = () => {
  const { c, scene, font, pattern, blur, fade } = myLook();
  return { c, font, pattern, blur, fade, scene: scene === "photo" ? "" : scene }; // a photo is too big to send
};
function cleanLook(raw) {
  if (!raw || !Object.keys(COLOURS).every((k) => isHex(raw.c?.[k]))) return null;
  return {
    c: Object.fromEntries(Object.keys(COLOURS).map((k) => [k, raw.c[k]])), scene: raw.scene in SCENES || (raw.scene === "photo" && isPhoto(raw.backdrop)) ? raw.scene : "",
    ...(raw.scene === "photo" && isPhoto(raw.backdrop) && { backdrop: raw.backdrop }),
    font: raw.font in FONTS ? raw.font : "marcellus", pattern: raw.pattern in PATTERNS ? raw.pattern : "dots",
    blur: within(raw.blur, 0, 60, 24), fade: within(raw.fade, 30, 95, 62),
  };
}
const within = (v, low, high, normal) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : normal);

let pictureTimer;
function paintApp(later = false) {
  const now = look(), root = document.documentElement;
  root.style.cssText = derive(now.c) + `;--serif:${FONTS[now.font].css};--blur:${now.blur}px;--panel:${root.dataset.panel || 90}%`;
  // Redrawing the picture is slow, so while a colour is being dragged it waits for a pause
  clearTimeout(pictureTimer);
  if (later) pictureTimer = setTimeout(paintPicture, 160); else paintPicture();
}
function paintPicture() {
  const now = look(), back = $("#backdrop");
  const picture = now.scene === "photo" ? now.backdrop : now.scene ? sceneArt(now.scene, now.c) : "";
  if (back.dataset.now !== picture) {
    back.dataset.now = picture;
    back.style.backgroundImage = picture ? `url("${picture}")` : "";
  }
  setPanel(picture);
}

// The panels are as see-through as the person asks, but never so clear that text gets hard to read
let sampled = { picture: "", pixels: [] };
async function setPanel(picture) {
  const root = document.documentElement;
  if (picture && sampled.picture !== picture) {
    const pixels = await samplePicture(picture).catch(() => []);
    if ($("#backdrop").dataset.now !== picture) return;
    sampled = { picture, pixels };
  }
  const { c, fade } = look();
  root.dataset.panel = picture ? Math.max(fade, clearest(sampled.pixels, c)) : 100;
  paintCorner();
  root.style.setProperty("--panel", root.dataset.panel + "%");
}
// The installed app's window buttons sit on one solid colour that the app can choose (never see-through),
// so it copies the part of the picture showing just there, in the top right corner
function paintCorner() {
  const now = look(), px = sampled.pixels, pictured = $("#backdrop").dataset.now && px.length;
  let colour = now.c.bg;
  if (pictured) {
    const W = innerWidth, k = now.blur * 2.2, w = W + 2 * k, h = innerHeight + 2 * k, r = px.ratio || 1.5;
    const iw = Math.max(w, h * r), ih = iw / r, left = -k + (w - iw) / 2, top = -k + (h - ih) / 2;
    const col = (x) => Math.min(23, Math.max(0, Math.floor(((x - left) / iw) * 24)));
    const row = Math.min(15, Math.max(0, Math.floor(((16 - top) / ih) * 16)));
    const pick = [];
    for (let c = col(W - 200); c <= col(W); c++) pick.push(px[row * 24 + c]);
    colour = average(pick);
  }
  $('meta[name="theme-color"]').content = colour;
  $(".corner").style.setProperty("--corner", colour);
}
addEventListener("resize", () => { clearTimeout(pictureTimer); pictureTimer = setTimeout(paintCorner, 200); });
const average = (list) => toHex([0, 1, 2].map((i) => list.reduce((sum, h) => sum + rgb(h)[i], 0) / list.length));
function clearest(pixels, c) {
  if (!pixels.length) return 90;
  const ink = derive(c).match(/--ink:(#\w+)/)[1], goal = Math.min(5, contrast(ink, c.bg));
  for (let f = 30; f < 100; f += 2) if (pixels.every((p) => contrast(ink, mix(p, c.bg, f / 100)) >= goal)) return f;
  return 100;
}
function samplePicture(src) {
  return new Promise((done, fail) => {
    const img = new Image();
    img.onerror = fail;
    img.onload = () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 24, height: 16 }), ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, 24, 16);
      const d = ctx.getImageData(0, 0, 24, 16).data, pixels = [];
      for (let i = 0; i < d.length; i += 4) pixels.push(toHex([d[i], d[i + 1], d[i + 2]]));
      done(Object.assign(pixels, { ratio: img.width / img.height }));
    };
    img.src = src;
  });
}
// Builds a palette out of a photo
function coloursFrom(pixels) {
  const average = toHex([0, 1, 2].map((i) => pixels.reduce((sum, p) => sum + rgb(p)[i], 0) / pixels.length));
  const [h, s] = toHsv(average), night = light(average) < .3;
  const strong = [...pixels].sort((a, b) => { const x = toHsv(a), y = toHsv(b); return y[1] * y[2] - x[1] * x[2]; });
  const [ah, as] = toHsv(strong[0]);
  const deep = fromHsv(ah, Math.min(.7, as), night ? .42 : .34);
  const hues = strong.slice(0, 200).map(toHsv).sort((a, b) => a[0] - b[0]);
  return {
    bg: night ? fromHsv(h, Math.min(.35, s), .1) : fromHsv(h, Math.min(.1, s), .95), table: deep,
    bowl: fromHsv(h, Math.min(.04, s), .98), paint: deep, btn: night ? fromHsv(ah, Math.min(.14, as), .95) : deep, p0: "#ffffff",
    ...Object.fromEntries([1, 2, 3, 4].map((i) => { const [ph, ps] = hues[Math.floor(i * hues.length / 5)]; return [`p${i}`, fromHsv(ph, Math.min(.36, ps * .6), .93 - i * .03)]; })),
  };
}
function randomColours() {
  const h = Math.random() * 360, night = Math.random() < .3, other = (h + rand(20, 60)) % 360;
  const deep = fromHsv(h, rand(.6, .85), rand(.28, .45));
  return {
    bg: night ? fromHsv(h, .3, .1) : fromHsv(other, rand(.04, .16), rand(.88, .97)), table: deep,
    bowl: fromHsv(h, .03, .98), paint: deep, btn: night ? fromHsv(h, .1, .92) : deep, p0: "#ffffff",
    ...Object.fromEntries([1, 2, 3, 4].map((i) => [`p${i}`, fromHsv((h + i * 72) % 360, rand(.18, .34), rand(.84, .95))])),
  };
}

/* ---------- The colour wheel ---------- */
// Angle is the hue, distance from the middle is the strength, the slider is the brightness.
function wheel(host, start, onPick) {
  let [h, s, v] = toHsv(start);
  host.innerHTML = `<div class="wheel" role="slider" tabindex="0" aria-label="Colour wheel" aria-valuemin="0" aria-valuemax="360"><i class="shade"></i><i class="knob"></i></div>
    <div class="wheel-side"><label>Brightness<input type="range" min="0" max="100"></label>
      <label>Colour code<input class="hex" maxlength="7" spellcheck="false" autocomplete="off"></label></div>`;
  const disc = $(".wheel", host), knob = $(".knob", host), range = $("input[type=range]", host), code = $(".hex", host);
  const draw = (typing) => {
    const hex = fromHsv(h, s, v), a = h * Math.PI / 180;
    $(".shade", host).style.opacity = 1 - v;
    knob.style.cssText = `left:${50 + Math.sin(a) * s * 50}%;top:${50 - Math.cos(a) * s * 50}%;background:${hex}`;
    range.value = v * 100;
    range.style.setProperty("--full", fromHsv(h, s, 1));
    disc.setAttribute("aria-valuenow", Math.round(h));
    disc.setAttribute("aria-valuetext", hex);
    if (!typing) code.value = hex;
    return hex;
  };
  const pick = (typing) => onPick(draw(typing));
  const point = (e) => {
    const box = disc.getBoundingClientRect(), x = (e.clientX - box.left) / box.width * 2 - 1, y = (e.clientY - box.top) / box.height * 2 - 1;
    h = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
    s = Math.min(1, Math.hypot(x, y));
    if (v < .12) v = .8; // from near black every hue looks the same, so lift it
    pick();
  };
  disc.onpointerdown = (e) => { disc.setPointerCapture(e.pointerId); point(e); };
  disc.onpointermove = (e) => { if (disc.hasPointerCapture(e.pointerId)) point(e); };
  disc.onkeydown = (e) => {
    const turn = { ArrowRight: 4, ArrowLeft: -4 }[e.key], reach = { ArrowUp: .04, ArrowDown: -.04 }[e.key];
    if (!turn && !reach) return;
    e.preventDefault();
    h = (h + (turn || 0) + 360) % 360;
    s = Math.min(1, Math.max(0, s + (reach || 0)));
    pick();
  };
  range.oninput = () => { v = range.value / 100; pick(); };
  code.oninput = () => {
    const hex = "#" + code.value.replace(/[^0-9a-f]/gi, "").toLowerCase();
    if (isHex(hex)) { [h, s, v] = toHsv(hex); pick(true); }
  };
  code.onkeydown = (e) => { if (e.key === "Enter") e.preventDefault(); };
  code.onblur = () => draw();
  draw();
  return (hex) => { if (hex !== fromHsv(h, s, v)) [h, s, v] = toHsv(hex); draw(); };
}

// A row of named swatches that share one wheel. Returns a function that refreshes it.
function colourParts(host, labels, get, set) {
  let key = Object.keys(labels)[0];
  host.innerHTML = `<div class="parts">${Object.entries(labels).map(([k, name]) => `<button type="button" data-part="${k}"><i></i>${name}</button>`).join("")}</div><div class="wheel-box"></div>`;
  const buttons = $$("[data-part]", host);
  const show = () => buttons.forEach((b) => {
    b.firstChild.style.background = get(b.dataset.part);
    b.setAttribute("aria-pressed", b.dataset.part === key);
  });
  const turnTo = wheel($(".wheel-box", host), get(key), (hex) => { set(key, hex); show(); });
  buttons.forEach((b) => { b.onclick = () => { key = b.dataset.part; show(); turnTo(get(key)); }; });
  show();
  return () => { show(); turnTo(get(key)); };
}

/* ---------- Make it yours ---------- */
// One sheet for the profile and the look. Every change shows straight away behind it.
const LOOK_TABS = { profile: "Profile", background: "Background", colours: "Colours", style: "Style" };
const LOOK_PAGES = {
  profile() {
    const p = state.profile;
    return `<div class="photo-row"><span id="face"></span><div class="row tight"><button class="btn quiet" data-do="my-photo">Choose a photo</button><button class="link" data-do="no-photo">Remove</button></div></div>
      <div class="pics" id="icons">${Object.entries(AVATARS).map(([k, art]) => `<button data-do="my-icon" data-id="${k}" aria-label="${k}">${art ? `<svg viewBox="0 0 24 24" aria-hidden="true">${art}</svg>` : `<b>Aa</b>`}</button>`).join("")}</div>
      <div><label for="p-name">Name</label><input id="p-name" data-profile="name" maxlength="40" autocomplete="nickname" value="${esc(p.name)}"></div>
      <div><label for="p-bio">About you</label><textarea id="p-bio" data-profile="bio" maxlength="160" placeholder="What are you curious about?">${esc(p.bio)}</textarea></div>
      <fieldset><legend>Show friends</legend>${Object.entries(SECTIONS).map(([k, v]) => `<label class="switch">${v}<input type="checkbox" data-show="${k}" ${p.hide.includes(k) ? "" : "checked"}><i></i></label>`).join("")}</fieldset>`;
  },
  background: () => `<div class="scenes">${[["photo", "Your photo"], ...Object.entries(SCENES), ["", "Plain"]].map(([k, name]) =>
      `<button data-do="scene" data-id="${k}"><i></i>${name}</button>`).join("")}</div>
    <div class="row tight" id="photo-tools"><button class="btn quiet" data-do="backdrop">Change photo</button><button class="link" data-do="match-photo">Match colours to it</button></div>
    <div id="glass"><label>Blur<input type="range" id="blur" min="0" max="60" value="${state.blur}"></label>
      <label>Panels, from clear to solid<input type="range" id="fade" min="30" max="95" value="${state.fade}"></label>
      <p class="soft">Panels stay solid enough for the text to be easy to read.</p></div>`,
  colours: () => `<div class="palettes">${[...Object.entries(PALETTES).map(([k, p]) => [k, p.name]), ["custom", "Mine"]].map(([k, name]) =>
      `<button data-do="palette" data-id="${k}"><span class="sw"></span>${name}</button>`).join("")}</div>
    <div><div class="between"><h3>Any colour you like</h3><button class="link" data-do="surprise">Surprise me</button></div><div id="app-colours"></div></div>`,
  style: () => `<div><h3>Lettering</h3><div class="letters">${Object.entries(FONTS).map(([k, f]) => `<button data-do="font" data-id="${k}" style='font-family:${f.css}'>Goal Bowl<small>${f.name}</small></button>`).join("")}</div></div>
    <div><h3>Bowl pattern</h3><div class="segments">${Object.entries(PATTERNS).map(([k, v]) => `<button data-do="pattern" data-id="${k}">${v}</button>`).join("")}</div></div>`,
};

let refreshParts = null;
function lookSheet(tab) {
  if (view === "friend") go("profile"); // otherwise the changes would be hidden behind the friend's look
  openSheet("Make it yours", `<div class="segments" role="group" aria-label="What to change">${Object.entries(LOOK_TABS).map(([k, v]) => `<button data-do="look-tab" data-id="${k}" aria-pressed="${k === tab}">${v}</button>`).join("")}</div>${LOOK_PAGES[tab]()}`);
  sheet.classList.add("look");
  sheet.scrollTop = 0;
  refreshParts = tab !== "colours" ? null : colourParts($("#app-colours"), COLOURS, (k) => currentColours()[k], (k, hex) => {
    if (state.palette !== "custom") { state.custom = currentColours(); state.palette = "custom"; }
    state.custom[k] = hex;
    saveSoon(); paintApp(true); showChoices();
  });
  syncLook();
}
// Keeps the app and the controls in step
function syncLook() {
  render(false);
  if (!sheet.open) return;
  showChoices();
  refreshParts?.();
}
function showChoices() {
  const press = (action, value) => $$(`[data-do=${action}]`, sheet).forEach((b) => b.setAttribute("aria-pressed", b.dataset.id === value));
  press("palette", state.palette); press("pattern", state.pattern); press("font", state.font); press("scene", state.scene); press("my-icon", state.profile.icon);
  $$(".palettes button", sheet).forEach((b) => {
    const c = b.dataset.id === "custom" ? state.custom || currentColours() : PALETTES[b.dataset.id].c;
    b.firstChild.style.cssText = `--a:${c.bg};--b:${c.table};--c:${c.bowl}`;
  });
  $$(".scenes button", sheet).forEach((b) => {
    const k = b.dataset.id, picture = k === "photo" ? state.backdrop : k && sceneArt(k, currentColours());
    b.firstChild.style.backgroundImage = picture ? `url("${picture}")` : "";
    b.firstChild.textContent = k === "photo" && !picture ? "+" : "";
  });
  if ($("#glass")) { $("#glass").hidden = !state.scene; $("#photo-tools").hidden = state.scene !== "photo"; }
  if ($("#face")) {
    $("#face").innerHTML = avatar(state.profile);
    $("[data-do=no-photo]", sheet).hidden = !state.profile.photo;
    $("#icons").hidden = !!state.profile.photo;
  }
}
// Changes part of the saved data, and puts it back if it doesn't fit in storage
function change(target, values) {
  const before = { ...target };
  Object.assign(target, values);
  const ok = save();
  if (!ok) { Object.assign(target, before); save(); }
  syncLook();
  return ok;
}
let typingTimer;
document.addEventListener("input", (e) => {
  const el = e.target, p = state.profile;
  if (el.dataset.profile) p[el.dataset.profile] = el.value;
  else if (el.dataset.show) p.hide = el.checked ? p.hide.filter((h) => h !== el.dataset.show) : [...p.hide, el.dataset.show];
  else if (el.id === "blur" || el.id === "fade") { state[el.id] = Number(el.value); saveSoon(); return paintApp(); }
  else return;
  saveSoon();
  clearTimeout(typingTimer);
  typingTimer = setTimeout(syncLook, 200);
});

const colourActions = {
  settings: () => lookSheet("background"),
  "edit-profile": () => lookSheet("profile"),
  "look-tab"(el) { lookSheet(el.dataset.id); $(`[data-do=look-tab][data-id=${el.dataset.id}]`).focus({ preventScroll: true }); },
  surprise() {
    const { palette, custom } = state;
    change(state, { palette: "custom", custom: randomColours() });
    toast("New colours", () => change(state, { palette, custom }));
  },
  palette: (el) => change(state, { palette: el.dataset.id, custom: state.custom || currentColours() }),
  pattern: (el) => change(state, { pattern: el.dataset.id }),
  font: (el) => change(state, { font: el.dataset.id }),
  scene(el) {
    if (el.dataset.id === "photo" && !state.backdrop) return colourActions.backdrop();
    change(state, { scene: el.dataset.id });
  },
  async backdrop() {
    const picture = await pickPhoto(1920);
    if (picture && change(state, { backdrop: picture, scene: "photo" })) await colourActions["match-photo"]();
  },
  async "match-photo"() {
    const { palette, custom } = state;
    change(state, { palette: "custom", custom: coloursFrom(await samplePicture(state.backdrop)) });
    toast("Colours matched to your photo", () => change(state, { palette, custom }));
  },
  async "my-photo"() { const photo = await pickPhoto(400, 400); if (photo) change(state.profile, { photo }); },
  "no-photo": () => change(state.profile, { photo: "" }),
  "my-icon": (el) => change(state.profile, { icon: el.dataset.id }),
};

/* ---------- Pictures ---------- */
// Opens the file picker and returns a small copy. With a height it crops to fill, without one it keeps its shape.
function pickPhoto(width, height) {
  return new Promise((done) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
    input.oncancel = () => done("");
    input.onchange = async () => {
      try { done(await shrinkPhoto(input.files[0], width, height)); }
      catch { toast("That picture couldn't be opened"); done(""); }
    };
    input.click();
  });
}
async function shrinkPhoto(file, width, height) {
  const img = await createImageBitmap(file);
  const scale = height ? Math.max(width / img.width, height / img.height) : Math.min(1, width / Math.max(img.width, img.height));
  const w = height ? width : Math.round(img.width * scale), h = height || Math.round(img.height * scale);
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, (w - img.width * scale) / 2, (h - img.height * scale) / 2, img.width * scale, img.height * scale);
  return canvas.toDataURL("image/jpeg", .78);
}
const isPhoto = (v) => typeof v === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
