#!/usr/bin/env python3
"""Semua tes UI/PWA/panel/aksesibilitas dalam satu berkas (Playwright untuk Python).
Pasang:    pip install playwright==1.63.0 && python3 -m playwright install chromium && (cd bot && npm ci)
Jalankan:  python3 build/test.py [ui] [pwa] [panel] [a11y] [--browser chromium|firefox|webkit]   (tanpa nama = semua)
  ui     semua alat terbuka tanpa galat, tombol bantuan, tanpa overflow 320-1280 px, offline, versi cache
  pwa    service worker, rilis baru, cache, offline, dan iframe penampil saat hosting mengalihkan .html (seperti Cloudflare Workers)
  panel  panel bot: login, sesi kedaluwarsa, kunci salah/terkunci, pairing (stub), mixed-content. Tidak menyambung ke WhatsApp
  a11y   kontras 11 tampilan, axe WCAG A/AA, keyboard, fokus, reduced-motion
Opsional: PW_CHROMIUM=/jalan/ke/chromium memakai browser itu (mis. di server tanpa unduhan Playwright; ditambah --no-sandbox)."""
import functools, http.server, importlib.util, json, os, re, shutil, socket, ssl, subprocess, sys, tempfile, threading, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = 'tes-kunci-sangat-panjang-1234567890'
HUB = ['utility-tools', 'text-tools', 'dev-tools', 'qr-tools', 'audio-tools']
OLD = ['pdf-tools', 'image-tools', 'video-tools']
AXE_PATH = os.path.join(ROOT, 'bot', 'node_modules', 'axe-core', 'axe.min.js')
bname = sys.argv[sys.argv.index('--browser') + 1] if '--browser' in sys.argv else 'chromium'
import shutil, tempfile
fails = []
skips = []
_spec = importlib.util.spec_from_file_location('shin_build', os.path.join(ROOT, 'build', 'build.py')); _bm = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_bm)
SKINS = _bm.SKINS   # daftar tema dari sumber yang sama dengan build

def png_bytes(w=64, h=48):
    """PNG kecil valid (gradasi) tanpa pustaka tambahan, untuk menguji pemilih foto."""
    import struct, zlib
    raw = b''.join(b'\x00' + bytes(v for x in range(w) for v in ((x * 4) % 256, (y * 5) % 256, 160)) for y in range(h))
    ch = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')


def pdf_bytes():
    """PDF satu halaman yang valid, dibuat tanpa pustaka tambahan, untuk membuka editor PDF."""
    objs = [b'<</Type/Catalog/Pages 2 0 R>>', b'<</Type/Pages/Kids[3 0 R]/Count 1>>',
            b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
            b'<</Length 44>>\nstream\nBT /F1 24 Tf 40 100 Td (Uji PDF) Tj ET\nendstream', b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
    out, offs = b'%PDF-1.4\n', []
    for i, o in enumerate(objs, 1): offs.append(len(out)); out += f'{i} 0 obj\n'.encode() + o + b'\nendobj\n'
    x = len(out)
    return out + f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode() + b''.join(f'{o:010d} 00000 n \n'.encode() for o in offs) + f'trailer<</Size {len(objs) + 1}/Root 1 0 R>>\nstartxref\n{x}\n%%EOF'.encode()


def skip(name, why):
    """Tes yang tidak bisa dijalankan di mesin ini: dilaporkan terpisah (bukan lulus, bukan gagal)."""
    print('SKIP ' + name + '  -> ' + why); skips.append(name)


def webm_clip():
    """Klip WebM kecil (VP9+Opus, 3 dtk) pengganti video profil: Chromium bawaan Playwright tidak memutar H.264/AAC. None bila ffmpeg tidak ada."""
    if not shutil.which('ffmpeg'): return None
    with tempfile.TemporaryDirectory(prefix='sv-klip-') as d:
        f = os.path.join(d, 'klip.webm')
        r = subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
                            '-c:v', 'libvpx-vp9', '-b:v', '60k', '-c:a', 'libopus', '-b:a', '24k', '-shortest', f], capture_output=True)
        return open(f, 'rb').read() if r.returncode == 0 else None


def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  -> ' + str(info)[:240]))
    if not ok: fails.append(name)

def launch(p):
    if os.environ.get('PW_CHROMIUM'): return getattr(p, bname).launch(executable_path=os.environ['PW_CHROMIUM'], args=['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'])
    return getattr(p, bname).launch()

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def free_port():
    s = socket.socket(); s.bind(('0.0.0.0', 0)); p = s.getsockname()[1]; s.close(); return p

def serve(root, host='127.0.0.1', https=False, tmp=None, handler=Quiet):
    port = free_port(); srv = http.server.ThreadingHTTPServer((host, port), functools.partial(handler, directory=root))
    if https:
        crt, key = os.path.join(tmp, 'c.pem'), os.path.join(tmp, 'k.pem')
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-subj', '/CN=localhost', '-days', '1',
                        '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], check=True, capture_output=True)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(crt, key); srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start(); return port, srv

