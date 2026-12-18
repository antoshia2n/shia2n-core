// 権利が無い画面にメールと入り直しを出す（2026-12-18 スマホ対応④）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GOOGLE_PARAMS, googleProvider, relogin, currentEmail, NO_ACCESS_STYLE } from "../auth/no-access.js";

const SRC = readFileSync(new URL("../auth/AuthGuard-core.jsx", import.meta.url), "utf8");
const noAccessSrc = SRC.slice(SRC.indexOf("function NoAccess"), SRC.indexOf("function Loading"));

class FakeProvider { setCustomParameters(p) { this.params = p; } }

test("ログインのたびにアカウント選びを出す（prompt=select_account）", () => {
  assert.deepEqual(GOOGLE_PARAMS, { prompt: "select_account" });
  assert.deepEqual(googleProvider(FakeProvider).params, { prompt: "select_account" });
  // ふつうのログインの画面も同じ入口を使う
  assert.match(SRC, /signInWithPopup\(auth, googleProvider\(GoogleAuthProvider\)\)/);
  assert.doesNotMatch(SRC, /new GoogleAuthProvider\(\)/);
});

test("入り直す：その場でアカウント選びつきのログインを始める（ログアウトはしない）", async () => {
  const calls = [];
  const auth = { name: "a" };
  await relogin({
    auth,
    GoogleAuthProvider: FakeProvider,
    signInWithPopup: async (a, p) => { calls.push(["in", a, p.params]); },
    signOut: async (a) => { calls.push(["out", a]); },
  });
  assert.deepEqual(calls, [["in", auth, { prompt: "select_account" }]]);
});

test("入り直す：窓が開けない・閉じたときはログアウトしてログインの画面へ", async () => {
  const calls = [];
  const auth = {};
  await relogin({
    auth,
    GoogleAuthProvider: FakeProvider,
    signInWithPopup: async () => { calls.push("in"); throw Object.assign(new Error("x"), { code: "auth/popup-blocked" }); },
    signOut: async (a) => { calls.push(a === auth ? "out" : "?"); },
  });
  assert.deepEqual(calls, ["in", "out"]);
});

test("入っているメールアドレスを出す", () => {
  assert.equal(currentEmail({ email: "someone@example.com" }), "someone@example.com");
  assert.equal(currentEmail({ email: null }), "");
  assert.equal(currentEmail(null), "");
  assert.match(noAccessSrc, /入っているアカウント：\{email\}/);
  assert.match(SRC, /setEmail\(currentEmail\(user\)\)/);
  assert.match(SRC, /<NoAccess auth=\{auth\} email=\{email\}/);
});

test("「別のアカウントで入り直す」の押す所があり、relogin を呼ぶ・マイページへの道も残す", () => {
  assert.match(noAccessSrc, /<button type="button" onClick=\{\(\) => relogin\([^)]*\)\}[^>]*>別のアカウントで入り直す<\/button>/);
  assert.match(noAccessSrc, /<a href=\{MYPAGE_URL\}[^>]*>マイページへ<\/a>/);
  assert.match(SRC, /MYPAGE_URL = "https:\/\/lab\.shia2n\.jp\/app"/);
});

test("390px で崩れない：横にはみ出さない・押す所 44px 以上・字 12px 以上", () => {
  const { box, email, button } = NO_ACCESS_STYLE;
  assert.equal(box.width, "100%");
  assert.equal(box.boxSizing, "border-box");
  assert.ok(box.maxWidth <= 420);
  assert.equal(email.maxWidth, "100%");
  assert.equal(email.overflowWrap, "anywhere"); // 長いメールでも折り返す
  assert.ok(email.fontSize >= 12);
  assert.ok(button.minHeight >= 44);
  assert.equal(button.width, "100%");
  assert.ok(button.maxWidth <= 390 - 24 * 2); // 外の余白 24px を引いても入る
  assert.ok(button.fontSize >= 12);
  // 両方のボタンがこの形を使う
  assert.equal((noAccessSrc.match(/\.\.\.S\.button/g) || []).length, 2);
  // NoAccess の中の字はどれも 12px 以上
  for (const m of noAccessSrc.matchAll(/fontSize: (\d+)/g)) assert.ok(Number(m[1]) >= 12, m[0]);
});

test("ほかの住所へ自動で飛ばない（ポータルへの送り・時間で動く処理が無い）", () => {
  assert.doesNotMatch(SRC, /location\.(href|replace|assign)/);
  assert.doesNotMatch(SRC, /setTimeout|setInterval/);
  assert.doesNotMatch(SRC, /portal\.shia2n\.jp/);
});
