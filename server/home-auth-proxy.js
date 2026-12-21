// Pages Functions /__/auth/* and /__/firebase/* only. Trusted config at build time.
export function makeAuthProxy(domain, fetchImpl = fetch) {
  if (!/^[a-z0-9-]+\.firebaseapp\.com$/.test(domain)) throw new Error("Invalid Firebase domain");
  return async ({ request }) => {
    const url = new URL(request.url);
    if (!/^\/__\/(auth|firebase)\//.test(url.pathname)) return new Response(null,{status:404});
    if (!["GET","HEAD","POST"].includes(request.method)) return new Response(null,{status:405});
    const headers = new Headers();
    for (const key of ["content-type","accept","accept-language","user-agent","origin"]) {
      if (request.headers.has(key)) headers.set(key, request.headers.get(key));
    }
    const res = await fetchImpl("https://" + domain + url.pathname + url.search, {
      method:request.method, headers, redirect:"manual",
      body:request.method === "POST" ? request.body : undefined
    });
    const output = new Headers(res.headers);
    output.delete("set-cookie");
    return new Response(res.body,{status:res.status,statusText:res.statusText,headers:output});
  };
}
