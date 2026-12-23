// シアニンパネル 1.24.0（便③）・1.25.0（作り直し 便A・2026-12-14）・1.26.0（便C・TaskMaster から開く）の試験。
// works-core.js（Chrome に依らない部分）と、background.js を偽の chrome で動かして、まとまりで開く・今のまとまりを渡す・結ぶ・状態の形を確かめる。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// works-core.js は拡張の中ではふつうの台本（globalThis.S2PWorks）。ここでも同じ形で読む
const coreCtx = { console, URL }; coreCtx.globalThis = coreCtx; vm.createContext(coreCtx);
vm.runInContext(readFileSync(new URL("../shia2n-panel/works-core.js", import.meta.url), "utf8"), coreCtx);
const W = coreCtx.S2PWorks;
const plain = (x) => JSON.parse(JSON.stringify(x)); // 別の場で作った配列を比べるため
const ID = "11111111-2222-4333-8444-555555555555";
const ID2 = "66666666-2222-4333-8444-555555555555";

test("状態は稼働と同じ 5 つの言葉で、まとまりの名前の頭に形を付ける（色だけにしない）", () => {
  assert.deepEqual(Object.values(W.STATES).map((s) => s.label), ["あなたの番", "動いている", "止まっているかも", "休み", "済み"]);
  assert.equal(W.groupTitle("note の記事", "naoki"), "→ note の記事");
  assert.equal(W.groupTitle("x", "bogus"), "◌ x");
  assert.equal(W.bareTitle("→ note の記事"), "note の記事");
  assert.equal(W.bareTitle("ほかのまとまり"), "ほかのまとまり");
  assert.ok(W.groupTitle("あ".repeat(80), "running").length <= 42);
});

test("open-work の確かめ：haAku の形・作業の id・http(s) のタブだけ", () => {
  const ok = W.parseOpenWork({ src: "haaku-panel", type: "open-work", reqId: "r", work: { id: ID, title: "T", state: "running" }, tabs: [{ url: "https://a.example/" }, { url: "chrome://settings" }, { url: "https://a.example/" }, { url: "http://b.example/", kind: "ref" }] });
  assert.deepEqual(plain(ok.tabs.map((t) => [t.url, t.kind])), [["https://a.example/", "work"], ["http://b.example/", "ref"]]);
  assert.equal(W.parseOpenWork({ src: "x", type: "open-work", work: { id: ID }, tabs: [{ url: "https://a/" }] }), null);
  assert.equal(W.parseOpenWork({ src: "haaku-panel", type: "open-work", work: { id: "../x" }, tabs: [{ url: "https://a/" }] }), null);
  assert.equal(W.parseOpenWork({ src: "haaku-panel", type: "open-work", work: { id: ID }, tabs: [{ url: "javascript:1" }] }), null);
  assert.equal(W.cleanTabs(Array.from({ length: 70 }, (_, i) => ({ url: "https://x/" + i }))).length, 50);
});

test("今のタブを保存の形に：並び順・前の種類を引き継ぐ・印は住所と種類だけ", () => {
  const snap = W.snapshot([{ index: 2, url: "https://b/", title: "B" }, { index: 0, url: "https://a/", title: "A" }, { index: 1, url: "chrome://newtab/" }], { "https://b/": "ref" });
  assert.deepEqual(plain(snap.map((t) => [t.url, t.kind])), [["https://a/", "work"], ["https://b/", "ref"]]);
  assert.equal(W.sig(snap), W.sig([{ url: "https://a/", kind: "work", title: "別" }, { url: "https://b/", kind: "ref" }]));
});

/* ── background.js を偽の chrome で動かす ── */
function fakeChrome() {
  const store = {}, listeners = {};
  let tabSeq = 100, groupSeq = 1;
  const tabs = [], groups = [];
  const ev = (name) => ({ addListener: (f) => { (listeners[name] ||= []).push(f); } });
  const chrome = {
    runtime: { id: "me", onInstalled: ev("installed"), onStartup: ev("startup"), onMessage: ev("message"), sendMessage: () => Promise.resolve() },
    sidePanel: { setPanelBehavior: () => Promise.resolve(), open: async () => {} },
    commands: { onCommand: ev("command") },
    alarms: { clear: async () => {} },
    action: { setBadgeText: async () => {} },
    storage: {
      local: { remove: async () => {}, get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in store).map((k) => [k, structuredClone(store[k])])), set: async (o) => { Object.assign(store, structuredClone(o)); }, },
      session: { remove: async () => {} },
    },
    windows: { get: async (id) => ({ id, type: "normal" }), getLastFocused: async () => ({ id: 1, type: "normal" }), getAll: async () => [...new Set([1, ...tabs.map((t) => t.windowId)])].map((id) => ({ id, type: "normal" })) },
    tabs: {
      create: async ({ windowId, url, active }) => { const t = { id: tabSeq++, windowId, url, title: url, index: tabs.length, groupId: -1, active }; tabs.push(t); return t; },
      group: async ({ tabIds, groupId, createProperties }) => { const gid = groupId ?? groupSeq++; if (!groups.find((g) => g.id === gid)) groups.push({ id: gid, windowId: createProperties.windowId, title: "", color: "grey", collapsed: false }); for (const t of tabs) if (tabIds.includes(t.id)) t.groupId = gid; return gid; },
      get: async id => tabs.find(t => t.id === id),
      query: async (q) => tabs.filter((t) => (q.groupId === undefined || t.groupId === q.groupId) && (q.windowId === undefined || t.windowId === q.windowId)),
      update: async (id, p) => Object.assign(tabs.find((t) => t.id === id), p),
      remove: async (ids) => { for (const id of [].concat(ids)) { const i = tabs.findIndex((t) => t.id === id); if (i >= 0) tabs.splice(i, 1); } for (let i = groups.length - 1; i >= 0; i--) if (!tabs.some((t) => t.groupId === groups[i].id)) groups.splice(i, 1); },
      onCreated: ev("tc"), onUpdated: ev("tu"), onRemoved: ev("tr"), onMoved: ev("tm"), onAttached: ev("ta"), onDetached: ev("td"),
    },
    tabGroups: {
      get: async (id) => { const g = groups.find((x) => x.id === id); if (!g) throw new Error("No group"); return { ...g }; },
      query: async (q) => groups.filter((g) => q.windowId === undefined || g.windowId === q.windowId).map((g) => ({ ...g })),
      update: async (id, p) => Object.assign(groups.find((g) => g.id === id), p),
      move: async (id, p) => Object.assign(groups.find((g) => g.id === id), { windowId: p.windowId }),
      onRemoved: ev("gr"), onUpdated: ev("gu"), onCreated: ev("gc"),
    },
  };
  const closeGroup = (gid) => { for (let i = tabs.length - 1; i >= 0; i--) if (tabs[i].groupId === gid) tabs.splice(i, 1); groups.splice(groups.findIndex((g) => g.id === gid), 1); };
  return { chrome, store, listeners, tabs, groups, closeGroup };
}
function bootBackground() {
  const f = fakeChrome();
  const ctx = { chrome: f.chrome, console, URL, crypto, setTimeout: (fn) => { ctx.__snap = fn; return 1; }, clearTimeout: () => {}, structuredClone };
  ctx.self = ctx; ctx.globalThis = ctx;
  ctx.importScripts = (name) => vm.runInContext(readFileSync(new URL("../shia2n-panel/" + name, import.meta.url), "utf8"), ctx);
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../shia2n-panel/background.js", import.meta.url), "utf8"), ctx);
  const send = (m, sender = { id: "me" }) => new Promise((resolve) => { const keep = f.listeners.message[0](m, sender, resolve); if (!keep) resolve(undefined); });
  const settle = async () => { await new Promise((r) => setImmediate(r)); if (ctx.__snap) { const fn = ctx.__snap; ctx.__snap = null; await fn(); } await new Promise((r) => setTimeout(r, 5)); };
  return { ...f, send, settle };
}

