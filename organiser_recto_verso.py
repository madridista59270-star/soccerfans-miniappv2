#!/usr/bin/env python3
"""SoccerFans: propose recto/verso, validate visually, apply without deleting photos."""
import argparse, hashlib, json, os, re, shutil
from pathlib import Path
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
CAT = PUBLIC / "products.json"
REPORT = ROOT / "revue_photos_soccerfans.html"
EXTS = {".jpg", ".jpeg", ".png", ".webp"}
GROUP_RE = re.compile(r"^/products/([A-Za-z0-9_-]+)/[^/]+$")
PROMPTS = [
    "a product photograph of the full front view of a football jersey laid flat, collar sleeves and hem visible, front chest and team crest",
    "a product photograph of the full rear back view of a football jersey laid flat, collar sleeves and hem visible, back of shirt",
    "a close-up photo of a clothing hang tag, barcode, packaging, brand logo, fabric detail, label, size chart, or a cropped partial shirt",
    "a photograph of another object, shorts, a person, a collage, or an unclear view"
]

def digest():
    return hashlib.sha256(CAT.read_bytes()).hexdigest()

def load():
    items = json.loads(CAT.read_text(encoding="utf-8-sig"))
    if not isinstance(items, list): raise ValueError("Catalogue invalide")
    if len({str(p["id"]) for p in items}) != len(items): raise ValueError("Identifiants dupliques")
    return items

def candidates(urls, ids=()):
    paths = []
    folders = set()
    for x in urls:
        if not isinstance(x, str): continue
        u = urlsplit(x)
        if u.scheme or u.netloc: continue
        m = GROUP_RE.fullmatch(u.path)
        if m:
            folders.add(m.group(1))
            paths.append(u.path)
    folders.update(str(x) for x in ids if re.fullmatch(r"[A-Za-z0-9_-]+",str(x)))
    for folder in sorted(folders):
        d = PUBLIC / "products" / folder
        if d.is_dir():
            paths.extend("/products/"+folder+"/"+p.name for p in sorted(d.iterdir())
                         if p.is_file() and p.suffix.lower() in EXTS)
    seen=set(); result=[]
    for web in dict.fromkeys(paths):
        path=PUBLIC/web.lstrip("/")
        if not path.is_file() or path.suffix.lower() not in EXTS: continue
        if not path.resolve().is_relative_to(PUBLIC.resolve()): continue
        key=hashlib.sha256(path.read_bytes()).hexdigest()
        if key in seen: continue
        seen.add(key); result.append(web)
    return result

def groups(items):
    result=[]
    for p in items:
        pid=str(p["id"])
        if str(p.get("product_type","")).lower() in {"short","shorts"}: continue
        versions=p.get("versionImages")
        if isinstance(versions,dict) and versions:
            for v, urls in versions.items():
                ids=(p.get("versionProductIds") or {}).get(v,[])
                if not isinstance(ids,list): ids=[]
                result.append({"id":pid,"name":p.get("name",pid),"version":v,
                    "paths":candidates(urls if isinstance(urls,list) else [],ids)})
        else:
            result.append({"id":pid,"name":p.get("name",pid),"version":"",
                "paths":candidates([p.get("image"),*(p.get("images") or [])],[pid])})
    return result

def classify(paths,batch=16):
    import torch
    from PIL import Image, ImageOps
    from transformers import CLIPModel, CLIPProcessor
    model_id="openai/clip-vit-base-patch32"
    device="cuda" if torch.cuda.is_available() else "cpu"
    model=CLIPModel.from_pretrained(model_id).to(device).eval()
    processor=CLIPProcessor.from_pretrained(model_id)
    scores={}
    for i in range(0,len(paths),batch):
        images=[]; valid=[]
        for web in paths[i:i+batch]:
            try:
                with Image.open(PUBLIC/web.lstrip("/")) as im:
                    images.append(ImageOps.exif_transpose(im).convert("RGB"))
                valid.append(web)
            except (OSError,ValueError): pass
        if images:
            inputs=processor(text=PROMPTS,images=images,return_tensors="pt",padding=True)
            with torch.inference_mode():
                logits=model(**{k:v.to(device) for k,v in inputs.items()}).logits_per_image
                probs=logits.softmax(-1).cpu().tolist()
            scores.update(zip(valid,probs))
        print(f"Analyse {min(i+batch,len(paths))}/{len(paths)}",flush=True)
    return scores

