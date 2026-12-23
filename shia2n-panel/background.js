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
async function findGroup(s, workId, sagyo = false) {
  for (const [gid, wid] of Object.entries(s.groups)) if (wid === workId && (await groupAlive(gid))) return Number(gid);
  const want = s.works[workId] && s.works[workId].title;
  if (!want) return null;
  for (const g of await chrome.tabGroups.query({})) if ((!sagyo || !s.groups[g.id]) && W.bareTitle(g.title) === want) { s.groups[g.id] = workId; return g.id; }
  return null;
}

function site(url) {
  try {
    const u = new URL(url);
    return ["https:", "http:"].includes(u.protocol) ? u.hostname : null;
  } catch { return null; }
}

// One unfinished restore per work. A worker restart invalidates the handle.
const restores = new Map();
const uncertain = reason => ({ ok: false, reason: "復元未確認：" + reason });
async function restoreTabs(plan, work, tabs, windowId) {
  const { gid, ids, anchors } = plan;
  const key = work.id.toLowerCase();
  const stop = reason => {
    restores.delete(key);
    return uncertain(reason);
  };
  const retry = () => {
    const remaining = tabs.length - plan.joined.size;
    return { ...uncertain(remaining ? "全" + tabs.length + "件中" + remaining + "件の所属が未確認です" :
      "グループ化の完了応答がありません"), restoreId: plan.id };
  };
  if (plan.windowId !== windowId || plan.spec !== JSON.stringify([work,tabs]))
    return uncertain("作業・窓・登録一覧が変わりました");
  async function inspect() {
    const state = await load();
    const g = await chrome.tabGroups.get(gid);
    const members = await chrome.tabs.query({groupId:gid});
    if (g.windowId !== windowId || g.title !== plan.title ||
        state.groups[gid] !== plan.binding || !members.some(t => anchors.includes(t.id))) throw Error();
    const loose = [];
    for (const [index,id] of ids.entries()) {
      const t = await chrome.tabs.get(id);
      if (!t || t.id !== id || t.windowId !== windowId ||
          new URL(t.pendingUrl || t.url).href !== new URL(tabs[index].url).href) throw Error();
      if (t.groupId === gid) plan.joined.add(id);
      else if (t.groupId === -1 && !plan.joined.has(id)) {
        // A loose tab reordered between attempts may have been repurposed.
        if (plan.positions.has(id) && plan.positions.get(id) !== t.index) throw Error();
        plan.positions.set(id,t.index);
        loose.push(id);
      }
      else throw Error();
    }
    return loose;
  }
  try {
    await inspect();
    while (ids.length < tabs.length) {
      // An error before dispatch is retryable. After dispatch, a missing ID is ambiguous.
      let w;
      try { w = await chrome.windows.get(windowId); } catch { return retry(); }
      if (w.id !== windowId || w.type !== "normal") return stop("窓を確認できません");
      let tab;
      try {
        tab = await chrome.tabs.create({windowId, url:tabs[ids.length].url, active:false});
      } catch { return stop((ids.length+1)+"件目の作成結果が不明です。タブを確認してください"); }
      if (!Number.isInteger(tab?.id) || ids.includes(tab.id) || anchors.includes(tab.id))
        return stop((ids.length+1)+"件目の番号が不明です");
      ids.push(tab.id);
    }
    const loose = await inspect();
    if (loose.length) {
      // Chrome may shift indices when some of the group operation succeeds.
      plan.positions.clear();
      try { await chrome.tabs.group({groupId:gid, tabIds:loose}); }
      catch {
        // The operation may have committed even though its reply was lost.
        await inspect();
        return retry();
      }
    }
    if ((await inspect()).length) return retry();
    await chrome.tabs.update(ids[0], {active:true});
    await chrome.tabGroups.update(gid, {collapsed:false});
    if ((await inspect()).length) return retry();
    restores.delete(key);
    return {ok:true, already:true, opened:0};
  } catch { return stop("組またはタブの所属・移動・閉鎖を確認してください"); }
}

