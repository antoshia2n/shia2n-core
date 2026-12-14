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

/* 1.24.0（2026-12-14・作業を呼び出すとタブが開くツール 便③・統括 07:2x の決め）
 *   haAku の細い画面の「タブを開く」（open-work）で、作業の名前を付けた 1 つのまとまりにタブを開き、ほかのまとまりは畳む。
 *   作業に結んだまとまりの中が変わったとき・閉じたときは、今のタブを「送る待ち」（wk:pending）に置く。
 *   送るのはパネルの bridge-haaku.js（haAku の細い画面を通して、本人のログインで wk_tabs に書く。鍵はここに置かない）。
 *   権限は tabGroups だけを戻した。まとまりと作業の結びは chrome.storage.local に持つ（Chrome を開き直すと番号が変わるので、名前でも結び直す）。
 *   置き場：wk:groups { まとまりの番号: 作業の id }・wk:works { 作業の id: { title, state, kinds } }・wk:last { 作業の id: 最後に見たタブ }
 *          wk:pending { 作業の id: { tabs, closed, at } }・wk:saved { 作業の id: 送り済みの中身の印 } */
importScripts("works-core.js");
const W = self.S2PWorks;
const KEYS = ["wk:groups", "wk:works", "wk:last", "wk:pending", "wk:saved"];
const load = async () => { const r = await chrome.storage.local.get(KEYS); return { groups: r["wk:groups"] || {}, works: r["wk:works"] || {}, last: r["wk:last"] || {}, pending: r["wk:pending"] || {}, saved: r["wk:saved"] || {} }; };
const saveAll = (s) => chrome.storage.local.set({ "wk:groups": s.groups, "wk:works": s.works, "wk:last": s.last, "wk:pending": s.pending, "wk:saved": s.saved });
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
  const kinds = {}; for (const t of tabs) kinds[t.url] = t.kind;
  s.works[work.id] = { title: work.title, state: work.state, kinds: { ...((s.works[work.id] || {}).kinds || {}), ...kinds } };
  const w = await normalWindow(windowId);
  const st = W.stateOf(work.state);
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
    s.saved[work.id] = W.sig(tabs); // 開いた中身は台帳と同じなので送らない
    s.last[work.id] = tabs;
  }
  await chrome.tabGroups.update(gid, { title: W.groupTitle(work.title, work.state), color: st.color, collapsed: false });
  // ほかのまとまりは畳む（この窓だけ）
  for (const o of await chrome.tabGroups.query({ windowId: w.id })) if (o.id !== gid && !o.collapsed) await chrome.tabGroups.update(o.id, { collapsed: true }).catch(() => {});
  await saveAll(s);
  return { ok: true, opened, already: opened === 0 };
}

/** haAku から届いた作業の今の状態で、結んだまとまりの名前の頭の形と色を直す */
async function applyStates(list) {
  const s = await load();
  const by = new Map((Array.isArray(list) ? list : []).map((x) => [String(x.id), x]));
  for (const [gid, wid] of Object.entries(s.groups)) {
    const x = by.get(wid);
    if (!x || !(await groupAlive(gid))) continue;
    s.works[wid] = { ...(s.works[wid] || {}), title: String(x.title || (s.works[wid] || {}).title || "作業").slice(0, 100), state: W.STATES[x.state] ? x.state : "rest" };
    const want = W.groupTitle(s.works[wid].title, s.works[wid].state);
    const g = await chrome.tabGroups.get(Number(gid));
    if (g.title !== want || g.color !== W.stateOf(s.works[wid].state).color) await chrome.tabGroups.update(Number(gid), { title: want, color: W.stateOf(s.works[wid].state).color }).catch(() => {});
  }
  await saveAll(s);
}

/** 結んだまとまりの今の中身を見て、変わっていれば送る待ちに置く。閉じたまとまりは、閉じる前に見た中身を最後に送る */
async function snapshotAll() {
  const s = await load();
  let changed = false;
  for (const [gid, wid] of Object.entries(s.groups)) {
    if (!(await groupAlive(gid))) {
      delete s.groups[gid]; changed = true;
      const last = s.last[wid];
      if (last && W.sig(last) !== s.saved[wid]) s.pending[wid] = { tabs: last, closed: true, at: Date.now() };
      else if (s.pending[wid]) s.pending[wid].closed = true;
      continue;
    }
    const snap = W.snapshot(await chrome.tabs.query({ groupId: Number(gid) }), (s.works[wid] || {}).kinds);
    if (!snap.length) continue;
    if (W.sig(snap) !== W.sig(s.last[wid])) { s.last[wid] = snap; changed = true; }
    if (W.sig(snap) !== s.saved[wid] && (!s.pending[wid] || W.sig(s.pending[wid].tabs) !== W.sig(snap))) { s.pending[wid] = { tabs: snap, closed: false, at: Date.now() }; changed = true; }
  }
  if (changed) await saveAll(s);
}
let snapTimer = 0;
// まとまりを閉じると中のタブが 1 本ずつ消えるので、少し待ってから見る（消えている途中の中身を送らない）
const snapSoon = () => { clearTimeout(snapTimer); snapTimer = setTimeout(() => snapshotAll().catch(console.error), 1500); };
chrome.tabs.onCreated.addListener(snapSoon);
chrome.tabs.onUpdated.addListener((_, info) => { if (info.url || info.groupId !== undefined || info.status === "complete") snapSoon(); });
chrome.tabs.onRemoved.addListener((_, info) => { if (!info.isWindowClosing) snapSoon(); });
chrome.tabs.onMoved.addListener(snapSoon);
chrome.tabs.onAttached.addListener(snapSoon);
chrome.tabs.onDetached.addListener(snapSoon);
chrome.tabGroups.onRemoved.addListener(snapSoon);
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

// パネル（bridge-haaku.js）からの頼み
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !m) return false;
  if (m.type === "wk-open") {
    const p = W.parseOpenWork({ src: "haaku-panel", type: "open-work", reqId: m.reqId, work: m.work, tabs: m.tabs });
    if (!p) { reply({ ok: false, error: "作業かタブの形が違います" }); return false; }
    openWork(p.work, p.tabs, m.windowId).then(reply, (e) => reply({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  if (m.type === "wk-states") { applyStates(m.works).then(() => reply({ ok: true }), () => reply({ ok: false })); return true; }
  return false;
});