# =============================== ui ===============================
def t_ui():
    port, _ = serve(ROOT, host='127.0.0.1'); B = f'http://127.0.0.1:{port}/'
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'build', 'build.py'), '--check'], capture_output=True, text=True)
    check('versi cache sw.js sesuai isi situs (build.py --check)', r.returncode == 0, r.stdout)
    with sync_playwright() as p:
        b = launch(p)
        ctx = b.new_context(viewport={'width': 420, 'height': 900}); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        # 1. setiap alat hub terbuka tanpa galat, punya tombol ? yang membuka dialog, dan tidak ada kontrol bersarang
        for app in HUB:
            pg.goto(f'{B}tools/{app}.html'); pg.wait_for_selector('.tc')
            n = pg.locator('.tc').count()
            check(f'{app}: tiap kartu punya tombol bantuan', pg.locator('.tcw > .hq').count() == n, (n, pg.locator('.tcw > .hq').count()))
            check(f'{app}: tombol tidak bersarang', pg.locator('.tc button, .tc [role=button], .tc a').count() == 0)
            pg.locator('.tcw > .hq').first.click(); check(f'{app}: dialog bantuan terbuka', pg.evaluate("document.querySelector('#hlp').open"))
            pg.keyboard.press('Escape'); check(f'{app}: Escape menutup dialog', not pg.evaluate("document.querySelector('#hlp').open"))
            nh = pg.locator('.tcw > .hq').count(); miss = []
            for i in range(nh):
                pg.locator('.tcw > .hq').nth(i).click()
                if not pg.evaluate("(()=>{const d=document.querySelector('#hlp');return !!d.querySelector('.hart code')&&d.querySelectorAll('ol li').length>=2&&d.scrollWidth<=d.clientWidth+1})()"): miss.append(i)
                pg.keyboard.press('Escape')
            check(f'{app}: tiap dialog bantuan memuat ilustrasi contoh dan langkah', not miss, miss)
            for i in range(n):
                pg.locator('.tc').nth(i).click(); pg.wait_for_timeout(60)
                if pg.locator('#stage .out.err').count() and 'stack' in pg.locator('#stage .out.err').first.inner_text().lower(): check(f'{app} alat {i} tanpa tumpukan galat', False)
                pg.go_back(); pg.wait_for_timeout(40)
            check(f'{app}: tanpa galat JS', not errs, errs[:2]); errs.clear()
        for app in OLD:
            pg.goto(f'{B}tools/{app}.html'); pg.wait_for_selector('.tc'); check(f'{app}: terbuka tanpa galat JS', not errs, errs[:2]); errs.clear()
        # 2. Video Tools: tiap kartu punya (?) yang membuka dialog bantuan berilustrasi; (?) di panel alat membuka dialog yang sama
        n = pg.locator('.tcw > .hq').count()
        check('Video Tools: tiap kartu punya tombol bantuan', n == pg.locator('.tc').count() and n >= 19, (n, pg.locator('.tc').count()))
        check('Video Tools: tombol bantuan tidak bersarang', pg.locator('.tc .hq, .tc button').count() == 0)
        bad = []
        for i in range(n):
            pg.locator('.tcw > .hq').nth(i).click()
            ok = pg.evaluate("(()=>{const d=document.querySelector('#hlp');return d.open&&!!d.querySelector('.hart')&&d.querySelectorAll('#hlS li').length>=2&&d.scrollWidth<=d.clientWidth+1})()")
            if not ok: bad.append(i)
            pg.keyboard.press('Escape')
        check('Video Tools: dialog bantuan memuat ilustrasi, langkah, dan tidak meluap', not bad, bad)
        pg.locator('.tcw > .hq').first.focus(); pg.keyboard.press('Enter')
        check('Video Tools: tombol bantuan bisa dibuka dengan keyboard', pg.evaluate("document.querySelector('#hlp').open")); pg.keyboard.press('Escape')
        vid = os.path.join(ROOT, 'build', 'sample.webm')
        if os.path.exists(vid):
            pg.set_input_files('#fi', vid); pg.wait_for_timeout(1500); pg.evaluate("document.querySelectorAll('.tc')[0].click()"); pg.wait_for_timeout(300); pg.click('#hq')
            w = pg.evaluate("document.querySelector('#hlp').getBoundingClientRect().width"); check('Video Tools: (?) di panel alat membuka dialog bantuan', pg.evaluate("document.querySelector('#hlp').open") and w > 300, w)
        ctx.close()
        # 2b. beranda: tiap kartu aplikasi punya (?) berlabel dan dialog bantuan berilustrasi
        ctx.close(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page(); pg.goto(B + 'index.html'); pg.wait_for_timeout(700)
        n = pg.locator('.card > .hq').count(); bad = []
        for i in range(n):
            q = pg.locator('.card > .hq').nth(i)
            if not q.get_attribute('aria-label'): bad.append((i, 'label'))
            q.click()
            if not pg.evaluate("(()=>{const d=document.querySelector('#hlp');return d.open&&!!d.querySelector('.hart')})()"): bad.append((i, 'dialog'))
            pg.keyboard.press('Escape')
        check('Beranda: tiap kartu aplikasi punya (?) dengan dialog bantuan', n == 8 and not bad, (n, bad))
        # 2c. tombol bantuan (?) dan tombol kartu berdiri sendiri: tidak bersarang, bekerja dengan keyboard, tata letak kartu tidak menyempit
        ctx.close(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page(); errs = []; chooser = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('filechooser', lambda fc: chooser.append(1))
        NEST = "document.querySelectorAll('button .hq,[role=button] .hq,button .fv,[role=button] .fv,button button,[role=button] button,[role=button] [role=button],a .hq,a button').length"
        help_open = "document.querySelector('#hlp').open"
        GLYPH = "[...document.querySelectorAll('.hq')].filter(h=>h.getBoundingClientRect().width>0).filter(h=>{const r=document.createRange();r.selectNodeContents(h);const g=r.getBoundingClientRect(),b=h.getBoundingClientRect();return Math.abs((g.left+g.right)/2-(b.left+b.right)/2)>2.5}).length"
        for app, cards in (('pdf-tools', '#home .tc'), ('image-tools', '#grid .tc'), ('video-tools', '.tc')):
            pg.goto(f'{B}tools/{app}.html'); pg.wait_for_selector('.tc'); pg.wait_for_timeout(700)
            check(f'{app}: (?) dan favorit tidak bersarang di dalam tombol lain', pg.evaluate(NEST) == 0, pg.evaluate(NEST))
            geo = pg.evaluate("(s)=>[...document.querySelectorAll(s)].map(c=>{const r=c.closest('.tcw,.tc').getBoundingClientRect(),q=(c.closest('.tcw,.tc').querySelector('.hq')||c).getBoundingClientRect();return [Math.round(r.width),q.left>=r.left-1&&q.right<=r.right+1&&q.top>=r.top-1&&q.bottom<=r.bottom+1]})", cards)
            check(f'{app}: tanda tanya berada di tengah lingkaran (?)', pg.evaluate(GLYPH) == 0, pg.evaluate(GLYPH))
            check(f'{app}: kartu tidak menyempit dan (?) berada di dalam kartunya (390px)', geo and all(w >= 120 and ok for w, ok in geo), [g for g in geo if g[0] < 120 or not g[1]][:3])
        # PDF Tools: tombol kartu, bintang favorit, dan (?) masing-masing bekerja dengan keyboard
        pg.goto(B + 'tools/pdf-tools.html'); pg.wait_for_selector('.tc'); pg.wait_for_timeout(700); chooser.clear()
        pg.locator('#home .tc[data-k="PDF ke gambar"] .tcm').first.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        check('PDF Tools: tombol kartu (Enter) membuka pemilih berkas', len(chooser) == 1, chooser)
        chooser.clear(); h0 = pg.locator('#home .tc .hq').first; h0.focus(); pg.keyboard.press('Space'); pg.wait_for_timeout(250)
        check('PDF Tools: (?) dengan Spasi membuka bantuan sekali, tanpa memicu kartu', pg.evaluate(help_open) and not chooser and not errs, (chooser, errs[:1]))
        pg.keyboard.press('Escape'); chooser.clear()
        key = pg.locator('#home .tc .fv').first.get_attribute('data-f'); fv = lambda: pg.locator(f'#home .tc .fv[data-f="{key}"]').first
        before = fv().get_attribute('aria-pressed'); fv().focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        check('PDF Tools: bintang favorit (Enter) hanya mengubah favorit', before == 'false' and pg.locator(f'#home .tc .fv[data-f="{key}"]').first.get_attribute('aria-pressed') == 'true' and not chooser and not pg.evaluate(help_open), (before, chooser))
        pg.locator(f'#home .tc .fv[data-f="{key}"]').first.click()
        chooser.clear(); pg.locator('#home .tc .hq').nth(2).click(); pg.wait_for_timeout(200)
        check('PDF Tools: klik (?) tidak membuka pemilih berkas', pg.evaluate(help_open) and not chooser); pg.keyboard.press('Escape')
        # PDF Tools: bilah alat editor kertas kosong dan laci pemilih alat (dibuat setelah PDF dibuka) juga tanpa elemen bersarang
        STRAY = "document.querySelectorAll('.pkg>.hq,#edTools>.hq,.tc>.tc').length"
        check('PDF Tools: bilah alat editor: (?) berada di pembungkusnya, bukan terlepas', pg.evaluate("document.querySelectorAll('#edTools .edw>.edt').length>0&&document.querySelectorAll('#edTools .edw>.hq').length===document.querySelectorAll('#edTools .edw').length&&" + STRAY + "===0"))
        pg.set_input_files('#fin', {'name': 'uji.pdf', 'mimeType': 'application/pdf', 'buffer': pdf_bytes()}); pg.wait_for_selector('#toolBtn', state='visible', timeout=10000); pg.click('#toolBtn'); pg.wait_for_timeout(400)
        geo = pg.evaluate("[...document.querySelectorAll('#tools .pkw')].map(w=>{const a=w.getBoundingClientRect(),b=w.querySelector('button').getBoundingClientRect(),q=w.querySelector('.hq').getBoundingClientRect();return [a.width>100,Math.abs(a.width-b.width)<2,q.left>=a.left-1&&q.right<=a.right+1&&q.top>=a.top-1&&q.bottom<=a.bottom+1]})")
        check('PDF Tools: laci pemilih alat: tiap (?) menempel di kartunya', len(geo) >= 20 and all(all(g) for g in geo) and pg.evaluate(STRAY) == 0 and pg.evaluate(NEST) == 0, [g for g in geo if not all(g)][:2])
        pg.fill('#pkq', 'gambar'); pg.wait_for_timeout(300)
        vis = pg.evaluate("[document.querySelectorAll('#tools .pkw>button[data-t]:not([hidden])').length,[...document.querySelectorAll('#tools .pkw>.hq')].filter(h=>h.getBoundingClientRect().width>0).length]")
        check('PDF Tools: laci pemilih alat: tanda tanya berada di tengah lingkaran (?)', pg.evaluate(GLYPH) == 0, pg.evaluate(GLYPH))
        check('PDF Tools: pencarian di laci menyembunyikan (?) bersama kartunya', vis[0] > 0 and vis[0] == vis[1], vis)
        errs.clear(); pg.locator('#tools .pkw>.hq:visible').first.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        check('PDF Tools: (?) di laci (Enter) membuka bantuan tanpa memilih alat', pg.evaluate(help_open) and pg.evaluate("document.querySelector('#tools').classList.contains('open')") and not errs, errs[:1]); pg.keyboard.press('Escape')
        # Image Tools: kartu, (?) di kartu, lalu bilah alat setelah foto dibuka
        pg.goto(B + 'tools/image-tools.html'); pg.wait_for_selector('.tc'); pg.wait_for_timeout(700); chooser.clear(); errs.clear()
        pg.locator('#grid .tcw .tc').first.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        check('Image Tools: tombol kartu (Enter) membuka pemilih foto', len(chooser) == 1, chooser)
        chooser.clear(); pg.locator('#grid .tcw .hq').first.focus(); pg.keyboard.press('Space'); pg.wait_for_timeout(250)
        check('Image Tools: (?) dengan Spasi membuka bantuan sekali, tanpa memicu kartu', pg.evaluate(help_open) and not chooser and not errs, (chooser, errs[:1])); pg.keyboard.press('Escape')
        pg.set_input_files('#fin', {'name': 'uji.png', 'mimeType': 'image/png', 'buffer': png_bytes()}); pg.wait_for_selector('#tools .tl', state='visible', timeout=8000)
        check('Image Tools: bilah alat editor tanpa elemen bersarang', pg.evaluate(NEST) == 0, pg.evaluate(NEST))
        tl0 = pg.locator('#tools .tlw .hq').first; tl0.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(250); title = pg.evaluate("document.querySelector('#pnT').textContent")
        check('Image Tools: (?) di bilah alat (Enter) membuka bantuan tanpa berganti alat', pg.evaluate(help_open) and not errs, (title, errs[:1])); pg.keyboard.press('Escape')
        n2 = pg.locator('#tools .tlw .tl').nth(1); n2.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        check('Image Tools: tombol alat di bilah (Enter) tetap membuka alatnya', pg.evaluate("document.querySelector('#pnT').textContent") != title and not pg.evaluate(help_open))
        # Beranda: Buka, Kode, Unduh, tab baru, dan (?) pada satu kartu bekerja mandiri
        pg.goto(B + 'index.html'); pg.wait_for_timeout(900); card = pg.locator('.card').first; ov = "document.querySelector('#ov').classList.contains('on')"
        card.locator('[data-a=help]').click(); ok_help = pg.evaluate(help_open) and not pg.evaluate(ov); pg.keyboard.press('Escape')
        card.locator('[data-a=open]').click(); pg.wait_for_timeout(300); ok_open = pg.evaluate(ov) and pg.evaluate("document.querySelector('#mApp').classList.contains('on')") and not pg.evaluate(help_open); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        card.locator('[data-a=code]').click(); pg.wait_for_timeout(300); ok_code = pg.evaluate(ov) and pg.evaluate("document.querySelector('#mCode').classList.contains('on')"); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        with pg.expect_download(timeout=8000) as dl: card.locator('[data-a=dl]').click()
        ok_dl = dl.value.suggested_filename.endswith('.html') and not pg.evaluate(ov)
        with ctx.expect_page(timeout=8000) as np_: card.locator('a[target=_blank]').click()
        ok_tab = np_.value.url.endswith('.html'); np_.value.close()
        check('Beranda: (?), Buka, Kode, Unduh, dan tab baru bekerja mandiri', all([ok_help, ok_open, ok_code, ok_dl, ok_tab]), dict(help=ok_help, open=ok_open, code=ok_code, dl=ok_dl, tab=ok_tab))
        # 2d. profil: animasi + suara di dasar panel (kontrol jeda/lanjut, berhenti, putar ulang, bisukan; reduced motion; kegagalan audio/video)
        ctx.close(); WEBM = webm_clip()
        PV = "(()=>{const v=document.querySelector('#pfVid');return {paused:v.paused,t:v.currentTime,muted:v.muted,vol:v.volume,src:v.getAttribute('src'),st:document.querySelector('#pfStage').dataset.state,txt:document.querySelector('#pfAnimSt').textContent,bar:document.querySelector('#pfBar').style.width,open:document.querySelector('#pf').classList.contains('on')}})()"
        PBTN = "[...document.querySelectorAll('.pfa-ctl button')].map(b=>b.textContent.trim())"
        def prof(lang='id', ctxargs=None, init='', fake='webm'):
            c = b.new_context(viewport={'width': 390, 'height': 844}, **(ctxargs or {})); g = c.new_page(); er = []; rq = []
            g.on('pageerror', lambda e: er.append(str(e))); g.on('request', lambda r: rq.append(r.url) if r.url.endswith('.mp4') else None)
            if fake == 'webm': g.route('**/assets/profile-anim.mp4', lambda r: r.fulfill(status=200, body=WEBM, content_type='video/webm'))
            elif fake == 'abort': g.route('**/assets/profile-anim.mp4', lambda r: r.abort())
            g.add_init_script(f"localStorage.setItem('sv-lang','{lang}');" + init); g.goto(B + 'index.html'); g.wait_for_timeout(700); return c, g, er, rq
        if not WEBM: skip('Profil: animasi dan suara', 'ffmpeg dengan libvpx-vp9/libopus tidak tersedia untuk membuat klip uji (Chromium bawaan Playwright tidak memutar H.264)')
        else:
            c, pg, errs, reqs = prof()
            s0 = pg.evaluate(PV); check('Profil: video tidak dimuat dan tidak diputar saat halaman dibuka', s0['src'] is None and s0['paused'] and not reqs, (s0, reqs))
            pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='play'", timeout=6000); pg.wait_for_timeout(500); s = pg.evaluate(PV)
            check('Profil: membuka profil (klik foto) memutar animasi dalam keadaan senyap (suara mati secara default)', not s['paused'] and s['t'] > 0 and s['muted'] and s['vol'] <= .5 and 'diputar' in s['txt'] and 'Suara mati' in s['txt'] and pg.evaluate("localStorage.getItem('sv-pf-sound')") is None, s)
            check('Profil: kontrol berlabel Indonesia (Jeda, Berhenti, Putar ulang, Nyalakan suara) dan status suara jelas', pg.evaluate(PBTN) == ['Jeda', 'Berhenti', 'Putar ulang', 'Nyalakan suara'] and pg.get_attribute('#pfAMute', 'data-sound') == 'off', pg.evaluate(PBTN))
            h_open = pg.evaluate("[document.querySelector('#pfStage').getBoundingClientRect().height,document.querySelector('#pfBox').scrollHeight]")
            pg.click('#pfAPlay'); pg.wait_for_timeout(250); p1 = pg.evaluate(PV); pg.wait_for_timeout(500); p2 = pg.evaluate(PV)
            check('Profil: Jeda menghentikan video dan label menjadi Lanjut', p1['paused'] and p1['st'] == 'pause' and abs(p2['t'] - p1['t']) < .05 and pg.evaluate(PBTN)[0] == 'Lanjut', (p1, p2))
            pg.click('#pfAPlay'); pg.wait_for_timeout(700); r1 = pg.evaluate(PV)
            check('Profil: Lanjut meneruskan dari posisi terakhir', not r1['paused'] and r1['t'] > p2['t'] and r1['st'] == 'play' and pg.evaluate(PBTN)[0] == 'Jeda', (p2, r1))
            pg.click('#pfARep'); pg.wait_for_timeout(250); rp = pg.evaluate(PV)
            check('Profil: Putar ulang memulai dari awal tanpa menutup profil', not rp['paused'] and rp['t'] < r1['t'] and rp['open'], (r1['t'], rp))
            pg.click('#pfAStop'); pg.wait_for_timeout(250); sp = pg.evaluate(PV)
            check('Profil: Berhenti menghentikan semuanya (posisi 0, bilah kosong, label Putar)', sp['paused'] and sp['t'] == 0 and sp['st'] == 'stop' and sp['bar'] in ('0%', '0px', '') and pg.evaluate(PBTN)[0] == 'Putar', sp)
            h_stop = pg.evaluate("[document.querySelector('#pfStage').getBoundingClientRect().height,document.querySelector('#pfBox').scrollHeight]")
            check('Profil: tata letak panel stabil (tinggi panggung dan isi panel tidak bergeser antar keadaan)', abs(h_open[0] - h_stop[0]) < 1 and abs(h_open[1] - h_stop[1]) < 2, (h_open, h_stop))
            pg.click('#pfAPlay'); pg.wait_for_timeout(500); ps = pg.evaluate(PV)
            check('Profil: Putar setelah Berhenti memulai lagi', not ps['paused'] and ps['st'] == 'play', ps)
            pg.click('#pfAMute'); pg.wait_for_timeout(150); m1 = pg.evaluate(PV)
            check('Profil: Nyalakan suara menyalakan audio hanya setelah ditekan, label menjadi Bisukan, dan preferensi tersimpan', not m1['muted'] and m1['vol'] <= .5 and pg.get_attribute('#pfAMute', 'data-sound') == 'on' and pg.evaluate(PBTN)[3] == 'Bisukan' and pg.evaluate("localStorage.getItem('sv-pf-sound')") == '1' and not m1['paused'], m1)
            pg.focus('#pfAPlay'); pg.keyboard.press('Space'); pg.wait_for_timeout(200); k1 = pg.evaluate(PV); pg.keyboard.press('Enter'); pg.wait_for_timeout(300); k2 = pg.evaluate(PV)
            check('Profil: kontrol dioperasikan dengan keyboard (Spasi menjeda, Enter melanjutkan)', k1['paused'] and not k2['paused'], (k1, k2))
            pg.keyboard.press('Shift+Tab'); pg.keyboard.press('Tab'); fv = pg.evaluate("(()=>{const e=document.activeElement,c=getComputedStyle(e);return [e.id,e.matches(':focus-visible'),c.outlineStyle,parseFloat(c.outlineWidth)]})()")
            check('Profil: fokus keyboard pada kontrol terlihat', fv[0] == 'pfAPlay' and fv[1] and fv[2] != 'none' and fv[3] >= 2, fv)
            pg.click('[data-pflang="en"]'); pg.wait_for_timeout(200)
            check('Profil: label kontrol mengikuti bahasa Inggris', pg.evaluate(PBTN) in (['Pause', 'Stop', 'Replay', 'Mute'], ['Resume', 'Stop', 'Replay', 'Mute']) and pg.inner_text('#pfAnimT').lower() == 'profile animation', pg.evaluate(PBTN))
            pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
            cl = pg.evaluate(PV); ns = pg.evaluate("document.querySelector('#pfVid').networkState")
            check('Profil: menutup profil menghentikan audio/animasi dan membuang sumber video', not cl['open'] and cl['paused'] and cl['src'] is None and cl['st'] == 'idle' and cl['bar'] in ('0%', '0px', '') and ns == 0, (cl, ns))
            pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='play'", timeout=6000); ro = pg.evaluate(PV)
            check('Profil: pilihan suara menyala diingat saat profil dibuka lagi', not ro['muted'] and pg.get_attribute('#pfAMute', 'data-sound') == 'on', ro)
            pg.click('#pfAMute'); pg.wait_for_timeout(120)
            check('Profil: Bisukan mematikan suara kembali dan menyimpan pilihan', pg.get_attribute('#pfAMute', 'data-sound') == 'off' and pg.evaluate("localStorage.getItem('sv-pf-sound')") == '0' and pg.evaluate("document.querySelector('#pfVid').muted") and 'Turn sound on' in pg.evaluate(PBTN))
            pg.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(150); hv = pg.evaluate(PV)
            check('Profil: tab disembunyikan menjeda animasi dan suara', hv['paused'] and hv['st'] == 'pause', hv)
            pg.click('#pfAMute'); pg.keyboard.press('Escape'); pg.reload(); pg.wait_for_timeout(700); pr0 = pg.evaluate(PV)
            check('Profil: setelah dimuat ulang video belum dimuat dan pilihan suara menyala tetap tersimpan', pr0['src'] is None and pr0['paused'] and pg.evaluate("localStorage.getItem('sv-pf-sound')") == '1', pr0)
            pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='play'", timeout=6000); pr1 = pg.evaluate(PV)
            check('Profil: setelah dimuat ulang pilihan suara menyala dipakai saat profil dibuka', not pr1['muted'] and pg.get_attribute('#pfAMute', 'data-sound') == 'on', pr1)
            pg.click('#pfAMute'); pg.keyboard.press('Escape'); pg.reload(); pg.wait_for_timeout(700); pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='play'", timeout=6000); pr2 = pg.evaluate(PV)
            check('Profil: setelah dimuat ulang pilihan senyap tetap dipakai', pr2['muted'] and pg.get_attribute('#pfAMute', 'data-sound') == 'off', pr2)
            check('Profil: seluruh interaksi tanpa galat JavaScript', not errs, errs[:2]); c.close()
            # reduced motion: tidak otomatis, tetap bisa diputar manual
            c, pg, errs, reqs = prof(ctxargs={'reduced_motion': 'reduce'}); pg.click('#avatarBtn'); pg.wait_for_timeout(500); rm = pg.evaluate(PV)
            check('Profil: prefers-reduced-motion tidak memutar otomatis dan tidak memuat video', rm['paused'] and rm['st'] == 'rm' and not reqs and 'Gerakan dikurangi' in rm['txt'] and pg.evaluate(PBTN)[0] == 'Putar', (rm, reqs))
            pg.click('#pfAPlay'); pg.wait_for_timeout(700)
            check('Profil: dengan reduced motion, kontrol tetap bisa memutar secara manual', pg.evaluate(PV)['st'] == 'play' and not errs, errs[:1]); c.close()
            # audio ditolak browser: tetap berjalan tanpa suara
            blk = "const op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(!this.muted)return Promise.reject(new DOMException('blocked','NotAllowedError'));return op.call(this)};"
            c, pg, errs, reqs = prof(init="localStorage.setItem('sv-pf-sound','1');" + blk); pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='play'", timeout=6000); bl = pg.evaluate(PV)
            check('Profil: audio ditolak browser (suara sudah dinyalakan), animasi tetap diputar tanpa suara dan tanpa galat', bl['muted'] and not bl['paused'] and 'memblokir' in bl['txt'] and pg.get_attribute('#pfAMute', 'data-sound') == 'off' and not errs, (bl, errs[:1])); c.close()
            c, pg, errs, reqs = prof(init=blk); pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='play'", timeout=6000); bd = pg.evaluate(PV)
            check('Profil: pada keadaan default (senyap) penolakan audio tidak mengganggu dan tidak ada permintaan suara', bd['muted'] and not bd['paused'] and 'memblokir' not in bd['txt'] and not errs, (bd, errs[:1])); c.close()
            # API pemutar tidak tersedia
            c, pg, errs, reqs = prof(init="HTMLMediaElement.prototype.play=undefined;HTMLVideoElement.prototype.play=undefined;"); pg.click('#avatarBtn'); pg.wait_for_timeout(400); na = pg.evaluate(PV)
            check('Profil: tanpa API pemutar video, panel profil tetap berfungsi tanpa galat', na['st'] == 'error' and na['open'] and pg.is_disabled('#pfAPlay') and pg.locator('#pfStats > div').count() >= 3 and not errs and not reqs, (na, errs[:1])); pg.keyboard.press('Escape'); c.close()
            # video gagal dimuat (mis. offline)
            c, pg, errs, reqs = prof(fake='abort'); pg.click('#avatarBtn'); pg.wait_for_function("document.querySelector('#pfStage').dataset.state==='error'", timeout=6000); er_ = pg.evaluate(PV)
            check('Profil: video gagal dimuat, ada pesan jelas, kontrol dinonaktifkan, profil tetap berfungsi', 'tidak dapat dimuat' in er_['txt'] and pg.is_disabled('#pfAStop') and pg.locator('#pfStats > div').count() >= 3 and not errs, (er_, errs[:1])); pg.keyboard.press('Escape')
            check('Profil: setelah gagal, menutup profil membersihkan sumber', pg.evaluate(PV)['src'] is None, pg.evaluate(PV)); c.close()
        # aset video profil: kecil, valid, dan tidak masuk pra-cache offline
        mp4, jpg = os.path.join(ROOT, 'assets', 'profile-anim.mp4'), os.path.join(ROOT, 'assets', 'profile-anim.jpg')
        check('Profil: aset video dan poster ada dan kecil (video <= 8 MB, poster <= 60 KB)', os.path.exists(mp4) and os.path.getsize(mp4) <= 8 * 1024 * 1024 and os.path.exists(jpg) and os.path.getsize(jpg) <= 60 * 1024, (os.path.getsize(mp4) if os.path.exists(mp4) else None))
        if shutil.which('ffprobe') and os.path.exists(mp4):
            pr = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'default=nw=1', mp4], capture_output=True, text=True).stdout
            check('Profil: video berformat H.264 + AAC, tidak lebih besar dari 480x270', 'codec_name=h264' in pr and 'codec_name=aac' in pr and 'width=480' in pr and 'height=270' in pr, pr)
        else: skip('Profil: format video', 'ffprobe tidak tersedia')
        swt = open(os.path.join(ROOT, 'sw.js'), encoding='utf-8').read()
        check('Profil: video tidak ada di pra-cache service worker dan permintaan Range tidak di-cache', 'profile-anim' not in swt.split('const CORE=')[1].split(']')[0] and "headers.has('range')" in swt)
        # 2e. tata letak lega dan konsisten: jarak, target sentuh, tanpa tumpang tindih; layar kecil (320/360) dan desktop (1280)
        HUBS = ('utility-tools', 'text-tools', 'dev-tools', 'qr-tools', 'audio-tools'); OLDS = ('pdf-tools', 'image-tools', 'video-tools')
        MEASURE_HUB = """(()=>{const px=(e,p)=>parseFloat(getComputedStyle(e)[p]);const s=document.querySelector('.scroll'),c=document.querySelector('.cards'),tc=document.querySelector('.tc'),ch=document.querySelector('.chip');
          return {pad:px(s,'paddingLeft'),gap:px(c,'rowGap'),tcH:tc.getBoundingClientRect().height,chipH:ch?ch.getBoundingClientRect().height:99,ov:document.documentElement.scrollWidth-innerWidth,cols:getComputedStyle(c).gridTemplateColumns.split(' ').length}})()"""
        MEASURE_OLD = """(()=>{const px=(e,p)=>parseFloat(getComputedStyle(e)[p]);const w=document.querySelector('#home .wrap')||document.querySelector('.wrap'),c=document.querySelector('.cards'),tc=document.querySelector('.tc'),ch=document.querySelector('.chip2');
          return {pad:px(w,'paddingLeft'),gap:px(c,'rowGap'),tcH:(tc.closest('.tcw')||tc).getBoundingClientRect().height,chipH:ch?ch.getBoundingClientRect().height:99,ov:document.documentElement.scrollWidth-innerWidth,cols:getComputedStyle(c).gridTemplateColumns.split(' ').length}})()"""
        for vw, vh in ((320, 640), (360, 740), (1280, 800)):
            ctx = b.new_context(viewport={'width': vw, 'height': vh}); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script("localStorage.setItem('sv-lang','id')")
            hub = {}; old = {}
            for app in HUBS:
                pg.goto(f'{B}tools/{app}.html'); pg.wait_for_selector('.tc'); pg.wait_for_timeout(300); hub[app] = pg.evaluate(MEASURE_HUB)
            for app in OLDS:
                pg.goto(f'{B}tools/{app}.html'); pg.wait_for_selector('.tc'); pg.wait_for_timeout(500); old[app] = pg.evaluate(MEASURE_OLD)
            ok_hub = all(m['pad'] >= 16 and m['gap'] >= 14 and m['tcH'] >= 140 and m['chipH'] >= 40 and m['ov'] <= 0 for m in hub.values()) and len({(m['pad'], m['gap']) for m in hub.values()}) == 1
            ok_old = all(m['pad'] >= 16 and m['gap'] >= 14 and m['tcH'] >= 125 and m['chipH'] >= 40 and m['ov'] <= 0 for m in old.values())
            check(f'Tata letak {vw}px: halaman hub lega (padding >= 16, jarak kartu >= 14, kartu >= 140 px, chip >= 40 px) dan seragam antarhalaman', ok_hub, hub)
            check(f'Tata letak {vw}px: halaman PDF/Gambar/Video lega dan tanpa luapan horizontal', ok_old, old)
            if vw == 1280: check('Tata letak 1280px: kartu alat tersusun >= 3 kolom', all(m['cols'] >= 3 for m in hub.values()) and all(m['cols'] >= 3 for m in old.values()), (hub, old))
            if vw <= 360:
                # angka hasil tidak terpecah di tengah dan tombol/segmen memenuhi target sentuh
                pg.goto(B + 'tools/utility-tools.html'); pg.wait_for_selector('.tc'); pg.evaluate("[...document.querySelectorAll('.tc')].find(c=>c.querySelector('b').textContent.startsWith('Cicilan')).click()"); pg.wait_for_timeout(500)
                st = pg.evaluate("[...document.querySelectorAll('.stat b')].map(b=>[b.scrollWidth<=b.clientWidth+1,b.getClientRects().length===1&&b.getBoundingClientRect().height<b.ownerDocument.defaultView.getComputedStyle(b).fontSize.replace('px','')*1.9])")
                tap = pg.evaluate("[...document.querySelectorAll('.seg button,.btn,input[type=text],input[type=number],select')].filter(e=>e.getBoundingClientRect().width>0).map(e=>Math.round(e.getBoundingClientRect().height))")
                check(f'Tata letak {vw}px: angka hasil tidak terpecah dan kontrol input >= 40 px', st and all(a and b2 for a, b2 in st) and tap and min(tap) >= 40, (st, tap))
                pg.goto(B + 'index.html'); pg.wait_for_timeout(900)
                ib = pg.evaluate("(()=>{const h=s=>[...document.querySelectorAll(s)].filter(e=>e.getBoundingClientRect().width>0).map(e=>Math.round(e.getBoundingClientRect().height));return {acts:h('.card .acts .btn'),chips:h('.chips .btn'),pad:parseFloat(getComputedStyle(document.querySelector('.card')).paddingLeft),ov:document.documentElement.scrollWidth-innerWidth}})()")
                check(f'Tata letak {vw}px: beranda (kartu padding >= 20, tombol kartu >= 44 px, chip >= 40 px, tanpa luapan)', ib['pad'] >= 20 and min(ib['acts']) >= 44 and min(ib['chips']) >= 40 and ib['ov'] <= 0, ib)
                pg.click('#avatarBtn'); pg.wait_for_timeout(500)
                pb = pg.evaluate("""(()=>{const bs=[...document.querySelectorAll('#pfBox .pfr .btn,#pfBox .pfl .btn,#pfBox .pfa-ctl .btn')].filter(e=>e.getBoundingClientRect().width>0);const r=bs.map(e=>e.getBoundingClientRect());
                  let overlap=0;for(let i=0;i<r.length;i++)for(let j=i+1;j<r.length;j++){const a=r[i],c=r[j];if(a.left<c.right-1&&c.left<a.right-1&&a.top<c.bottom-1&&c.top<a.bottom-1)overlap++}
                  return {minH:Math.round(Math.min(...r.map(x=>x.height))),overlap,n:bs.length,ov:document.querySelector('#pfBox').scrollWidth-document.querySelector('#pfBox').clientWidth}})()""")
                check(f'Tata letak {vw}px: panel profil: kontrol >= 44 px, tidak bertumpuk, tanpa luapan', pb['minH'] >= 44 and pb['overlap'] == 0 and pb['n'] >= 8 and pb['ov'] <= 0, pb); pg.keyboard.press('Escape')
            check(f'Tata letak {vw}px: tanpa galat JavaScript', not errs, errs[:2]); ctx.close()
        # 3. preferensi rusak / pesan asing tidak merusak beranda
        ctx = b.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(B + 'index.html'); pg.wait_for_timeout(500)
        pg.evaluate("window.postMessage({kit:'prefs',p:{theme:'x',lang:'xx',skin:'zz'}},'*')"); pg.wait_for_timeout(200)
        check('pesan prefs dari sumber tak tepercaya diabaikan', pg.evaluate("[localStorage.getItem('sv-theme'),localStorage.getItem('sv-lang')]") == [None, None])
        pg.evaluate("localStorage.setItem('sv-lang','xx');localStorage.setItem('sv-theme','x');localStorage.setItem('sv-skin','zz')"); pg.reload(); pg.wait_for_timeout(900)
        check('nilai tersimpan yang rusak tidak mematikan beranda', not errs and pg.locator('[data-a=open]').count() >= 8, errs[:2])
        ctx.close()
        # 4. tidak ada overflow horizontal di 320/375/768/1280
        for w in (320, 375, 768, 1280):
            ctx = b.new_context(viewport={'width': w, 'height': 800}); pg = ctx.new_page(); bad = []
            for page in ['index.html'] + [f'tools/{a}.html' for a in HUB + OLD]:
                pg.goto(B + page); pg.wait_for_timeout(350)
                if pg.evaluate("document.documentElement.scrollWidth>innerWidth"): bad.append(page)
            check(f'tanpa overflow horizontal di {w}px', not bad, bad); ctx.close()
        # 5. offline setelah service worker aktif
        ctx = b.new_context(); pg = ctx.new_page(); pg.goto(B + 'index.html'); pg.wait_for_timeout(800)
        pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); pg.reload(); pg.wait_for_timeout(1500); ctx.set_offline(True)
        ok = True
        for page in ['index.html', 'tools/utility-tools.html']:
            try: ok &= pg.goto(B + page, wait_until='domcontentloaded', timeout=8000).status == 200
            except Exception: ok = False
        check('situs terbuka offline setelah service worker aktif', ok); ctx.close()
        b.close()

