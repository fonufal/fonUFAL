from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from datetime import datetime, timezone, timedelta
from playwright.sync_api import sync_playwright
import json

EVIDENCE = Path("tempo-mobile-evidence")
EVIDENCE.mkdir(exist_ok=True)

ROOT = Path(__file__).resolve().parents[1] / "assets"
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}"
scope = {"id":"scope","project":"Projeto de pesquisa com nome extenso para teste de interface","semester":"2027.1","open":1}
day = datetime.now(timezone.utc) + timedelta(days=30)
day = day + timedelta(days=(1-day.weekday())%7)
day = day.date().isoformat()
meeting={"id":"m","day":day,"starts_at":day+"T17:00:00.000Z","ends_at":day+"T19:00:00.000Z","capacity":120,"state":"open","revision":1,"synced_revision":1,"sync_state":"synced"}
past={"id":"old","day":"2020-01-07","starts_at":"2020-01-07T17:00:00.000Z","ends_at":"2020-01-07T19:00:00.000Z","capacity":120,"state":"closed","revision":1,"synced_revision":1,"sync_state":"synced"}
talk={"meeting_id":"m","title":"Apresentação fictícia: análise experimental","abstract":"Resumo fictício para validação de layout.","presenter":"Nome de pesquisadora de teste","kind":"Resultados","duration":30,"material":"","mine":0}
slots={"0-"+str(t):"p" for t in range(14,44)}
slots.update({"1-"+str(t):"r" for t in range(14,24)})
plan={"slots":slots,"active_slots":slots,"status":"approved","version":1,"note":"","updated":"2026-12-14 10:00:00"}
team=[{"name":"Nome de bolsista fictício com nome completo muito longo","email":"test@example.org","slots":slots,"active_slots":slots,"status":"submitted","version":2}]
def run(browser, width, height, admin):
    ctx=browser.new_context(viewport={"width":width,"height":height},has_touch=True,is_mobile=True,device_scale_factor=1)
    page=ctx.new_page()
    errors=[]
    page.on("pageerror", lambda e: errors.append(str(e)))
    state={"talks":[dict(talk)],"plan":dict(plan),"posts":[]}
    def api(route):
        path=route.request.url.split("/api/")[1].split("?")[0]
        method=route.request.method
        if method!="GET":
            b=route.request.post_data_json or {}
            state["posts"].append((path,b))
            if path=="agenda/presentation":
                state["talks"].append({"meeting_id":"m","title":b["title"],"abstract":b["abstract"],"presenter":"Pessoa Teste","kind":b["kind"],"duration":b["duration"],"material":b["material"],"mine":1})
            if path=="plan":
                state["plan"]={**state["plan"],"slots":b["slots"],"status":b["status"],"version":2}
            value={"ok":True}
        else:
            value={
                "me":{"user":{"name":"Pessoa Teste","email":"test@example.org","admin":admin},"scopes":[scope],"agenda":True},
                "agenda":{"meetings":[past,meeting],"talks":state["talks"],"meet":"https://meet.google.com/abc-defg-hij"},
                "group":{"activities":[],"resources":[{"id":"e","name":"Equipamento fictício","kind":"equipment"},{"id":"o","name":"Orientador fictício","kind":"orientation"}],"availability":[],"minutes":[],"members":[]},
                "group/availability-map":{"total":5,"slots":{"0-14":4}},
                "plan":{"plan":state["plan"],"history":[]},
                "admin/team":{"team":team},
                "admin/history":{"history":[]}
            }.get(path,{"error":"unknown"})
        route.fulfill(status=200,content_type="application/json",body=json.dumps(value))
    page.route("**/api/**",api)
    page.route("https://fonts.googleapis.com/**",lambda r:r.fulfill(status=200,content_type="text/css",body=""))
    page.goto(url,wait_until="networkidle")
    page.locator("h1").filter(has_text="Agenda").wait_for()
    def fits(name):
        size=page.evaluate("({view:document.documentElement.clientWidth,doc:document.documentElement.scrollWidth})")
        assert size["doc"]<=size["view"]+1,(name,width,size)
        assert not errors,(name,width,errors)
        nav=page.evaluate("""() => [...document.querySelectorAll('#nav > *')].filter(e=>e.getClientRects().length).map(e=>({l:e.getBoundingClientRect().left,r:e.getBoundingClientRect().right}))""")
        assert all(nav[i]["r"]<=nav[i+1]["l"]+1 for i in range(len(nav)-1)),(name,width,nav)
        assert all(x["l"]>=-1 and x["r"]<=width+1 for x in nav),(name,width,nav)
    def tab(name,heading):
        b=page.locator(f'[data-tab="{name}"]')
        if b.is_visible(): b.click()
        else: page.locator("#nav-more").select_option(name)
        page.locator("h1").filter(has_text=heading).wait_for()
        fits(name)
    fits("agenda")
    assert page.locator(".month-grid [data-date]").count()>=28
    page.locator("#month-next").click()
    fits("month-next")
    page.locator("#month-prev").click()
    page.locator("#month-today").click()
    page.locator(".month-grid [data-date]").first.click()
    assert page.locator(".month-grid [aria-pressed=true]").count()==1
    page.locator("#clear-day").click()
    assert page.locator(".month-grid [aria-pressed=true]").count()==0
    prefix=f"{browser.browser_type.name}-{width}-{'admin' if admin else 'member'}"
    page.screenshot(path=str(EVIDENCE/(prefix+"-agenda.png")),full_page=True)
    page.locator("[data-choose]").first.click()
    page.locator("#talk-form").wait_for()
    page.locator('#talk-form input[name="title"]').fill("Título fictício")
    page.locator('#talk-form textarea[name="abstract"]').fill("Conteúdo fictício")
    page.locator('#talk-form input[name="public"]').check()
    page.locator('#talk-form button.primary').click()
    page.wait_for_function("document.body.textContent.includes('Título fictício')")
    assert any(x[0]=="agenda/presentation" and x[1]["public"] for x in state["posts"])
    fits("presentation")
    page.screenshot(path=str(EVIDENCE/(prefix+"-presentation.png")),full_page=True)
    tab("activities","Atividades")
    tab("archive","Acervo")
    tab("availability","Disponibilidade")
    if not admin:
        tab("week","Minha semana")
        page.locator("#mobile-day").select_option("6")
        visible=page.locator("#editgrid .slot:visible")
        assert visible.count()==30,visible.count()
        cell=visible.first
        assert cell.bounding_box()["height"]>=44
        assert page.locator("#metric").bounding_box()["y"]<page.locator("#editgrid").bounding_box()["y"]
        assert page.locator("#editgrid").bounding_box()["y"]<height-110,(width,height,page.locator("#editgrid").bounding_box())
        page.screenshot(path=str(EVIDENCE/(prefix+"-week.png")),full_page=False)
        before=cell.get_attribute("aria-pressed")
        cell.tap()
        assert cell.get_attribute("aria-pressed")!=before
        after=cell.get_attribute("aria-pressed")
        cell.focus()
        cell.press("Enter")
        assert cell.get_attribute("aria-pressed")!=after
        save=page.locator("#save")
        assert save.bounding_box()["y"]+save.bounding_box()["height"]<=height
        save.click()
        page.wait_for_function("document.getElementById('save') && !document.getElementById('save').disabled")
        assert any(x[0]=="plan" for x in state["posts"])
        page.locator("#mobile-view").click()
        assert page.locator("#editgrid .slot:visible").count()==210
        fits("week")
        tab("history","Histórico")
    else:
        tab("team","Equipe")
        name=page.get_by_text(team[0]["name"],exact=False).first
        assert name.is_visible()
        assert page.locator('[data-review][data-action="approve"]').is_visible()
        assert page.locator(".list tr").last.evaluate("e=>e.getBoundingClientRect().width")<=width
        assert page.locator("[data-review][data-action=approve]").evaluate("e=>e.closest('tr').textContent.includes('Nome de bolsista fictício')")
        page.screenshot(path=str(EVIDENCE/(prefix+"-team.png")),full_page=True)
        tab("group-admin","Acessos")
        tab("admin","Administração")
    tab("profile","Meu perfil")
    print(f"PASS {browser.browser_type.name} {width}x{height} {'coordenação' if admin else 'bolsista'}",flush=True)
    ctx.close()

with sync_playwright() as p:
    for engine in (p.chromium,p.webkit):
        browser=engine.launch()
        for width,height in ((320,740),(390,844),(430,932)):
            for admin in (False,True):
                run(browser,width,height,admin)
        browser.close()
server.shutdown()
