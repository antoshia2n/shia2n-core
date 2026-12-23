/**
 * 作業を呼び出すとタブが開くツール 便③（2026-12-14 開発部・統括 07:2x の決め）。シアニンパネル 1.24.0。
 * 作業のまとまりの、Chrome に依らない部分（background.js と試験 test/panel-works.test.mjs が読む）。1.25.0（便A）で今の窓の形（shapeWindow）を足した。
 *   ・haAku の細い画面から届いた open-work を確かめる
 *   ・まとまりの名前（頭に状態の形・稼働と同じ 5 つの言葉）と色
 *   ・まとまりの今のタブを、保存する形にそろえる（http・https だけ・50 件まで）
 * 権限は tabGroups だけを戻した（まとまりの名前・色・畳む・今のまとまりを読む）。ほかの権限と host の範囲は広げていない。
 */
(function (root) {
  // 稼働（haAku の稼働・AI の窓口の work__ の state）と同じ 5 つ。色だけにせず、まとまりの名前の頭に形を付ける
  const STATES = {
    naoki:   { mark: "→", label: "あなたの番", color: "red" },
    running: { mark: "●", label: "動いている", color: "blue" },
    stale:   { mark: "＝", label: "止まっているかも", color: "yellow" },
    rest:    { mark: "◌", label: "休み", color: "grey" },
    done:    { mark: "✓", label: "済み", color: "green" },
  };
  const MARKS = Object.values(STATES).map((s) => s.mark);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const MAX_TABS = 50;

  const stateOf = (k) => STATES[k] || STATES.rest;

  /** まとまりの名前：「→ 作業の名前」（Chrome の名前は短いほど読みやすいので 40 字まで） */
  function groupTitle(title, state) {
    return (stateOf(state).mark + " " + String(title || "作業").trim()).slice(0, 42);
  }
  /** 名前の頭の形を外した作業の名前（まとまりを作業に結び直すときに比べる） */
  function bareTitle(t) {
    let s = String(t || "").trim();
    for (const m of MARKS) if (s.startsWith(m + " ")) { s = s.slice(m.length + 1); break; }
    return s.trim();
  }

  /** http・https だけ・重なり無し・50 件まで */
  function cleanTabs(tabs) {
    if (!Array.isArray(tabs)) return null;
    const out = [];
    for (const t of tabs) {
      const url = String((t && t.url) || "");
      if (!/^https?:\/\//i.test(url) || url.length > 2000) continue;
      if (out.some((o) => o.url === url)) continue;
      out.push({ url, title: t && t.title ? String(t.title).slice(0, 300) : null, kind: t && t.kind === "ref" ? "ref" : "work" });
      if (out.length >= MAX_TABS) break;
    }
    return out;
  }

  /** haAku から届いた open-work を確かめる。だめなら null */
  function parseOpenWork(d) {
    if (!d || d.src !== "haaku-panel" || d.type !== "open-work") return null;
    const id = String((d.work && d.work.id) || "");
    if (!UUID.test(id)) return null;
    const tabs = cleanTabs(d.tabs);
    if (!tabs || !tabs.length) return null;
    const state = STATES[d.work.state] ? d.work.state : "rest";
    return { reqId: String(d.reqId || ""), work: { id, title: String(d.work.title || "作業").slice(0, 100), state }, tabs };
  }

  /** Chrome のタブの並び（index の小さい順）を保存する形にする。kind は前に開いたときの印を引き継ぐ */
  function snapshot(chromeTabs, kinds) {
    const sorted = [...chromeTabs].sort((a, b) => a.index - b.index);
    return cleanTabs(sorted.map((t) => {
      const url = t.url || t.pendingUrl || "";
      return { url, title: t.title || null, kind: kinds && kinds[url] === "ref" ? "ref" : "work" };
    }));
  }

  /** 同じ中身か（保存し直さないため）。住所と並びと種類だけを見る（名前は読み込みのたびに変わるので見ない） */
  const sig = (tabs) => (tabs || []).map((t) => t.kind + "|" + t.url).join("\n");

  /** 作業の形（id・名前・状態）を確かめる。だめなら null */
  function parseWork(w) {
    const id = String((w && w.id) || "");
    if (!UUID.test(id)) return null;
    return { id, title: String(w.title || "作業").slice(0, 100), state: STATES[w.state] ? w.state : "rest" };
  }

  /** 1 つの窓の今：まとまり（結んだ作業の id つき）と、まとまりに入っていないタブ。http・https のタブだけを出す */
  function shapeWindow(win, groups, tabs, links, hereId) {
    const web = [...tabs].sort((a, b) => a.index - b.index)
      .map((t) => ({ id: t.id, url: t.url || t.pendingUrl || "", title: t.title || "", groupId: t.groupId, active: !!t.active }))
      .filter((t) => /^https?:\/\//i.test(t.url));
    return {
      id: win.id, here: win.id === hereId,
      groups: groups.map((g) => ({ id: g.id, title: bareTitle(g.title) || "名前のないまとまり", color: g.color, workId: (links && links[g.id]) || null,
        tabs: web.filter((t) => t.groupId === g.id).map(({ id, url, title }) => ({ id, url, title })) })).filter((g) => g.tabs.length),
      loose: web.filter((t) => t.groupId === -1).map(({ id, url, title, active }) => ({ id, url, title, active })),
    };
  }

  function sagyoLink(value) {
    if (typeof value !== "string" || value.length > 2000 || !/^https:\/\//.test(value) || /[\s\\\x00-\x1f\x7f\u0085]/.test(value)) return false;
    try {
      const u = new URL(value);
      return u.protocol === "https:" && !u.username && !u.password;
    } catch { return false; }
  }

  /** 今の窓のタブを、作業くんで選ぶ形にする（https だけ・並び順・タブグループの名前と、結んだ作業の番号つき） */
  function pickable(groups, tabs, links) {
    const work = (gid) => UUID.test((links && links[gid]) || "") ? links[gid] : null;
    const names = new Map(groups.map((g) => [g.id, bareTitle(g.title)]));
    return [...tabs].sort((a, b) => a.index - b.index)
      .map((t) => ({ id: t.id, url: t.url || t.pendingUrl || "", title: String(t.title || "").slice(0, 300), groupId: names.has(t.groupId) ? t.groupId : null, group: names.get(t.groupId) || "", workId: work(t.groupId), active: !!t.active }))
      .filter((t) => sagyoLink(t.url));
  }
  /** タブの番号の並び（1〜50 件・重なりなし）。だめなら null */
  function tabIds(v) {
    return Array.isArray(v) && v.length > 0 && v.length <= MAX_TABS && v.every((x) => Number.isInteger(x) && x >= 0) && new Set(v).size === v.length ? v : null;
  }

  /** 閉じるタブの並び（番号と、作業くんが見ていた住所）。だめなら null */
  function closing(v) {
    return Array.isArray(v) && tabIds(v.map((t) => t && t.id)) && v.every((t) => sagyoLink(t.url)) ? v.map(({ id, url }) => ({ id, url: new URL(url).href })) : null;
  }

  root.S2PWorks = { pickable, tabIds, closing, sagyoLink, STATES, groupTitle, bareTitle, cleanTabs, parseOpenWork, parseWork, shapeWindow, snapshot, sig, stateOf, MAX_TABS };
  if (typeof module !== "undefined" && module.exports) module.exports = root.S2PWorks;
})(typeof globalThis !== "undefined" ? globalThis : this);
