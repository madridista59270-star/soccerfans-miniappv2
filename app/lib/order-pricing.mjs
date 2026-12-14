export function quote(catalog, items, promo = "") {
  if (!Array.isArray(items) || !items.length || items.length > 30)
    throw Error("Panier invalide.");
  const products = new Map(catalog.map((p) => [String(p.id), p]));
  let subtotal = 0;
  const lines = items.map((i) => {
    const p = products.get(String(i.id));
    if (!p) throw Error("Un article ne figure plus au catalogue.");
    const version = String(i.version || "");
    const price =
      p.versions?.[version] ??
      ((!p.versions || !Object.keys(p.versions).length) && p.version === version
        ? p.price
        : undefined);
    if (!Number.isFinite(price) || price <= 0)
      throw Error("Version ou prix indisponible.");
    const size = String(i.size || "");
    const kids =
      version === "Enfant" ||
      (Object.keys(p.versions || {}).length <= 1 &&
        (p.cat === "Enfant" ||
          p.version === "Enfant" ||
          /\b(kids?|youth|junior|enfant)\b/i.test(
            `${p.name} ${p.source_title || ""}`,
          )));
    const sizes =
      Array.isArray(p.sizes) && p.sizes.length
        ? p.sizes.map(String)
        : kids
          ? ["16", "18", "20", "22", "24", "26", "28"]
          : ["S", "M", "L", "XL", "XXL"];
    if (!sizes.includes(size)) throw Error("Taille indisponible.");
    const qty = Number(i.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 10)
      throw Error("Quantité invalide.");
    const printing = String(i.printing || "")
      .trim()
      .replace(/[\r\n\t]/g, " ");
    if (printing.length > 30) throw Error("Flocage trop long.");
    const unit =
      Math.round(price * 100) + (printing && printing !== "Aucun" ? 300 : 0);
    subtotal += unit * qty;
    return { id: p.id, name: p.name, version, size, qty, printing, unit };
  });
  const discount =
    String(promo).trim().toUpperCase() === "WELCOME10"
      ? Math.round(subtotal * 0.1)
      : 0;
  const shipping = subtotal >= 10000 ? 0 : 590;
  return {
    lines,
    subtotal,
    discount,
    shipping,
    total: subtotal - discount + shipping,
  };
}
