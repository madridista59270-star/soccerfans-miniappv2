import postgres from "postgres";
import { telegramUser } from "../../lib/auth.mjs";

export const runtime = "nodejs";
let sql;
const reply = (data,status=200) => Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(req) {
  if(process.env.VERCEL_ENV !== "preview") return reply({error:"Catalogue fournisseur réservé à la prévisualisation."},404);
  const {V3_DATABASE_URL,V3_BOT_TOKEN,V3_ADMIN_IDS}=process.env;
  if(!V3_DATABASE_URL || !V3_BOT_TOKEN || !V3_ADMIN_IDS) return reply({error:"Service non configuré."},503);
  let body;
  try {body=await req.json();} catch {return reply({error:"Requête invalide."},400);}
  const user=telegramUser(body?.initData,V3_BOT_TOKEN);
  if(!user || !V3_ADMIN_IDS.split(",").map(x=>x.trim()).includes(String(user.id))) return reply({error:"Accès administrateur requis."},403);
  const q=typeof body.q==="string"?body.q.trim().slice(0,100):"";
  const group=typeof body.group==="string"?body.group.trim().slice(0,150):"";
  const page=Number.isSafeInteger(body.page)?Math.max(0,Math.min(200,body.page)):0;
  try {
    sql ??= postgres(V3_DATABASE_URL,{prepare:false,max:2,idle_timeout:15,connect_timeout:6,ssl:"verify-full"});
    const groups=await sql`select coalesce(group_name,'') as name,count(*)::int as count from sf_preview.supplier_catalogue group by group_name order by name`;
    const conditions=sql`where (${group}='' or group_name=${group}) and (${q}='' or strpos(lower(concat_ws(' ',title,team,season,championship,kit,version)),lower(${q}))>0)`;
    const [stats]=await sql`select count(*)::int as total from sf_preview.supplier_catalogue ${conditions}`;
    const items=await sql`select id,title,group_name,championship,team,season,kit,version,proposed_price,review_status from sf_preview.supplier_catalogue ${conditions} order by group_name,team,season desc,title,id limit 40 offset ${page*40}`;
    return reply({items,groups,total:stats.total,page,pageSize:40});
  } catch {
    return reply({error:"Connexion au catalogue fournisseur indisponible."},503);
  }
}
