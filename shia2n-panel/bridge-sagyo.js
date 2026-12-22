// stage1/panel.mjs の request / openPanel に対応。失敗時は成功通知を出さない。
(() => {
  const origin = "https://sagyo.shia2n.jp";
  const page = window.location?.origin === origin;
  const seen = new Set();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  addEventListener("message", async ({ origin: from, source, data: m }) => {
    const current = () => page ? source === window && window.top === window && window.location.origin === origin : source && window.S2P?.frameOf("sagyo")?.contentWindow === source &&
      window.S2P.isShown("sagyo");
    if (from !== origin || !current() || m?.src !== "sagyo-panel" ||
        typeof m.reqId !== "string" || !uuid.test(m.reqId) || seen.has(m.reqId.toLowerCase())) return;
    if (m.type === "link-probe" || m.type === "open-link") {
      if (m.type === "open-link" && !window.S2PWorks.sagyoLink(m.url)) return;
      seen.add(m.reqId.toLowerCase());
      const respond = type => {
        if (current()) source.postMessage({ src: "shia2n-panel", type, reqId: m.reqId, outsideGroup: true }, origin);
      };
      if (m.type === "link-probe") return respond("link-ready");
      try {
        const message = { type: "sagyo-link", source: page ? "sagyo-page" : "sagyo-panel", url: m.url };
        if (!page) message.windowId = (await chrome.windows.getCurrent()).id;
        if (!current()) return;
        const result = await chrome.runtime.sendMessage(message);
        respond(result?.ok === true ? "open-link-ok" : "open-link-ng");
      } catch { respond("open-link-ng"); }
      return;
    }
    const retry = m.type === "retry-work";
    if (retry ? typeof m.restoreId !== "string" || !uuid.test(m.restoreId) :
        m.type !== "open-work" || m.restoreId !== undefined) return;
    if (typeof m.work?.id !== "string" || typeof m.work.title !== "string" || !m.work.title.trim() ||
        m.work.state !== "running" || !Array.isArray(m.tabs) || !m.tabs.length || m.tabs.length > 50) return;
    const fail = (reason,restoreId) => {
      if (current()) source.postMessage({ src: "shia2n-panel", type: "open-work-ng", reqId: m.reqId, reason, ...(typeof restoreId === "string" && uuid.test(restoreId) ? {restoreId} : {}) }, origin);
    };
    let accepted = false;
    try {
      const urls = new Set();
      for (const tab of m.tabs) {
        if (typeof tab?.url !== "string" || !/^https:\/\//i.test(tab.url) ||
            /[\s\\\x00-\x1f\x7f]/.test(tab.url)) return;
        const url = new URL(tab.url);
        if (url.username || url.password || urls.has(url.href)) return;
        urls.add(url.href);
      }
      const p = window.S2PWorks.parseOpenWork({ ...m, type: "open-work", src: "haaku-panel" });
      if (!p || p.tabs.length !== m.tabs.length) return;
      accepted = true;
      seen.add(p.reqId.toLowerCase());
      const message = { ...p, type: "wk-open", source: page ? "sagyo-page" : "sagyo-panel" };
      if (retry) message.restoreId = m.restoreId;
      if (!page) {
        const { id } = await chrome.windows.getCurrent();
        if (!current()) return;
        if (!Number.isInteger(id) || id < 0) return fail("対象の窓が見つかりません");
        message.windowId = id;
      }
      const r = await chrome.runtime.sendMessage(message);
      if (!current()) return;
      if (r?.ok !== true) return fail(r?.reason || "タブグループを開けません", r?.restoreId);
      if (
          !(r.already === false && r.opened === p.tabs.length || r.already === true && r.opened === 0)) return fail("開いた件数を確認できません");
      source.postMessage({ src: "shia2n-panel", type: "open-work-ok", reqId: p.reqId,
        opened: r.opened, already: r.already }, origin);
    } catch { if (accepted) fail("拡張機能との通信に失敗しました"); }
  });
})();
