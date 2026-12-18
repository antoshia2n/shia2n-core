/**
 * 画面の下に置いた帯（スマホの下のタブなど）の高さを測る（1.24.0・スマホ対応④ 決まり 14）。
 *
 * 外枠の「はじめての方へ」は、スマホの幅では画面の下に出す（1.22.0）。そのときアプリの下のタブの帯に重ならないよう、
 * 帯の上端から画面の下端までの高さを返す。帯の safe-area（iPhone の下の余白）の分も、帯の高さに入っているのでそのまま含む。
 *
 * 帯と見なすもの：画面の下端に触れていて、position が fixed か sticky（または その中にある）で、
 *   幅が画面の半分以上・高さが画面の 4 割以下のもの。全画面の窓や、本文の途中のものは帯と見なさない。
 * 測れない作りのアプリは、CSS 変数 --s2-bottom-bar（帯の高さ・safe-area を除く）を :root に置けば、外枠がその上に出す。
 */

/** 帯の上端から画面の下端までの px（帯が無ければ 0）。skip は外枠自身の要素（数えない） */
export function bottomBarInset({ win = globalThis, doc = globalThis.document, skip = [] } = {}) {
  if (!doc || typeof doc.elementsFromPoint !== "function" || !win || typeof win.getComputedStyle !== "function") return 0;
  const vw = win.innerWidth || 0, vh = win.innerHeight || 0;
  if (!vw || !vh) return 0;
  const y = vh - 2; // 画面の一番下の行
  let best = 0;
  const seen = new Set();
  for (const fx of [0.25, 0.5, 0.75]) {
    let hits = [];
    try { hits = doc.elementsFromPoint(vw * fx, y) || []; } catch { hits = []; }
    for (const el of hits) {
      if (skip.includes(el) || el === doc.documentElement || el === doc.body) continue;
      const bar = barOf(el, win, doc, vw, vh, skip);
      if (!bar || seen.has(bar)) continue;
      seen.add(bar);
      const r = bar.getBoundingClientRect();
      best = Math.max(best, Math.ceil(vh - r.top));
    }
  }
  return best;
}

/* el から上へたどり、fixed か sticky の要素を見つけて、それが帯の形なら返す */
function barOf(el, win, doc, vw, vh, skip) {
  for (let n = el; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
    if (skip.includes(n)) return null;
    let pos = "";
    try { pos = win.getComputedStyle(n).position; } catch { pos = ""; }
    if (pos !== "fixed" && pos !== "sticky") continue;
    const r = n.getBoundingClientRect();
    const isBar = r.bottom >= vh - 4 && r.height > 0 && r.height <= vh * 0.4 && r.width >= vw * 0.5;
    return isBar ? n : null; // 一番近い fixed・sticky だけを見る（全画面の窓の中のものは帯にしない）
  }
  return null;
}
