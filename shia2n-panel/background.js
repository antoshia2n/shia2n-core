// ツールバーのボタンでサイドパネルを開く設定だけ。画面は panel.html、各アプリの中身は各アプリの細い画面
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

/* 1.23.0（2026-12-11・#254）：閉じたマネージャーくんへ送る・聞きに行く仕組みを外した
 *   （チャットの読み取り capture.js・つなぐ bridge-manager.js・1 分ごとの問い合わせ・タブのまとまりの写し・通知）。
 *   前の版が残した問い合わせの予定・鍵の控え・アイコンの数を、入れ直したときと起動したときに片づける */
async function cleanupManager() {
  try { await chrome.alarms.clear("mk-yours"); } catch {}
  try { await chrome.storage.local.remove(["mk_key", "mk_base", "mk_last"]); } catch {}
  try { await chrome.storage.session.remove("mk_unseen"); } catch {}
  try { await chrome.action.setBadgeText({ text: "" }); } catch {}
}
chrome.runtime.onInstalled.addListener(cleanupManager);
chrome.runtime.onStartup.addListener(cleanupManager);

/* 1.25.0（2026-12-14・作業のタブ 作り直し 便A・Naoki OK 09:25）
 *   Naoki の言葉：今開いているまとまりを保存したい・保存するタブは自分で選ぶ・作業中にほかのタブを閉じる必要はない
 *   ・haAku の細い画面に、窓ごとの今のまとまりとタブを渡す（list-tabs）。Naoki が選んだタブを haAku が本人のログインで作業に保存する
 *   ・保存したまとまりは作業に結ぶ（link-group）。名前の頭に状態の形（→ ● ＝ ◌ ✓）を付ける
 *   ・haAku の「タブを開く」で、作業の名前の 1 つのまとまりで開く。開いていれば前に出す。ほかのまとまりは畳まない（1.24.0 から外した）
 *   ・中身の自動の保存はやめた（1.24.0 から外した）。送るのは「どの作業のまとまりが開いているか」の印だけ（open-works）
 *   ・haAku の「×」でタブグループを閉じる（close-group・保存した作業は残る）。保存し直す（更新）は haAku が list-tabs の中身で書く
 *   権限は tabGroups のまま（増やしていない）。鍵は拡張に置かない。
 *   置き場：wk:groups { まとまりの番号: 作業の id }・wk:works { 作業の id: { title, state } } */
importScripts("works-core.js");
const W = self.S2PWorks;
// 1.24.0 の送る待ちの控えを片づける（自動の保存をやめたため）
chrome.runtime.onInstalled.addListener(() => chrome.storage.local.remove(["wk:pending", "wk:saved", "wk:last"]).catch(() => {}));
const load = async () => { const r = await chrome.storage.local.get(["wk:groups", "wk:works"]); return { groups: r["wk:groups"] || {}, works: r["wk:works"] || {} }; };
const saveAll = (s) => chrome.storage.local.set({ "wk:groups": s.groups, "wk:works": s.works });
const groupAlive = async (gid) => { try { return await chrome.tabGroups.get(Number(gid)); } catch { return null; } };

async function normalWindow(windowId) {
  try { if (windowId != null) { const w = await chrome.windows.get(windowId); if (w && w.type === "normal") return w; } } catch {}
  return chrome.windows.getLastFocused({ windowTypes: ["normal"] });
}

/** 作業に結んだまとまりを探す（結びが無ければ名前で結び直す） */
async function findGroup(s, workId) {
  for (const [gid, wid] of Object.entries(s.groups)) if (wid === workId && (await groupAlive(gid))) return Number(gid);
  const want = s.works[workId] && s.works[workId].title;
  if (!want) return null;
  for (const g of await chrome.tabGroups.query({})) if (W.bareTitle(g.title) === want) { s.groups[g.id] = workId; return g.id; }
  return null;
}

async function openWork(work, tabs, windowId) {
  const s = await load();
  s.works[work.id] = { title: work.title, state: work.state };
  const w = await normalWindow(windowId);
  let gid = await findGroup(s, work.id), opened = 0;
  if (gid != null) {
    // もう開いているまとまりは二重に開かない：この窓へ寄せて開き、先頭のタブを前に出す
    const g = await chrome.tabGroups.get(gid);
    if (g.windowId !== w.id) await chrome.tabGroups.move(gid, { windowId: w.id, index: -1 });
    const [first] = (await chrome.tabs.query({ groupId: gid })).sort((a, b) => a.index - b.index);
    if (first) await chrome.tabs.update(first.id, { active: true });
  } else {
    const ids = [];
    for (let i = 0; i < tabs.length; i++) ids.push((await chrome.tabs.create({ windowId: w.id, url: tabs[i].url, active: i === 0 })).id);
    gid = await chrome.tabs.group({ tabIds: ids, createProperties: { windowId: w.id } });
    opened = ids.length;
    s.groups[gid] = work.id;
  }
  await chrome.tabGroups.update(gid, { title: W.groupTitle(work.title, work.state), color: W.stateOf(work.state).color, collapsed: false });
  await saveAll(s);
  return { ok: true, opened, already: opened === 0 };
}

