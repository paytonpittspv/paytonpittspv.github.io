// DAR account: sign in once on each device and SpeedLiDAR, LaneVISION and Baseline Testing keep the same results
// everywhere. This file is the same in every app; the original is assets/account/dar-account.js in the store repo.
// Change it there, run its tests (node --test account-tests/), then copy it to the apps.
//
//   DARAccount.init({ app, name, read, write, busy, theme, onStatus, whole })
//     app      "speedlidar" | "lanevision" | "baseline"
//     read()   everything this device has, as { "run/abc": {...}, "athlete/x": {...} }, right now (not a promise)
//     write(c) put changes into the app: { "run/abc": {...} or null to remove it }, saved before it returns
//     busy()   true while the app mustn't be disturbed (a run being recorded)
//     whole(k) true for documents that can't be mixed from two devices (a game in progress): the later one is kept
//     A page that only looks at results (darsportslab.com/account) leaves out app, read and write.
//   DARAccount.changed()   call after every save
//   DARAccount.open()      the account sheet
//   DARAccount.fetchAll(app)  everything the account has for one app, as { "run/abc": {...} }
//   The first time an app is opened with internet it offers the account by itself, once, with a Skip button (welcome).
//   DARAccount.status()    { on, email, text, todo } for the app's settings row
//
// The app works exactly as before with nobody signed in or no internet: it saves on the device, and this compares what
// the device has with what it last sent, whenever there's internet. So nothing needs queueing and nothing is missed.
// The same thing changed on two devices is merged piece by piece, not overwritten.
(function (root) {
"use strict";
const API = "https://darsportslab.com/api/account/", SITE = "darsportslab.com/account";
const KEY = "dar.account", LAST = "dar.account.last.", PEND = "dar.account.code", ASKED = "dar.account.asked";

// ---------------- comparing and merging ----------------
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
// the same text for the same content, whatever order its parts were added in (and as JSON would store it)
function canon(v) {
  if (v === null || v === undefined || typeof v === "function") return "null";
  if (typeof v !== "object") return JSON.stringify(typeof v === "number" && !isFinite(v) ? null : v);
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  return "{" + Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== "function").sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
}
function hash(v) {   // cyrb53: quick, and plenty to notice a change
  const s = canon(v); let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0, c; i < s.length; i++) { c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + "." + s.length.toString(36);
}
const same = (a, b) => (a === undefined || b === undefined ? a === b : canon(a) === canon(b));
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// what makes a list entry the same entry on two devices
const idOf = (x) => (isObj(x) ? (x.id != null ? "i" + x.id : x.num != null ? "n" + x.num : x.name ? "m" + x.name : null) : x === null || typeof x === "object" ? null : typeof x + x);
function byId(list) {
  const m = new Map();
  for (const x of list) { const id = idOf(x); if (id == null || m.has(id)) return null; m.set(id, x); }
  return m;
}
// base: what both started from (undefined = never shared). mine: true when this device's edit is the later one.
function merge(base, L, R, mine) {
  if (same(L, R)) return L;
  if (base !== undefined) { if (same(L, base)) return R; if (same(R, base)) return L; }
  if (L === undefined) return R; if (R === undefined) return L;   // removed on one side, changed on the other: keep it
  if (isObj(L) && isObj(R)) {
    const o = {}, b = isObj(base) ? base : {};
    for (const k of new Set([...Object.keys(L), ...Object.keys(R)])) { const v = merge(b[k], L[k], R[k], mine); if (v !== undefined) o[k] = v; }
    return o;
  }
  if (Array.isArray(L) && Array.isArray(R)) {
    const l = byId(L), r = byId(R), b = (Array.isArray(base) && byId(base)) || new Map();
    if (l && r) {
      const [first, then] = mine ? [l, r] : [r, l], out = [];
      for (const id of new Set([...first.keys(), ...then.keys()])) { const v = merge(b.get(id), l.get(id), r.get(id), mine); if (v !== undefined) out.push(v); }
      return out;
    }
  }
  return mine ? L : R;
}

// ---------------- what was last shared, kept on the device ----------------
const ls = {
  get(k) { try { return JSON.parse(root.localStorage.getItem(k) || "null"); } catch (e) { return null; } },
  set(k, v) { try { if (v == null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const mem = {};
function idb(mode, fn) {
  return new Promise((res, rej) => {
    if (!root.indexedDB) return rej(new Error("no database"));
    const late = setTimeout(() => rej(new Error("timeout")), 5000), done = (f, v) => { clearTimeout(late); f(v); };
    const rq = root.indexedDB.open("dar-account", 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
    rq.onerror = () => done(rej, rq.error);
    rq.onsuccess = () => {
      const db = rq.result, t = db.transaction("kv", mode), q = fn(t.objectStore("kv"));
      t.oncomplete = () => { db.close(); done(res, q && q.result); }; t.onerror = t.onabort = () => { db.close(); done(rej, t.error); };
    };
  });
}
// without a database it's kept while the app is open; the next visit compares everything again, which is only slower
const loadMeta = (k) => idb("readonly", (s) => s.get(k)).then((v) => v || mem[k], () => mem[k]);
const saveMeta = (k, v) => { mem[k] = v; return idb("readwrite", (s) => { s.put(v, k); }).catch(() => {}); };

// ---------------- syncing ----------------
let C = null, auth = null, M = null, running = null, again = false, timer = 0, state = { s: "idle", at: 0 }, fails = 0;
const metaKey = () => C.app + ":" + auth.user;
const quiet = (e) => e && (e.offline || e.name === "TypeError" || e.name === "AbortError");

async function post(action, body, token) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  let r, j;
  try {
    r = await fetch(API + action, { method: "POST", mode: "cors", credentials: "omit", cache: "no-store", signal: ctl.signal,
      headers: Object.assign({ "content-type": "application/json" }, token ? { authorization: "Bearer " + token } : {}), body: JSON.stringify(body || {}) });
    j = await r.json();
  } catch (e) { throw Object.assign(new Error("offline"), { offline: true }); } finally { clearTimeout(t); }
  if (!r.ok) throw Object.assign(new Error(j.error || "error"), { code: j.error, status: r.status });
  return j;
}
const setState = (s, more) => { state = Object.assign({ at: state.at, held: state.held }, more, { s }); if (C && C.onStatus) try { C.onStatus(status()); } catch (e) {} paint(); };
const keepBase = (k, v) => (C.whole && C.whole(k) ? undefined : copy(v));

// Compares the device with what was last shared. Returns the changes to send.
// A lot gone at once is more likely a cleared phone than someone deleting on purpose: those wait for an answer (M.hold).
async function scan() {
  const local = C.read(), out = [], gone = []; let known = 0, slice = Date.now(), dirty = false;
  for (const k of Object.keys(local)) {
    const h = hash(local[k]), m = M.docs[k];
    if (!m || m.h !== h) { const d = m || (M.docs[k] = { r: 0, h: null }); if (d.seen !== h) { d.seen = h; d.t = Date.now(); dirty = true; } out.push(k); }
    if (Date.now() - slice > 12) { await new Promise((ok) => setTimeout(ok, 0)); slice = Date.now(); }   // never hold up the screen
  }
  for (const k of Object.keys(M.docs)) { const m = M.docs[k]; if (m.h == null) continue; known++; if (!(k in local)) gone.push(k); }
  const hold = M.hold || (M.hold = {});                      // once held, held until the person answers
  for (const k of Object.keys(hold)) if (k in local) { delete hold[k]; dirty = true; }
  const fresh = gone.filter((k) => !hold[k]);
  if (fresh.length >= 3 && gone.length > known / 2 && !M.wipe) { for (const k of fresh) hold[k] = 1; dirty = true; }
  else for (const k of fresh) { const m = M.docs[k]; if (m.seen !== "gone") { m.seen = "gone"; m.t = Date.now(); dirty = true; } out.push(k); }
  if (dirty) await saveMeta(metaKey(), M);
  return out;
}
// Takes in what other devices changed. No waiting in here: the app can't change anything halfway through.
function take(items) {
  if (!items.length) return;
  const local = C.read(), put = {}, metas = {};
  for (const { k, rev, t, v } of items) {
    const m = M.docs[k], L = local[k], hr = v === null ? null : hash(v), hl = L === undefined ? null : hash(L);
    const next = metas[k] = { r: rev, h: hr }; if (v !== null) next.b = keepBase(k, v);
    if (hl === hr) continue;
    const known = m ? m.h : null, mineChanged = hl !== known;
    if (M.hold && M.hold[k] && v !== null) { M.docs[k] = Object.assign(m, { r: rev }); delete metas[k]; continue; }
    if (!mineChanged) { put[k] = v; continue; }
    if (v === null) { next.t = m && m.t; next.seen = hl; continue; }           // removed there, changed here: keep it
    if (L === undefined) { put[k] = v; continue; }                             // removed here, changed there: keep it
    const mine = !!(m && m.h != null) && (m.t || 0) >= t;                      // first meeting: the account's copy leads
    const res = C.whole && C.whole(k) ? ((m && m.t || 0) >= t && m.h != null ? L : v) : merge(m && m.b, L, v, mine);
    const hm = hash(res); if (hm !== hl) put[k] = copy(res);
    if (hm !== hr) { next.t = m && m.t; next.seen = hm; }
  }
  if (Object.keys(put).length) C.write(put);
  Object.assign(M.docs, metas);
}
async function pull() {
  for (let more = true; more;) {
    const r = await post("sync", { app: C.app, since: M.since }, auth.token);
    if (C.busy && C.busy()) throw Object.assign(new Error("busy"), { busy: true });
    take(r.items); M.since = r.since; more = r.more;
    await saveMeta(metaKey(), M);
  }
}
async function push(keys) {
  const local = C.read(); let sent = false;
  for (let i = 0; i < keys.length;) {
    const list = []; let size = 0;
    while (i < keys.length && list.length < 50) {
      const k = keys[i], v = k in local ? local[k] : null, m = M.docs[k] || { r: 0 }, n = v === null ? 0 : JSON.stringify(v).length;
      if (n > 9e5) { i++; continue; }                 // too big for one document; it stays on this device
      if (list.length && size + n > 3e5) break;
      list.push({ k, base: m.r || 0, t: m.t || Date.now(), v: v === null ? null : copy(v) }); size += n; i++;
    }
    if (!list.length) break;
    const r = await post("sync", { app: C.app, push: list }, auth.token), ok = new Set(r.ok);
    for (const p of list) if (ok.has(p.k)) { M.docs[p.k] = p.v === null ? { r: r.rev, h: null } : { r: r.rev, h: hash(p.v), b: keepBase(p.k, p.v) }; }
    // nobody else saved in between: no need to be sent our own changes back
    if (ok.size === list.length && r.rev === M.since[0] + 1) M.since = [r.rev, "\uffff"];
    if (C.busy && C.busy()) { await saveMeta(metaKey(), M); throw Object.assign(new Error("busy"), { busy: true }); }
    take(r.items); await saveMeta(metaKey(), M); sent = true;
  }
  return sent;
}
async function run() {
  if (!M || M.key !== metaKey()) { M = (await loadMeta(metaKey())) || { since: [0, ""], docs: {} }; M.key = metaKey(); }
  await scan(); await pull();
  for (let i = 0; i < 6; i++) { const keys = await scan(); if (!keys.length || !(await push(keys))) break; await pull(); }
  if (M.wipe) { M.wipe = false; await saveMeta(metaKey(), M); }   // the answer covered what was missing then, not later losses
  ls.set(LAST + C.app, { user: auth.user, email: auth.email });
}
function sync() {
  if (!C || !C.app || !auth || !secure()) return Promise.resolve();
  if (running) { again = true; return running; }
  if (C.busy && C.busy()) { later(15000); return Promise.resolve(); }
  setState("sync");
  const who = auth.token;
  running = run().then(() => { fails = 0; setState("ok", { at: Date.now(), held: Object.keys(M.hold || {}).length }); }, (e) => {
    if (!auth || auth.token !== who) return;            // signed out meanwhile
    if (e.status === 401) { auth = null; ls.set(KEY, null); M = null; setState("out"); return; }
    if (e.busy) { setState("idle"); later(15000); return; }
    fails++; setState(quiet(e) ? "offline" : e.code === "full" ? "full" : "error"); if (!quiet(e)) console.log("account", e);
    later(Math.min(300000, 15000 * Math.pow(2, fails)));
  }).then(() => { running = null; if (again) { again = false; later(500); } });
  return running;
}
const later = (ms) => { clearTimeout(timer); timer = setTimeout(sync, ms); };
// The sign-in is kept only at an address nobody else can stand in for: not on a device's plain http page
const secure = () => root.location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(root.location.hostname);

const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }); };
function status() {
  if (!auth) return { on: false, email: "", text: state.s === "out" ? "Signed out. Sign in again" : "See your results on every device", todo: state.s === "out" };
  if (state.held) return { on: true, email: auth.email, text: "Needs an answer", todo: true };
  const T = { sync: "Updating", offline: "Updates when there's internet", full: "Your account is full", error: "Couldn't update. Trying again soon" };
  return { on: true, email: auth.email, text: T[state.s] || (state.at ? "Up to date " + ago(state.at) : "Signed in"), todo: state.s === "full" || state.s === "error" };
}

// ---------------- the sheet ----------------
let el = null, step = "", note = "", wait = false, first = false,   // first: offered by the app itself, not opened by the person
   ask = "", typed = { email: "", code: "" };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CSS = `#dar-acct{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.55);font-family:Figtree,-apple-system,system-ui,sans-serif;--c:#191927;--f:#0e0e1a;--l:#34344a;--t:#fff;--m:#b4b4c8;--a:#22b8ff;--at:#0e0e1a;--w:#ffb547;--r:#ff7a70}
#dar-acct.light{--c:#fff;--f:#f3f3f8;--l:#d9d9e4;--t:#14141f;--m:#5a5a6e;--a:#0b6fae;--at:#fff;--w:#8a5200;--r:#b3261e}
#dar-acct *{box-sizing:border-box}
#dar-acct .da-b{width:100%;max-width:460px;max-height:92vh;overflow:auto;background:var(--c);color:var(--t);border-radius:24px 24px 0 0;padding:20px 20px calc(20px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:14px;text-align:left;font-size:16px;line-height:1.45}
@media(min-width:600px){#dar-acct{align-items:center}#dar-acct .da-b{border-radius:24px}}
#dar-acct h2{margin:0;font-size:24px;line-height:1.2;font-weight:800;color:var(--t)}#dar-acct p{margin:0;color:var(--m);font-size:15px}#dar-acct b{color:var(--t);overflow-wrap:anywhere}
#dar-acct .da-h{display:flex;align-items:center;justify-content:space-between;gap:12px}
#dar-acct button{font:inherit;font-weight:700;min-height:50px;border-radius:14px;border:1px solid var(--l);background:var(--f);color:var(--t);padding:10px 16px;width:100%;cursor:pointer}
#dar-acct button.p{background:var(--a);border-color:var(--a);color:var(--at)}#dar-acct button.r{color:var(--r)}#dar-acct button.q{border:0;background:none;color:var(--m);min-height:44px}
#dar-acct button.x{width:44px;min-height:44px;padding:0;flex:none;font-size:22px;line-height:1}#dar-acct button:disabled{opacity:.55}
#dar-acct label{display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:600;color:var(--t)}
#dar-acct input{font:inherit;font-size:18px;height:54px;padding:0 14px;border-radius:14px;border:1px solid var(--l);background:var(--f);color:var(--t);width:100%}#dar-acct input.c{font-size:30px;font-weight:800;letter-spacing:.3em;text-align:center}
#dar-acct .n{color:var(--w);font-weight:600;font-size:15px}#dar-acct .k{background:var(--f);border:1px solid var(--l);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:4px}#dar-acct p.s{font-size:13px}#dar-acct button.o{border:1.5px solid currentColor}#dar-acct a{color:inherit}#dar-acct form{display:flex;flex-direction:column;gap:14px;margin:0}`;
const ERR = { email: "That doesn't look like an email address.", code: "That code isn't right. Check the newest email.", expired: "That code has run out. Send a new one.", "slow down": "Too many tries. Wait a little, then try again.", busy: "We can't send more codes today. Try again tomorrow.", confirm: "That didn't match." };
const errText = (e) => (e.offline ? "No internet right now. On the device's own Wi-Fi there isn't any: sign in on your normal Wi-Fi or mobile data. You only do it once." : ERR[e.code] || "That didn't work. Try again in a minute.");
function html() {
  const head = (t) => `<div class="da-h"><h2>${t}</h2>${first ? "" : '<button class="x" data-da="close" aria-label="Close">\u00d7</button>'}</div>`, n = note ? `<div class="n" role="status">${esc(note)}</div>` : "", dis = wait ? " disabled" : "";
  const skip = first ? `<button class="q o" data-da="close">Skip for now</button>` : "";
  if (!secure()) return head("DAR account") + `<p>Open the app from its secure address to sign in. In Settings, set up the secure address, then save that one to your home screen.</p>`;
  if (step === "code") return head("Enter your code") + `<p>We sent a 6-digit code to <b>${esc(typed.email)}</b>. If it isn't there in a minute, check your spam folder.</p><form data-da="login"><label>Code<input class="c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" value="${esc(typed.code)}"></label>${n}<button class="p"${dis}>${wait ? "Checking" : "Continue"}</button></form><p><b>You only do this once on this device.</b> After that you stay signed in.</p><button class="q" data-da="back"${dis}>Use another email or send a new code</button>${skip}`;
  if (step === "switch") return head("Add these results?") + `<p>This device has results from <b>${esc((ls.get(LAST + C.app) || {}).email)}</b>. Signing in adds them to <b>${esc(typed.email)}</b> too.</p>${n}<button class="p" data-da="switch-yes">Add them and sign in</button><button data-da="switch-no">Cancel</button>`;
  if (!auth) return head(first ? "See your results on every device" : "Sign in or sign up") + `<p>Record on one device, then see it on your phone, tablet or computer. One free account works in SpeedLiDAR, LaneVISION and Baseline Testing.</p><form data-da="send"><label>Email<input name="email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="254" value="${esc(typed.email)}"></label>${n}<button class="p"${dis}>${wait ? "Sending" : "Continue"}</button></form><p>We'll email you a code to make sure it's you. <b>You only need it once on each device.</b> After that you stay signed in.</p>${skip}<p class="s">${first ? "You can sign up later in Settings. " : ""}Anything you've already recorded here is added to your account. <a href="https://darsportslab.com/policies#privacy" target="_blank" rel="noopener">Privacy</a></p>`;
  if (step === "done") return head("You're signed in") + `<p>This device stays signed in as <b>${esc(auth.email)}</b>, so you won't need a code here again unless you sign out.</p><p>To see these results somewhere else, sign in there with the same email.</p><button class="p" data-da="close">Done</button>`;
  if (step === "delete") return head("Delete your account?") + `<p>This removes your account and every result in it, for all DAR apps, right away. It can't be undone. Results already on your devices stay there.</p><form data-da="delete"><label>Type your email to confirm<input name="email" type="email" autocapitalize="off" autocomplete="off" spellcheck="false"></label>${n}<button class="r"${dis}>${wait ? "Deleting" : "Delete my account"}</button></form><button data-da="home">Keep it</button>`;
  const s = status();
  return head("Your DAR account") + `<div class="k"><b>${esc(auth.email)}</b>${C.app ? `<p>${esc(s.text)}</p>` : ""}</div>`
    + (state.held ? `<p><b>${state.held} saved items are gone from this device.</b> They're still in your account. What should happen?</p><button class="p" data-da="restore">Bring them back here</button><button class="r" data-da="wipe">${ask === "wipe" ? "Tap again to delete them everywhere" : "Delete them from my account too"}</button>` : "")
    + n + (!C.app ? "" : `<button${state.held ? "" : ' class="p"'} data-da="sync"${state.s === "sync" ? " disabled" : ""}>${state.s === "sync" ? "Updating" : "Update now"}</button>
    <p>On a computer, sign in at <b>${SITE}</b> to see every athlete's results.</p>`) + `<button data-da="logout">Sign out on this device</button><button class="q" data-da="del">Delete my account</button>`;
}
let shown = "";
function paint() {
  if (!el) return;
  const h = html(); if (h === shown) return;
  const f = el.querySelector("input:focus"), at = f && [f.name, f.value];
  el.className = (C.theme ? C.theme() : "dark") === "light" ? "light" : "";
  el.firstChild.innerHTML = shown = h;
  if (at) { const i = el.querySelector(`input[name="${at[0]}"]`); if (i) { i.value = at[1]; i.focus(); } }
}
function open(self) {
  if (el) return;
  first = self === true;
  const p = ls.get(PEND); note = ""; ask = ""; wait = false;
  // reading the email can close the app on a phone: come back to typing the code
  if (!auth && p && Date.now() - p.at < 600000) { typed = { email: p.email, code: "" }; step = "code"; } else step = "";
  if (!document.getElementById("dar-acct-css")) { const s = document.createElement("style"); s.id = "dar-acct-css"; s.textContent = CSS; document.head.appendChild(s); }
  el = document.createElement("div"); el.id = "dar-acct"; el.innerHTML = '<div class="da-b" role="dialog" aria-modal="true" aria-label="DAR account"></div>'; shown = "";
  // the apps listen for taps and typing on the whole page: these aren't for them
  for (const ev of ["click", "input", "change", "submit", "keydown", "pointerdown", "touchstart"]) el.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === "click") click(e); if (ev === "submit") { e.preventDefault(); send(e.target); } if (ev === "keydown" && e.key === "Escape") close(); }, { passive: ev === "touchstart" });
  document.body.appendChild(el); paint();
  const i = first ? null : el.querySelector("input") || el.querySelector("button"); if (i) i.focus();   // no keyboard over an offer nobody asked for
}
function close() {
  if (el && !wait) { const p = ls.get(PEND); if (p) ls.set(PEND, Object.assign(p, { shut: 1 })); ls.set(ASKED, 1); }
  if (el) el.remove(); el = null; first = false;
}
// Offers the account the first time the app is opened. Only where signing in can work: with internet (a device's own
// Wi-Fi has none) and not in the middle of something. Otherwise it waits for the next time the app is opened.
async function welcome() {
  const p = ls.get(PEND), typing = p && !p.shut && Date.now() - p.at < 600000;   // the app was closed to read the email
  const no = () => auth || el || !secure() || document.hidden || (C.busy && C.busy()) || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "");
  if ((ls.get(ASKED) && !typing) || no()) return;
  const t = Date.now();
  try { await post("sync", { app: C.app }); } catch (e) { if (e.status !== 401) return; }   // "signed out" is the answer that says it's reachable
  if (Date.now() - t < 4000 && !no()) open(true);
}
const go = (s, n) => { step = s; note = n || ""; ask = ""; wait = false; paint(); const i = el && el.querySelector("input"); if (i) i.focus(); };
async function send(form) {
  if (wait) return;
  const what = form.dataset.da, v = (n) => String((form.elements[n] || {}).value || "").trim();
  if (what === "send") typed.email = v("email").toLowerCase();
  if (what === "login") typed.code = v("code");
  const del = what === "delete" ? v("email").toLowerCase() : "";
  wait = true; note = ""; paint();
  try {
    if (what === "send") { await post("code", { email: typed.email }); ls.set(PEND, { email: typed.email, at: Date.now() }); typed.code = ""; go("code"); }
    else if (what === "login") {
      const r = await post("login", { email: typed.email, code: typed.code, device: C.name + " on " + (/iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "a computer") });
      ls.set(PEND, null); typed.code = "";
      const last = C.app && ls.get(LAST + C.app);
      if (last && last.user !== r.user && Object.keys(C.read()).length) { hold = r; go("switch"); } else enter(r);
    } else if (what === "delete") { await post("delete", { confirm: del }, auth.token); forget(); ls.set(LAST + C.app, null); go("", "Your account is deleted."); }
  } catch (e) { wait = false; note = errText(e); paint(); }
}
let hold = null;
function enter(r) { auth = { token: r.token, user: r.user, email: r.email }; ls.set(KEY, auth); hold = null; M = null; setState("idle", { at: 0, held: 0 }); if (C.app) { go("done"); sync(); } else close(); }
function forget() { auth = null; M = null; ls.set(KEY, null); clearTimeout(timer); setState("idle", { at: 0, held: 0 }); }
async function click(e) {
  if (e.target === el) { if (!first) close(); return; }
  const b = e.target.closest("button[data-da]"); if (!b) return;
  const a = b.dataset.da;
  if (a === "close") close();
  else if (a === "back") { ls.set(PEND, null); go(""); }
  else if (a === "home") go("");
  else if (a === "switch-yes") { if (hold) enter(hold); }
  else if (a === "switch-no") { const h = hold; hold = null; go(""); if (h) post("logout", {}, h.token).catch(() => {}); }
  else if (a === "sync") { clearTimeout(timer); sync(); }
  else if (a === "del") go("delete");
  else if (a === "logout") { const t = auth.token; forget(); go("", "Signed out. Your results are still on this device."); post("logout", {}, t).catch(() => {}); }
  else if (a === "restore" && M && !running) {   // forget they were ever here, then fetch the account from the start
    const local = C.read(); for (const k of Object.keys(M.docs)) if (!(k in local)) delete M.docs[k];
    M.hold = {}; M.since = [0, ""]; await saveMeta(metaKey(), M); setState("idle", { held: 0 }); sync();
  } else if (a === "wipe" && M && !running) {
    if (ask !== "wipe") { ask = "wipe"; paint(); return; }
    ask = "";
    for (const k of Object.keys(M.hold || {})) { M.docs[k].seen = "gone"; M.docs[k].t = Date.now(); }
    M.hold = {}; M.wipe = true; await saveMeta(metaKey(), M); setState("idle", { held: 0 }); sync();
  }
}