test("開く：作業の名前の 1 つのまとまりで開く・ほかのまとまりは畳まない・2 回目は二重に開かない", async () => {
  const b = bootBackground();
  b.groups.push({ id: 50, windowId: 1, title: "ほか", color: "grey", collapsed: false });
  const tabs = [{ url: "https://a.example/" }, { url: "https://b.example/", kind: "ref" }];
  const r = await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "記事を書く", state: "naoki" }, tabs, windowId: 1 });
  assert.equal(r.ok, true); assert.equal(r.opened, 2);
  const g = b.groups.find((x) => x.title === "→ 記事を書く");
  assert.ok(g, "作業の名前のまとまりがある");
  assert.equal(g.color, "red"); assert.equal(g.collapsed, false);
  assert.equal(b.groups.find((x) => x.id === 50).collapsed, false, "ほかのまとまりは畳まない（Naoki 12/14：作業中にほかのタブを閉じる必要はない）");
  const again = await b.send({ type: "wk-open", reqId: "r2", work: { id: ID, title: "記事を書く", state: "naoki" }, tabs, windowId: 1 });
  assert.equal(again.opened, 0); assert.equal(again.already, true);
  assert.equal(b.tabs.length, 2, "二重に開かない");
  assert.equal((await b.send({ type: "wk-open", work: { id: "x" }, tabs })).ok, false);
});

test("今のまとまりを渡す：窓ごと・まとまりとまとまりに入っていないタブ・http(s) だけ・結んだ作業の id つき", async () => {
  const b = bootBackground();
  await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "T", state: "running" }, tabs: [{ url: "https://a/" }], windowId: 1 });
  await b.chrome.tabs.create({ windowId: 1, url: "https://loose/" });
  await b.chrome.tabs.create({ windowId: 1, url: "chrome://settings/" });
  const r = await b.send({ type: "wk-list", windowId: 1 });
  assert.equal(r.ok, true);
  const w = plain(r.windows[0]);
  assert.equal(w.here, true);
  assert.deepEqual(w.groups.map((g) => [g.title, g.workId, g.tabs.map((t) => t.url)]), [["T", ID, ["https://a/"]]]);
  assert.deepEqual(w.loose.map((t) => t.url), ["https://loose/"]);
});

test("保存したまとまりを作業に結ぶ・まとまりに入っていないタブは束ねて結ぶ（タブは閉じない）", async () => {
  const b = bootBackground();
  b.groups.push({ id: 60, windowId: 1, title: "調べもの", color: "grey", collapsed: false });
  const t1 = await b.chrome.tabs.create({ windowId: 1, url: "https://x/" }); t1.groupId = 60;
  const r = await b.send({ type: "wk-link", work: { id: ID, title: "調べもの", state: "rest" }, groupId: 60 });
  assert.equal(r.ok, true);
  assert.equal(b.groups.find((g) => g.id === 60).title, "◌ 調べもの");
  assert.equal(b.store["wk:groups"]["60"], ID);
  const t2 = await b.chrome.tabs.create({ windowId: 1, url: "https://y/" });
  const r2 = await b.send({ type: "wk-link", work: { id: ID2, title: "新しい作業", state: "rest" }, tabIds: [t2.id], windowId: 1 });
  assert.equal(r2.ok, true);
  assert.equal(b.tabs.length, 2, "タブは閉じない");
  assert.ok(b.groups.find((g) => g.title === "◌ 新しい作業"));
  assert.equal((await b.send({ type: "wk-link", work: { id: "bad" }, groupId: 60 })).ok, false);
  const ids = await b.send({ type: "wk-open-ids" });
  assert.deepEqual(plain(ids.ids).sort(), [ID, ID2].sort());
});

test("閉じる：タブグループの中のタブを閉じ、結びを外す（保存した作業は haAku に残る）", async () => {
  const b = bootBackground();
  await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "T", state: "rest" }, tabs: [{ url: "https://a/" }, { url: "https://b/" }], windowId: 1 });
  await b.chrome.tabs.create({ windowId: 1, url: "https://keep/" });
  const gid = b.groups[0].id;
  const r = await b.send({ type: "wk-close", groupId: gid });
  assert.equal(r.ok, true); assert.equal(r.closed, 2);
  assert.deepEqual(b.tabs.map((t) => t.url), ["https://keep/"], "ほかのタブは閉じない");
  assert.equal(Object.keys(b.store["wk:groups"]).length, 0);
  assert.equal((await b.send({ type: "wk-close", groupId: 999 })).already, true);
});

test("④ haAku から届いた状態で、まとまりの名前の頭の形と色を直す", async () => {
  const b = bootBackground();
  await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "T", state: "running" }, tabs: [{ url: "https://a/" }], windowId: 1 });
  await b.send({ type: "wk-states", works: [{ id: ID, title: "T", state: "stale" }, { id: ID2, title: "知らない", state: "naoki" }] });
  assert.equal(b.groups[0].title, "＝ T"); assert.equal(b.groups[0].color, "yellow");
});

test("Chrome を開き直して番号が変わっても、名前で作業に結び直す", async () => {
  const b = bootBackground();
  await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "T", state: "running" }, tabs: [{ url: "https://a/" }], windowId: 1 });
  b.groups[0].id = 77; for (const t of b.tabs) t.groupId = 77;
  for (const f of b.listeners.startup) f();
  await b.settle();
  assert.equal(b.store["wk:groups"]["77"], ID);
});

test("権限は tabGroups だけを戻し、notifications や host の範囲は広げていない", () => {
  const m = JSON.parse(readFileSync(new URL("../shia2n-panel/manifest.json", import.meta.url), "utf8"));
  assert.equal(m.version, "1.33.0");
  assert.deepEqual(m.permissions, ["sidePanel", "storage", "tabs", "tabGroups", "scripting", "activeTab", "alarms"]);
  assert.deepEqual(m.host_permissions, ["<all_urls>"]);
  assert.deepEqual(m.commands, { "open-sagyo": { suggested_key: { default: "Alt+S", mac: "MacCtrl+S" }, description: "作業くんを開いて探す" } });
  assert.deepEqual(m.content_scripts, [{ matches: ["https://sagyo.shia2n.jp/*"], js: ["works-core.js", "bridge-sagyo.js"], all_frames: false }]);
});

