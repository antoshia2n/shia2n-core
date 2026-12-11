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