const API_OUT = {
  init(c) {
    C = c; auth = ls.get(KEY); if (!auth || !auth.token) auth = null;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => { if (!document.hidden) later(800); });
      root.addEventListener("online", () => { fails = 0; later(1500); });
      // another app at the same address signed in or out
      root.addEventListener("storage", (e) => { if (e.key !== KEY) return; const a = ls.get(KEY); if ((a && a.token) === (auth && auth.token)) return; auth = a; M = null; setState("idle", { at: 0, held: 0 }); sync(); });
      setInterval(() => { if (!document.hidden && !fails) sync(); }, 60000);
      if (c.app) setTimeout(welcome, 900);
    }
    later(2500);
  },
  async fetchAll(app) {
    const o = {};
    try { for (let since = [0, ""], more = true; more && auth;) { const r = await post("sync", { app, since }, auth.token); for (const i of r.items) if (i.v === null) delete o[i.k]; else o[i.k] = i.v; since = r.since; more = r.more; } }
    catch (e) { if (e.status === 401) { auth = null; ls.set(KEY, null); setState("out"); } throw e; }
    return o;
  },
  changed() { if (auth) later(4000); }, sync, open: () => open(), close, status,
  _test: { merge, hash, canon },
};
root.DARAccount = API_OUT;
if (typeof module !== "undefined" && module.exports) module.exports = API_OUT;
})(typeof window !== "undefined" ? window : globalThis);