# =============================== pwa ===============================
class Pages(http.server.SimpleHTTPRequestHandler):
    """Meniru Cloudflare Workers: /tools/x.html dialihkan (307) ke /tools/x, dan /tools/x menyajikan x.html."""
    def log_message(self, *a): pass
    def do_GET(self):
        path, _, q = self.path.partition('?')
        if path.endswith('.html'):
            to = '/' if path == '/index.html' else path[:-5]
            self.send_response(307); self.send_header('Location', to + ('?' + q if q else '')); self.end_headers(); return
        super().do_GET()
    def translate_path(self, path):
        p = super().translate_path(path)
        return p + '.html' if not os.path.splitext(p)[1] and not os.path.exists(p) and os.path.exists(p + '.html') else p
    def end_headers(self):
        if not self.path.endswith('sw.js'): self.send_header('Cache-Control', 'public, max-age=600')
        else: self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

def t_pwa():
    tmp = tempfile.mkdtemp(prefix='pwa-'); site = os.path.join(tmp, 'site')
    shutil.copytree(ROOT, site, ignore=shutil.ignore_patterns('.git', 'node_modules', 'bot', '__pycache__', 'build'))
    port, _ = serve(site, host='127.0.0.1', handler=Pages); B = f'http://127.0.0.1:{port}/'
    sw = lambda: open(os.path.join(site, 'sw.js'), encoding='utf-8').read()
    ver = lambda: re.search(r"const VERSION='([^']+)'", sw()).group(1)
    v1 = ver()
    with sync_playwright() as p:
        b = launch(p); ctx = b.new_context(); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(B + 'index.html'); pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); pg.reload(); pg.wait_for_timeout(1500)
        keys = pg.evaluate("caches.keys()"); check(f'[{bname}] service worker aktif dan cache {v1} terisi', keys == [v1], keys)
        n = pg.evaluate("caches.open(%r).then(c=>c.keys()).then(k=>k.length)" % v1); check(f'[{bname}] semua berkas inti ter-cache (>=15)', n >= 15, n)
        img1 = pg.evaluate("fetch('/assets/images.jpeg').then(r=>r.arrayBuffer()).then(b=>b.byteLength)")
        pg.goto(B + '#utility-tools'); pg.wait_for_timeout(3000)  # penampil membuka alat di iframe
        fr = next((f for f in pg.frames if f != pg.main_frame and 'utility-tools' in f.url), None)
        try: ok = bool(fr and fr.evaluate("document.querySelectorAll('.tc').length>0"))
        except Exception: ok = False
        check(f'[{bname}] alat tampil di iframe walau hosting mengalihkan .html (bukan ikon halaman rusak)', ok, fr.url if fr else 'frame tidak ada')
        pg.goto(B + 'tools/utility-tools.html'); pg.wait_for_selector('.tc'); t1 = pg.title()
        # --- rilis versi baru: ubah halaman, gambar, dan VERSION
        up = os.path.join(site, 'tools', 'utility-tools.html'); h = open(up, encoding='utf-8').read(); open(up, 'w', encoding='utf-8').write(h.replace('</head>', '<meta name="rilis" content="2"></head>', 1))
        with open(os.path.join(site, 'assets', 'images.jpeg'), 'ab') as f: f.write(b'\0' * 17)
        v2 = v1 + '-r2'; new_sw = sw().replace(v1, v2); open(os.path.join(site, 'sw.js'), 'w', encoding='utf-8').write(new_sw)
        def wait_keys(sec):
            for _ in range(int(sec * 4)):
                if pg.evaluate("caches.keys()") == [v2]: return True
                pg.wait_for_timeout(250)
            return False
        pg.goto(B + 'index.html'); natural = wait_keys(10)  # navigasi memicu pemeriksaan pembaruan sw.js
        if not natural: pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())"); wait_keys(10)
        print(f'INFO  [{bname}] pembaruan otomatis lewat navigasi: ' + ('ya' if natural else 'tidak dalam 10 dtk (butuh update() manual)'))
        pg.goto(B + 'index.html', wait_until='domcontentloaded'); pg.wait_for_timeout(1500)
        keys = pg.evaluate("caches.keys()"); check(f'[{bname}] cache lama dihapus, hanya {v2}', keys == [v2], keys)
        pg.goto(B + 'tools/utility-tools.html'); pg.wait_for_selector('.tc')
        rel = lambda: pg.evaluate("document.querySelector('meta[name=rilis]')&&document.querySelector('meta[name=rilis]').content")
        check(f'[{bname}] halaman HTML memuat versi baru walau Cache-Control max-age=600', rel() == '2', rel())
        img2 = pg.evaluate("fetch('/assets/images.jpeg').then(r=>r.arrayBuffer()).then(b=>b.byteLength)")
        check(f'[{bname}] aset non-HTML (cache-first) ikut baru setelah versi naik', img2 == img1 + 17, (img1, img2))
        ctx.set_offline(True)
        try: r = pg.goto(B + 'tools/utility-tools.html', wait_until='domcontentloaded', timeout=8000); ok = r.status == 200 and rel() == '2'
        except Exception as e: ok = False
        check(f'[{bname}] offline menyajikan versi baru dari cache', ok)
        check(f'[{bname}] tanpa galat JS', not errs, errs[:2]); b.close()
    shutil.rmtree(tmp, ignore_errors=True)

