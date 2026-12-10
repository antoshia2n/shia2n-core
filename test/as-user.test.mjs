// #254（2026-12-10）：本人の印で入る形（asUser）。管理者の鍵を Supabase へ送らないこと・本人のトークンを渡すこと
import test from "node:test";
import assert from "node:assert/strict";
import { createDbGateway } from "../server/db-gateway.js";
import { createStorageGateway } from "../server/storage-gateway.js";
import { resolveWorkspaceOwnerAsUser, listWorkspacesAsUser, clearWorkspaceCache } from "../server/workspace.js";

const WS = "ws_" + "c".repeat(32);
const env = { SUPABASE_URL: "https://sb.example", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_MUSTNOTLEAK", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", FIREBASE_PROJECT_ID: "proj" };

async function makeSigner() {
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const kid = "u" + Math.random().toString(36).slice(2);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid };
  const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
  const sign = async sub => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: "RS256", kid }), pay = b64({ sub, aud: "proj", iss: "https://securetoken.google.com/proj", exp: now + 600, iat: now, role: "authenticated" });
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(`${head}.${pay}`));
    return `${head}.${pay}.${Buffer.from(sig).toString("base64url")}`;
  };
  return { jwk, sign };
}

// 出入り口は Google の鍵の一覧を覚えるので、試しの鍵は 1 つを使い回す
let signer = null;
const getSigner = async () => (signer ??= await makeSigner());

function withFetch(jwk, handler) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => String(url).includes("googleapis.com") ? Response.json({ keys: [jwk] }) : handler(new URL(String(url)), init);
  return () => { globalThis.fetch = real; };
}
const hdr = (init, k) => new Headers(init.headers).get(k);

test("asUser：公開の鍵と本人のトークンで送り、管理者の鍵はどこにも出さない", async () => {
  const { jwk, sign } = await getSigner();
  const log = [];
  const restore = withFetch(jwk, (u, init) => { log.push({ u, init }); return Response.json([]); });
  try {
    const gw = createDbGateway({ asUser: true, tables: { xa_obs: { owner: "user_id" } } });
    const tok = await sign("guest");
    // upsert（on_conflict）でも、管理者の鍵での先読みをしない
    const res = await gw({ env, request: new Request("https://app.example/api/db/xa_obs?on_conflict=id", { method: "POST", body: JSON.stringify({ id: "1", user_id: "naoki" }), headers: { Authorization: `Bearer ${tok}`, "content-type": "application/json", prefer: "resolution=merge-duplicates" } }) });
    assert.equal(res.status, 200);
    assert.equal(log.length, 1);
    assert.equal(hdr(log[0].init, "apikey"), "sb_publishable_x");
    assert.equal(hdr(log[0].init, "authorization"), `Bearer ${tok}`);
    assert.equal(JSON.parse(log[0].init.body).user_id, "guest"); // 押印は二重の守りとして残る
    for (const l of log) assert.ok(!JSON.stringify([...new Headers(l.init.headers)]).includes("MUSTNOTLEAK"));
  } finally { restore(); }
});

test("asUser：公開の鍵が無ければ 500（管理者の鍵へ戻らない）", async () => {
  const { jwk, sign } = await getSigner();
  const restore = withFetch(jwk, () => Response.json([]));
  try {
    const gw = createDbGateway({ asUser: true, tables: { xa_obs: {} } });
    const res = await gw({ env: { ...env, SUPABASE_PUBLISHABLE_KEY: "" }, request: new Request("https://app.example/api/db/xa_obs", { headers: { Authorization: `Bearer ${await sign("a")}` } }) });
    assert.equal(res.status, 500);
  } finally { restore(); }
});

test("asUser：場所の確かめも本人のトークンで関数を呼ぶ", async () => {
  clearWorkspaceCache();
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url: String(url), init }); return Response.json(String(url).endsWith("/ws_my_list") ? [{ id: WS, name: "案件", role: "editor" }, { id: "bad", name: "x" }] : (JSON.parse(init.body).p_ws === WS ? "editor" : null)); };
  const req = h => new Request("https://app.example/api/db/xa_obs", { headers: h });
  assert.equal(await resolveWorkspaceOwnerAsUser({ uid: "g", token: "T", env, request: req({ "X-Workspace": WS }), fetchImpl }), WS);
  assert.equal(await resolveWorkspaceOwnerAsUser({ uid: "g", token: "T", env, request: req({}), fetchImpl }), "g");
  await assert.rejects(resolveWorkspaceOwnerAsUser({ uid: "g2", token: "T", env, request: req({ "X-Workspace": "ws_" + "d".repeat(32) }), fetchImpl }), e => e.status === 403);
  assert.deepEqual(await listWorkspacesAsUser({ env, token: "T", fetchImpl }), [{ id: WS, name: "案件", role: "editor" }]);
  for (const c of calls) { assert.equal(hdr(c.init, "authorization"), "Bearer T"); assert.equal(hdr(c.init, "apikey"), "sb_publishable_x"); }
});

test("asUser：置き場へも本人のトークンで置く", async () => {
  const { jwk, sign } = await getSigner();
  const log = [];
  const restore = withFetch(jwk, (u, init) => { log.push({ u, init }); return Response.json({ Key: "x" }); });
  try {
    const gw = createStorageGateway({ asUser: true, buckets: { "xa-shots": { prefix: "shots/" } } });
    const tok = await sign("guest");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const res = await gw({ env, request: new Request("https://app.example/api/storage/upload?bucket=xa-shots&name=a.png", { method: "POST", body: png, headers: { Authorization: `Bearer ${tok}` } }) });
    assert.equal(res.status, 200);
    assert.equal(hdr(log[0].init, "authorization"), `Bearer ${tok}`);
    assert.equal(hdr(log[0].init, "apikey"), "sb_publishable_x");
  } finally { restore(); }
});
