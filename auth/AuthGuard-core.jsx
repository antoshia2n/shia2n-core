import { useState, useEffect } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, GoogleAuthProvider } from "firebase/auth";
import { getRedirectResult, signInWithRedirect } from "firebase/auth";
import { mode, login, finishRedirect } from "./home-login.js";
import { T } from "../tokens.js";
import { solidBtn, ghostBtn } from "../styles.js";
import { passesGate } from "./access-rule.js";
import { googleProvider, relogin, currentEmail, NO_ACCESS_STYLE } from "./no-access.js";

// 2026-12-10 #254：権利が無い人はポータル（12/8 に閉じた）へ送らず、この画面で止める。道はマイページ（生徒の窓口・10/29 確定）へ 1 本だけ
export const MYPAGE_URL = "https://lab.shia2n.jp/app";

/* 2026-10-27 から入場は権利の表（門番の apps）で決める。ポータルの札（shell/app-access.js）はまだ Firestore の値で、別の便で直す */
async function checkAccess({ db, doc, getDoc }, user, appId) {
  const snap = await getDoc(doc(db, "users", user.uid));
  const role = snap.exists() ? snap.data().role : undefined;
  if (role === "admin") return true;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch("https://manager.shia2n.jp/gate/resolve", {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const body = await res.json().catch(() => ({}));
    return passesGate(role, body, appId);
  } catch {
    return false;
  }
}

/** 2026-11-03 1.13.0：Firebase の読み方を渡して作る形にした（今までの入口は auth/AuthGuard.jsx、軽い入口は auth/AuthGuard-lite.js）。動きは同じ */
export function createAuthGuard(fb) {
  const { auth } = fb;
  function LoginScreen(props) { return <LoginScreenBase auth={auth} {...props} />; }
  return function AuthGuard({ appId, appName, children }) {
  const [state, setState] = useState("loading");
  const [email, setEmail] = useState("");
  const [returnFailed, setReturnFailed] = useState(false);

  useEffect(() => {
    if (!appId) {
      console.error("[AuthGuard] appId is required");
      setState("error");
      return;
    }
    let active = true;
    finishRedirect(mode, auth, getRedirectResult).catch(() => {
      if (active) setReturnFailed(true);
    });
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { setEmail(""); setState("login"); return; }
      setEmail(currentEmail(user));
      try {
        const ok = await checkAccess(fb, user, appId);
        if (ok) {
          setState("ok");
        } else {
          setState("denied");
        }
      } catch (e) {
        console.error("[AuthGuard]", e);
        setState("error");
      }
    });
    return () => { active = false; unsub(); };
  }, [appId]);

  if (state === "loading") return <Loading />;
  if (state === "ok")      return children;
  if (state === "denied")  return <NoAccess auth={auth} email={email} appName={appName ?? appId} />;
  return <LoginScreen appName={appName ?? appId} isError={returnFailed || state === "error"} />;
  };
}

// 2026-12-18 スマホ対応④：入っているメールを出し、「別のアカウントで入り直す」で Google のアカウント選びを出す（ほかの住所へは自動で飛ばない）
export function NoAccess({ auth, email, appName }) {
  const reopen = (client, provider) => login(mode,
    () => signInWithPopup(client, provider), () => signInWithRedirect(client, provider));
  const S = NO_ACCESS_STYLE;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: T.bg, padding: 24, boxSizing: "border-box" }}>
      <div role="alert" style={{ ...S.box, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
        <div style={{ fontWeight: 800, fontSize: 22, letterSpacing: -0.5 }}>{appName}</div>
        <div style={{ fontSize: 15, lineHeight: 1.7 }}>このアプリを使う許可がありません。</div>
        {email && <div style={{ ...S.email, color: T.text }}>入っているアカウント：{email}</div>}
        <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.7 }}>会員の方は、マイページから使えるアプリを開いてください。ちがうアカウントで入っていたときは、入り直してください。</div>
        <a href={MYPAGE_URL} style={{ ...solidBtn(T.text), ...S.button, padding: "12px 24px", justifyContent: "center", textDecoration: "none" }}>マイページへ</a>
        <button type="button" onClick={() => relogin({ auth, signOut, signInWithPopup: reopen, GoogleAuthProvider })} style={{ ...ghostBtn, ...S.button, padding: "12px 24px", justifyContent: "center", color: T.text }}>別のアカウントで入り直す</button>
      </div>
    </div>
  );
}

export function Loading() {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: T.bg, fontSize: 13, color: T.muted }}>
      読み込み中...
    </div>
  );
}

export function LoginScreenBase({ auth, appName, isError }) {
  const [loading, setLoading] = useState(false);
  const signIn = async () => {
    setLoading(true);
    try {
      await login(mode, () => signInWithPopup(auth, googleProvider(GoogleAuthProvider)),
        () => signInWithRedirect(auth, googleProvider(GoogleAuthProvider)));
    } catch {
      setLoading(false);
    }
  };
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: T.bg }}>
      <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
        <div style={{ fontWeight: 800, fontSize: 22, letterSpacing: -0.5 }}>{appName}</div>
        {isError && <div style={{ fontSize: 12, color: T.red }}>エラーが発生しました。再度お試しください。</div>}
        <button onClick={signIn} disabled={loading} style={{ ...solidBtn(T.text), opacity: loading ? 0.6 : 1, padding: "10px 24px" }}>
          {loading ? "ログイン中..." : "Googleでログイン"}
        </button>
      </div>
    </div>
  );
}
