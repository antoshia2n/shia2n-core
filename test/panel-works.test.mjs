// シアニンパネル 1.24.0（作業を呼び出すとタブが開くツール 便③・2026-12-14）の試験。
// works-core.js（Chrome に依らない部分）と、background.js を偽の chrome で動かして、まとまりで開く・畳む・保存の待ち・閉じたときを確かめる。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// works-core.js は拡張の中ではふつうの台本（globalThis.S2PWorks）。ここでも同じ形で読む
const coreCtx = { console }; coreCtx.globalThis = coreCtx; vm.createContext(coreCtx);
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
    runtime: { id: "me", onInstalled: ev("installed"), onStartup: ev("startup"), onMessage: ev("message") },
    sidePanel: { setPanelBehavior: () => Promise.resolve() },
    alarms: { clear: async () => {} },
    action: { setBadgeText: async () => {} },
    storage: {
      local: { get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in store).map((k) => [k, structuredClone(store[k])])), set: async (o) => { Object.assign(store, structuredClone(o)); }, remove: async () => {} },
      session: { remove: async () => {} },
    },
    windows: { get: async (id) => ({ id, type: "normal" }), getLastFocused: async () => ({ id: 1, type: "normal" }) },
    tabs: {
      create: async ({ windowId, url, active }) => { const t = { id: tabSeq++, windowId, url, title: url, index: tabs.length, groupId: -1, active }; tabs.push(t); return t; },
      group: async ({ tabIds, groupId, createProperties }) => { const gid = groupId ?? groupSeq++; if (!groups.find((g) => g.id === gid)) groups.push({ id: gid, windowId: createProperties.windowId, title: "", color: "grey", collapsed: false }); for (const t of tabs) if (tabIds.includes(t.id)) t.groupId = gid; return gid; },
      query: async (q) => tabs.filter((t) => (q.groupId === undefined || t.groupId === q.groupId)),
      update: async (id, p) => Object.assign(tabs.find((t) => t.id === id), p),
      onCreated: ev("tc"), onUpdated: ev("tu"), onRemoved: ev("tr"), onMoved: ev("tm"), onAttached: ev("ta"), onDetached: ev("td"),
    },
    tabGroups: {
      get: async (id) => { const g = groups.find((x) => x.id === id); if (!g) throw new Error("No group"); return { ...g }; },
      query: async (q) => groups.filter((g) => q.windowId === undefined || g.windowId === q.windowId).map((g) => ({ ...g })),
      update: async (id, p) => Object.assign(groups.find((g) => g.id === id), p),
      move: async (id, p) => Object.assign(groups.find((g) => g.id === id), { windowId: p.windowId }),
      onRemoved: ev("gr"), onUpdated: ev("gu"),
    },
  };
  const closeGroup = (gid) => { for (let i = tabs.length - 1; i >= 0; i--) if (tabs[i].groupId === gid) tabs.splice(i, 1); groups.splice(groups.findIndex((g) => g.id === gid), 1); };
  return { chrome, store, listeners, tabs, groups, closeGroup };
}
function bootBackground() {
  const f = fakeChrome();
  const ctx = { chrome: f.chrome, console, setTimeout: (fn) => { ctx.__snap = fn; return 1; }, clearTimeout: () => {}, structuredClone };
  ctx.self = ctx; ctx.globalThis = ctx;
  ctx.importScripts = (name) => vm.runInContext(readFileSync(new URL("../shia2n-panel/" + name, import.meta.url), "utf8"), ctx);
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../shia2n-panel/background.js", import.meta.url), "utf8"), ctx);
  const send = (m) => new Promise((resolve) => { const keep = f.listeners.message[0](m, { id: "me" }, resolve); if (!keep) resolve(undefined); });
  const settle = async () => { await new Promise((r) => setImmediate(r)); if (ctx.__snap) { const fn = ctx.__snap; ctx.__snap = null; await fn(); } await new Promise((r) => setTimeout(r, 5)); };
  return { ...f, send, settle };
}

test("①② open-work：作業の名前の 1 つのまとまりで開き、ほかのまとまりは畳む・2 回目は二重に開かない", async () => {
  const b = bootBackground();
  b.groups.push({ id: 50, windowId: 1, title: "ほか", color: "grey", collapsed: false });
  const tabs = [{ url: "https://a.example/" }, { url: "https://b.example/", kind: "ref" }];
  const r = await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "記事を書く", state: "naoki" }, tabs, windowId: 1 });
  assert.equal(r.ok, true); assert.equal(r.opened, 2);
  const g = b.groups.find((x) => x.title === "→ 記事を書く");
  assert.ok(g, "作業の名前のまとまりがある");
  assert.equal(g.color, "red"); assert.equal(g.collapsed, false);
  assert.equal(b.groups.find((x) => x.id === 50).collapsed, true, "ほかのまとまりは畳む");
  assert.equal(b.tabs.filter((t) => t.groupId === g.id).length, 2);
  const again = await b.send({ type: "wk-open", reqId: "r2", work: { id: ID, title: "記事を書く", state: "naoki" }, tabs, windowId: 1 });
  assert.equal(again.opened, 0); assert.equal(again.already, true);
  assert.equal(b.tabs.length, 2, "二重に開かない");
  const bad = await b.send({ type: "wk-open", work: { id: "x" }, tabs });
  assert.equal(bad.ok, false);
});

test("③ まとまりの中が変わったら送る待ちに置き、閉じたら閉じる前の中身を最後に送る", async () => {
  const b = bootBackground();
  await b.send({ type: "wk-open", reqId: "r", work: { id: ID, title: "T", state: "running" }, tabs: [{ url: "https://a/" }], windowId: 1 });
  await b.settle();
  assert.equal(Object.keys(b.store["wk:pending"] || {}).length, 0, "開いた中身は台帳と同じなので送らない");
  const gid = b.groups[0].id;
  await b.chrome.tabs.group({ tabIds: [(await b.chrome.tabs.create({ windowId: 1, url: "https://c/" })).id], groupId: gid });
  b.listeners.tu[0](0, { url: "https://c/" }); await b.settle();
  assert.deepEqual(b.store["wk:pending"][ID].tabs.map((t) => t.url), ["https://a/", "https://c/"]);
  assert.equal(b.store["wk:pending"][ID].closed, false);
  // 送れた（パネルが待ちを外し、送り済みの印を付けた）とする
  b.store["wk:saved"][ID] = W.sig(b.store["wk:pending"][ID].tabs); delete b.store["wk:pending"][ID];
  // まとまりを閉じる：タブが 1 本ずつ消えても、閉じる前の中身を送る
  await b.chrome.tabs.group({ tabIds: [(await b.chrome.tabs.create({ windowId: 1, url: "https://d/" })).id], groupId: gid });
  b.listeners.tu[0](0, { url: "https://d/" }); await b.settle();
  b.closeGroup(gid);
  b.listeners.gr[0]({ id: gid }); await b.settle();
  assert.deepEqual(b.store["wk:pending"][ID].tabs.map((t) => t.url), ["https://a/", "https://c/", "https://d/"]);
  assert.equal(b.store["wk:pending"][ID].closed, true);
  assert.equal(Object.keys(b.store["wk:groups"]).length, 0, "閉じたまとまりの結びは外す");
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
  assert.equal(m.version, "1.24.0");
  assert.deepEqual(m.permissions, ["sidePanel", "storage", "tabs", "tabGroups", "scripting", "activeTab", "alarms"]);
  assert.deepEqual(m.host_permissions, ["<all_urls>"]);
  assert.equal(m.content_scripts, undefined);
});
