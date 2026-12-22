// stage1/panel.mjs の request / openPanel に対応。失敗時は成功通知を出さない。
(() => {
  const origin = "https://sagyo.shia2n.jp";
  const seen = new Set();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  addEventListener("message", async ({ origin: from, source, data: m }) => {
    const current = () => source && window.S2P?.frameOf("sagyo")?.contentWindow === source &&
      window.S2P.isShown("sagyo");
    if (from !== origin || !current() || m?.src !== "sagyo-panel" || m.type !== "open-work" ||
        typeof m.reqId !== "string" || !uuid.test(m.reqId) || seen.has(m.reqId) ||
        typeof m.work?.id !== "string" || typeof m.work.title !== "string" || !m.work.title.trim() ||
        m.work.state !== "running" || !Array.isArray(m.tabs) || !m.tabs.length || m.tabs.length > 50) return;
    try {
      const urls = new Set();
      for (const tab of m.tabs) {
        if (typeof tab?.url !== "string" || !/^https:\/\//i.test(tab.url) ||
            /[\s\\\x00-\x1f\x7f]/.test(tab.url)) return;
        const url = new URL(tab.url);
        if (url.username || url.password || urls.has(url.href)) return;
        urls.add(url.href);
      }
      const p = window.S2PWorks.parseOpenWork({ ...m, src: "haaku-panel" });
      if (!p || p.tabs.length !== m.tabs.length) return;
      seen.add(p.reqId);
      if (seen.size > 512) seen.delete(seen.values().next().value);
      const { id: windowId } = await chrome.windows.getCurrent();
      if (!current() || !Number.isInteger(windowId) || windowId < 0) return;
      const r = await chrome.runtime.sendMessage({ ...p, type: "wk-open", source: "sagyo-panel", windowId });
      if (!current() || r?.ok !== true ||
          !(r.already === false && r.opened === p.tabs.length || r.already === true && r.opened === 0)) return;
      source.postMessage({ src: "shia2n-panel", type: "open-work-ok", reqId: p.reqId,
        opened: r.opened, already: r.already, receipt: r.receipt ?? null }, origin);
    } catch { /* Chrome API 失敗・枠の切替時は再送しない。 */ }
  });
})();
