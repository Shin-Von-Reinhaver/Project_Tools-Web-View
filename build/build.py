#!/usr/bin/env python3
"""Merakit halaman: python3 build/build.py  (dijalankan dari folder proyek)
 python3 build/build.py            rakit semuanya (5 alat hub dari src/js/apps, kit ke semua halaman, katalog ke index.html, versi cache sw.js)
 python3 build/build.py utility-tools   satu alat saja (juga: old, index)
 python3 build/build.py catalog    buat ulang katalog pencarian di data.json (butuh playwright)
 python3 build/build.py --check    pastikan hasil build di repo sama dengan hasil dari sumber
Sumber (semua di build/): src/js/{kit,hub}.js + src/js/apps/<alat>.js, src/css/{kit,hub}.css, vendor/*.js (pustaka pihak ketiga), data.json (kamus EN, katalog)
"""
import re,json,os,sys,hashlib
B=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(B)
def part(rel):
    """Baca satu berkas sumber (tanpa satu baris baru penutup, agar rakitan identik dengan format lama)."""
    t=open(os.path.join(B,rel),encoding='utf-8',newline='').read(); return t[:-1] if t.endswith('\n') else t
def folder(rel,ext=''):
    return sorted(f for f in os.listdir(os.path.join(B,rel)) if f.endswith(ext) and os.path.isfile(os.path.join(B,rel,f)))
CSS={n[:-4]:part('src/css/'+n) for n in folder('src/css','.css')}                       # kit, hub
JS={n[:-3]:part('src/js/'+n) for n in folder('src/js','.js')}                            # kit, hub
JS.update({'app/'+n[:-3]:part('src/js/apps/'+n) for n in folder('src/js/apps','.js')})   # app/<alat>
VENDOR={n:part('vendor/'+n) for n in folder('vendor','.js')}                              # pustaka pihak ketiga
DATA=json.load(open(os.path.join(B,'data.json'),encoding='utf-8'))      # i18n (kamus ID->EN), catalog (pencarian global), catalogDesc
# name: (id_label, en_label, dark, bg,bg2,pn,ink,mut,ln,ac,ac2,on, c1..c5)
SKINS={
 'amoled':('AMOLED','AMOLED',1,'#000000','#000000','#0e0e10','#f4f4f5','#9a9aa3','#26262b','#38bdf8','#082433','#001018',['#38bdf8','#a78bfa','#34d399','#fbbf24','#f472b6']),
 'ocean':('Samudra','Ocean',1,'#07131f','#050e17','#0e2234','#e6f4ff','#8fb0c9','#1c3a54','#38bdf8','#0c3550','#04202f',['#38bdf8','#818cf8','#2dd4bf','#fbbf24','#f472b6']),
 'forest':('Hutan','Forest',1,'#0a1510','#07100c','#12251b','#e8f5ec','#8fb09b','#21402f','#4ade80','#123a26','#05220f',['#4ade80','#2dd4bf','#a3e635','#fbbf24','#38bdf8']),
 'sunset':('Senja','Sunset',1,'#1a0f10','#140a0b','#2a1718','#fff1e8','#c9a597','#4a2a26','#fb923c','#4a2410','#2a1000',['#fb923c','#f472b6','#fbbf24','#f87171','#a78bfa']),
 'grape':('Anggur','Grape',1,'#120b1f','#0d0716','#1e1433','#f3ecff','#b3a2d6','#35265a','#c084fc','#32184f','#1d0b33',['#c084fc','#f472b6','#60a5fa','#fbbf24','#34d399']),
 'mono':('Mono','Mono',1,'#121212','#0b0b0b','#1c1c1c','#ededed','#9b9b9b','#333333','#e5e5e5','#2a2a2a','#111111',['#e5e5e5','#bdbdbd','#9e9e9e','#d6d6d6','#8a8a8a']),
 'rose':('Mawar','Rose',0,'#fff5f7','#ffe8ee','#ffffff','#3b1220','#8b5a6a','#f3cbd6','#cd1a42','#ffe1e8','#ffffff',['#cd1a42','#c026d3','#ea580c','#0891b2','#7c3aed']),
 'sand':('Pasir','Sand',0,'#faf6ee','#f0e8d8','#fffdf8','#2b2417','#71644c','#e5d9bf','#b45309','#fdebc8','#ffffff',['#b45309','#be123c','#4d7c0f','#0f766e','#7c3aed']),
 'mint':('Mint','Mint',0,'#f0faf6','#dff3ea','#ffffff','#0f2a21','#4b6f61','#c4e3d5','#047854','#d3f4e6','#ffffff',['#047854','#0891b2','#65a30d','#d97706','#7c3aed']),
 'sky':('Langit','Sky',0,'#f0f7ff','#e0eeff','#ffffff','#0f1f35','#4e6783','#cfe0f5','#2563eb','#dbe8ff','#ffffff',['#2563eb','#7c3aed','#0891b2','#ea580c','#db2777']),
}
def rgba(h,a):
    h=h.lstrip('#');r,g,b=int(h[0:2],16),int(h[2:4],16),int(h[4:6],16);return f'rgba({r},{g},{b},{a})'