test("議事録のタブグループ（1.29.0）：#tg= の付いた Google ドキュメントだけを、頭 2 文字の名前で 1 つにまとめる", async () => {
  const b = bootBackground();
  b.chrome.tabs.get = async (id) => ({ ...b.tabs.find((t) => t.id === id) });
  const open = async (url) => { const t = await b.chrome.tabs.create({ windowId: 1, url }); b.listeners.tu.forEach((f) => f(t.id, { url })); await b.settle(); return t; };
  const D = "https://docs.google.com/document/d/";
  const a = await open(D + "A/edit#tg=" + encodeURIComponent("はるさん"));
  const c = await open(D + "C/edit#tg=" + encodeURIComponent("はる"));
  assert.deepEqual(b.groups.map((g) => g.title), ["はる"]);
  assert.equal(a.groupId, c.groupId);
  for (const u of [D + "D/edit", "https://example.com/document/d/E#tg=x", D + "F/edit#tg=%E3", "https://docs.google.com/spreadsheets/d/G#tg=x"]) assert.equal((await open(u)).groupId, -1);
});

test("TaskMaster の受け口（1.26.0・便C）：TaskMaster の枠からの open-work だけを開く", async () => {
  const fs = await import("node:fs");
  const vm = await import("node:vm");
  const src = fs.readFileSync(new URL("../shia2n-panel/bridge-taskmaster.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../shia2n-panel/panel.html", import.meta.url), "utf8");
  assert.ok(html.includes('<script src="bridge-taskmaster.js"></script>'));
  const tmFrame = { contentWindow: { posted: [], postMessage(m, o) { this.posted.push([m, o]); } } };
  const sent = [];
  let onMsg = null;
  const win = {
    S2P: { frameOf: (k) => (k === "taskmaster" ? tmFrame : null) },
    S2PWorks: { parseOpenWork: (d) => (d.src === "haaku-panel" && d.work?.id ? { work: d.work, tabs: d.tabs } : null) },
  };
  const ctx = { window: win, addEventListener: (t, f) => { if (t === "message") onMsg = f; },
    chrome: { windows: { getCurrent: (cb) => cb({ id: 7 }) }, runtime: { sendMessage: async (m) => { sent.push(m); return { ok: true, opened: 2 }; } } } };
  vm.runInNewContext(src, ctx);
  const msg = { src: "taskmaster-panel", type: "open-work", reqId: "r1", work: { id: "w", title: "T", state: "rest" }, tabs: [{ url: "https://a/" }] };
  await onMsg({ origin: "https://evil.example", source: tmFrame.contentWindow, data: msg });
  await onMsg({ origin: "https://taskmaster.shia2n.jp", source: {}, data: msg });
  assert.equal(sent.length, 0, "ほかの住所・ほかの枠からは受けない");
  await onMsg({ origin: "https://taskmaster.shia2n.jp", source: tmFrame.contentWindow, data: msg });
  assert.equal(sent.length, 1); assert.equal(sent[0].type, "wk-open"); assert.equal(sent[0].windowId, 7);
  assert.deepEqual(JSON.parse(JSON.stringify(tmFrame.contentWindow.posted[0])), [{ src: "shia2n-panel", type: "open-work-ok", reqId: "r1", opened: 2 }, "https://taskmaster.shia2n.jp"]);
});

const sagyoOrigin = "https://sagyo.shia2n.jp";
const sagyoMessage = {
  src: "sagyo-panel", type: "open-work", reqId: ID2,
  work: { id: ID, title: "試験作業", state: "running" },
  tabs: [1,2,3,4].map(n => ({ title: "ページ" + n, url: "https://example.invalid/" + n, kind: "work" })),
};
function sagyoBridge(send, page = false) {
  const posted = [], sent = [], heard = [], waits = [];
  const source = { postMessage: (m, o) => posted.push([plain(m), o]) };
  const frame = { contentWindow: source };
  let onMessage;
  const api = { frameOf: k => k === "sagyo" ? frame : null, isShown: k => k === "sagyo" };
  const chrome = { windows: { getCurrent: async () => ({ id: 1 }) },
    runtime: { sendMessage: m => { sent.push(m); return send(m); }, onMessage: { addListener: f => { heard.push(f); } } } };
  vm.runInNewContext(readFileSync(new URL("../shia2n-panel/bridge-sagyo.js", import.meta.url), "utf8"), {
    window: page ? Object.assign(source, { top: source, location: { origin: sagyoOrigin }, S2PWorks: W }) : { S2PWorks: W, S2P: api }, chrome, URL, setTimeout: f => { waits.push(f); return waits.length; },
    addEventListener: (type, fn) => { if (type === "message") onMessage = fn; },
  });
  const emit = (data = sagyoMessage, extra = {}) => onMessage({ origin: sagyoOrigin, source, data, ...extra });
  return { emit, source, sent, posted, frame, api, chrome, heard, waits };
}
function sagyoBackground() {
  const b = bootBackground();
  let session = {};
  b.chrome.storage.session.get = async key => ({ [key]: structuredClone(session[key]) });
  b.chrome.storage.session.set = async obj => Object.assign(session, structuredClone(obj));
  b.loseSession = () => { session = {}; };
  return b;
}

test("作業くんの枠と台本を登録し、既定のアプリは維持", () => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../shia2n-panel/apps.js", import.meta.url), "utf8"), { window });
  const apps = window.S2P_APPS.panel;
  assert.equal(apps[0].key, "swipe");
  assert.deepEqual(plain(apps.filter(x => x.key === "sagyo").map(x => x.url)), [sagyoOrigin + "/panel"]);
  const html = readFileSync(new URL("../shia2n-panel/panel.html", import.meta.url), "utf8");
  assert.equal(html.split('src="bridge-sagyo.js"').length, 2);
});

test("作業くんの表示中の枠・送信元・要求・全URLを確認してから開く", async () => {
  const p = sagyoBridge(() => null);
  await p.emit(undefined, { origin: sagyoOrigin + ".invalid" });
  await p.emit(undefined, { source: {} });
  for (const bad of [{ src: "taskmaster-panel" }, { type: "wk-close" }, { reqId: "" },
    { work: { ...sagyoMessage.work, id: "wrong" } }, { tabs: [] }, { tabs: sagyoMessage.tabs.concat(sagyoMessage.tabs) },
    ...["http://example.invalid", "javascript:void(0)", "https://a@b/", "https://a b/", "https://"].map(url =>
      ({ tabs: [...sagyoMessage.tabs, { url }] }))]) await p.emit({ ...sagyoMessage, ...bad });
  p.api.isShown = () => false;
  await p.emit();
  assert.equal(p.sent.length, 0);
  const q = sagyoBridge(() => null);
  const pending = q.emit();
  q.frame.contentWindow = {};
  await pending;
  assert.equal(q.sent.length, 0);
});

test("作業くんの4タブを1組にし、再送・別窓同時実行・再表示で二重にしない", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send), q = sagyoBridge(b.send);
  b.groups.push({ id: 99, title: "試験作業", windowId: 1 });
  await Promise.all([p.emit(), p.emit(), q.emit({ ...sagyoMessage, reqId: ID })]);
  await p.emit();
  assert.equal(p.sent.length, 1);
  assert.equal(q.posted.length, 0);
  assert.deepEqual(p.posted, [[{ src: "shia2n-panel", type: "open-work-ok", reqId: ID2, opened: 4, already: false,
    receipt: { operationId: ID2, workId: ID, complete: true, count: 4 } }, sagyoOrigin]]);
  assert.equal(b.groups.length, 2);
  assert.equal(b.groups[1].title, "● 試験作業");
  assert.ok(b.tabs.every(t => t.groupId === b.groups[1].id));
  assert.deepEqual(plain((await b.send({ type: "wk-open-ids" })).ids), []);
  await p.emit({ ...sagyoMessage, reqId: ID });
  assert.equal(p.posted[1][0].already, true);
  assert.equal(p.posted[1][0].reqId, ID);
  assert.equal(p.posted[1][0].receipt.operationId, ID2);
  assert.equal(p.posted[1][0].opened, 0);
  assert.equal(b.tabs.length, 4);
});

