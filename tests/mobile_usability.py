"""Render the personal site locally; verify mobile layout and interactions."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
PAGES=["index.html","research.html","projects.html","publications.html","people.html","teaching.html","service.html","resources.html","about.html"]
PAGES=PAGES+["en/"+p for p in PAGES]+["cinema/index.html","cinema/stats.html","cinema/credits.html"]
MEDIA=["cinema/index.html?view=gallery","cinema/index.html?view=directors","cinema/index.html?lang=en&view=gallery","cinema/index.html?lang=en&view=directors","cinema/favorites/index.html","listening/index.html","listening/albums/index.html","listening/artists/index.html","listening/reviews/index.html","listening/favorites/index.html","listening/stats/index.html","reading/index.html","reading/en/index.html","visiting/index.html","visiting/en/index.html"]
MEDIA += [p+"?lang=en" for p in MEDIA if p.startswith(("listening/","cinema/favorites/"))]
PAGES += MEDIA
WIDTHS=[320,375,390,430,768,1024,1440]
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/"public")))
Thread(target=server.serve_forever,daemon=True).start()
base=f"http://127.0.0.1:{server.server_port}/miguel/"
failures=[]
count=0
def check(page,path,width):
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(base) else route.abort())
    response=page.goto(base+path,wait_until="load")
    assert response and response.ok,"Page response failed"
    expect(page.locator("h1:visible")).to_have_count(1)
    page.locator("h1:visible").wait_for()
    page.evaluate("document.fonts.ready")
    width_info=page.evaluate("""() => {
      const w=document.documentElement.clientWidth;
      return {w,scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('main *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>w+2&&getComputedStyle(e).position!=='absolute'}).slice(0,8).map(e=>e.tagName+'.'+String(e.className).slice(0,80))}
    }""")
    assert width_info["scroll"]<=width_info["w"]+2, str(width_info)
    if path!="cinema/credits.html" and width<=1100 and (path not in MEDIA or page.locator(".menu-button").count()):
        btn=page.locator(".menu-button")
        expect(btn).to_be_visible()
        box=btn.bounding_box()
        assert box["width"]>=44 and box["height"]>=44,"Small menu button"
        btn.click()
        expect(page.locator(".mobile-nav")).to_be_visible()
        expect(btn).to_have_attribute("aria-expanded","true")
        assert page.locator(".mobile-nav a").count()>=8
        page.keyboard.press("Escape")
        expect(page.locator(".mobile-nav")).not_to_be_visible()
        expect(btn).to_have_attribute("aria-expanded","false")
        assert page.evaluate("document.body.style.overflow")=="" 
    if path=="cinema/index.html":
        expect(page.locator("#list article").first).to_be_visible()
        expect(page.locator("#list .work-links a").first).to_be_visible()
        page.locator("#search").fill("Callback")
        expect(page.locator("#list h3").first).to_contain_text("Callback",timeout=5000)
        page.locator('[data-section="shows"]').click()
        expect(page.locator("#list article").first).to_be_visible()
    if path=="cinema/stats.html":
        bar=page.locator("#yearchart .barcol").first
        bar.click()
        expect(page.locator("#year-detail")).to_contain_text("filmes")
    if path.endswith("publications.html"):
        filters=page.locator("[data-pub-filter-type]")
        if filters.count()>1:
            filters.nth(1).click()
            expect(filters.nth(1)).to_have_attribute("aria-pressed","true")
    if "view=directors" in path:
        first=page.locator("#director-index a").first
        expect(first).to_be_visible()
        first.click()
        expect(page.locator("#gallery-grid article").first).to_be_visible()
    if "view=gallery" in path:
        expect(page.locator("#gallery-grid article").first).to_be_visible()
    if path in MEDIA or path=="cinema/index.html":
        assert page.evaluate("""() => [...document.querySelectorAll('img[data-artwork-type]')].every(i=>{const k=i.dataset.artworkType;return k==='book'||k==='place'||(k==='album'||k==='track'?i.width===i.height||i.getAttribute('width')===i.getAttribute('height'):Number(i.getAttribute('width'))*3===Number(i.getAttribute('height'))*2)})"""), "Artwork proportions inconsistent"
    assert not errors, "; ".join(errors)

try:
    with sync_playwright() as pw:
        for name,widths in [("chromium",WIDTHS),("webkit",[320,375,390,430,768])]:
            browser=getattr(pw,name).launch()
            for width in widths:
                for path in PAGES:
                    page=browser.new_page(viewport={"width":width,"height":932},is_mobile=width<=768,has_touch=width<=1100,device_scale_factor=1)
                    try:
                        check(page,path,width)
                        count+=1
                        print(f"PASS {name} {width} {path}",flush=True)
                    except Exception as e:
                        failures.append(f"{name} {width} {path}: {e}")
                        print("FAIL "+failures[-1],flush=True)
                    finally:
                        page.close()
            browser.close()
finally:
    server.shutdown()
print(f"PASS={count}; FAIL={len(failures)}")
for failure in failures: print(failure)
if failures: raise SystemExit(1)
