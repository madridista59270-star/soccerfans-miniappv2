import { telegramUser } from "../../lib/auth.mjs";
export async function POST(req) {
  const token = process.env.V3_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN;
  const body = await req.json().catch(() => null);
  const user = token && telegramUser(body?.initData, token);
  return Response.json(user ? { ok: true, user } : { ok: false }, {
    status: user ? 200 : 401,
  });
}
