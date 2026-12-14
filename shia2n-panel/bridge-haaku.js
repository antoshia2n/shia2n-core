/**
 * haAku とのやりとり（1.24.0 便③・1.25.0 作り直し 便A 2026-12-14・Naoki OK 09:25）。bridge-dokusho.js と同じ形。
 * 中身（タブを開く・まとまりを読む・結ぶ）は background.js。ここは haAku の細い画面との受け渡しだけ。拡張に鍵は置かない。
 *   haAku → ここ：{ src: "haaku-panel", type: "open-work", reqId, work: { id, title, state }, tabs }   … 作業の名前のまとまりで開く（ほかは畳まない）
 *   ここ → haAku：{ src: "shia2n-panel", type: "open-work-ok", reqId, opened }
 *   haAku → ここ：{ src: "haaku-panel", type: "list-tabs", reqId }                                     … 今のまとまりとタブ（窓ごと）
 *   ここ → haAku：{ src: "shia2n-panel", type: "tabs-list", reqId, ok, windows }
 *   haAku → ここ：{ src: "haaku-panel", type: "link-group", reqId, work, groupId? , tabIds? }           … 保存したまとまりを作業に結ぶ（まとまりに入っていないタブは束ねる）
 *   ここ → haAku：{ src: "shia2n-panel", type: "link-group-ok", reqId, ok }
 *   haAku → ここ：{ src: "haaku-panel", type: "close-group", reqId, groupId }                          … タブグループを閉じる（保存した作業は残る）
 *   ここ → haAku：{ src: "shia2n-panel", type: "close-group-ok", reqId, ok }
 *   haAku → ここ：{ src: "haaku-panel", type: "works-state", works: [{ id, title, state }] }            … まとまりの名前の頭の形
 *   ここ → haAku：{ src: "shia2n-panel", type: "open-works", ids }                                      … まとまりが開いている作業
 */
(() => {
  const ORIGIN = "https://haaku.shia2n.jp";
  const W = window.S2PWorks;
  const frame = () => window.S2P && window.S2P.frameOf("haaku");
  const post = (msg) => { const f = frame(); if (!f || !f.contentWindow) return false; f.contentWindow.postMessage({ src: "shia2n-panel", ...msg }, ORIGIN); return true; };
  const ask = (m) => chrome.runtime.sendMessage(m).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  let myWin = null;
  try { chrome.windows.getCurrent((w) => { myWin = w ? w.id : null; }); } catch { /* 前に触った窓 */ }

  addEventListener("message", async (e) => {
    const f = frame();
    if (e.origin !== ORIGIN || !f || e.source !== f.contentWindow) return;
    const m = e.data || {};
    if (m.src !== "haaku-panel") return;
    const reqId = String(m.reqId || "").slice(0, 40);
    if (m.type === "open-work") {
      const p = W.parseOpenWork(m);
      if (!p) return;
      const res = await ask({ type: "wk-open", reqId, work: p.work, tabs: p.tabs, windowId: myWin });
      if (res && res.ok) post({ type: "open-work-ok", reqId, opened: res.opened });
      sendOpen();
    } else if (m.type === "list-tabs") {
      const res = await ask({ type: "wk-list", windowId: myWin });
      post({ type: "tabs-list", reqId, ok: !!(res && res.ok), windows: (res && res.windows) || [], error: res && res.error });
    } else if (m.type === "link-group") {
      const res = await ask({ type: "wk-link", work: m.work, groupId: m.groupId ?? null, tabIds: m.tabIds, windowId: myWin });
      post({ type: "link-group-ok", reqId, ok: !!(res && res.ok), error: res && res.error });
      sendOpen();
    } else if (m.type === "close-group") {
      const res = await ask({ type: "wk-close", groupId: Number(m.groupId) });
      post({ type: "close-group-ok", reqId, ok: !!(res && res.ok), error: res && res.error });
      sendOpen();
    } else if (m.type === "works-state") {
      ask({ type: "wk-states", works: Array.isArray(m.works) ? m.works.slice(0, 200) : [] });
      sendOpen();
    }
  });

  // まとまりが開いている作業の印を haAku へ（作業中の印）
  async function sendOpen() {
    if (!frame()) return;
    const res = await ask({ type: "wk-open-ids" });
    if (res && res.ok) post({ type: "open-works", ids: res.ids });
  }
  chrome.runtime.onMessage.addListener((m) => { if (m && m.type === "wk-open-changed") setTimeout(sendOpen, 300); });
  addEventListener("s2p:show", (e) => { if (e.detail === "haaku") setTimeout(sendOpen, 1500); });
  setInterval(sendOpen, 60000);
})();