def tools_css():
    o=[]
    for k,(li,le,dark,bg,bg2,pn,ink,mut,ln,ac,ac2,on,cs) in SKINS.items():
        tn,th,tb,to=('19%','32%','52%','15%') if dark else ('10%','20%','38%','7%')
        v=f'--bg:{bg}!important;--bg2:{bg2}!important;--pn:{pn}!important;--ink:{ink}!important;--mut:{mut}!important;--ln:{ln}!important;--ac:{ac}!important;--ac2:{ac2}!important;--on:{on}!important;--bad:{"#ff8a80" if dark else "#c62828"}!important;'
        v+=''.join(f'--c{i+1}:{c}!important;' for i,c in enumerate(cs))+f'--tn:{tn}!important;--th:{th}!important;--tb:{tb}!important;--to:{to}!important;color-scheme:{"dark" if dark else "light"}'
        o.append(f'html:root[data-skin="{k}"]{{{v}}}')
    return '\n'.join(o)
def index_css():
    o=[]
    for k,(li,le,dark,bg,bg2,pn,ink,mut,ln,ac,ac2,on,cs) in SKINS.items():
        v=f'--bg:{bg}!important;--bg2:{bg2}!important;--card:{rgba(pn,.72 if dark else .82)}!important;--card2:{rgba(pn,.9)}!important;--line:{rgba(mut,.22)}!important;--ink:{ink}!important;--mut:{mut}!important;--ac:{ac}!important;--on:{on}!important;--ok:{cs[2]}!important;--bad:{"#f87171" if dark else "#dc2626"}!important;--code:{bg2}!important;--codeink:{ink}!important;--shadow:0 30px 60px -24px rgba(0,0,0,{.7 if dark else .25})!important;color-scheme:{"dark" if dark else "light"}'
        o.append(f'html:root[data-skin="{k}"]{{{v}}}')
    return '\n'.join(o)
def skin_js():
    d={'default':{'id':'Bawaan','en':'Default','sw':['#0A6C86','#6B5BD2','#B7791F']}}
    for k,(li,le,dark,bg,bg2,pn,ink,mut,ln,ac,ac2,on,cs) in SKINS.items():
        d[k]={'id':li,'en':le,'sw':[bg,pn,ac]}
    return json.dumps(d,ensure_ascii=False)

KITCSS=CSS['kit']+'\n'+tools_css()
def kit_js(dic=None,opt='{}'):
    js=JS['kit'].replace('/*@SKINS*/{}',skin_js())
    js=js.replace('/*@DICT*/','reg('+json.dumps(dic,ensure_ascii=False,separators=(',',':'))+');' if dic else '')
    return 'window.KIT_OPT='+opt+';\n'+js
def sub_block(t,tag,ident,content,where):
    t=re.sub(r'<%s id="%s">.*?</%s>\n?'%(tag,ident,tag),'',t,flags=re.S)
    block='<%s id="%s">\n%s\n</%s>\n'%(tag,ident,content,tag)
    if where=='head':
        i=t.index('</head>'); return t[:i]+block+t[i:]
    i=t.rindex('</body>'); return t[:i]+block+t[i:]
HEADTAGS='''<link rel="manifest" href="%s">
<link rel="icon" href="%s" type="image/svg+xml">
<link rel="apple-touch-icon" href="%s">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
'''
def ensure_head(t,pref):
    if 'rel="manifest"' in t: return t
    i=t.index('</head>'); return t[:i]+HEADTAGS%(pref+'manifest.webmanifest',pref+'assets/icon.svg',pref+'assets/apple-touch-icon.png')+t[i:]
def inject_old(path,dic):
    t=open(path,encoding='utf-8').read()
    t=ensure_head(t,'../')
    t=sub_block(t,'style','kit-css',KITCSS,'head')
    t=sub_block(t,'script','kit-js',kit_js(dic,"{sw:'../sw.js'}"),'body')
    open(path,'w',encoding='utf-8').write(t)
