import crypto from "node:crypto";
export function telegramUser(data, token) {
  if (typeof data !== "string" || data.length > 8192) return null;
  const params = new URLSearchParams(data),
    hash = params.get("hash") || "";
  if (new Set(params.keys()).size !== params.size) return null;
  if (!/^[a-f0-9]{64}$/i.test(hash)) return null;
  const age = Date.now() / 1000 - Number(params.get("auth_date"));
  if (!Number.isFinite(age) || age < -60 || age > 3600) return null;
  params.delete("hash");
  const check = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = crypto
    .createHmac("sha256", "WebAppData")
    .update(token)
    .digest();
  const expected = crypto.createHmac("sha256", secret).update(check).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;
  try {
    const user = JSON.parse(params.get("user") || "null");
    return Number.isSafeInteger(user?.id) ? user : null;
  } catch {
    return null;
  }
}