test("作業くんの途中失敗・不正応答・枠交替では成功を通知しない", async () => {
  for (const result of [null, { ok: false }, { ok: true, opened: 3, already: false }, { ok: true, opened: 4, already: true }]) {
    const p = sagyoBridge(() => result);
    await p.emit();
    assert.equal(p.posted.length, 0);
  }
  const b = sagyoBackground();
  b.chrome.tabs.group = async () => { throw Error("failed"); };
  const p = sagyoBridge(b.send);
  await p.emit();
  await p.emit();
  assert.equal(p.posted.length, 0);
  assert.equal(b.tabs.length, 4);
  const q = sagyoBridge(() => { q.frame.contentWindow = {}; return { ok: true, opened: 4, already: false }; });
  await q.emit();
  assert.equal(q.posted.length, 0);
});

const sagyoOpen = (b, id = ID) => b.send({ ...sagyoMessage, source: "sagyo-panel", type: "wk-open",
  work: { ...sagyoMessage.work, id }, windowId: 1 });

test("同名・同じURLの別作業でも元のタブだけを表示", async () => {
  const b = sagyoBackground();
  await sagyoOpen(b);
  await sagyoOpen(b, ID2);
  assert.deepEqual(b.groups.map(g => g.title), ["● 試験作業", "● 試験作業"]);
  assert.doesNotMatch(JSON.stringify(b.store), /https:|試験作業|ページ/);
  for (const t of b.tabs) t.active = false;
  const other = structuredClone(b.tabs.slice(4));
  assert.equal((await sagyoOpen(b)).already, true);
  assert.equal(b.tabs[0].active, true);
  assert.deepEqual(b.tabs.slice(4), other);
  assert.equal(b.tabs.length, 8);
});

test("旧印を照合して外し、元の完了証跡は維持", async () => {
  const b = sagyoBackground(), first = await sagyoOpen(b);
  b.groups[0].title += " 〔sg:" + Object.values(b.store)[0].tag + "〕";
  const again = await sagyoOpen(b);
  assert.equal(again.already, true);
  assert.deepEqual(plain(again.receipt), plain(first.receipt));
  assert.equal(b.groups[0].title, "● 試験作業");
  assert.equal(b.tabs.length, 4);
});

test("セッション消失・旧印の不一致や複製・番号再利用・別URL・復元待ちで操作しない", async () => {
  for (const change of [
    b => b.loseSession(),
    b => { b.groups[0].title += " 〔sg:invalid〕"; },
    b => { b.groups[0].title += " 〔sg:" + Object.values(b.store)[0].tag + "〕";
           b.groups.push({ ...b.groups[0], id: 99 }); },
    b => { b.tabs[0].url = "https://other.invalid/"; },
    b => { for (const t of b.tabs) t.id += 100; },
    b => { b.loseSession(); b.groups[0].id = 2; for (const t of b.tabs) t.groupId = 2; },
    b => { b.loseSession(); b.groups.length = 0; b.tabs.length = 0; },
  ]) {
    const b = sagyoBackground();
    await sagyoOpen(b);
    change(b);
    for (const t of b.tabs) t.active = false;
    for (const g of b.groups) g.collapsed = true;
    const before = structuredClone([b.groups, b.tabs]);
    assert.equal((await sagyoOpen(b)).ok, false);
    assert.deepEqual([b.groups, b.tabs], before);
  }
});

test("途中失敗後は作成済みを再利用し、他のタブには触れない", async () => {
  for (const [api, method, failAt, count] of [
    ["tabs", "create", 3, 2], ["tabs", "group", 1, 4], ["tabGroups", "update", 1, 4],
  ]) {
    const b = sagyoBackground();
    const other = await b.chrome.tabs.create({ windowId: 1, url: sagyoMessage.tabs[0].url, active: false });
    const before = structuredClone(other);
    const original = b.chrome[api][method];
    let calls = 0;
    b.chrome[api][method] = async (...args) => {
      if (++calls === failAt) throw Error("injected");
      return original(...args);
    };
    assert.equal((await sagyoOpen(b)).ok, false);
    assert.equal(b.tabs.length, count + 1);
    const ids = b.tabs.map(t => t.id);
    assert.equal((await sagyoOpen(b)).opened, 4);
    assert.deepEqual(b.tabs.slice(0, ids.length).map(t => t.id), ids);
    assert.equal(b.tabs.length, 5);
    assert.equal(b.groups.length, 1);
    assert.deepEqual(other, before);
  }
});

test("タブ作成結果不明は保留し、完了応答喪失は再表示だけ", async () => {
  const b = sagyoBackground(), create = b.chrome.tabs.create;
  b.chrome.tabs.create = async args => { await create(args); throw Error("unknown"); };
  assert.equal((await sagyoOpen(b)).ok, false);
  assert.equal((await sagyoOpen(b)).ok, false);
  assert.equal(b.tabs.length, 1);
  const c = sagyoBackground();
  const p = sagyoBridge(async m => { await c.send(m); throw Error("lost"); });
  await p.emit();
  assert.equal(p.posted.length, 0);
  const q = sagyoBridge(c.send);
  await q.emit({ ...sagyoMessage, reqId: ID });
  assert.equal(q.posted[0][0].already, true);
  assert.equal(q.posted[0][0].opened, 0);
  assert.equal(c.tabs.length, 4);
});

test("途中でタブが別の用途に変化、または保存した番号を喪失したら補完しない", async () => {
  for (const lost of [true, false]) {
    const b = sagyoBackground(), create = b.chrome.tabs.create;
    b.chrome.tabs.create = async args => {
      if (b.tabs.length === 2) throw Error("injected");
      return create(args);
    };
    assert.equal((await sagyoOpen(b)).ok, false);
    b.chrome.tabs.create = create;
    if (lost) b.loseSession();
    else b.tabs[0].url = "https://unrelated.invalid/";
    const before = structuredClone(b.tabs);
    assert.equal((await sagyoOpen(b)).ok, false);
    assert.deepEqual(b.tabs, before);
    assert.equal(b.groups.length, 0);
  }
});

test("通常タブは本人の最上位フレーム、送り手の窓、同一要求は一度だけ", async () => {
  const b = sagyoBackground();
  const sender = { id: "me", frameId: 0, url: sagyoOrigin + "/", tab: { windowId: 7 } };
  const p = sagyoBridge(m => b.send(m, sender), true);
  await p.emit(undefined, { origin: sagyoOrigin + ".invalid" });
  await p.emit(undefined, { source: {} });
  p.source.top = {};
  await p.emit();
  p.source.top = p.source;
  assert.equal(p.sent.length, 0);
  const msg = { ...sagyoMessage, windowId: 99, source: "sagyo-page", type: "wk-open" };
  for (const bad of [{id:"other"}, {url:sagyoOrigin+".invalid"}, {url:"bad"}, {frameId:1}, {tab:null}])
    await b.send(msg, { ...sender, ...bad });
  await b.send({ ...msg, source: "sagyo-panel" }, sender);
  assert.equal(b.tabs.length, 0);
  await p.emit({ ...sagyoMessage, windowId: 99 });
  await p.emit();
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0].windowId, undefined);
  assert.equal(p.posted.length, 1);
  assert.equal(b.tabs.length, 4);
  assert.ok(b.tabs.every(t => t.windowId === 7));
});