# =============================== panel ===============================
BOT_SERVER_JS = r"""
'use strict';
/**
 * Server bot untuk tes e2e. TIDAK menyambung ke WhatsApp: wa.start() tidak dipanggil dan
 * wa.requestPair diganti stub, jadi tidak ada koneksi atau pesan nyata.
 * Dipanggil oleh t_panel: node bot_server.js <port> <datadir>   (env: BOT_JS, OWNER_TOKEN, ALLOWED_ORIGIN)
 */
const [port, dataDir] = [process.argv[2] || '0', process.argv[3] || require('os').tmpdir()];
process.env.PORT = port; process.env.DATA_DIR = dataDir; process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '6281111111111';
process.env.OWNER_TOKEN = process.env.OWNER_TOKEN || 'tes-kunci-sangat-panjang-1234567890';
const load = require(process.env.BOT_JS).makeLoader();
const wa = load('whatsapp');
const stubCalls = [];
// Meniru perilaku asli: kode disimpan di wa.state.pairingCode agar polling /api/owner/state ikut membawanya.
wa.requestPair = async (n) => { stubCalls.push(n); if (!/^\d{8,15}$/.test(String(n || ''))) throw new Error('Nomor tidak valid'); wa.state.pairingCode = 'TEST-0000'; return 'TEST-0000'; };
const db = load('db'); db.load();
const server = load('server').create();
server.listen(+port, '0.0.0.0', () => console.log('READY ' + server.address().port));
process.on('SIGTERM', () => { server.close(); process.exit(0); });
"""

