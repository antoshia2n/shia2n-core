// stage1/panel.mjs の request / openPanel に対応。失敗時は成功通知を出さない。
(() => {
  const origin = "https://sagyo.shia2n.jp";
  const page = window.location?.origin === origin;
  const seen = new Set();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // 1.31.0：タブグループが開いている作業の id。パネルの中の作業くんにだけ伝える（住所や名前は渡さない）
  const openIds = async () => {
    const r = await chrome.runtime.sendMessage({ type: "wk-open-ids" });
    return r?.ok === true && Array.isArray(r.ids) ? r.ids.filter((x) => typeof x === "string" && uuid.test(x)) : null;
  };
  let telling = 0;
  if (!page) chrome.runtime.onMessage?.addListener((m) => {
    if (m?.type !== "wk-open-changed") return;
    const turn = ++telling;
    // グループの出来事は続けて届くので、落ち着いてから最後の 1 回だけ伝える
    setTimeout(async () => {
      const to = window.S2P?.frameOf("sagyo")?.contentWindow;
      if (turn !== telling || !to) return;
      try {
        const ids = await openIds();
        if (ids && turn === telling && window.S2P?.frameOf("sagyo")?.contentWindow === to) to.postMessage({ src: "shia2n-panel", type: "open-ids", ids }, origin);
      } catch { /* 次の変化で伝える */ }
    }, 300);
  });

  // 1.33.0：Control＋S。作業くんを出し、検索の欄にカーソルを置くよう伝える。
  // 読み込み中・ログインの確認中は受け取れないので、作業くんが動き出した合図（open-ids）でもう一度伝える。受けたと返ったら終わり
  let findUntil = 0;
  const find = () => {
    const f = window.S2P?.frameOf("sagyo");
    if (!f || !window.S2P.isShown("sagyo") || Date.now() > findUntil) return;
    f.focus();
    f.contentWindow?.postMessage({ src: "shia2n-panel", type: "find" }, origin);
  };
  if (!page) {
    const start = async () => {
      findUntil = Date.now() + 20000;
      try { const { id } = await chrome.windows.getCurrent(); await chrome.storage.session.remove("sagyo:find:" + id); } catch { /* 印は 5 秒で効かなくなる */ }
      find();
    };
    window.addEventListener?.("s2p:find", start);
    window.addEventListener?.("s2p:show", (e) => { if (e.detail !== "sagyo") findUntil = 0; });
    chrome.runtime.onMessage?.addListener((m) => {
      if (m?.type !== "sagyo-find") return;
      chrome.windows.getCurrent().then((w) => { if (w.id === m.windowId && window.S2P) { window.S2P.select("sagyo"); return start(); } }).catch(() => {});
    });
  }

  // 1.32.0：タブが増えた・減った・動いた・名前が変わったことだけを、開いている作業くんへ伝える（中身は渡さない）
  if (!page && chrome.tabs?.onUpdated) {
    let wait = 0;
    const changed = () => {
      clearTimeout(wait);
      wait = setTimeout(() => {
        const to = window.S2P?.frameOf("sagyo")?.contentWindow;
        if (to && window.S2P.isShown("sagyo")) to.postMessage({ src: "shia2n-panel", type: "tabs-changed" }, origin);
      }, 300);
    };
    for (const k of ["onCreated", "onRemoved", "onMoved", "onAttached", "onDetached", "onActivated"]) chrome.tabs[k].addListener(changed);
    chrome.tabs.onUpdated.addListener((id, info) => { if (info.url || info.title || info.groupId !== undefined) changed(); });
    chrome.tabGroups.onUpdated.addListener(changed);
  }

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
    if (m.type === "open-ids") {
      if (page) return;
      seen.add(m.reqId.toLowerCase());
      let ids = null;
      try { ids = await openIds(); } catch { /* 下で失敗を返す */ }
      if (current()) source.postMessage({ src: "shia2n-panel", type: ids ? "open-ids-ok" : "open-ids-ng", reqId: m.reqId, ...(ids ? { ids } : {}) }, origin);
      if (findUntil) find();
      return;
    }
    if (m.type === "find-ok") { if (!page) findUntil = 0; return; }
    // 1.30.0：作業くんの「今のタブから作業を作る」。サイドパネルの中だけ（通常タブのページには渡さない）
    if (m.type === "list-tabs" || m.type === "link-tabs") {
      if (page) return;
      const work = m.type === "link-tabs" ? window.S2PWorks.parseWork(m.work) : null;
      if (m.type === "link-tabs" && (!work || !window.S2PWorks.tabIds(m.tabIds))) return;
      seen.add(m.reqId.toLowerCase());
      const respond = (type, more) => { if (current()) source.postMessage({ src: "shia2n-panel", type, reqId: m.reqId, ...more }, origin); };
      try {
        const { id } = await chrome.windows.getCurrent();
        if (!current()) return;
        const r = await chrome.runtime.sendMessage(work
          ? { type: "sagyo-link-tabs", source: "sagyo-panel", windowId: id, work, tabIds: m.tabIds }
          : { type: "sagyo-list-tabs", source: "sagyo-panel", windowId: id });
        if (r?.ok !== true) return respond(m.type + "-ng");
        respond(m.type + "-ok", work ? { linked: r.linked === true } : { tabs: r.tabs });
      } catch { respond(m.type + "-ng"); }
      return;
    }
    // 1.32.0：「今のタブ」から、1 つを前に出す・選んだものを閉じる。サイドパネルの中だけ
    if (m.type === "show-tab" || m.type === "close-tabs") {
      if (page) return;
      const close = m.type === "close-tabs", list = close ? window.S2PWorks.closing(m.tabs) : null;
      if (close ? !list : !Number.isInteger(m.tabId) || m.tabId < 0) return;
      seen.add(m.reqId.toLowerCase());
      const respond = (type, more) => { if (current()) source.postMessage({ src: "shia2n-panel", type, reqId: m.reqId, ...more }, origin); };
      try {
        const { id } = await chrome.windows.getCurrent();
        if (!current()) return;
        const r = await chrome.runtime.sendMessage({ type: "sagyo-" + m.type, source: "sagyo-panel", windowId: id, ...(close ? { tabs: list } : { tabId: m.tabId }) });
        if (r?.ok !== true) return respond(m.type + "-ng");
        respond(m.type + "-ok", close ? { closed: r.closed } : {});
      } catch { respond(m.type + "-ng"); }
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
