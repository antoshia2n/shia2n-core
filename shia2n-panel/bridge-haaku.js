/**
 * haAku とのやりとり（1.24.0・2026-12-14・作業を呼び出すとタブが開くツール 便③）。bridge-dokusho.js と同じ形。
 * haAku の細い画面（haaku.shia2n.jp/panel）の「タブを開く」を受けて、作業の名前を付けた 1 つのまとまりで開く（中身は background.js）。
 * 作業に結んだまとまりの中が変わった・閉じたときの今のタブ（送る待ち wk:pending）を、haAku の細い画面へ渡す。
 * haAku が本人のログインで作業のタブ（wk_tabs）に書く。拡張に鍵は置かない・外への口は作らない。
 *   haAku → ここ：{ src: "haaku-panel", type: "open-work", reqId, work: { id, title, state }, tabs }
 *   ここ → haAku：{ src: "shia2n-panel", type: "open-work-ok", reqId, opened }
 *   ここ → haAku：{ src: "shia2n-panel", type: "save-work-tabs", reqId, work: { id }, tabs, closed }
 *   haAku → ここ：{ src: "haaku-panel", type: "save-work-tabs-ok", reqId, ok }
 *   haAku → ここ：{ src: "haaku-panel", type: "works-state", works: [{ id, title, state }] }
 */
(() => {
  const ORIGIN = "https://haaku.shia2n.jp";
  const W = window.S2PWorks;
  const frame = () => window.S2P && window.S2P.frameOf("haaku");
  const post = (msg) => { const f = frame(); if (!f || !f.contentWindow) return false; f.contentWindow.postMessage({ src: "shia2n-panel", ...msg }, ORIGIN); return true; };
  let myWin = null;
  try { chrome.windows.getCurrent((w) => { myWin = w ? w.id : null; }); } catch { /* 前に触った窓で開く */ }

  const waits = new Map(); // reqId → resolve（save-work-tabs の返事）
  addEventListener("message", async (e) => {
    const f = frame();
    if (e.origin !== ORIGIN || !f || e.source !== f.contentWindow) return;
    const m = e.data || {};
    if (m.src !== "haaku-panel") return;
    if (m.type === "open-work") {
      const p = W.parseOpenWork(m);
      if (!p) return;
      const res = await chrome.runtime.sendMessage({ type: "wk-open", reqId: p.reqId, work: p.work, tabs: p.tabs, windowId: myWin }).catch(() => null);
      if (res && res.ok) post({ type: "open-work-ok", reqId: p.reqId, opened: res.opened });
      flush();
    } else if (m.type === "works-state") {
      chrome.runtime.sendMessage({ type: "wk-states", works: Array.isArray(m.works) ? m.works.slice(0, 200) : [] }).catch(() => {});
    } else if (m.type === "save-work-tabs-ok") {
      const done = waits.get(m.reqId); if (done) { waits.delete(m.reqId); done(m.ok === true); }
    }
  });

  // 送る待ちを haAku へ渡す。返事が ok で、その間に中身が変わっていなければ待ちから外す
  let flushing = false;
  async function flush() {
    if (flushing || !frame()) return;
    flushing = true;
    try {
      const r = await chrome.storage.local.get(["wk:pending"]);
      for (const [wid, entry] of Object.entries(r["wk:pending"] || {})) {
        const reqId = Math.random().toString(36).slice(2);
        const ok = await new Promise((resolve) => {
          const t = setTimeout(() => { waits.delete(reqId); resolve(false); }, 8000);
          waits.set(reqId, (v) => { clearTimeout(t); resolve(v); });
          if (!post({ type: "save-work-tabs", reqId, work: { id: wid }, tabs: entry.tabs, closed: entry.closed === true })) { clearTimeout(t); waits.delete(reqId); resolve(false); }
        });
        if (!ok) continue;
        const now = await chrome.storage.local.get(["wk:pending", "wk:saved"]);
        const pend = now["wk:pending"] || {}, saved = now["wk:saved"] || {};
        saved[wid] = W.sig(entry.tabs);
        if (pend[wid] && pend[wid].at === entry.at) delete pend[wid];
        await chrome.storage.local.set({ "wk:pending": pend, "wk:saved": saved });
      }
    } finally { flushing = false; }
  }
  chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch["wk:pending"]) flush(); });
  addEventListener("s2p:show", (e) => { if (e.detail === "haaku") setTimeout(flush, 1500); });
  setInterval(flush, 60000);
  setTimeout(flush, 3000);
})();
