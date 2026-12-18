// スマホの幅で「はじめての方へ」を下のタブの帯より上に出す（2026-12-18 スマホ対応④・1.24.0）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bottomBarInset } from "../shell/bottom-bar.js";

const SRC = readFileSync(new URL("../shell/shell-core.js", import.meta.url), "utf8");

/* 390×844 の iPhone の幅の画面を、要素の四角と position だけで作る */
const VW = 390, VH = 844;
function el(name, rect, position = "static", parent = null) {
  const r = { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height };
  return { name, position, parentElement: parent, getBoundingClientRect: () => r };
}
function screen(hitsAt) {
  const body = el("body", { left: 0, top: 0, width: VW, height: VH });
  const html = el("html", { left: 0, top: 0, width: VW, height: VH });
  const doc = { body, documentElement: html, elementsFromPoint: (x, y) => [...hitsAt(x, y), body, html] };
  const win = { innerWidth: VW, innerHeight: VH, getComputedStyle: (n) => ({ position: n.position }) };
  return { doc, win, body };
}

test("下のタブの帯（fixed・safe-area 込みで 90px）があれば、その高さを返す", () => {
  const { doc, win, body } = screen(() => []);
  // haAku の形：left:0;right:0;bottom:0;padding-bottom:calc(4px + env(safe-area-inset-bottom)) → 帯は 56px + safe-area 34px
  const bar = el("tabs", { left: 0, top: VH - 90, width: VW, height: 90 }, "fixed", body);
  const btn = el("tab", { left: 0, top: VH - 86, width: 78, height: 52 }, "static", bar);
  doc.elementsFromPoint = (x, y) => (y >= VH - 90 ? [btn, bar, body, doc.documentElement] : [body]);
  const bb = bottomBarInset({ doc, win });
  assert.equal(bb, 90);
  // 吹き出しの下の位置（12px + 帯）は帯の上端より上
  const hintBottomY = VH - (12 + bb);
  assert.ok(hintBottomY < bar.getBoundingClientRect().top, "吹き出しの下端が帯の上端より上");
});

test("帯が無ければ 0（CSS の --s2-bottom-bar と safe-area で置く）", () => {
  const { doc, win, body } = screen(() => []);
  const main = el("main", { left: 0, top: 60, width: VW, height: 2000 }, "static", body);
  doc.elementsFromPoint = () => [main, body, doc.documentElement];
  assert.equal(bottomBarInset({ doc, win }), 0);
});

test("全画面の窓・幅の狭い浮かぶボタンは帯と見なさない", () => {
  const { doc, win, body } = screen(() => []);
  const modal = el("modal", { left: 0, top: 0, width: VW, height: VH }, "fixed", body);
  const inModal = el("x", { left: 0, top: VH - 60, width: VW, height: 60 }, "static", modal);
  const fab = el("fab", { left: VW - 72, top: VH - 72, width: 56, height: 56 }, "fixed", body);
  doc.elementsFromPoint = () => [inModal, modal, fab, body, doc.documentElement];
  assert.equal(bottomBarInset({ doc, win }), 0);
});

test("外枠自身の要素（skip）は数えない", () => {
  const { doc, win, body } = screen(() => []);
  const layer = el("s2-shell-layer", { left: 0, top: VH - 120, width: VW, height: 120 }, "fixed", body);
  doc.elementsFromPoint = () => [layer, body, doc.documentElement];
  assert.equal(bottomBarInset({ doc, win, skip: [layer] }), 0);
  assert.equal(bottomBarInset({ doc, win }), 120);
});

test("DOM の無いところ（node・古い画面）では 0 を返して落ちない", () => {
  assert.equal(bottomBarInset({ doc: null, win: null }), 0);
  assert.equal(bottomBarInset({ doc: {}, win: { innerWidth: VW, innerHeight: VH, getComputedStyle: () => ({}) } }), 0);
});

test("外枠：スマホの吹き出しは帯の高さか --s2-bottom-bar と safe-area を足した位置に置く。広い画面は変えない", () => {
  // CSS：測れた --bb を使い、無ければ --s2-bottom-bar と safe-area
  assert.match(SRC, /\.hint\.sheet\{bottom:calc\(12px \+ var\(--bb, calc\(var\(--s2-bottom-bar, 0px\) \+ env\(safe-area-inset-bottom, 0px\)\)\)\)\}/);
  // 吹き出しを出すとき、スマホの幅だけ placeSheet で帯を測る（外枠自身は数えない）
  assert.match(SRC, /if \(sheet\) \{ placeSheet\(hintEl\); return; \}/);
  assert.match(SRC, /bottomBarInset\(\{ skip: \[layerHost, slotHost\] \}\)/);
  assert.match(SRC, /import \{ bottomBarInset \} from "\.\/bottom-bar\.js";/);
  // 広い画面は今までどおり「？」の下（top と left で置く）
  assert.match(SRC, /hintEl\.style\.left = x \+ "px"; hintEl\.style\.top = r\.bottom \+ 10 \+ "px";/);
});
