"use client";
import { useEffect, useState } from "react";
const labels = {
  pending: "À valider",
  approved: "En attente de paiement",
  paid: "Payée",
  shipped: "Expédiée",
  delivered: "Livrée",
  rejected: "Refusée",
};
const money = (c) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(
    c / 100,
  );
async function post(data) {
  const response = await fetch("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...data,
      initData: window.Telegram.WebApp.initData,
    }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
export default function Orders() {
  const [admin, setAdmin] = useState(false),
    [manage, setManage] = useState(false),
    [orders, setOrders] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("");
  async function refresh(mode, change) {
    setBusy(true);
    setError("");
    try {
      if (change) await post(change);
      const data = await post({ action: mode ? "admin" : "mine" });
      if (!mode) setAdmin(data.admin);
      setOrders(data.orders);
      setManage(mode);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    refresh(false);
  }, []);
  const paid = orders.filter((x) =>
    ["paid", "shipped", "delivered"].includes(x.status),
  );
  const revenue = paid.reduce((s, x) => s + x.details.total, 0);
  return (
    <section className="desk">
      <h3>{manage ? "Administration" : "Mes commandes"}</h3>
      <button disabled={busy} onClick={() => refresh(manage)}>
        Actualiser
      </button>
      {admin && (
        <button
          disabled={busy}
          onClick={() => {
            setFilter("");
            refresh(!manage);
          }}
        >
          {manage ? "Mes commandes" : "Administration"}
        </button>
      )}
      {manage && (
        <>
          <div className="metrics">
            <div>
              Encaissé<b>{money(revenue)}</b>
            </div>
            <div>
              Ventes<b>{paid.length}</b>
            </div>
            <div>
              Panier moyen
              <b>{money(paid.length ? revenue / paid.length : 0)}</b>
            </div>
          </div>
          <select
            aria-label="État des commandes"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">Tous les statuts</option>
            {Object.entries(labels).map(([v, n]) => (
              <option key={v} value={v}>
                {n} ({orders.filter((o) => o.status === v).length})
              </option>
            ))}
          </select>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p>Chargement…</p>
      ) : (
        !orders.length && !error && <p>Aucune commande</p>
      )}
      {orders
        .filter((o) => !filter || o.status === filter)
        .map((o) => {
          const change = (status, value) =>
            refresh(true, { action: "update", status, value, ref: o.ref });
          return (
            <article key={o.ref} className="sfOrderInfo">
              <small>
                {new Date(o.created).toLocaleString("fr-FR")} · {o.ref}
              </small>
              <h4>
                {labels[o.status]} · {money(o.details.total)}
              </h4>
              {manage && (
                <p>
                  Telegram · {o.username ? "@" + o.username + " · " : ""}
                  {o.buyer}
                </p>
              )}
              {o.details.lines.map((l, i) => (
                <p key={i}>
                  {l.qty} × {l.name} · {l.version} · {l.size} · {l.printing} ·{" "}
                  {money(l.unit * l.qty)}
                </p>
              ))}
              <small>
                Remise {money(o.details.discount)} · Livraison{" "}
                {money(o.details.shipping)}
              </small>
              {o.status === "approved" && (
                <p>
                  <a href={o.paypal} target="_blank" rel="noopener noreferrer">
                    Ouvrir la facture PayPal ↗
                  </a>
                </p>
              )}
              {o.tracking && <p>Suivi colis · {o.tracking}</p>}
              {manage && (
                <fieldset disabled={busy}>
                  {!o.notified && (
                    <button
                      onClick={() =>
                        refresh(true, {
                          action: "retry",
                          ref: o.ref,
                          status: o.status,
                        })
                      }
                    >
                      Relancer la notification Telegram
                    </button>
                  )}
                  {["pending", "paid"].includes(o.status) && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        change(
                          o.status === "pending" ? "approved" : "shipped",
                          e.target.elements.valueField.value,
                        );
                      }}
                    >
                      <label>
                        {o.status === "pending"
                          ? "Vérifie le montant et le destinataire de la facture PayPal commerciale"
                          : "Transporteur et numéro de suivi"}
                        <input
                          name="valueField"
                          required
                          type={o.status === "pending" ? "url" : "text"}
                          placeholder={
                            o.status === "pending"
                              ? "https://www.paypal.com/invoice/p/…"
                              : "Colissimo 123…"
                          }
                        />
                      </label>
                      <button>
                        {o.status === "pending"
                          ? "Valider et envoyer la facture"
                          : "Confirmer l’expédition"}
                      </button>
                    </form>
                  )}
                  {["pending", "approved"].includes(o.status) && (
                    <button
                      onClick={() =>
                        confirm(
                          "Refuser la commande ? Si une facture existe, annule-la dans PayPal avant de poursuivre.",
                        ) && change("rejected")
                      }
                    >
                      Refuser
                    </button>
                  )}
                  {o.status === "approved" && (
                    <button
                      onClick={() =>
                        confirm(
                          "As-tu vérifié la réception de " +
                            money(o.details.total) +
                            " dans PayPal ?",
                        ) && change("paid")
                      }
                    >
                      Confirmer le paiement
                    </button>
                  )}
                  {o.status === "shipped" && (
                    <button
                      onClick={() =>
                        confirm("Livraison vérifiée ?") && change("delivered")
                      }
                    >
                      Confirmer la livraison
                    </button>
                  )}
                </fieldset>
              )}
            </article>
          );
        })}
    </section>
  );
}