def proposal(paths,scores):
    def best(k,options):
        eligible=[x for x in options if x in scores and scores[x][k]>=.72
                  and scores[x][k]-max(v for j,v in enumerate(scores[x]) if j!=k)>=.20]
        return max(eligible,key=lambda x:scores[x][k],default="")
    front=best(0,paths)
    back=best(1,[p for p in paths if front and p!=front and p.rsplit("/",1)[0]==front.rsplit("/",1)[0]])
    return front,back

def scan(ai=False):
    items=load(); gs=groups(items)
    paths=list(dict.fromkeys(x for g in gs for x in g["paths"]))
    scores=classify(paths) if ai and paths else {}
    for g in gs:
        g["front"],g["back"]=proposal(g["paths"],scores)
        g["scores"]={p:[round(v,2) for v in scores[p]] for p in g["paths"] if p in scores}
        g["urls"]={p:"public/"+quote(p.lstrip("/"),safe="/") for p in g["paths"]}
    data=json.dumps({"sha":digest(),"groups":gs},ensure_ascii=False).replace("<","\\u003c")
    REPORT.write_text(HTML.replace("__DATA__",data),encoding="utf-8")
    print(f"{len(items)} fiches, {len(gs)} galeries, {len(paths)} photos uniques par chemin.")
    print("Ouvrir",REPORT,"puis valider les vues et exporter le JSON de selection.")

