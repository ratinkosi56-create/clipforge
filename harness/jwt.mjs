import { createHmac, timingSafeEqual } from "node:crypto";
const b64 = (b) => Buffer.from(b).toString("base64url");
export function sign(payload, secret) {
  const h = b64(JSON.stringify({ alg: "HS256", typ: "JWT" })), p = b64(JSON.stringify(payload));
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
}
export function verify(token, secret) {
  const [h, p, s] = String(token || "").split(".");
  if (!h || !p || !s) return null;
  const good = createHmac("sha256", secret).update(`${h}.${p}`).digest();
  let got; try { got = Buffer.from(s, "base64url"); } catch { return null; }
  if (got.length !== good.length || !timingSafeEqual(got, good)) return null;
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  if (claims.exp && claims.exp < Date.now() / 1000) return null;
  return claims;
}
