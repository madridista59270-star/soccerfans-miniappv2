import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import catalog from "./public/products.json" with { type: "json" };
import { handle } from "./app/lib/orders.mjs";
import { quote } from "./app/lib/order-pricing.mjs";
let count = 0;
for (const p of catalog)
  for (const [version, price] of Object.entries(
    p.versions || { [p.version]: p.price },
  )) {
    const item = {
      id: p.id,
      version,
      size: version === "Enfant" ? "16" : "M",
      qty: 1,
    };
    assert.equal(quote(catalog, [item]).subtotal, price * 100);
    count++;
  }
console.log(catalog.length, "produits,", count, "tarifs");
const items = [{ id: catalog[0].id, version: "Fan", size: "M", qty: 1 }];
assert.equal(quote(catalog, items, "WELCOME10").total, 3740);
assert.equal(
  quote(catalog, [{ ...items[0], qty: 3, printing: "Test" }]).total,
  11400,
);
for (const invalid of [
  { qty: 0 },
  { qty: 11 },
  { version: "Fake" },
  { size: "0" },
])
  assert.throws(() => quote(catalog, [{ ...items[0], ...invalid }]));
if (!process.env.SF_LOCAL_TEST) process.exit(0);
Object.assign(process.env, {
  V3_BOT_TOKEN: "test",
  V3_ADMIN_IDS: "42",
  V3_ADMIN_CHAT_ID: "43",
  V3_DATABASE_URL: "postgres://postgres@127.0.0.1:55439/postgres",
});
const id = Date.now(),
  messages = [];
function sign(id, time = Math.floor(Date.now() / 1000)) {
  const user = JSON.stringify({ id });
  const secret = createHmac("sha256", "WebAppData").update("test").digest();
  return new URLSearchParams({
    auth_date: time,
    user,
    hash: createHmac("sha256", secret)
      .update(`auth_date=${time}\nuser=${user}`)
      .digest("hex"),
  }).toString();
}
async function call(id, data, expected = 200) {
  const result = await handle(
    new Request("http://localhost/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: sign(id), ...data }),
    }),
    catalog,
    async (_, opts) => {
      messages.push(JSON.parse(opts.body));
      return Response.json({ ok: true });
    },
  );
  const body = await result.json();
  assert.equal(result.status, expected, JSON.stringify([data, body]));
  return body;
}
const data = { action: "create", items, total: 4090, request: randomUUID() };
await call(id, { ...data, initData: sign(id, 1) }, 401);
await call(id, { ...data, initData: sign(id) + "x" }, 401);
await call(id, { ...data, total: 1 }, 409);
const [{ reference: ref }, other] = await Promise.all([
  call(id, data),
  call(id, data),
]);
assert.equal(other.reference, ref);
assert.equal(messages.length, 1);
assert.equal((await call(id + 1, { action: "mine" })).orders.length, 0);
await call(id, { action: "admin" }, 403);
const update = { action: "update", status: "paid", ref };
await call(id, update, 403);
await call(42, update, 409);
await call(
  42,
  {
    ...update,
    status: "approved",
    value: "https://paypal.com.example.org/invoice/p/TEST",
  },
  400,
);
await call(42, {
  ...update,
  status: "approved",
  value: "https://www.paypal.com/invoice/p/TEST",
});
await call(42, update);
await call(42, update, 409);
await call(42, { ...update, status: "shipped", value: "Colissimo TEST123" });
await call(42, { ...update, status: "delivered" });
const order = (await call(42, { action: "admin" })).orders.find(
  (x) => x.ref === ref,
);
assert.equal(order.history.length, 4);
assert.equal(order.tracking, "Colissimo TEST123");
assert.equal(order.status, "delivered");
assert.equal(order.notified, true);
assert.deepEqual(
  messages.map((x) => x.chat_id),
  ["43", ...Array(4).fill(String(id))],
);
console.log("Parcours complet OK");
process.exit(0);