def apply(file):
    items=load(); selection=json.loads(Path(file).read_text(encoding="utf-8-sig"))
    if selection.get("sha")!=digest(): raise ValueError("Catalogue modifie depuis la revue; relancer scan")
    gs=groups(items); lookup={(g["id"],g["version"]):g for g in gs}
    selected={}
    for s in selection["selections"]:
        key=(str(s["id"]),s["version"])
        if key in selected or key not in lookup: raise ValueError("Selection inconnue ou dupliquee")
        f,b=s["front"],s.get("back","")
        allowed=lookup[key]["paths"]
        if f not in allowed or (b and (b not in allowed or b==f)): raise ValueError("Photo invalide")
        selected[key]=[f]+([b] if b else [])
    byid={}
    for g in gs: byid.setdefault(g["id"],[]).append(g)
    n=0
    for p in items:
        pid=str(p["id"]); g=byid.get(pid,[])
        if not g or any((pid,x["version"]) not in selected for x in g): continue
        if g[0]["version"]:
            galleries={x["version"]:selected[(pid,x["version"])] for x in g}
            default=next((v for v in ("Fan","Player","Enfant") if v in galleries),next(iter(galleries)))
            p["versionImages"]=galleries
            p["images"]=galleries[default]
        else:
            p["images"]=selected[(pid,"")]
        p["image"]=p["images"][0]
        n+=1
    out=ROOT/"products_recto_verso.json"
    out.write_text(json.dumps(items,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"{n} fiches completes modifiees; {len(items)-n} inchangees. Aucun original supprime.")
    print("Resultat:",out)
    if n==0: print("Aucune fiche complete validee.")

HTML=r"""<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SoccerFans | Revue des photos</title>
<style>body{background:#090909;color:#eee;font:16px system-ui;margin:18px}button,input{font:inherit;padding:9px;border-radius:8px}button{background:#e5ba55;color:#111;cursor:pointer;border:0}img{width:100%;height:160px;object-fit:contain;background:#202020}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px}.tile{border:1px solid #444;padding:6px;border-radius:10px;overflow-wrap:anywhere}.front{border:3px solid #f4c542}.back{border:3px solid #64b5f6}.bar{position:sticky;top:0;background:#111;padding:12px;z-index:2;display:flex;flex-wrap:wrap;gap:8px}small{color:#aaa}h2{color:#e5ba55}label{display:block;padding:10px 0}</style>
<h1>SoccerFans — Recto / Verso</h1><p>Les propositions IA ne sont pas garanties. Vérifier chaque vue. Les fichiers d'origine restent intacts.</p>
<div class="bar"><input id="q" placeholder="Rechercher un maillot"><button id="prev">Précédent</button><button id="next">Suivant</button><button id="export">Exporter les sélections</button><span id="status"></span></div><main id="main"></main>
<script>const D=__DATA__;let i=0,visible=D.groups.map((_,j)=>j),S={};const K="sf-photo-"+D.sha;try{S=JSON.parse(localStorage.getItem(K)||"{}")}catch{};const $=id=>document.getElementById(id);const save=()=>{try{localStorage.setItem(K,JSON.stringify(S))}catch{}};function state(g){const k=g.id+"|"+g.version;return S[k]||(S[k]={id:g.id,version:g.version,front:g.front,back:g.back,approved:false})}function draw(){const root=$("main");root.replaceChildren();$("status").textContent=(visible.length?i+1:0)+"/"+visible.length+" • "+Object.values(S).filter(s=>s.approved).length+" validées";if(!visible.length)return;const g=D.groups[visible[i]],s=state(g);const h=document.createElement("h2");h.textContent=g.name+(g.version?" — "+g.version:"");root.append(h);const info=document.createElement("p");info.textContent="Recto : "+(s.front||"non choisi")+" | Verso : "+(s.back||"absent");root.append(info);const grid=document.createElement("div");grid.className="grid";g.paths.forEach(p=>{const box=document.createElement("div");box.className="tile"+(s.front===p?" front":"")+(s.back===p?" back":"");const img=document.createElement("img");img.src=g.urls[p];img.alt=p;box.append(img);const label=document.createElement("small");label.textContent=p.split("/").slice(-2).join("/");box.append(label);["front","back"].forEach(k=>{const b=document.createElement("button");b.textContent=k==="front"?"Recto":"Verso";b.onclick=()=>{if(s[k]===p)s[k]="";else {s[k]=p;const other=k==="front"?"back":"front";if(s[other]===p)s[other]=""}s.approved=false;save();draw()};box.append(b)});grid.append(box)});root.append(grid);const no=document.createElement("button");no.textContent="Aucun verso";no.onclick=()=>{s.back="";s.approved=false;save();draw()};root.append(no);const lab=document.createElement("label"),ck=document.createElement("input");ck.type="checkbox";ck.checked=s.approved;ck.disabled=!s.front;ck.onchange=()=>{s.approved=ck.checked;save();draw()};lab.append(ck,document.createTextNode(" J'ai vérifié : recto et verso exacts (ou verso absent)"));root.append(lab)}$("q").oninput=()=>{const q=$("q").value.toLowerCase();visible=D.groups.map((g,j)=>[g,j]).filter(([g])=>(g.name+" "+g.version+" "+g.id).toLowerCase().includes(q)).map(x=>x[1]);i=0;draw()};$("prev").onclick=()=>{i=Math.max(0,i-1);draw()};$("next").onclick=()=>{i=Math.min(Math.max(0,visible.length-1),i+1);draw()};$("export").onclick=()=>{const out={sha:D.sha,selections:Object.values(S).filter(s=>s.approved&&s.front)};const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)],{type:"application/json"}));a.download="selections_photos.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};draw();</script></html>"""

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="cmd",required=True)
    sc=sub.add_parser("scan");sc.add_argument("--ia",action="store_true")
    ap=sub.add_parser("apply");ap.add_argument("selection")
    args=parser.parse_args()
    if args.cmd=="scan": scan(args.ia)
    else: apply(args.selection)