APPS={
 'dev-tools':dict(title='Dev Tools',ac=('#0B7A8F','#38BDF8','#fff','#04202F'),theme='#0E1318',libs=['beautifier.min.js','terser.min.js']),
 'audio-tools':dict(title='Audio Tools',ac=('#C2410C','#FB923C','#fff','#2A1000'),theme='#0E1318',libs=['lame.min.js']),
 'utility-tools':dict(title='Utilitas Harian',ac=('#047857','#34D399','#fff','#03231A'),theme='#0E1318'),
 'qr-tools':dict(title='QR & Kode',ac=('#4338CA','#818CF8','#fff','#10113A'),theme='#0E1318',libs=['qrcode.min.js','jsqr.min.js','jsbarcode.min.js']),
 'text-tools':dict(title='Teks Tools',ac=('#BE185D','#F472B6','#fff','#330A1D'),theme='#0E1318'),
}
def make_app(name,meta):
    ac=meta['ac']
    root=f":root{{--ac:{ac[0]};--ac2:color-mix(in srgb,{ac[0]} 14%,#fff);--on:{ac[2]}}}\n@media(prefers-color-scheme:dark){{:root:not([data-theme=\"light\"]){{--ac:{ac[1]};--ac2:color-mix(in srgb,{ac[1]} 18%,#000);--on:{ac[3]}}}}}\n:root[data-theme=\"dark\"]{{--ac:{ac[1]};--ac2:color-mix(in srgb,{ac[1]} 18%,#000);--on:{ac[3]}}}\n"
    libs='\n'.join('<script>'+VENDOR[l]+'</script>' for l in meta.get('libs',[]))
    html=f'''<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="{meta['theme']}">
<title>{meta['title']}</title>
{HEADTAGS%('../manifest.webmanifest','../assets/icon.svg','../assets/apple-touch-icon.png')}<style>
{root}{CSS['hub']}
</style>
<style id="kit-css">
{KITCSS}
</style>
</head>
<body>
<script id="kit-js">
{kit_js(None,"{sw:'../sw.js'}")}
</script>
{libs}
<script>
{JS['hub']}
</script>
<script>
{JS['app/'+name].replace('</script','<\\/script')}
</script>
</body>
</html>
'''
    open(os.path.join(ROOT,'tools',name+'.html'),'w',encoding='utf-8').write(html)
def inject_index():
    p=os.path.join(ROOT,'index.html'); t=open(p,encoding='utf-8').read()
    t=ensure_head(t,'')
    t=sub_block(t,'style','kit-css',CSS['kit']+'\n'+index_css(),'head')
    js=kit_js(None,"{index:true,noTranslate:true,sw:'sw.js'}")
    t=re.sub(r'\n?<script id="kit-js">.*?</script>\n?','',t,flags=re.S)
    m=re.search(r'<body[^>]*>',t); blk='<script id="kit-js">\n'+js+'\n</script>\n'
    t=t[:m.end()]+'\n'+blk+t[m.end():]
    cat=DATA['catalog']
    if cat:
        t=re.sub(r'/\*CATALOG_START\*/.*?/\*CATALOG_END\*/','/*CATALOG_START*/const CATALOG='+json.dumps(cat,ensure_ascii=False,separators=(',',':')).replace('\\','\\\\')+';/*CATALOG_END*/',t,flags=re.S)
    open(p,'w',encoding='utf-8').write(t); print('index injected')


def site_version():
    """Versi tampilan = judul '## YYYY-MM-DD' teratas di CHANGELOG.md."""
    m=re.search(r'^##\s+(\d{4}-\d{2}-\d{2})',open(os.path.join(ROOT,'CHANGELOG.md'),encoding='utf-8').read(),re.M)
    return 'v'+m.group(1).replace('-','.') if m else 'v0'
def inject_version():
    p=os.path.join(ROOT,'index.html'); t=open(p,encoding='utf-8').read()
    n=re.sub(r'<!--VER-->.*?<!--/VER-->','<!--VER-->'+site_version()+'<!--/VER-->',t,count=1,flags=re.S)
    if n!=t: open(p,'w',encoding='utf-8').write(n)
    print('site version',site_version())

def site_hash():
    """Hash isi halaman + aset statis, dipakai sebagai versi cache service worker."""
    h=hashlib.sha1()
    files=['index.html','manifest.webmanifest']+sorted('tools/'+f for f in os.listdir(os.path.join(ROOT,'tools')) if f.endswith('.html'))
    for f in files:
        fp=os.path.join(ROOT,f)
        if os.path.exists(fp): h.update(f.encode()); h.update(open(fp,'rb').read())
    sp=os.path.join(ROOT,'sw.js')
    if os.path.exists(sp): h.update(b'sw.js'); h.update(re.sub(r"const VERSION='[^']*';","",open(sp,encoding='utf-8').read()).encode())
    for d in ['assets']:
        for dp,_,fs in sorted(os.walk(os.path.join(ROOT,d))):
            for f in sorted(fs): fp=os.path.join(dp,f); h.update(os.path.relpath(fp,ROOT).encode()); h.update(open(fp,'rb').read())
    return 'shin-tools-'+h.hexdigest()[:8]