test("共通経路で作業くんの4タブを1組にし、再送・別窓同時実行・再表示で二重にしない", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send), q = sagyoBridge(b.send);
  await Promise.all([p.emit(), p.emit(), q.emit({ ...sagyoMessage, reqId: ID })]);
  await p.emit();
  assert.equal(p.sent.length, 1);
  assert.equal(q.posted[0][0].type, "open-work-ng");
  assert.deepEqual(p.posted, [[{ src: "shia2n-panel", type: "open-work-ok", reqId: ID2, opened: 4, already: false }, sagyoOrigin]]);
  assert.equal(b.groups.length, 1);
  assert.equal(b.groups[0].title, "● 試験作業");
  assert.ok(b.tabs.every(t => t.groupId === b.groups[0].id));
  assert.deepEqual(plain((await b.send({ type: "wk-open-ids" })).ids), [ID]);
  await p.emit({ ...sagyoMessage, reqId: ID });
  assert.equal(p.posted[1][0].already, true);
  assert.equal(p.posted[1][0].reqId, ID);
  assert.equal(p.posted[1][0].opened, 0);
  assert.equal(b.tabs.length, 4);
});

test("失敗と不正応答には即座に短い理由を返し、枠交替時は返さない", async () => {
  const b = sagyoBackground();
  b.chrome.tabs.group = async () => { throw Error("private URL"); };
  for (const send of [b.send, () => null, () => ({ ok: false }), () => ({ ok: true, opened: 3, already: false }),
    () => ({ok:true,opened:4,already:true}), () => { throw Error("private URL"); }]) {
    const p = sagyoBridge(send);
    await p.emit();
    const [[r, origin]] = p.posted;
    assert.equal(origin, sagyoOrigin);
    assert.equal(r.type, "open-work-ng");
    assert.equal(r.reqId, ID2);
    assert.ok(r.reason.length && !r.reason.includes("private"));
  }
  const q = sagyoBridge(() => { q.frame.contentWindow = {}; return {ok:false}; });
  await q.emit();
  assert.equal(q.posted.length, 0);
});

const show = (b, tabs = sagyoMessage.tabs) => b.send({ ...sagyoMessage, tabs,
  source: "sagyo-panel", type: "wk-open", windowId: 1 });

for (const [name, change] of [
  ["ページ遷移", b => { b.tabs[0].url = "https://example.invalid/next"; }],
  ["1タブ閉じた後", b => b.chrome.tabs.remove([b.tabs[0].id])],
  ["登録タブを減らした後", () => sagyoMessage.tabs.slice(1)],
  ["登録タブを増やした後", () => [...sagyoMessage.tabs, {url:"https://example.invalid/extra"}]],
]) test(name+"も残存グループに移り追加0", async () => {
  const b = sagyoBackground();
  assert.equal((await show(b)).opened, 4);
  const tabs = await change(b);
  const before = b.tabs.map(t=>t.url);
  b.tabs.forEach(t=>t.active=false);
  b.groups[0].collapsed = true;
  assert.deepEqual(plain(await show(b,tabs)), {ok:true,already:true,opened:0});
  assert.deepEqual(b.tabs.map(t=>t.url), before);
  assert.equal(b.tabs[0].active, true);
  assert.equal(b.groups[0].collapsed, false);
});

test("再起動・拡張更新後は復元組へ、組がなければ新規。旧控えは読まない", async () => {
  for (const restored of [true,false]) {
    const b = sagyoBackground();
    const get = b.chrome.storage.local.get;
    b.chrome.storage.local.get = keys => {
      assert.doesNotMatch(JSON.stringify(keys), /sagyo:open:/);
      return get(keys);
    };
    if (restored) {
      b.groups.push({id:81,title:"● 試験作業",windowId:1});
      b.tabs.push({id:80,index:0,windowId:1,groupId:81,url:"https://example.invalid/moved"});
    }
    const result = await show(b);
    assert.equal(result.already, restored);
    assert.equal(b.tabs.length, restored ? 1 : 4);
    assert.equal(b.groups.length, 1);
    assert.equal(b.tabs[0].active, true);
  }
});