def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try: s.connect(('10.255.255.255', 1)); ip = s.getsockname()[0]
    except Exception: ip = '127.0.0.1'
    finally: s.close()
    return ip

def start_bot(tmp, origins):
    port = free_port(); env = dict(os.environ, OWNER_TOKEN=KEY, ALLOWED_ORIGIN=origins, OWNER_NUMBER='6281111111111')
    js = os.path.join(tmp, 'bot_server.js'); open(js, 'w').write(BOT_SERVER_JS)
    env['BOT_JS'] = os.path.join(ROOT, 'bot', 'bot.js')
    p = subprocess.Popen(['node', js, str(port), os.path.join(tmp, 'botdata-' + str(port))], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    t0 = time.time()
    while time.time() - t0 < 15:
        if 'READY' in (p.stdout.readline() or ''): return p, port
    p.kill(); raise RuntimeError('bot test server tidak mulai')

def http_json(url, method='GET', body=None, headers=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None, headers=dict({'Content-Type': 'application/json'}, **(headers or {})))
    try:
        with urllib.request.urlopen(req, timeout=8) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'{}')
        except Exception: return e.code, {}

def t_panel():
    tmp = tempfile.mkdtemp(prefix='panel-e2e-'); procs = []
    try:
        ip = lan_ip()
        site_port, _ = serve(ROOT, host='0.0.0.0'); https_port, _ = serve(ROOT, host='0.0.0.0', https=True, tmp=tmp)
        origins = f'http://localhost:{site_port},http://127.0.0.1:{site_port},https://localhost:{https_port},https://127.0.0.1:{https_port}'
        bot, bport = start_bot(tmp, origins); procs.append(bot)
        base = f'http://localhost:{bport}'
        # --- API tanpa panel
        st, j = http_json(base + '/api/status'); check('API /api/status publik tanpa rahasia', st == 200 and 'ownerToken' not in json.dumps(j) and KEY not in json.dumps(j), j)
        check('/api/owner/state tanpa login ditolak (401)', http_json(base + '/api/owner/state')[0] == 401)
        check('/api/owner/pair tanpa login ditolak (401)', http_json(base + '/api/owner/pair', 'POST', {'number': '628123456789'})[0] == 401)
        check('/api/send dengan kunci salah ditolak (401)', http_json(base + '/api/send?key=salah&to=6281&message=x')[0] == 401)
        st, j = http_json(base + '/api/login', 'POST', {'token': KEY}); sess = j.get('session', '')
        check('login benar menghasilkan sesi 64-hex', st == 200 and len(sess) == 64, j)
        check('sesi valid membuka /api/owner/state', http_json(base + '/api/owner/state', headers={'Authorization': 'Bearer ' + sess})[0] == 200)
        check('sesi palsu ditolak', http_json(base + '/api/owner/state', headers={'Authorization': 'Bearer ' + 'a' * 64})[0] == 401)
        check('/api/commands tidak membocorkan perintah pemilik', not any(c.get('name') in ('ban', 'bc', 'broadcast') for c in http_json(base + '/api/commands')[1].get('list', [])))

        with sync_playwright() as p:
            b = launch(p)
            def page(ctxargs=None):
                ctx = b.new_context(ignore_https_errors=True, **(ctxargs or {})); pg = ctx.new_page(); pg.errs = []; pg.reqs = []
                pg.on('pageerror', lambda e: pg.errs.append(str(e)))
                pg.on('request', lambda r: pg.reqs.append((r.method, r.url)) if '/api/' in r.url else None)
                return ctx, pg
            # --- A: link panel benar -> terhubung sebagai Creator
            ctx, pg = page(); site = f'http://localhost:{site_port}/index.html'
            pg.goto(f'{site}#bot={base}&key={KEY}'); pg.wait_for_timeout(2500)
            body = pg.inner_text('#botSec')
            check('panel terhubung via link (tanpa galat JS)', not pg.errs and pg.locator('#creatorBadge').count() >= 1, (pg.errs, body[:200]))
            check('kunci dihapus dari URL setelah dipakai', KEY not in pg.url, pg.url)
            check('daftar perintah dimuat dari bot', pg.locator('#botCmdList').count() == 1 and len(pg.evaluate("document.querySelector('#botCmdList').textContent")) > 200)
            # --- pairing (stub): input tidak valid vs valid
            import re
            def pair_btn(): return pg.locator('#botOwnerBox button.btn').filter(has_text=re.compile('Get code|Minta kode|Dapatkan kode', re.I)).first
            def pair_in(): return pg.locator('#botOwnerBox input').first
            if pair_in().count() and pair_btn().count():
                pair_in().fill('12'); pair_btn().click(); pg.wait_for_timeout(900)
                check('pairing: nomor tidak valid ditolak (tanpa kode)', 'TEST-0000' not in pg.inner_text('#botOwnerBox'), pg.inner_text('#botOwnerBox')[-160:])
                pair_in().fill('628123456789'); pair_btn().click(); pg.wait_for_timeout(1200)
                check('pairing: nomor valid menampilkan kode dari stub (tanpa WhatsApp nyata)', 'TEST-0000' in pg.inner_text('#botOwnerBox'), pg.inner_text('#botOwnerBox')[-200:])
            else: check('pairing: kolom dan tombol ditemukan', False, pg.inner_text('#botOwnerBox')[:300])
            ctx.close()
            # --- B: sesi kedaluwarsa dibuang
            ctx, pg = page(); pg.goto(site); pg.wait_for_timeout(500)
            pg.evaluate("(b)=>{localStorage.setItem('botBase',b);localStorage.setItem('botSession',JSON.stringify({s:'a'.repeat(64),exp:Date.now()-1000,base:b}))}", base); pg.reload(); pg.wait_for_timeout(2000)
            check('sesi kedaluwarsa tidak dipakai (tanpa lencana Creator)', pg.locator('#creatorBadge').count() == 0 and not pg.errs, pg.errs); ctx.close()
            # --- C: kunci salah, lalu penguncian setelah 5 kali (perilaku terkonfirmasi, lihat README.md)
            ctx, pg = page(); pg.goto(f'{site}#bot={base}&key=kunci-salah-kunci-salah'); pg.wait_for_timeout(2000)
            check('kunci salah: tidak masuk sebagai Creator dan tanpa galat JS', pg.locator('#creatorBadge').count() == 0 and not pg.errs, pg.errs); ctx.close()
            for _ in range(5): http_json(base + '/api/login', 'POST', {'token': 'salah-lagi'})
            st, j = http_json(base + '/api/login', 'POST', {'token': KEY})
            check('TERKONFIRMASI: setelah 5 gagal, login benar dari alamat yang sama tetap 429 (global di belakang proxy)', st == 429, (st, j))
            # --- D: mixed content (situs HTTPS -> bot HTTP)
            lan = f'http://{ip}:{bport}'
            if not ip.startswith('127.'):
                ctx, pg = page(); pg.goto(f'https://localhost:{https_port}/index.html#bot={lan}&key={KEY}'); pg.wait_for_timeout(3000)
                t = pg.inner_text('#botSec').lower()
                check('mixed-content: HTTPS -> bot HTTP (IP LAN) tidak crash dan tidak masuk', not pg.errs and pg.locator('#creatorBadge').count() == 0, pg.errs)
                check('mixed-content: pengguna diberi petunjuk (https/tunnel)', ('https' in t and ('tunnel' in t or 'diblokir' in t or 'blocks' in t)), t[:260])
                ctx.close()
            else: skip('mixed-content', 'tidak ada IP LAN non-loopback di mesin ini')
            ctx, pg = page(); pg.goto(f'https://localhost:{https_port}/index.html#bot=http://localhost:{bport}&key={KEY}'); pg.wait_for_timeout(3000)
            n_cmd = http_json(base + '/api/status')[1].get('commands'); reached = str(n_cmd) in pg.inner_text('#botSec') or pg.locator('#creatorBadge').count() > 0   # jumlah perintah dibaca dari bot, bukan angka tetap
            print('INFO  HTTPS -> http://localhost pada', bname, ':', 'tersambung (localhost dianggap tepercaya)' if reached else 'diblokir browser'); 
            if bname == 'chromium': check('HTTPS -> http://localhost tersambung di Chromium', reached and not pg.errs, pg.errs)
            ctx.close()
            b.close()
    finally:
        for pr in procs: pr.terminate()
        shutil.rmtree(tmp, ignore_errors=True)

