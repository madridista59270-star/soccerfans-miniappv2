import catalog from "../../../public/products.json";
import { handle } from "../../lib/orders.mjs";
export const runtime = "nodejs";
export function POST(req) {
  return handle(req, catalog);
}