async function openWork(work, tabs, windowId, sagyo = false) {
  const s = await load();
  s.works[work.id] = { title: work.title, state: work.state };
  const w = await normalWindow(windowId);
  let gid = await findGroup(s, work.id, sagyo), opened = 0;
  if (gid != null) {
    // もう開いているまとまりは二重に開かない：この窓へ寄せて開き、先頭のタブを前に出す
    const g = await chrome.tabGroups.get(gid);
    if (g.windowId !== w.id) await chrome.tabGroups.move(gid, { windowId: w.id, index: -1 });
    const members = (await chrome.tabs.query({ groupId: gid })).sort((a, b) => a.index - b.index);
    let first = members[0];
    if (sagyo) {
      const sites = new Set(tabs.map(t => site(t.url)).filter(Boolean));
      const match = members.find(t => sites.has(site(t.pendingUrl)) || sites.has(site(t.url)));
      if (match) first = match;
      else {
        // 既存組の再表示。別サイトのタブは残し、開始記録も再利用する。
        const plan = {id:crypto.randomUUID(), gid, windowId:w.id, title:g.title,
          binding:(await load()).groups[gid], spec:JSON.stringify([work,tabs]),
          anchors:members.map(t=>t.id), ids:[], joined:new Set(), positions:new Map()};
        if (restores.size >= 32) restores.delete(restores.keys().next().value);
        restores.set(work.id.toLowerCase(), plan);
        return restoreTabs(plan,work,tabs,w.id);
      }
    }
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

/** 1.30.0（2026-12-23・Naoki 18:07 OK）：作業くんの「今のタブから作業を作る」
 *   ・渡すのは、パネルがある窓の https のタブの名前と住所だけ。保存するのは作業くんで本人が選んだものだけ
 *   ・保存した後、選んだタブが「グループなしだけ」か「1 つのグループの全部」なら、その作業のタブグループにする（次に開くと、二重に開かず前に出る）
 *   ・混ざっている・一部だけ・固定タブ・ほかの作業のグループなら、タブには触らない */
async function pickTabs(windowId) {
  const w = await chrome.windows.get(windowId);
  if (w.type !== "normal") return { ok: false };
  const [gs, ts, s] = await Promise.all([chrome.tabGroups.query({ windowId }), chrome.tabs.query({ windowId }), load()]);
  return { ok: true, tabs: W.pickable(gs, ts, s.groups) };
}
/** 1.32.0（2026-12-23・Naoki 19:24）：作業くんの「今のタブ」。押したタブを前に出す */
async function showPicked(id, windowId) {
  const t = await chrome.tabs.get(id);
  if (t.windowId !== windowId || !W.sagyoLink(t.url || t.pendingUrl)) return { ok: false };
  await chrome.tabs.update(id, { active: true });
  return { ok: true };
}
/** 選んだタブを閉じる。1 つでも、別の窓・固定・閉じた・住所が変わったタブがあれば、どれも閉じない */
async function closePicked(list, windowId) {
  const all = await chrome.tabs.query({ windowId });
  const same = ({ id, url }) => {
    const t = all.find((x) => x.id === id), now = t && (t.pendingUrl || t.url);
    return t && !t.pinned && W.sagyoLink(now) && new URL(now).href === url;
  };
  if (!list.every(same)) return { ok: true, closed: 0 };
  // 全部閉じるとウィンドウごと消えるので、空のタブを 1 つ残す
  if (all.length === list.length) await chrome.tabs.create({ windowId });
  await chrome.tabs.remove(list.map((t) => t.id));
  return { ok: true, closed: list.length };
}
async function linkPicked(ids, work, windowId) {
  const all = await chrome.tabs.query({ windowId });
  const mine = all.filter((t) => ids.includes(t.id));
  const gids = new Set(mine.map((t) => t.groupId));
  const no = { ok: true, linked: false };
  if (mine.length !== ids.length || gids.size !== 1 || mine.some((t) => t.pinned)) return no;
  const [gid] = gids;
  if (gid === -1) return { ok: true, linked: (await groupTabs(ids, work, windowId)).ok === true };
  const owner = (await load()).groups[gid];
  if (owner && owner !== work.id || all.filter((t) => t.groupId === gid).length !== mine.length) return no;
  return { ok: true, linked: (await linkGroup(gid, work)).ok === true };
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

/* 1.33.0（2026-12-23・Naoki 20:21 OK）：Control＋S で、どのページからでも作業くんを開いて検索の欄へ
 *   open() はキーを押した直後でないと断られるので、待つ処理より先に呼ぶ。
 *   開いたばかりのパネルは知らせを受け取れないので、印（窓の番号と時刻だけ）も残す。読んだ側が消す */
chrome.commands?.onCommand.addListener((name, tab) => {
  if (name !== "open-sagyo" || !Number.isInteger(tab?.windowId) || tab.windowId < 0) return;
  const windowId = tab.windowId;
  chrome.sidePanel.open({ windowId }).catch(console.error);
  chrome.storage.session.set({ ["sagyo:find:" + windowId]: Date.now() }).catch(console.error);
  chrome.runtime.sendMessage({ type: "sagyo-find", windowId }).catch(() => {});
});

// 同じ作業を別の窓から同時に開かない。
const openingSagyo = new Set();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !m) return false;
  if (m.source === "sagyo-page" || sender.tab && !sender.url?.startsWith("chrome-extension://" + chrome.runtime.id + "/")) {
    if (m.source !== "sagyo-page" || !["wk-open", "sagyo-link"].includes(m.type) || sender.frameId !== 0 ||
        !Number.isInteger(sender.tab?.windowId) || sender.tab.windowId < 0) return false;
    try {
      const u = new URL(sender.url);
      if (u.protocol !== "https:" || u.origin !== "https://sagyo.shia2n.jp") return false;
    } catch { return false; }
    m = { ...m, source: "sagyo-panel", windowId: sender.tab.windowId };
  }
  const run = (p) => { p.then(reply, (e) => reply({ ok: false, error: String((e && e.message) || e) })); return true; };
  if (m.type === "sagyo-link") {
    if (m.source !== "sagyo-panel" || !W.sagyoLink(m.url) || !Number.isInteger(m.windowId) || m.windowId < 0) return false;
    return run((async () => {
      // 新規タブだけを対象にする。他のタブや opener のグループには触れない。
      const tab = await chrome.tabs.create({ windowId: m.windowId, url: "about:blank", active: false });
      if (tab.groupId >= 0) await chrome.tabs.ungroup(tab.id);
      const blank = await chrome.tabs.get(tab.id);
      if (blank.groupId !== -1 || blank.windowId !== m.windowId ||
          (blank.pendingUrl || blank.url) !== "about:blank") return { ok: false };
      const opened = await chrome.tabs.update(tab.id, { url: m.url, active: true });
      return { ok: opened?.groupId === -1 };
    })());
  }
  if (m.type === "wk-open") {
    const p = W.parseOpenWork({ src: "haaku-panel", type: "open-work", reqId: m.reqId, work: m.work, tabs: m.tabs });
    if (!p) { reply({ ok: false, error: "作業かタブの形が違います" }); return false; }
    if (m.source === "sagyo-panel") {
      const id = p.work.id.toLowerCase();
      if (openingSagyo.has(id)) { reply({ ok: false, reason: "同じ作業を開いています" }); return false; }
      openingSagyo.add(id);
      const attempt = async () => {
        if (m.restoreId !== undefined) {
          const plan = restores.get(id);
          if (!plan || plan.id !== m.restoreId) return uncertain("復元記録がありません。タブを確認してください");
          return restoreTabs(plan,p.work,p.tabs,m.windowId);
        }
        restores.delete(id);
        return openWork(p.work,p.tabs,m.windowId,true);
      };
      return run(attempt().catch(() => ({ ok: false, reason: "タブグループを開けません" })).finally(() => openingSagyo.delete(id)));
    }
    return run(openWork(p.work, p.tabs, m.windowId));
  }
  if (["sagyo-list-tabs", "sagyo-link-tabs", "sagyo-show-tab", "sagyo-close-tabs"].includes(m.type)) {
    if (m.source !== "sagyo-panel" || !Number.isInteger(m.windowId) || m.windowId < 0) return false;
    if (m.type === "sagyo-list-tabs") return run(pickTabs(m.windowId));
    if (m.type === "sagyo-show-tab") return Number.isInteger(m.tabId) ? run(showPicked(m.tabId, m.windowId)) : false;
    if (m.type === "sagyo-close-tabs") { const list = W.closing(m.tabs); return list ? run(closePicked(list, m.windowId)) : false; }
    const work = W.parseWork(m.work), ids = W.tabIds(m.tabIds);
    if (!work || !ids) return false;
    return run(linkPicked(ids, work, m.windowId));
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
