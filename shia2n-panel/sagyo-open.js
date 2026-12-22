// Chrome の番号は再起動で変わる。作業IDごとに印・件数・完了した元操作IDを残す。
// URL・作業名・認証情報は保存せず、再表示時は依頼と現在のタブを直接突き合わせる。
async function openSagyo(work, tabs, windowId, reqId) {
  const key = "sagyo:open:" + work.id.toLowerCase();
  const local = chrome.storage.local, session = chrome.storage.session;
  let entry = (await local.get([key]))[key];
  let plan = (await session.get(key))[key];
  const deny = () => { throw Error("作業タブの対応が不明です"); };
  const valid = id => typeof id === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
  if (!valid(reqId)) deny();
  const receipt = () => valid(entry.completedOperation)
    ? { operationId: entry.completedOperation, workId: work.id, count: entry.count, complete: true }
    : null;
  const matches = (tab, i) => tab && new URL(tab.pendingUrl || tab.url).href === new URL(tabs[i].url).href;
  const groups = await chrome.tabGroups.query({});
  const all = await chrome.tabs.query({});
  const groupTabs = gid => all.filter(t => t.groupId === gid).sort((a,b) => a.index - b.index);
  const title = W.groupTitle(work.title, work.state);
  if (entry) {
    // 同名・同じURLだけでは元の組と判断できない。番号は同じセッション内だけで使う。
    if (!plan || plan.pending || !Array.isArray(plan.ids) || plan.tag !== entry.tag ||
        !/^[a-f0-9]{16}$/.test(entry.tag) || entry.count !== tabs.length) deny();
    if (plan.done) {
      if (!Number.isInteger(plan.gid) || plan.ids.length !== tabs.length) deny();
      const g = groups.find(g => g.id === plan.gid);
      if (g) {
        const found = groupTabs(g.id);
        const suffix = " 〔sg:" + entry.tag + "〕";
        const legacy = g.title === title + suffix;
        if (g.title !== title && !legacy) deny();
        if (groups.some(other => other.id !== g.id && other.title?.endsWith(suffix))) deny();
        if (found.length !== tabs.length || !found.every((t,i) =>
            t.id === plan.ids[i] && t.windowId === g.windowId && matches(t,i))) deny();
        if (legacy || g.collapsed) await chrome.tabGroups.update(g.id, { title, collapsed: false });
        await chrome.tabs.update(found[0].id, { active: true });
        if (g.windowId !== windowId) await chrome.windows.update(g.windowId, { focused: true });
        return { ok: true, opened: 0, already: true, receipt: receipt() };
      }
      if (all.some(t => plan.ids.includes(t.id))) deny();
      // 同じセッション内で元の組と全タブが閉じた場合だけ作り直す。
      plan = null;
    }
  } else if (plan) deny();

  if (!plan) {
    const w = await chrome.windows.get(windowId);
    if (w.type !== "normal") deny();
    entry = { tag: crypto.randomUUID().replaceAll("-", "").slice(0, 16), count: tabs.length };
    plan = { tag: entry.tag, ids: [], windowId, original: reqId };
    await local.set({ [key]: entry });
    await session.set({ [key]: plan });
  }
  const save = () => session.set({ [key]: structuredClone(plan) });
  const verify = rows => {
    if (plan.windowId !== windowId || plan.ids.length > tabs.length) deny();
    for (const [i, id] of plan.ids.entries()) {
      const t = rows.find(x => x.id === id);
      if (!matches(t, i) || t.windowId !== windowId || t.groupId !== (plan.gid ?? -1)) deny();
    }
    if (plan.gid != null && rows.filter(t => t.groupId === plan.gid).length !== tabs.length) deny();
  };
  verify(all);
  for (let i = plan.ids.length; i < tabs.length; i++) {
    // 作成と保存の間で中断された場合、成否を決めつけない。
    plan.pending = true;
    await save();
    const before = new Set((await chrome.tabs.query({})).map(t => t.id));
    let tab;
    try {
      tab = await chrome.tabs.create({ windowId, url: tabs[i].url, active: i === 0 });
    } catch (err) {
      const after = await chrome.tabs.query({});
      if (after.every(t => before.has(t.id))) {
        plan.pending = false;
        await save();
      }
      throw err;
    }
    plan.ids.push(tab.id);
    plan.pending = false;
    await save();
  }
  verify(await chrome.tabs.query({}));
  if (plan.gid == null) {
    plan.gid = await chrome.tabs.group({ tabIds: plan.ids, createProperties: { windowId } });
    await save();
  }
  const group = await chrome.tabGroups.get(plan.gid);
  if (group.title && group.title !== title) deny();
  verify(await chrome.tabs.query({}));
  await chrome.tabGroups.update(plan.gid, { title, color: W.stateOf(work.state).color, collapsed: false });
  const opened = (await chrome.tabs.query({ groupId: plan.gid })).sort((a,b) => a.index - b.index);
  if (opened.length !== tabs.length || !opened.every((t,i) => t.id === plan.ids[i] && matches(t,i))) deny();
  // 途中復帰でも最初の要求を維持。旧版の途中状態には証跡を捏造しない。
  if (valid(plan.original)) {
    entry.completedOperation = plan.original;
    await local.set({ [key]: entry });
  }
  plan.done = true;
  await save();
  const already = plan.original !== reqId;
  return { ok: true, opened: already ? 0 : tabs.length, already, receipt: receipt() };
}
