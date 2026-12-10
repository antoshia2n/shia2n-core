import { useState, useEffect } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, GoogleAuthProvider } from "firebase/auth";
import { T } from "../tokens.js";
import { solidBtn } from "../styles.js";
import { passesGate } from "./access-rule.js";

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

  useEffect(() => {
    if (!appId) {
      console.error("[AuthGuard] appId is required");
      setState("error");
      return;
    }
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { setState("login"); return; }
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
    return unsub;
  }, [appId]);

  if (state === "loading") return <Loading />;
  if (state === "ok")      return children;
  if (state === "denied")  return <NoAccess auth={auth} appName={appName ?? appId} />;
  return <LoginScreen appName={appName ?? appId} isError={state === "error"} />;
  };
}

function NoAccess({ auth, appName }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: T.bg, padding: 24 }}>
      <div role="alert" style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 14, maxWidth: 420 }}>
        <div style={{ fontWeight: 800, fontSize: 22, letterSpacing: -0.5 }}>{appName}</div>
        <div style={{ fontSize: 15, lineHeight: 1.7 }}>このアプリを使う許可がありません。</div>
        <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.7 }}>会員の方は、マイページから使えるアプリを開いてください。</div>
        <a href={MYPAGE_URL} style={{ ...solidBtn(T.text), padding: "12px 24px", minHeight: 44, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>マイページへ</a>
        <button onClick={() => signOut(auth)} style={{ background: "none", border: "none", color: T.muted, fontSize: 13, textDecoration: "underline", cursor: "pointer", minHeight: 44 }}>別のアカウントで入り直す</button>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: T.bg, fontSize: 13, color: T.muted }}>
      読み込み中...
    </div>
  );
}

function LoginScreenBase({ auth, appName, isError }) {
  const [loading, setLoading] = useState(false);
  const signIn = async () => {
    setLoading(true);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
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
