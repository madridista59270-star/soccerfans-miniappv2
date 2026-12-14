import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { telegramUser } from "./auth.mjs";
import { quote } from "./order-pricing.mjs";
let connection;
const schema = process.env.VERCEL_ENV === "production" ? "sf_live" : "sf_preview";
async function database() {
  const sql = postgres(process.env.V3_DATABASE_URL, {
    prepare: false,
    max: 2,
    idle_timeout: 15,
    connect_timeout: 6,
    ssl: process.env.VERCEL ? "verify-full" : undefined,
  });
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(381765)`;
    await tx`create schema if not exists ${tx(schema)}`;
    await tx`create table if not exists ${tx(schema)}.orders(
ref text primary key, buyer text not null, username text, request uuid not null,
created timestamptz default now(), details jsonb not null, status text default 'pending',
paypal text, tracking text, notified boolean default false, history jsonb default '[]',
unique(buyer,request))`;
  });
  return sql;
}
const reply = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error, status = 400) => reply({ error }, status);
const transitions = {
  pending: ["approved", "rejected"],
  approved: ["paid", "rejected"],
  paid: ["shipped"],
  shipped: ["delivered"],
};
function invoice(link) {
  try {
    const u = new URL(link);
    return ["www.paypal.com", "paypal.com"].includes(u.host) &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^\/invoice\/(p|s)\/[a-z0-9-]+\/?$/i.test(u.pathname)
      ? u.href
      : null;
  } catch {
    return null;
  }
}
async function notify(sql, row, send) {
  const { ref, status, details, buyer, username, paypal, tracking } = row;
  const message = {
    pending: `Nouvelle commande • ${username ? "@" + username : buyer} • À valider dans Compte → Administration`,
    approved: "Commande validée. Facture commerciale PayPal : " + paypal,
    paid: "Paiement confirmé par le vendeur.",
    rejected: "Commande refusée. Contactez le vendeur si nécessaire.",
    shipped: "Colis expédié. Suivi : " + tracking,
    delivered: "Livraison confirmée.",
  }[status];
  try {
    const result = await send(
      "https://api.telegram.org/bot" +
        process.env.V3_BOT_TOKEN +
        "/sendMessage",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: status === "pending" ? process.env.V3_ADMIN_CHAT_ID : buyer,
          text: `SoccerFans • ${ref} • ${(details.total / 100).toFixed(2)} €\n${message}`,
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (result.ok && (await result.json()).ok)
      await sql`update ${sql(schema)}.orders set notified=true where ref=${ref} and status=${status}`;
  } catch {
    /* Le vendeur peut relancer depuis le tableau de bord. */
  }
}
export async function handle(req, catalog, send = fetch) {
  const { V3_DATABASE_URL, V3_ADMIN_IDS, V3_BOT_TOKEN, V3_ADMIN_CHAT_ID } =
    process.env;
  if (
    !V3_DATABASE_URL ||
    !V3_ADMIN_IDS ||
    !V3_BOT_TOKEN ||
    !V3_ADMIN_CHAT_ID
  )
    return fail("Commandes désactivées sur cet environnement.", 503);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Format invalide", 415);
  let body;
  try {
    const raw = await req.text();
    if (raw.length > 32000) return fail("Panier trop volumineux", 413);
    body = JSON.parse(raw);
  } catch {
    return fail("Format invalide");
  }
  const user = telegramUser(body?.initData, V3_BOT_TOKEN);
  if (!user) return fail("Rouvre la boutique dans Telegram.", 401);
  const buyer = String(user.id),
    admin = V3_ADMIN_IDS.split(",")
      .map((x) => x.trim())
      .includes(buyer);
  const { action, ref, status, value, request } = body;
  if (action !== "mine" && action !== "create" && !admin)
    return fail("Accès refusé", 403);
  try {
    const sql = await (connection ??= database().catch((e) => {
      connection = null;
      throw e;
    }));
    if (action === "mine")
      return reply({
        admin,
        orders:
          await sql`select ref,created,status,details,paypal,tracking from ${sql(schema)}.orders where buyer=${buyer} order by created desc`,
      });
    if (action === "admin")
      return reply({
        orders:
          await sql`select * from ${sql(schema)}.orders order by created desc`,
      });
    if (action === "create") {
      if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(request))
        return fail("Référence invalide");
      let details;
      try {
        details = quote(catalog, body.items, body.promo);
      } catch {
        return fail("Vérifie les tailles et articles du panier.");
      }
      if (details.total !== body.total)
        return fail("Tarif modifié. Actualise ton panier.", 409);
      const order = await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${buyer}))`;
        const [existing] =
          await tx`select * from ${sql(schema)}.orders where buyer=${buyer} and request=${request}`;
        if (existing) return { existing };
        const [count] =
          await tx`select count(*) as n from ${sql(schema)}.orders where buyer=${buyer} and created>now()-interval '10 minutes'`;
        if (+count.n >= 5) return {};
        const [row] =
          await tx`insert into ${sql(schema)}.orders(ref,buyer,username,request,details) values(${"SF-" + randomUUID().slice(0, 13).toUpperCase()},${buyer},${user.username || null},${request},${tx.json(details)}) returning *`;
        return { row };
      });
      const row = order.row || order.existing;
      if (!row) return fail("Trop de demandes. Réessaie dans 10 minutes.", 429);
      if (order.row) await notify(sql, row, send);
      return reply({ reference: row.ref, total: row.details.total / 100 });
    }
    if (typeof ref !== "string" || typeof status !== "string")
      return fail("Action invalide");
    if (action === "retry") {
      const [row] =
        await sql`select * from ${sql(schema)}.orders where ref=${ref} and status=${status} and not notified`;
      if (!row) return fail("Actualise les commandes.", 409);
      await notify(sql, row, send);
      return reply({ ok: true });
    }
    if (action !== "update") return fail("Action inconnue");
    const from = Object.keys(transitions).filter((k) =>
      transitions[k].includes(status),
    );
    const paypal = status === "approved" ? invoice(value) : null;
    const tracking = status === "shipped" ? String(value || "").trim() : null;
    if (status === "approved" && !paypal)
      return fail(
        "Utilise un lien de facture www.paypal.com/invoice/p/… ou /invoice/s/…",
      );
    if (status === "shipped" && !/^[\p{L}0-9 ._-]{4,90}$/u.test(tracking))
      return fail("Indique le transporteur et le numéro de suivi.");
    const [row] =
      await sql`update ${sql(schema)}.orders set status=${status},notified=false,
paypal=case when ${status}::text='rejected' then null else coalesce(${paypal},paypal) end,
tracking=coalesce(${tracking},tracking),history=history||${sql.json([{ by: buyer, status, at: new Date().toISOString() }])}
where ref=${ref} and status=any(${from}::text[]) returning *`;
    if (!row)
      return fail("Transition impossible. Actualise les commandes.", 409);
    await notify(sql, row, send);
    return reply({ ok: true });
  } catch {
    return fail(
      "Service temporairement indisponible. Réessaie avec le même panier.",
      503,
    );
  }
}