test("第4稿：残存別サイトはそのまま同じ組へ4件復元、同時再試行でも計1回", async () => {
  const b = sagyoBackground();
  await show(b);
  const gid = b.groups[0].id;
  b.tabs.forEach(t => { t.url = "https://example.invalid.other/" + t.id; });
  const before = b.tabs.map(t => [t.id,t.url,t.groupId]);
  const results = await Promise.all([show(b), show(b)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.deepEqual(plain(results.find(r => r.ok)), {ok:true, already:true, opened:0});
  await show(b);
  assert.equal(b.groups.length,1);
  assert.deepEqual(b.tabs.slice(0,4).map(t => [t.id,t.url,t.groupId]),before);
  assert.deepEqual(b.tabs.slice(4).map(t => t.url),sagyoMessage.tabs.map(t=>t.url));
  assert.ok(b.tabs.every(t => t.groupId === gid));
  assert.equal(b.tabs[4].active,true);
});

test("第4稿：別パス・読込中の同サイト1件だけでも追加しない", async () => {
  for (const key of ["url","pendingUrl"]) {
    const b = sagyoBackground();
    await show(b);
    b.tabs.forEach(t => { t.url = "https://other.invalid"; });
    b.tabs[2][key] = "https://EXAMPLE.invalid/next?q=x";
    await show(b);
    assert.equal(b.tabs.length,4);
    assert.equal(b.tabs[2].active,true);
  }
});

test("第4稿：haAkuなど共通起動は全サイト不一致でも復元しない", async () => {
  const b = bootBackground();
  const message = {...sagyoMessage,type:"wk-open",windowId:1};
  await b.send(message);
  b.tabs.forEach(t => { t.url = "https://other.invalid"; });
  await b.send(message);
  assert.equal(b.tabs.length,4);
  assert.equal(b.groups.length,1);
});

for (const page of [false,true]) test("第4稿：個別リンクは組の外で一度だけ "+(page?"通常":"パネル"), async () => {
  const b = sagyoBackground();
  await show(b);
  const sender = page ? {id:"me",tab:{windowId:7},url:sagyoOrigin,frameId:0} : {id:"me"};
  const p = sagyoBridge(m=>b.send(m,sender),page);
  const msg = {src:"sagyo-panel",type:"open-link",reqId:ID,url:"https://example.invalid/1"};
  await p.emit({...msg,type:"link-probe",reqId:ID2});
  assert.equal(p.posted[0][0].type,"link-ready");
  assert.equal(p.posted[0][0].outsideGroup,true);
  await p.emit(msg,{origin:sagyoOrigin+".invalid"});
  await p.emit({...msg,url:"javascript:void(0)"});
  assert.equal(p.sent.length,0);
  const create=b.chrome.tabs.create;
  b.chrome.tabs.create=async opts=>Object.assign(await create(opts),{groupId:b.groups[0].id});
  b.chrome.tabs.ungroup=async id=>{b.tabs.find(t=>t.id===id).groupId=-1;};
  await p.emit(msg);
  await p.emit(msg);
  assert.equal(p.posted[1][0].type,"open-link-ok");
  assert.equal(b.tabs.length,5);
  assert.equal(b.tabs[4].windowId,page?7:1);
  assert.equal(b.tabs[4].groupId,-1);
  assert.equal(b.tabs[4].url,msg.url);
  assert.ok(b.tabs.slice(0,4).every(t=>t.groupId===b.groups[0].id));
  await show(b);
  assert.equal(b.tabs.length,5);
});

test("第4稿：同名で別作業に結んだ組へは復元しない", async () => {
  const b = bootBackground();
  await b.send({...sagyoMessage,type:"wk-open",work:{...sagyoMessage.work,id:ID2},windowId:1,
    tabs:[{url:"https://other.invalid/"}]});
  const original=b.groups[0].id;
  await show(b);
  assert.equal(b.groups.length,2);
  assert.deepEqual(b.tabs.filter(t=>t.groupId===original).map(t=>t.url),["https://other.invalid/"]);
  assert.equal(b.store["wk:groups"][original],ID2);
});

test("第4稿：組外を確認できない場合はリンク先に移動しない", async () => {
  const b=sagyoBackground();
  await show(b);
  const create=b.chrome.tabs.create;
  b.chrome.tabs.create=async opts=>Object.assign(await create(opts),{groupId:b.groups[0].id});
  b.chrome.tabs.ungroup=async ()=>{};
  const response=await b.send({type:"sagyo-link",source:"sagyo-panel",windowId:1,url:"https://outside.invalid/"});
  assert.equal(response.ok,false);
  assert.equal(b.tabs[4].url,"about:blank");
  assert.equal(b.tabs[4].active,false);
});

async function brokenRestore(fault) {
  const b=sagyoBackground();
  await show(b);
  const gid=b.groups[0].id;
  for (const tab of b.tabs) tab.url="https://other.invalid/"+tab.id;
  const before=structuredClone(b.tabs);
  const {create,group}=b.chrome.tabs, get=b.chrome.windows.get;
  let creates=0,groups=0;
  b.chrome.windows.get=async id=>{
    if(fault==="preflight" && creates===2){
      b.chrome.windows.get=get;
      throw Error();
    }
    return get(id);
  };
  b.chrome.tabs.create=async options=>{
    if (++creates===3 && fault.startsWith("create")) {
      if (fault==="create-lost") await create(options);
      throw Error();
    }
    return create(options);
  };
  b.chrome.tabs.group=async options=>{
    if (++groups===1 && fault.startsWith("group")) {
      if(fault==="group-partial")await group({...options,tabIds:options.tabIds.slice(0,2)});
      if(fault==="group-lost")await group(options);
      throw Error();
    }
    return group(options);
  };
  const first=await show(b);
  assert.equal(first.ok,false);
  assert.match(first.reason,/未確認/);
  const message={...sagyoMessage,reqId:crypto.randomUUID(),type:"wk-open",source:"sagyo-panel",windowId:1,
    restoreId:first.restoreId??crypto.randomUUID()};
  const retry=(overrides={})=>b.send({...message,reqId:crypto.randomUUID(),...overrides});
  const check=()=>{
    assert.deepEqual(structuredClone(b.tabs.slice(0,4)),before);
    assert.equal(b.groups.length,1);
    const urls=b.tabs.slice(4).map(t=>t.url);
    assert.equal(new Set(urls).size,urls.length);
  };
  return {b,gid,first,retry,message,check};
}
for(const fault of ["create","create-lost","group","group-partial","group-lost","preflight"])
test("復元障害 "+fault,async()=>{
  const {b,gid,first,retry,check}=await brokenRestore(fault);
  check();
  const result=await retry();
  if(fault.startsWith("create")){
    assert.equal(first.restoreId,undefined);
    assert.match(first.reason,/3件目/);
    assert.equal(result.ok,false);
    assert.equal(b.tabs.length,fault==="create"?6:7);
  }else{
    assert.ok(first.restoreId);
    assert.deepEqual(plain(result),{ok:true,already:true,opened:0});
    assert.equal(b.tabs.length,8);
    assert.ok(b.tabs.every(t=>t.groupId===gid));
  }
  assert.equal((await retry()).ok,false);
  check();
});
for(const action of ["close","other-group","detach","reorder","ungroup","navigate","window","list","work","group-id"])
test("復元照合 "+action,async()=>{
  const {b,retry,check}=await brokenRestore("group-partial");
  const target=b.tabs[4], args={};
  if(action==="close") b.tabs.splice(4,1);
  if(action==="other-group") b.tabs[6].groupId=99;
  if(action==="detach") b.tabs[6].windowId=2;
  if(action==="reorder") b.tabs[6].index=0;
  if(action==="ungroup") target.groupId=-1;
  if(action==="navigate") b.tabs[6].url="https://different.invalid";
  if(action==="window") args.windowId=2;
  if(action==="list") args.tabs=sagyoMessage.tabs.slice().reverse();
  if(action==="work") args.work={...sagyoMessage.work,id:ID2};
  if(action==="group-id") b.groups[0].id=33;
  const snapshot=structuredClone(b.tabs);
  assert.equal((await retry(args)).ok,false);
  assert.deepEqual(structuredClone(b.tabs),snapshot);
  check();
});
test("復元照合 記録消失時は作成しない",async()=>{
  const {b,message}=await brokenRestore("group");
  const restarted=sagyoBackground();
  restarted.tabs.push(...b.tabs);
  restarted.groups.push(...b.groups);
  Object.assign(restarted.store,b.store);
  const snapshot=structuredClone(restarted.tabs);
  assert.match((await restarted.send(message)).reason,/復元記録/);
  assert.deepEqual(structuredClone(restarted.tabs),snapshot);
});
test("復元照合 新しい操作は同サイトが残れば再表示し旧要求は無効",async()=>{
  const {b,retry,check}=await brokenRestore("group-partial");
  assert.equal((await show(b)).already,true);
  assert.equal((await retry()).ok,false);
  assert.equal(b.tabs.filter(t=>t.groupId===-1).length,2);
  check();
});
test("復元照合 同時再試行は1件、別サイトのみの新操作は改めて復元",async()=>{
  const {b,retry,check}=await brokenRestore("group");
  assert.equal((await Promise.all([retry(),retry()])).filter(x=>x.ok).length,1);
  check();
  for(const t of b.tabs.slice(4))t.url="https://other.invalid/"+t.id;
  assert.equal((await show(b)).ok,true);
  assert.equal(b.tabs.length,12);
  check();
});

/* ── 1.30.0：今のタブから作業を作る ── */
const pick = { src: "sagyo-panel", type: "list-tabs", reqId: ID2 };
const linkMsg = (tabIds, more = {}) => ({ src: "sagyo-panel", type: "link-tabs", reqId: ID2, work: { id: ID, title: "新しい作業", state: "running" }, tabIds, ...more });

test("今のタブ：パネルの窓の https のタブだけを、グループの名前つきで渡す", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send);
  const t = async (windowId, url) => (await b.chrome.tabs.create({ windowId, url })).id;
  const a = await t(1, "https://a.example/"), c = await t(1, "https://c.example/");
  await t(1, "chrome://settings/"); await t(1, "http://plain.example/"); await t(1, "https://u:p@secret.example/"); await t(2, "https://other-window.example/");
  await b.chrome.tabGroups.update(await b.chrome.tabs.group({ tabIds: [c], createProperties: { windowId: 1 } }), { title: "● 記事" });
  await p.emit(pick);
  assert.equal(p.posted.length, 1);
  assert.equal(p.posted[0][1], sagyoOrigin);
  assert.equal(p.posted[0][0].type, "list-tabs-ok");
  assert.deepEqual(p.posted[0][0].tabs.map(x => [x.id, x.url, x.group]), [[a, "https://a.example/", ""], [c, "https://c.example/", "記事"]]);
  await p.emit(pick); // 同じ要求の再送には答えない
  assert.equal(p.posted.length, 1);
});

