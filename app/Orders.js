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
function SupplierCatalogue() {
  const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[group,setGroup]=useState(""),[data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function load(page=0,q=query,g=group){
    setBusy(true);setError("");
    try {
      const response=await fetch("/api/supplier-catalogue",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({initData:window.Telegram.WebApp.initData,q,group:g,page})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||"Catalogue indisponible");
      setData(result);
    } catch(e){setError(e.message);setData(null);} finally{setBusy(false);}
  }
  return <section className="sfOrderInfo">
    <h3>Catalogue fournisseur · Prévisualisation</h3>
    <p>Références privées en attente de vérification. Non disponibles à la vente.</p>
    <button disabled={busy} onClick={()=>{if(open)setOpen(false);else{setOpen(true);load();}}}>{open?"Fermer le catalogue":"Consulter le catalogue"}</button>
    {open&&<>
      <form onSubmit={e=>{e.preventDefault();load(0);}}>
        <label>Rechercher un club, une saison ou une version
          <input value={query} maxLength={100} onChange={e=>setQuery(e.target.value)} placeholder="Real Madrid, 2026/27…"/>
        </label>
        <label>Championnat / groupe
          <select value={group} onChange={e=>{setGroup(e.target.value);load(0,query,e.target.value);}} disabled={busy}>
            <option value="">Tous les groupes</option>
            {(data?.groups||[]).filter(g=>g.name).map(g=><option key={g.name} value={g.name}>{g.name} ({g.count})</option>)}
          </select>
        </label>
        <button disabled={busy}>Rechercher</button>
      </form>
      {busy&&<p>Chargement…</p>}
      {error&&<p role="alert">{error}</p>}
      {data&&<>
        <p><strong>{data.total.toLocaleString("fr-FR")} références</strong> · Page {data.page+1} / {Math.max(1,Math.ceil(data.total/data.pageSize))}</p>
        {data.items.map(p=><article className="sfOrderInfo" key={p.id}>
          <strong>{p.title}</strong>
          <p>{[p.team,p.championship,p.season,p.kit,p.version].filter(Boolean).join(" · ")}</p>
          <p>{p.proposed_price==null?"Tarif à définir":Number(p.proposed_price).toLocaleString("fr-FR",{style:"currency",currency:"EUR"})+" (indicatif)"}</p>
          <small>{p.id} · Non publié</small>
        </article>)}
        <button disabled={busy||data.page===0} onClick={()=>load(data.page-1)}>Précédent</button>
        <button disabled={busy||(data.page+1)*data.pageSize>=data.total} onClick={()=>load(data.page+1)}>Suivant</button>
      </>}
    </>}
  </section>;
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
          <SupplierCatalogue/>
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