/** 窓ごとの今のまとまりと、まとまりに入っていないタブ（http・https だけ）。結んだ作業があれば添える */
async function listTabs(windowId) {
  const s = await load();
  const me = await normalWindow(windowId).catch(() => null);
  const wins = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const out = [];
  for (const win of wins) {
    const [gs, ts] = await Promise.all([chrome.tabGroups.query({ windowId: win.id }), chrome.tabs.query({ windowId: win.id })]);
    out.push(W.shapeWindow(win, gs, ts, s.groups, me && me.id));
  }
  out.sort((a, b) => Number(b.here) - Number(a.here));
  return { ok: true, windows: out };
}

/** 保存したまとまりを作業に結び、名前の頭に状態の形を付ける */
async function linkGroup(groupId, work) {
  const s = await load();
  const g = await groupAlive(groupId);
  if (!g) return { ok: false, error: "まとまりが見つかりません（閉じた？）" };
  for (const [gid, wid] of Object.entries(s.groups)) if (wid === work.id && Number(gid) !== g.id) delete s.groups[gid];
  s.groups[g.id] = work.id;
  s.works[work.id] = { title: work.title, state: work.state };
  await chrome.tabGroups.update(g.id, { title: W.groupTitle(work.title, work.state), color: W.stateOf(work.state).color });
  await saveAll(s);
  return { ok: true };
}

/** まとまりに入っていないタブを選んで保存したときは、その作業の名前のまとまりに束ねる（タブは閉じない・動かさない） */
async function groupTabs(tabIds, work, windowId) {
  const ids = (Array.isArray(tabIds) ? tabIds : []).map(Number).filter((x) => Number.isInteger(x)).slice(0, W.MAX_TABS);
  if (!ids.length) return { ok: false, error: "タブがありません" };
  const w = await normalWindow(windowId);
  const gid = await chrome.tabs.group({ tabIds: ids, createProperties: { windowId: w.id } });
  return linkGroup(gid, work);
}

/** タブグループを閉じる（中のタブを閉じる。保存してある作業はそのまま残る） */
async function closeGroup(groupId) {
  const g = await groupAlive(groupId);
  if (!g) return { ok: true, already: true };
  const ids = (await chrome.tabs.query({ groupId: g.id })).map((t) => t.id);
  if (ids.length) await chrome.tabs.remove(ids);
  const s = await load(); delete s.groups[g.id]; await saveAll(s);
  return { ok: true, closed: ids.length };
}

/** haAku から届いた作業の今の状態で、結んだまとまりの名前の頭の形と色を直す */
async function applyStates(list) {
  const s = await load();
  const by = new Map((Array.isArray(list) ? list : []).map((x) => [String(x.id), x]));
  for (const [gid, wid] of Object.entries(s.groups)) {
    const x = by.get(wid);
    const g = x && (await groupAlive(gid));
    if (!g) continue;
    s.works[wid] = { title: String(x.title || (s.works[wid] || {}).title || "作業").slice(0, 100), state: W.STATES[x.state] ? x.state : "rest" };
    const want = W.groupTitle(s.works[wid].title, s.works[wid].state), color = W.stateOf(s.works[wid].state).color;
    if (g.title !== want || g.color !== color) await chrome.tabGroups.update(Number(gid), { title: want, color }).catch(() => {});
  }
  await saveAll(s);
}

/** 開いている作業の id（結んだまとまりが今ある作業） */
async function openIds() {
  const s = await load();
  const ids = new Set(), keep = {};
  for (const [gid, wid] of Object.entries(s.groups)) if (await groupAlive(gid)) { ids.add(wid); keep[gid] = wid; }
  if (Object.keys(keep).length !== Object.keys(s.groups).length) { s.groups = keep; await saveAll(s); }
  return [...ids];
}

