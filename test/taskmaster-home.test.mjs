// ホーム画面のアプリでログインが切れないようにする ①（2026-12-18）
import test from "node:test";
import assert from "node:assert/strict";
// Adapt the TaskMaster 8c6c582 fixtures to the shared build-time host.
import { isStandalone, homeMode } from "../auth/home-login.js";
const AUTH_HOST = "task.example.org", DEFAULT_AUTH_DOMAIN = "fixture.firebaseapp.com";
const pickAuthDomain = w => homeMode(w, AUTH_HOST, DEFAULT_AUTH_DOMAIN).domain;
const pickSignIn = w => homeMode(w, AUTH_HOST, DEFAULT_AUTH_DOMAIN).redirect ? "redirect" : "popup";

const win = ({ host = AUTH_HOST, display = false, iosStandalone, matchMediaThrows = false, framed = false } = {}) => ({
  framed,
  location: { hostname: host, protocol: "https:" },
  navigator: iosStandalone === undefined ? {} : { standalone: iosStandalone },
  get self() { return this; },
  get top() { return this.framed ? {} : this; },
  matchMedia: (q) => {
    if (matchMediaThrows) throw new Error("no");
    return { matches: display && q === "(display-mode: standalone)" };
  },
});

test("ホーム画面から開いたかを見分ける（Android 系の display-mode・iPhone の navigator.standalone）", () => {
  assert.equal(isStandalone(win({ display: true })), true);
  assert.equal(isStandalone(win({ iosStandalone: true })), true);
  assert.equal(isStandalone(win({ iosStandalone: false })), false);
  assert.equal(isStandalone(win()), false);
  assert.equal(isStandalone(win({ matchMediaThrows: true, iosStandalone: true })), true);
  assert.equal(isStandalone(undefined), false);
});

test("本番の住所＋ホーム画面のときだけ、窓口を自分の住所にして飛んで戻る方式", () => {
  const w = win({ iosStandalone: true });
  assert.equal(pickAuthDomain(w), AUTH_HOST);
  assert.equal(pickSignIn(w), "redirect");
});

test("Safari などで開いたときは今までどおり（既定の窓口・別の窓）", () => {
  const w = win();
  assert.equal(pickAuthDomain(w), DEFAULT_AUTH_DOMAIN);
  assert.equal(pickSignIn(w), "popup");
});

test("お試しの住所・手元では、ホーム画面でも既定の窓口のまま（中継が無いため）", () => {
  for (const host of ["claude-home-screen-login.taskmaster.pages.dev", "localhost"]) {
    const w = win({ host, iosStandalone: true });
    assert.equal(pickAuthDomain(w), DEFAULT_AUTH_DOMAIN);
    assert.equal(pickSignIn(w), "popup");
  }
});

test("ログインのたびにアカウント選びを出す", async () => {
  const { GOOGLE_PARAMS } = await import("../auth/no-access.js");
  assert.deepEqual(GOOGLE_PARAMS, { prompt: "select_account" });
});

test("小窓（別の画面の中）では、ホーム画面でも既定の窓口・別の窓のまま", () => {
  const w = win({ iosStandalone: true, framed: true });
  assert.equal(pickAuthDomain(w), DEFAULT_AUTH_DOMAIN);
  assert.equal(pickSignIn(w), "popup");
});
