// TaskMaster src/lib/authMode.js + src/App.jsx. A build-time opt-in only.
export function isStandalone(win) {
  try {
    if (win?.matchMedia?.("(display-mode: standalone)").matches) return true;
  } catch { /* older Safari */ }
  return win?.navigator?.standalone === true;
}

export function isFramed(win) {
  try { return !win || win.self !== win.top; } catch { return true; }
}

export function homeMode(win, host, fallback) {
  const enabled = !!host && win?.location?.hostname === host &&
    win.location.protocol === "https:" && !win.location.port && !isFramed(win);
  const redirect = enabled && isStandalone(win);
  return { enabled, redirect, domain: redirect ? host : fallback };
}

export const mode = homeMode(globalThis.window, import.meta.env?.VITE_HOME_AUTH_HOST,
  import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN);

export async function login(plan, popup, redirect) {
  if (plan.redirect) return redirect();
  try { return await popup(); }
  catch (e) {
    if (!plan.enabled || !["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(e?.code)) throw e;
    return redirect();
  }
}

// StrictMode can mount a guard twice. Retrieve the return once per Auth.
const returns = new WeakMap();
export function finishRedirect(plan, auth, getResult) {
  if (!plan.enabled) return Promise.resolve(null);
  if (!returns.has(auth)) returns.set(auth, Promise.resolve().then(() => getResult(auth)));
  return returns.get(auth);
}