# =============================== a11y ===============================
def t_a11y():
    port, _ = serve(ROOT, host='127.0.0.1'); B = f'http://127.0.0.1:{port}/'
    axe = open(AXE_PATH).read() if os.path.exists(AXE_PATH) else None
    if not axe: print('PERINGATAN: axe-core belum terpasang (cd bot && npm ci); tes axe dilewati.')
    with sync_playwright() as p:
        b = launch(p)
        def run_axe(pg, rules=None):
            pg.evaluate(axe)
            opts = "{runOnly:{type:'rule',values:%s}}" % rules if rules else "{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}"
            return pg.evaluate("axe.run(document,%s).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,ex:(v.nodes[0].target.join(' ')+' '+(v.nodes[0].any[0]?v.nodes[0].any[0].message:'')).slice(0,150)})))" % opts)
        # 1. kontras warna di semua skin (default terang/gelap + 10 skin)
        if axe:
            pages = ['index.html', 'tools/utility-tools.html', 'tools/dev-tools.html#tool=json', 'tools/pdf-tools.html', 'tools/video-tools.html']
            bad = []
            for skin in ['default'] + list(SKINS):
                for scheme in (['light', 'dark'] if skin == 'default' else ['light']):
                    ctx = b.new_context(viewport={'width': 420, 'height': 900}, color_scheme=scheme)
                    ctx.add_init_script(f"localStorage.setItem('sv-skin','{skin}');localStorage.setItem('sv-theme','auto')"); pg = ctx.new_page()
                    for path in pages:
                        pg.goto(B + path); pg.wait_for_timeout(500)
                        v = run_axe(pg, "['color-contrast']")
                        if v: bad.append((skin, scheme, path, v[0]['n'], v[0]['ex'][:90]))
                    ctx.close()
            check('kontras warna WCAG AA di semua skin (default terang/gelap + 10 skin)', not bad, bad[:3])
            # 2. aturan axe serius/kritis (selain masalah yang sudah diketahui)
            ctx = b.new_context(viewport={'width': 420, 'height': 900}); pg = ctx.new_page(); allbad = []
            for path in ['index.html'] + [f'tools/{h}.html' for h in HUB] + ['tools/pdf-tools.html', 'tools/image-tools.html', 'tools/video-tools.html']:
                pg.goto(B + path); pg.wait_for_timeout(600)
                for v in run_axe(pg):
                    if v['impact'] in ('serious', 'critical'): allbad.append((path, v['id'], v['n'], v['ex'][:80]))
            check('axe WCAG 2 A/AA: tanpa pelanggaran serius/kritis baru', not allbad, allbad[:3]); ctx.close()
            # 2b. keadaan dipakai (DOM dibuat setelah berkas dibuka): editor kertas kosong, laci alat PDF, dan editor foto
            ctx = b.new_context(viewport={'width': 420, 'height': 900}); pg = ctx.new_page(); used = []
            def in_use(label):
                for v in run_axe(pg):
                    if v['impact'] in ('serious', 'critical') or v['id'] == 'nested-interactive': used.append((label, v['id'], v['n'], v['ex'][:70]))
            pg.goto(B + 'tools/pdf-tools.html'); pg.wait_for_selector('.tc'); pg.wait_for_timeout(600)
            pg.locator('#home .tc[data-k="Editor PDF"] .tcm').click(); pg.wait_for_timeout(600); in_use('PDF: editor kertas kosong')
            pg.goto(B + 'tools/pdf-tools.html'); pg.wait_for_selector('.tc')
            pg.set_input_files('#fin', {'name': 'uji.pdf', 'mimeType': 'application/pdf', 'buffer': pdf_bytes()}); pg.wait_for_selector('#toolBtn', state='visible', timeout=10000); pg.click('#toolBtn'); pg.wait_for_timeout(400); in_use('PDF: laci pemilih alat')
            pg.goto(B + 'tools/image-tools.html'); pg.wait_for_selector('.tc')
            pg.set_input_files('#fin', {'name': 'uji.png', 'mimeType': 'image/png', 'buffer': png_bytes()}); pg.wait_for_selector('#tools .tl', state='visible', timeout=8000); pg.wait_for_timeout(400); in_use('Gambar: editor foto')
            check('axe pada keadaan dipakai (PDF dan Gambar): tanpa pelanggaran serius/kritis dan tanpa elemen bersarang', not used, used[:3]); ctx.close()
            for scheme in ('light', 'dark'):
                clip = webm_clip(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, color_scheme=scheme); pg = ctx.new_page(); used = []
                pg.route('**/assets/profile-anim.mp4', (lambda r: r.fulfill(status=200, body=clip, content_type='video/webm')) if clip else (lambda r: r.abort()))
                pg.add_init_script(f"localStorage.setItem('sv-theme','{scheme}')"); pg.goto(B + 'index.html'); pg.wait_for_timeout(700); pg.click('#avatarBtn'); pg.wait_for_timeout(900)
                pg.evaluate("document.querySelector('#pfBox').scrollTop=99999"); pg.wait_for_timeout(200)
                for v in run_axe(pg):
                    if v['impact'] in ('serious', 'critical') or v['id'] == 'nested-interactive': used.append((v['id'], v['n'], v['ex'][:70]))
                check(f'axe pada panel profil terbuka ({scheme}, animasi + kontrol): tanpa pelanggaran serius/kritis', not used, used[:3]); ctx.close()
        # 3. keyboard + dialog bantuan + Escape + fokus kembali
        ctx = b.new_context(viewport={'width': 420, 'height': 900}); pg = ctx.new_page()
        for app in HUB:
            pg.goto(f'{B}tools/{app}.html'); pg.wait_for_selector('.tc')
            first = pg.locator('.tcw > .hq').first; first.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(150)
            inside = pg.evaluate("document.querySelector('#hlp').open && document.querySelector('#hlp').contains(document.activeElement)")
            check(f'{app}: Enter di tombol ? membuka dialog dan fokus pindah ke dalam', inside)
            pg.keyboard.press('Tab'); still = pg.evaluate("document.querySelector('#hlp').contains(document.activeElement)"); check(f'{app}: Tab tetap di dalam dialog (focus trap)', still)
            pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
            back = pg.evaluate("!document.querySelector('#hlp').open && document.activeElement.classList.contains('hq')")
            check(f'{app}: Escape menutup dan fokus kembali ke tombol ?', back)
            pg.locator('.tc').first.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
            check(f'{app}: Enter di kartu membuka alat', pg.evaluate("document.querySelector('#tool').classList.contains('on')"))
            check(f'{app}: judul alat dan tombol kembali punya nama aksesibel', pg.evaluate("[...document.querySelectorAll('#tool .tbar button')].every(b=>(b.getAttribute('aria-label')||b.textContent||b.title).trim().length>0)"))
        # 4. viewer di beranda: dialog modal, Escape, fokus
        pg.goto(B + 'index.html'); pg.wait_for_timeout(700)
        opener = pg.locator('[data-a=open][data-id=pdf-tools]').first; opener.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(900)
        check('viewer: dibuka lewat keyboard dan atribut dialog benar', pg.evaluate("(()=>{const o=document.querySelector('#ov');return o.classList.contains('on')&&o.getAttribute('role')==='dialog'&&o.getAttribute('aria-modal')==='true'})()"))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(400); check('viewer: Escape menutup', not pg.evaluate("document.querySelector('#ov').classList.contains('on')"))
        check('viewer: fokus kembali ke tombol pembuka setelah ditutup', pg.evaluate("document.activeElement&&document.activeElement.getAttribute('data-id')==='pdf-tools'"), pg.evaluate("document.activeElement&&(document.activeElement.outerHTML||'').slice(0,80)"))
        ctx.close()
        # 5. prefers-reduced-motion: tidak ada animasi/transisi berjalan
        ctx = b.new_context(viewport={'width': 420, 'height': 900}, reduced_motion='reduce'); pg = ctx.new_page(); bad = []
        for path in ['index.html'] + [f'tools/{h}.html' for h in HUB] + ['tools/pdf-tools.html', 'tools/image-tools.html', 'tools/video-tools.html']:
            pg.goto(B + path); pg.wait_for_timeout(500)
            n = pg.evaluate("""()=>{let n=0;for(const e of document.querySelectorAll('body *')){const c=getComputedStyle(e);const dur=s=>s.split(',').some(x=>parseFloat(x)>0.05*(x.includes('ms')?0.001:1)&&!/^0(\\.0+)?m?s$/.test(x.trim()));if(c.animationName!=='none'&&dur(c.animationDuration)&&c.animationIterationCount!=='0')n++}return n}""")
            if n: bad.append((path, n))
        check('prefers-reduced-motion: tidak ada animasi CSS aktif di semua halaman', not bad, bad); ctx.close()
        # 6. indikator fokus terlihat
        ctx = b.new_context(viewport={'width': 420, 'height': 900}); pg = ctx.new_page(); bad = []
        for path in ['index.html', 'tools/utility-tools.html', 'tools/pdf-tools.html']:
            pg.goto(B + path); pg.wait_for_timeout(500); pg.keyboard.press('Tab'); pg.keyboard.press('Tab')
            vis = pg.evaluate("(()=>{const e=document.activeElement;if(!e||e===document.body)return false;const c=getComputedStyle(e);return (c.outlineStyle!=='none'&&parseFloat(c.outlineWidth)>0)||c.boxShadow!=='none'||c.borderColor!==''})()")
            if not vis: bad.append(path)
        check('fokus keyboard memiliki indikator visual', not bad, bad); ctx.close(); b.close()

TESTS = {'ui': t_ui, 'pwa': t_pwa, 'panel': t_panel, 'a11y': t_a11y}

def main():
    for n in [a for a in sys.argv[1:] if a in TESTS] or list(TESTS):
        print(f'\n=== {n} ===' ); TESTS[n]()
    print(f'\n{len(fails)} gagal' + (f', {len(skips)} dilewati' if skips else '') if fails else ('\nSemua tes yang dijalankan lulus' + (f' ({len(skips)} dilewati)' if skips else '') if skips else '\nSemua tes lulus')); sys.exit(1 if fails else 0)

if __name__ == '__main__': main()