// Chrome を開き直すとまとまりの番号が変わるので、名前で結び直す
async function relink() {
  const s = await load();
  const alive = new Set((await chrome.tabGroups.query({})).map((g) => g.id));
  for (const gid of Object.keys(s.groups)) if (!alive.has(Number(gid))) delete s.groups[gid];
  for (const g of await chrome.tabGroups.query({})) {
    if (s.groups[g.id]) continue;
    const hit = Object.entries(s.works).find(([, x]) => x && x.title === W.bareTitle(g.title));
    if (hit) s.groups[g.id] = hit[0];
  }
  await saveAll(s);
}
chrome.runtime.onStartup.addListener(() => relink().catch(console.error));
// まとまりを閉じた・増えたら、開いている作業の印を出し直す（パネルが haAku へ渡す）
const pingOpen = () => chrome.runtime.sendMessage({ type: "wk-open-changed" }).catch(() => {});
chrome.tabGroups.onRemoved.addListener(pingOpen);
chrome.tabGroups.onCreated.addListener(pingOpen);

// 同じ作業を別の窓から同時に開かない。
const openingSagyo = new Set();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !m) return false;
  if (m.source === "sagyo-page" || sender.tab && !sender.url?.startsWith("chrome-extension://" + chrome.runtime.id + "/")) {
    if (m.source !== "sagyo-page" || m.type !== "wk-open" || sender.frameId !== 0 ||
        !Number.isInteger(sender.tab?.windowId) || sender.tab.windowId < 0) return false;
    try {
      const u = new URL(sender.url);
      if (u.protocol !== "https:" || u.origin !== "https://sagyo.shia2n.jp") return false;
    } catch { return false; }
    m = { ...m, source: "sagyo-panel", windowId: sender.tab.windowId };
  }
  const run = (p) => { p.then(reply, (e) => reply({ ok: false, error: String((e && e.message) || e) })); return true; };
  if (m.type === "wk-open") {
    const p = W.parseOpenWork({ src: "haaku-panel", type: "open-work", reqId: m.reqId, work: m.work, tabs: m.tabs });
    if (!p) { reply({ ok: false, error: "作業かタブの形が違います" }); return false; }
    if (m.source === "sagyo-panel") {
      const id = p.work.id.toLowerCase();
      if (openingSagyo.has(id)) { reply({ ok: false, reason: "同じ作業を開いています" }); return false; }
      openingSagyo.add(id);
      return run(openWork(p.work, p.tabs, m.windowId).catch(() => ({ ok: false, reason: "タブグループを開けません" })).finally(() => openingSagyo.delete(id)));
    }
    return run(openWork(p.work, p.tabs, m.windowId));
  }
  if (m.type === "wk-list") return run(listTabs(m.windowId));
  if (m.type === "wk-link") {
    const work = W.parseWork(m.work);
    if (!work) { reply({ ok: false, error: "作業の形が違います" }); return false; }
    return run(m.groupId != null ? linkGroup(m.groupId, work) : groupTabs(m.tabIds, work, m.windowId));
  }
  if (m.type === "wk-close") return run(closeGroup(m.groupId));
  if (m.type === "wk-states") return run(applyStates(m.works).then(() => ({ ok: true })));
  if (m.type === "wk-open-ids") return run(openIds().then((ids) => ({ ok: true, ids })));
  return false;
});

/* 1.29.0（2026-12-23・Naoki 依頼）：「朝の雑務」ページの議事録を、相手の名前の頭 2 文字のタブグループで開く
 *   ・対象は Google ドキュメントの住所の終わりに #tg=名前 が付いているタブだけ。ほかのタブには触らない
 *   ・同じウィンドウに同じ名前のグループがあればそこへ入れ、無ければ作る。タブを閉じる・畳むことはしない */
function groupNameOf(url) {
  try {
    const u = new URL(url);
    if (u.origin !== "https://docs.google.com" || !u.pathname.startsWith("/document/d/")) return "";
    const m = /^#tg=([^&]+)$/.exec(u.hash);
    return m ? [...decodeURIComponent(m[1]).replace(/\s/g, "")].slice(0, 2).join("") : "";
  } catch { return ""; }
}
async function groupByName(tabId, name) {
  const tab = await chrome.tabs.get(tabId);
  const g = (await chrome.tabGroups.query({ windowId: tab.windowId })).find((x) => x.title === name);
  if (g) { if (tab.groupId !== g.id) await chrome.tabs.group({ tabIds: [tabId], groupId: g.id }); return; }
  const gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
  await chrome.tabGroups.update(gid, { title: name });
}
// 続けて開いても同じ名前のグループが 2 つできないよう、1 件ずつ順に行う
let grouping = Promise.resolve();
chrome.tabs.onUpdated.addListener((tabId, info) => {
  const name = info.url && groupNameOf(info.url);
  if (name) grouping = grouping.then(() => groupByName(tabId, name)).catch(console.error);
});