def set_sw_version(check=False):
    p=os.path.join(ROOT,'sw.js'); t=open(p,encoding='utf-8').read(); v=site_hash()
    n=re.sub(r"const VERSION='[^']*';","const VERSION='"+v+"';",t,count=1)
    if check: return t==n,v
    if n!=t: open(p,'w',encoding='utf-8').write(n)
    print('sw VERSION',v); return True,v
def catalog():
    """Buat ulang katalog pencarian global di data.json dengan membaca kartu alat dari tiap halaman. Butuh: pip install playwright && playwright install chromium"""
    from playwright.sync_api import sync_playwright
    APPS_ALL=['pdf-tools','image-tools','video-tools','audio-tools','utility-tools','dev-tools','qr-tools','text-tools']
    JSC="()=>[...document.querySelectorAll('.tc')].map(c=>({n:(c.querySelector('b')||c).textContent.trim().replace(/\\s+/g,' '),d:(c.querySelector('small')||{textContent:''}).textContent.trim().replace(/\\s+/g,' ')}))"
    def grab(p,app,lang):
        br=p.chromium.launch(); ctx=br.new_context(viewport={'width':390,'height':900},locale='id-ID')
        ctx.add_init_script(f"try{{localStorage.setItem('sv-lang','{lang}')}}catch(e){{}}")
        pg=ctx.new_page(); pg.goto(f'file://{ROOT}/tools/{app}.html'); pg.wait_for_timeout(1500)
        r=pg.evaluate(JSC); br.close(); return r
    out=[]
    with sync_playwright() as p:
        for a in APPS_ALL:
            i=grab(p,a,'id'); e=grab(p,a,'en'); assert len(i)==len(e),(a,len(i),len(e))
            for x,y in zip(i,e):
                d=[x['d'],y['d']] if (x['d'] or y['d']) else DATA['catalogDesc'].get(x['n'],[])
                out.append({'a':a,'n':[x['n'],y['n']],'d':d})
            print(a,len(i))
    DATA['catalog']=out
    open(os.path.join(B,'data.json'),'w',encoding='utf-8').write('{\n'+',\n'.join('"%s":%s'%(k,json.dumps(v,ensure_ascii=False,separators=(',',':'))) for k,v in DATA.items())+'\n}\n')
    print('total',len(out))

if __name__=='__main__':
    if sys.argv[1:]==['catalog']: catalog(); sys.exit(0)
    if sys.argv[1:]==['--check']:
        # Bangun ulang di salinan sementara lalu bandingkan dengan berkas di repo: pastikan hasil build konsisten dengan sumber.
        import shutil,subprocess,tempfile
        tmp=tempfile.mkdtemp(prefix='buildcheck-')
        try:
            shutil.copytree(ROOT,tmp+'/r',ignore=shutil.ignore_patterns('.git','node_modules','bot','tests','__pycache__','.github'))
            r=subprocess.run([sys.executable,tmp+'/r/build/build.py'],capture_output=True,text=True)
            if r.returncode: print(r.stdout+r.stderr); sys.exit(2)
            outs=['index.html','sw.js']+['tools/'+f for f in sorted(os.listdir(os.path.join(ROOT,'tools'))) if f.endswith('.html')]
            bad=[f for f in outs if open(os.path.join(ROOT,f),'rb').read()!=open(os.path.join(tmp,'r',f),'rb').read()]
            print('Hasil build konsisten dengan sumber ('+str(len(outs))+' berkas)' if not bad else 'Hasil build USANG, jalankan python3 build/build.py. Berbeda: '+', '.join(bad))
            sys.exit(1 if bad else 0)
        finally: shutil.rmtree(tmp,ignore_errors=True)
    only=sys.argv[1:]
    for n,m in APPS.items():
        if only and n not in only: continue
        if 'app/'+n in JS: make_app(n,m); print('built',n)
    if not only or 'index' in only: inject_index()
    if not only or 'old' in only:
        dic=DATA['i18n']
        for n in ['pdf-tools','image-tools','video-tools']:
            inject_old(os.path.join(ROOT,'tools',n+'.html'),dic); print('injected',n,len(dic))
    if not only: inject_version(); set_sw_version()
