// 権利が無い画面（NoAccess）とログインの、試験できる部分（2026-12-18 スマホ対応④・TaskMaster #53 と同じ形）
// Firebase は読まない。使う関数は呼ぶ側（auth/AuthGuard-core.jsx）から渡す

// ログインのたびに Google のアカウント選びを出す（前に使った別の Gmail が勝手に選ばれないように）
export const GOOGLE_PARAMS = { prompt: "select_account" };

// アカウント選びつきの Google の入口を作る
export function googleProvider(GoogleAuthProvider) {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters(GOOGLE_PARAMS);
  return provider;
}

// 別のアカウントで入り直す：押したその場でアカウント選びつきのログインを始める
// （先に出る処理を待つと、iPhone の Safari などで別の窓が止められるため。入り直せば前のアカウントからは出る）。
// 窓が開けない・閉じたときは、ログアウトしてログインの画面へ戻す（そこでもアカウント選びが出る）
export function relogin({ auth, signOut, signInWithPopup, GoogleAuthProvider }) {
  return signInWithPopup(auth, googleProvider(GoogleAuthProvider)).catch(() => signOut(auth));
}

// いま入っているメールアドレス（無ければ空）
export function currentEmail(user) {
  return (user && typeof user.email === "string") ? user.email : "";
}

// 390px の幅で崩れない並べ方（決まり 8〜14：横にはみ出さない・押す所 44px 以上・字 12px 以上）
export const NO_ACCESS_STYLE = {
  box: { width: "100%", maxWidth: 420, boxSizing: "border-box" },
  email: { fontSize: 13, lineHeight: 1.6, maxWidth: "100%", overflowWrap: "anywhere", wordBreak: "break-all" },
  button: { minHeight: 44, width: "100%", maxWidth: 320, boxSizing: "border-box", fontSize: 14 },
};
