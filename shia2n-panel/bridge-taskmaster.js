/**
 * TaskMaster とのやりとり（1.26.0・2026-12-14 作業のタブ 便C・Naoki OK 11:46）。bridge-haaku.js と同じ形で、受けるのは「開く」だけ。
 * TaskMaster のタスクの詳細で、結んだ作業の「開く」を押すと、作業の名前の 1 つのタブグループにまとめて開く（ほかは畳まない）。
 * 中身（タブを開く）は background.js の wk-open（haAku と同じ）。拡張に鍵は置かない。権限は増やしていない。
 *   TaskMaster → ここ：{ src: "taskmaster-panel", type: "open-work", reqId, work: { id, title, state }, tabs }
 *   ここ → TaskMaster：{ src: "shia2n-panel", type: "open-work-ok", reqId, opened }
 */
(() => {
  const ORIGIN = "https://taskmaster.shia2n.jp";
  const W = window.S2PWorks;
  const frame = () => window.S2P && window.S2P.frameOf("taskmaster");
  const post = (msg) => { const f = frame(); if (!f || !f.contentWindow) return false; f.contentWindow.postMessage({ src: "shia2n-panel", ...msg }, ORIGIN); return true; };
  const ask = (m) => chrome.runtime.sendMessage(m).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  let myWin = null;
  try { chrome.windows.getCurrent((w) => { myWin = w ? w.id : null; }); } catch { /* 前に触った窓 */ }

  addEventListener("message", async (e) => {
    const f = frame();
    if (e.origin !== ORIGIN || !f || e.source !== f.contentWindow) return;
    const m = e.data || {};
    if (m.src !== "taskmaster-panel" || m.type !== "open-work") return;
    const reqId = String(m.reqId || "").slice(0, 40);
    // 形の確かめは haAku と同じ（作業の番号は UUID・タブは http・https だけ 50 件まで）
    const p = W.parseOpenWork({ ...m, src: "haaku-panel" });
    if (!p) return;
    const res = await ask({ type: "wk-open", reqId, work: p.work, tabs: p.tabs, windowId: myWin });
    if (res && res.ok) post({ type: "open-work-ok", reqId, opened: res.opened });
  });
})();