test("今のタブ：別の住所・通常タブのページ・隠れた枠・パネル以外からの依頼には渡さない", async () => {
  const b = sagyoBackground();
  await b.chrome.tabs.create({ windowId: 1, url: "https://a.example/" });
  const p = sagyoBridge(b.send);
  await p.emit(pick, { origin: sagyoOrigin + ".invalid" }); await p.emit(pick, { source: {} });
  p.api.isShown = () => false; await p.emit(pick);
  const page = sagyoBridge(b.send, true); await page.emit(pick); await page.emit(linkMsg([100]));
  for (const x of [p, page]) { assert.equal(x.sent.length, 0); assert.equal(x.posted.length, 0); }
  const tab = { id: "me", frameId: 0, url: sagyoOrigin + "/", tab: { windowId: 1 } };
  for (const type of ["sagyo-list-tabs", "sagyo-link-tabs"]) for (const source of ["sagyo-page", "sagyo-panel"])
    assert.equal(await b.send({ type, source, windowId: 1, work: linkMsg([]).work, tabIds: [100] }, tab), undefined);
  assert.equal(await b.send({ type: "sagyo-list-tabs", windowId: 1 }), undefined);
  assert.equal(b.groups.length, 0);
});

test("今のタブ：グループなしだけなら作業のグループにまとめ、次に開くと二重に開かない", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send), ids = [];
  for (const x of sagyoMessage.tabs) ids.push((await b.chrome.tabs.create({ windowId: 1, url: x.url })).id);
  await p.emit(linkMsg(ids));
  assert.deepEqual(p.posted[0][0], { src: "shia2n-panel", type: "link-tabs-ok", reqId: ID2, linked: true });
  assert.deepEqual(b.groups.map(g => g.title), ["● 新しい作業"]);
  const again = await b.send({ ...sagyoMessage, source: "sagyo-panel", type: "wk-open", work: { id: ID, title: "新しい作業", state: "running" }, windowId: 1 });
  assert.equal(again.already, true); assert.equal(again.opened, 0); assert.equal(b.tabs.length, 4);
});

test("今のタブ：1つのグループの全部なら、そのグループをその作業にする", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send), ids = [];
  for (const n of [1, 2]) ids.push((await b.chrome.tabs.create({ windowId: 1, url: "https://g.example/" + n })).id);
  const gid = await b.chrome.tabs.group({ tabIds: ids, createProperties: { windowId: 1 } });
  await p.emit(linkMsg(ids));
  assert.equal(p.posted[0][0].linked, true); assert.equal(b.groups.length, 1); assert.equal(b.store["wk:groups"][gid], ID);
});

test("今のタブ：一部だけ・混ざり・固定・別の窓・ほかの作業のグループなら、タブに触らない", async () => {
  const make = async () => {
    const b = sagyoBackground(), ids = [];
    for (const n of [1, 2, 3, 4]) ids.push((await b.chrome.tabs.create({ windowId: 1, url: "https://m.example/" + n })).id);
    const gid = await b.chrome.tabs.group({ tabIds: ids.slice(0, 2), createProperties: { windowId: 1 } });
    await b.chrome.tabGroups.update(gid, { title: "元の名前" });
    return { b, ids, gid };
  };
  for (const [name, choose, before] of [
    ["一部だけ", i => [i[0]]], ["混ざり", i => [i[0], i[1], i[2]]], ["固定", i => [i[2], i[3]], x => { x.b.tabs[3].pinned = true; }],
    ["別の窓", i => [i[2], i[3]], x => { x.b.tabs[3].windowId = 2; }], ["閉じた", i => [i[2], 9999]],
    ["ほかの作業", i => [i[0], i[1]], x => { x.b.store["wk:groups"] = { [x.gid]: ID2 }; }],
  ]) {
    const x = await make(); before?.(x);
    const p = sagyoBridge(x.b.send), state = plain([x.b.tabs, x.b.groups]);
    await p.emit(linkMsg(choose(x.ids)));
    assert.equal(p.posted[0][0].linked, false, name);
    assert.deepEqual(plain([x.b.tabs, x.b.groups]), state, name);
  }
});

test("今のタブ：番号や作業の形が違う依頼は動かさず、失敗は成功と伝えない", async () => {
  const p = sagyoBridge(() => ({ ok: true, linked: true }));
  for (const bad of [[], "x", [1, 1], [-1], [1.5], ["1"], Array.from({ length: 51 }, (_, i) => i)]) await p.emit(linkMsg(bad));
  await p.emit(linkMsg([1], { work: { id: "x" } }));
  assert.equal(p.sent.length, 0); assert.equal(p.posted.length, 0);
  for (const send of [() => ({ ok: false }), () => undefined, () => { throw Error("lost"); }]) {
    const q = sagyoBridge(send); await q.emit(pick);
    assert.deepEqual(q.posted.map(x => x[0].type), ["list-tabs-ng"]);
  }
});

/* ── 1.31.0：開いている作業を伝える ── */
test("開いている作業：聞かれたら番号だけを返し、グループを閉じると続けて届いても1回だけ伝える", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send);
  await sagyoOpen(b);
  await p.emit({ src: "sagyo-panel", type: "open-ids", reqId: ID2 });
  assert.deepEqual(p.posted, [[{ src: "shia2n-panel", type: "open-ids-ok", reqId: ID2, ids: [ID] }, sagyoOrigin]]);
  b.closeGroup(b.groups[0].id);
  for (let i = 0; i < 3; i++) p.heard[0]({ type: "wk-open-changed" });
  p.heard[0]({ type: "other" });
  assert.equal(p.waits.length, 3);
  for (const f of p.waits) await f();
  assert.deepEqual(p.posted.slice(1), [[{ src: "shia2n-panel", type: "open-ids", ids: [] }, sagyoOrigin]]);
});

test("開いている作業：通常タブのページ・別の住所・枠が無いときは伝えず、失敗は失敗と返す", async () => {
  const ask = { src: "sagyo-panel", type: "open-ids", reqId: ID2 };
  const page = sagyoBridge(() => ({ ok: true, ids: [ID] }), true); await page.emit(ask);
  assert.equal(page.heard.length, 0); assert.equal(page.posted.length, 0); assert.equal(page.sent.length, 0);
  const p = sagyoBridge(() => ({ ok: true, ids: [ID, "x", 3] })); await p.emit(ask, { origin: sagyoOrigin + ".invalid" });
  assert.equal(p.posted.length, 0);
  await p.emit(ask); assert.deepEqual(p.posted[0][0].ids, [ID]);
  p.api.frameOf = () => null; p.heard[0]({ type: "wk-open-changed" }); await p.waits[0](); assert.equal(p.posted.length, 1);
  for (const bad of [() => undefined, () => ({ ok: false }), () => { throw Error("lost"); }]) {
    const q = sagyoBridge(bad); await q.emit(ask); assert.deepEqual(q.posted.map(x => x[0].type), ["open-ids-ng"]);
  }
});

/* ── 1.32.0：今のタブを前に出す・閉じる ── */
const closeMsg = (tabs, more = {}) => ({ src: "sagyo-panel", type: "close-tabs", reqId: ID2, tabs, ...more });
const openTabs = async (b, n, windowId = 1) => { const out = []; for (let i = 0; i < n; i++) { const url = "https://k.example/" + windowId + "/" + i; out.push({ id: (await b.chrome.tabs.create({ windowId, url })).id, url }); } return out; };

test("今のタブ：結んだ作業の番号を添え、形の違う番号は渡さない", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send), t = await openTabs(b, 3);
  const g1 = await b.chrome.tabs.group({ tabIds: [t[0].id], createProperties: { windowId: 1 } }), g2 = await b.chrome.tabs.group({ tabIds: [t[1].id], createProperties: { windowId: 1 } });
  b.store["wk:groups"] = { [g1]: ID, [g2]: "x" };
  await p.emit(pick);
  assert.deepEqual(plain(p.posted[0][0].tabs.map(x => x.workId)), [ID, null, null]);
});

test("今のタブ：選んだものだけを閉じ、全部のときは空のタブを1つ残す", async () => {
  const b = sagyoBackground(), p = sagyoBridge(b.send), t = await openTabs(b, 3);
  b.chrome.tabs.remove = async ids => { for (const id of ids) b.tabs.splice(b.tabs.findIndex(x => x.id === id), 1); };
  await p.emit(closeMsg(t.slice(0, 2)));
  assert.deepEqual(p.posted[0][0], { src: "shia2n-panel", type: "close-tabs-ok", reqId: ID2, closed: 2 });
  assert.deepEqual(b.tabs.map(x => x.id), [t[2].id]);
  await p.emit(closeMsg([t[2]], { reqId: ID }));
  assert.equal(b.tabs.length, 1); assert.notEqual(b.tabs[0].id, t[2].id);
});

test("今のタブ：1つでも住所が変わった・閉じた・固定・別の窓なら、どれも閉じない", async () => {
  for (const [name, before] of [["住所", x => { x.b.tabs[1].url = "https://k.example/new"; }], ["移動中", x => { x.b.tabs[1].pendingUrl = "https://k.example/new"; }],
    ["閉じた", x => { x.t[1].id = 9999; }], ["固定", x => { x.b.tabs[1].pinned = true; }], ["別の窓", x => { x.b.tabs[1].windowId = 2; }]]) {
    const b = sagyoBackground(), t = await openTabs(b, 3), p = sagyoBridge(b.send); before({ b, t });
    b.chrome.tabs.remove = async () => assert.fail(name);
    await p.emit(closeMsg(t));
    assert.equal(p.posted[0][0].closed, 0, name); assert.equal(b.tabs.length, 3, name);
  }
});

test("今のタブ：通常タブのページ・別の住所・形の違う依頼では、前に出さず閉じない", async () => {
  const b = sagyoBackground(), t = await openTabs(b, 2), show = { src: "sagyo-panel", type: "show-tab", reqId: ID2, tabId: t[0].id };
  const page = sagyoBridge(b.send, true), p = sagyoBridge(b.send);
  for (const m of [show, closeMsg(t)]) { await page.emit(m); await p.emit(m, { origin: sagyoOrigin + ".invalid" }); }
  for (const bad of [[], "x", [t[0], t[0]], [{ id: t[0].id }], [{ id: t[0].id, url: "javascript:1" }], [null]]) await p.emit(closeMsg(bad));
  await p.emit({ ...show, tabId: "1" });
  for (const x of [page, p]) { assert.equal(x.sent.length, 0); assert.equal(x.posted.length, 0); }
  const tab = { id: "me", frameId: 0, url: sagyoOrigin + "/", tab: { windowId: 1 } };
  for (const type of ["sagyo-show-tab", "sagyo-close-tabs"]) for (const source of ["sagyo-page", "sagyo-panel"])
    assert.equal(await b.send({ type, source, windowId: 1, tabId: t[0].id, tabs: t }, tab), undefined);
  assert.equal(b.tabs.length, 2);
  await p.emit(show); assert.equal(p.posted[0][0].type, "show-tab-ok");
  await b.chrome.tabs.create({ windowId: 2, url: "https://o.example/" });
  await p.emit({ ...show, reqId: ID, tabId: b.tabs.at(-1).id }); assert.equal(p.posted[1][0].type, "show-tab-ng");
});

/* ── 1.33.0：Control＋S で作業くんを開いて探す ── */
test("Control＋S：押した窓のパネルを、待つ処理より先に開き、印と知らせを出す", async () => {
  const b = bootBackground(), log = [];
  b.chrome.sidePanel.open = async (o) => { log.push(["open", plain(o)]); };
  b.chrome.storage.session.set = async (o) => { log.push(["set", Object.keys(o)]); };
  b.chrome.runtime.sendMessage = async (m) => { log.push(["tell", plain(m)]); throw Error("受け取り手なし"); };
  const press = (...a) => b.listeners.command.forEach((f) => f(...a));
  press("open-sagyo", { windowId: 7 });
  assert.deepEqual(log[0], ["open", { windowId: 7 }], "押した直後に呼ぶ");
  await b.settle();
  assert.deepEqual(log.slice(1), [["set", ["sagyo:find:7"]], ["tell", { type: "sagyo-find", windowId: 7 }]]);
  for (const bad of [["ほか", { windowId: 7 }], ["open-sagyo"], ["open-sagyo", { windowId: -1 }]]) press(...bad);
  assert.equal(log.length, 3);
});

test("Control＋S：自分の窓の知らせだけで作業くんを出し、受けたと返るまで、動き出した合図のたびに伝える", async () => {
  const p = sagyoBridge(() => ({ ok: true, ids: [] })), tick = () => new Promise((r) => setImmediate(r));
  let shown = "haaku", focused = 0; const picked = [], cleared = [];
  p.frame.focus = () => { focused++; };
  p.api.isShown = (k) => k === shown; p.api.select = (k) => { picked.push(k); shown = k; };
  p.chrome.storage = { session: { remove: async (k) => { cleared.push(k); } } };
  const tell = (m) => p.heard.forEach((f) => f(m)), finds = () => p.posted.filter((x) => x[0].type === "find").length;
  tell({ type: "sagyo-find", windowId: 2 }); await tick(); assert.deepEqual(picked, []); assert.equal(finds(), 0);
  tell({ type: "sagyo-find", windowId: 1 }); await tick(); await tick();
  assert.deepEqual(picked, ["sagyo"]); assert.deepEqual(cleared, ["sagyo:find:1"]); assert.equal(finds(), 1); assert.equal(focused, 1);
  const ask = (n) => ({ src: "sagyo-panel", type: "open-ids", reqId: ID.slice(0, -1) + n });
  await p.emit(ask(1)); assert.equal(finds(), 2);
  await p.emit({ src: "sagyo-panel", type: "find-ok", reqId: ID2 }); await p.emit(ask(2)); assert.equal(finds(), 2);
});
