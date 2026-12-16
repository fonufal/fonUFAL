from pathlib import Path
import os
import base64
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from datetime import datetime, timezone, timedelta
from playwright.sync_api import sync_playwright
import json

EVIDENCE = Path("tempo-mobile-evidence")
EVIDENCE.mkdir(exist_ok=True)
AUDIT_DEPS=os.environ.get("TEMPO_AUDIT_DEPS")
AUDIT_RESULTS=[]

def audit_styles():
    if not AUDIT_DEPS: return ""
    root=Path(AUDIT_DEPS)/"node_modules"
    pieces=[]
    for family,pkg,weights in [("Newsreader","@fontsource-variable/newsreader",[400,500,600]),("Inter","@fontsource/inter",[400,500,600,700]),("JetBrains Mono","@fontsource/jetbrains-mono",[500,600])]:
        files=root/pkg/"files"
        for weight in weights:
            if pkg.startswith("@fontsource-variable"):
                paths=sorted(files.glob("*-latin-wght-normal.woff2")) or sorted(files.glob("*-latin-standard-normal.woff2")) or sorted(files.glob("*-latin-*-normal.woff2"))
            else: paths=sorted(files.glob(f"*-latin-{weight}-normal.woff2"))
            if not paths: raise RuntimeError(f"Fonte de teste indisponível: {family} {weight}")
            data=base64.b64encode(paths[0].read_bytes()).decode("ascii")
            pieces.append(f"@font-face{{font-family:'{family}';font-style:normal;font-weight:{weight};src:url(data:font/woff2;base64,{data}) format('woff2');}}")
    return "\\n".join(pieces).replace("\\n","\n")
FONT_CSS=audit_styles()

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
team=[{"name":"Nome de bolsista fictício com nome completo muito longo","email":"test@example.org","slots":slots,"active_slots":slots,"status":"submitted","version":2,"role":"ic"}]
def run(browser, width, height, admin, role=None):
    v2=role is not None
    scoped_role=role not in ("researcher", "collaborator", None) or (role is None and not admin)
    test_scope={**scope,"role":None if role=="unclassified" else role,"min_slots":40 if role=="ic" else 0}
    if role=="unclassified": test_scope["project"]="Narrativas (teste)"
    today=datetime.now(timezone(timedelta(hours=-3))).date()
    monday=today-timedelta(days=today.weekday())
    room_days=[{"day":(monday+timedelta(days=i)).isoformat(),"people":[{"name":"Pesquisadora de teste","ranges":[{"start":16,"end":24}]},{"name":"Integrante com nome longo para validar a lista presencial","ranges":[{"start":18,"end":22}]}],"counts":[(int(16<=j<24)+int(18<=j<22)) for j in range(48)],"ownSlots":{"16":"p","17":"p"}} for i in range(7)]
    mobile=width<=850
    ctx=browser.new_context(viewport={"width":width,"height":height},has_touch=mobile,is_mobile=mobile,device_scale_factor=1)
    page=ctx.new_page()
    errors=[]
    page.on("pageerror", lambda e: errors.append(str(e)))
    free_day=(datetime.fromisoformat(day)+timedelta(days=7)).date().isoformat()
    free2_day=(datetime.fromisoformat(day)+timedelta(days=14)).date().isoformat()
    free_meeting={**meeting,"id":"free","day":free_day,"starts_at":free_day+"T17:00:00.000Z","ends_at":free_day+"T19:00:00.000Z"}
    free2_meeting={**meeting,"id":"free2","day":free2_day,"starts_at":free2_day+"T17:00:00.000Z","ends_at":free2_day+"T19:00:00.000Z"}
    past_talk={**talk,"meeting_id":"old","title":"Apresentação histórica de teste","outcome":"completed","visibility":"internal"}
    state={"talks":[dict(talk),past_talk] if v2 else [dict(talk)],"plan":dict(plan),"posts":[],"attendance":[],"weekly":{},"overrides":{}}
    def api(route):
        path=route.request.url.split("/api/")[1].split("?")[0]
        method=route.request.method
        if method!="GET":
            b=route.request.post_data_json or {}
            state["posts"].append((path,b))
            if path=="agenda/presentation":
                if b.get("remove"):
                    for t in state["talks"]:
                        if t["meeting_id"]==b["id"] and t["mine"]: t["outcome"]="cancelled"
                else:
                    state["talks"].append({"meeting_id":b["id"],"title":b["title"],"abstract":b["abstract"],"presenter":"Pessoa Teste","kind":b["kind"],"duration":b["duration"],"material":b["material"],"mine":1,"outcome":"scheduled","visibility":b.get("visibility","public")})
            if path=="agenda/series" and b.get("preview"):
                route.fulfill(status=200,content_type="application/json",body=json.dumps({"dates":[{"day":free_day,"exists":False},{"day":free2_day,"exists":False}]}))
                return
            if path=="agenda/move":
                for t in state["talks"]:
                    if t["meeting_id"]==b["from"] and t["mine"] and t.get("outcome")=="scheduled":
                        t["outcome"]="postponed"
                        state["talks"].append({**t,"meeting_id":b["to"],"outcome":"scheduled"})
                        break
            if path=="plan":
                state["plan"]={**state["plan"],"slots":b["slots"],"status":"approved" if b["status"]=="confirmed" else b["status"],"version":b["version"]+1,"updated":"2026-12-16 12:34:00","version_source":"self_confirmed" if b["status"]=="confirmed" else None}
                if b["status"]=="confirmed":
                    state["plan"].update(active_slots=b["slots"],active_source="self_confirmed",active_at="2026-12-16 12:34:00")
            if path=="calendar/room-weekly": state["weekly"]=b["slots"]
            if path=="calendar/room-day": state["overrides"][b["day"]]=b.get("slots",{})
            if path=="calendar/attendance" and method=="POST": state["attendance"].append({"id":"a","start_min":b["start"],"end_min":b["end"],"mine":1,"name":"Pessoa Teste"})
            if path=="loans" and method=="POST":
                state.setdefault("loans",[]).append({**b,"id":"loan-"+str(len(state.get("loans",[]))),"borrower":"test@example.org","borrower_name":"Pessoa Teste","title":"Tascam DR-40 (teste)" if b["kind"]=="equipment" else b["title"],"unit":"LF-TESTE" if b["kind"]=="equipment" else "","accepted_at":today.isoformat(),"status":"requested"})
            if path=="loans/status":
                for l in state.get("loans",[]):
                    if l["id"]==b["id"]: l["status"]=b["status"]
            value={"ok":True}
        else:
            value={
                "me":{"user":{"name":"Pessoa Teste","email":"test@example.org","admin":admin},"scopes":[test_scope] if (not v2 or scoped_role or admin) else [],"agenda":True,"calendarV2":v2,"loans":{"member":v2,"manage":admin and v2}},
                "agenda":{"meetings":[past,meeting,free_meeting,free2_meeting] if v2 else [past,meeting],"talks":state["talks"],"meet":"https://meet.google.com/abc-defg-hij"},
                "group":{"activities":[],"resources":[{"id":"e","name":"Equipamento fictício","kind":"equipment","manage":admin},{"id":"o","name":"Orientador fictício","kind":"orientation","manage":admin}],"availability":[],"minutes":[],"members":[{"email":"member@example.org","name":"Integrante de teste"}] if admin else [],"projects":[{**scope,"manage":admin}]},
                "calendar/delegates":{"grants":[]},
                "calendar/stipends":{"stipends":[],"profiles":[{"email":"member@example.org","scope_id":"scope","project":scope["project"],"semester":scope["semester"]}]},
                "group/availability-map":{"total":5,"slots":{"0-14":4}},
                "plan":{"plan":state["plan"],"history":[]},
                "admin/team":{"team":team},
                "admin/membership-audit":{"rows":[{"email":"test@example.org","name":"Integrante fictício","authorized":True,"admin":False,"agenda":True,"projects":[{"project":scope["project"],"semester":scope["semester"],"open":True,"role":"ic"}],"flags":[]}]},
                "admin/history":{"history":[]},
                "calendar/overview":{"own":[{"id":"scope","project":"Projeto fictício","semester":"2027.1","role":role,"min_slots":40 if role=="ic" else 0,"status":"approved","slots":40,"active":40}] if scoped_role and not admin else [],"admin":{"pending":[{"id":"scope","project":"Projeto","n":2}],"unclassified":[],"sync":"off"} if admin else None},
                "calendar/room":{"start":monday.isoformat(),"today":today.isoformat(),"days":room_days,"ownWeekly":state["weekly"],"ownOverrides":[{"day":k,"slots":v} for k,v in state["overrides"].items()],"hasProject":scoped_role and not admin},
                "calendar/attendance":{"day":today.isoformat(),"records":state["attendance"]},
                "loans/summary":{"pending":len(state.get("loans",[])),"records":state.get("loans",[])[:3],"manage":admin},
                "loans":{"catalog":[{"id":"test-item","category":"Áudio","name":"Tascam DR-40 (teste)","unit":"LF-TESTE","enabled":1,"note":""}],"records":state.get("loans",[]),"terms":{"version":"2026-12-v1","body":"Termo fictício"},"manage":admin,"today":today.isoformat()},
                "calendar/report":{"semester":"2026.2","group":admin,"project":None,"talks":[],"activities":[],"planning":[],"attendance":[],"counts":{"presentations":0,"activities":0,"attendanceMinutes":0}}
            }.get(path,{"error":"unknown"})
        if path=="plan" and method=="PUT": value.update(updated=state["plan"]["updated"],version=state["plan"]["version"])
        route.fulfill(status=200,content_type="application/json",body=json.dumps(value))
    page.route("**/api/**",api)
    audit=bool(AUDIT_DEPS and v2 and width in (390,1280) and role in ("researcher","admin","ic"))
    page.route("https://fonts.googleapis.com/**",lambda r:r.fulfill(status=200,content_type="text/css",body=FONT_CSS if audit else ""))
    page.goto(url,wait_until="networkidle")
    page.locator("h1").filter(has_text="Agenda").wait_for()
    def fits(name):
        if audit and name in ("agenda","meetings","presentation","room","room-week","attendance","week","team","activities","group-admin","archive","report","report-desktop","management","loans","loan-admin","loan-form-filled"):
            page.evaluate("document.fonts.ready")
            if not page.evaluate("typeof axe !== 'undefined'"):
                page.add_script_tag(path=str(Path(AUDIT_DEPS)/"node_modules"/"axe-core"/"axe.min.js"))
            result=page.evaluate("""async () => {const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return {violations:r.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary})).slice(0,8)})),incomplete:r.incomplete.map(v=>v.id),fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family)}}""")
            AUDIT_RESULTS.append({"engine":browser.browser_type.name,"width":width,"role":role,"page":name,**result})
            (EVIDENCE/"accessibility.json").write_text(json.dumps(AUDIT_RESULTS,ensure_ascii=False,indent=2))
            if name=="agenda": assert "Inter" in result["fonts"],result["fonts"]
        size=page.evaluate("({view:document.documentElement.clientWidth,doc:document.documentElement.scrollWidth})")
        if size["doc"]>size["view"]+1:
            page.screenshot(path=str(EVIDENCE/(f"FAIL-{browser.browser_type.name}-{width}-{role}-{name}.png")),full_page=True)
            print(page.evaluate("""() => [...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,id:e.id,cls:String(e.className),right:e.getBoundingClientRect().right})).filter(e=>e.right>document.documentElement.clientWidth+1).slice(0,25)"""),flush=True)
        assert size["doc"]<=size["view"]+1,(name,width,size)
        assert not errors,(name,width,errors)
        if not mobile: return
        nav=page.evaluate("""() => [...document.querySelectorAll('#nav > *')].filter(e=>e.getClientRects().length).map(e=>({l:e.getBoundingClientRect().left,r:e.getBoundingClientRect().right,t:e.getBoundingClientRect().top,b:e.getBoundingClientRect().bottom}))""")
        assert all(nav[i]["b"]<=nav[i+1]["t"]+1 or nav[i]["r"]<=nav[i+1]["l"]+1 for i in range(len(nav)-1)),(name,width,nav)
        assert all(x["l"]>=-1 and x["r"]<=width+1 for x in nav),(name,width,nav)
    def tab(name,heading):
        b=page.locator(f'#nav [data-tab="{name}"], #subnav [data-tab="{name}"]').first
        if b.is_visible(): b.click()
        elif v2 and page.locator("#mobile-more").is_visible() and page.locator(f'#mobile-menu [data-tab="{name}"]').count():
            page.locator("#mobile-more").click()
            page.locator(f'#mobile-menu [data-tab="{name}"]').click()
        elif v2:
            if name=="profile": page.locator("#account-action").click()
            else:
                parent={"report":"meetings","archive":"meetings","availability":"room","attendance":"room","history":"week","admin":"team","group-admin":"team","loan-admin":"team"}.get(name)
                assert parent, name
                pb=page.locator(f'#nav [data-tab="{parent}"]')
                if not pb.is_visible() and page.locator("#mobile-more").is_visible():
                    page.locator("#mobile-more").click()
                    page.locator(f'#mobile-menu [data-tab="{parent}"]').click()
                else: pb.click()
                page.locator(f'#subnav [data-tab="{name}"]').click()
        else: page.locator("#nav-more").select_option(name)
        page.locator("h1").filter(has_text=heading).wait_for()
        if name=="room" and v2: page.locator(".room-days").wait_for()
        if name=="attendance" and v2: page.locator("#attendance-form").wait_for()
        fits(name)
    if role=="unclassified":
        tab("week","Minha semana")
        page.get_by_text("Sem carga mínima ou homologação.",exact=True).wait_for()
        save=page.get_by_role("button",name="Salvar rascunho",exact=True)
        confirm=page.get_by_role("button",name="Confirmar planejamento",exact=True)
        assert save.is_enabled() and confirm.is_enabled()
        with page.expect_response(lambda r: "/api/plan?" in r.url and r.request.method=="PUT") as saved:
            save.click()
        assert saved.value.ok
        page.locator("#toast").filter(has_text="Rascunho salvo em").wait_for()
        page.on("dialog",lambda d:d.accept())
        with page.expect_response(lambda r: "/api/plan?" in r.url and r.request.method=="PUT") as published:
            confirm.click()
        assert published.value.ok
        page.locator("#toast").filter(has_text="Planejamento confirmado em").wait_for()
        assert [b["status"] for path,b in state["posts"] if path=="plan"]==["draft","confirmed"]
        assert not errors,errors
        print(f"PASS {browser.browser_type.name} {width}x{height} vínculo vigente sem perfil: rascunho e confirmação",flush=True)
        ctx.close()
        return
    fits("agenda")
    if v2:
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.classList.contains('skip-link')")
        page.keyboard.press("Enter")
        assert page.evaluate("document.activeElement.id==='main'")
        assert page.locator("#nav").get_attribute("aria-label")
        assert page.locator("h1").count()==1
    assert page.locator(".month-grid [data-date]").count()>=28
    if v2: page.locator("#full-calendar > summary").click()
    page.locator("#month-next").click()
    fits("month-next")
    page.locator("#month-prev").click()
    page.locator("#month-today").click()
    page.locator(".month-grid [data-date]").first.click()
    assert page.locator(".month-grid [aria-pressed=true]").count()==1
    page.locator("#clear-day").click()
    assert page.locator(".month-grid [aria-pressed=true]").count()==0
    if v2:
        assert page.locator(".dashboard-top").count()==1
        page.locator("#full-calendar > summary").click()
    prefix=f"{browser.browser_type.name}-{width}-{role or ('admin' if admin else 'member')}"
    page.screenshot(path=str(EVIDENCE/(prefix+"-agenda.png")),full_page=True)
    if v2:
        page.locator(".dash-feature button").click()
        page.locator("h1").filter(has_text="Reuniões").wait_for()
        page.locator("[data-meeting-card=m]").wait_for()
        assert page.locator("[data-meeting-card=m] .talk-summary").get_attribute("open") is not None
        tab("agenda","Agenda")
    def loan_mobile_bounds(form):
        if not mobile: return
        for key in ("pickup","due"):
            el=form.locator(f"[name={key}]")
            assert el.evaluate("e=>{const b=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return b.left>=p.left-1&&b.right<=p.right+1&&b.right<=document.documentElement.clientWidth+1&&b.width>0}"),(width,key)
            # A native date widget can delegate or decline programmatic focus
            # in WebKit. Check keyboard focus when obtained, and always test
            # the actual touch path; neither visibility assertion is waived.
            el.focus()
            if el.evaluate("e=>document.activeElement===e"):
                page.locator("#nav").wait_for(state="hidden",timeout=5000)
                el.blur()
                page.locator("#nav").wait_for(state="visible",timeout=5000)
            el.tap()
            page.locator("#nav").wait_for(state="hidden",timeout=5000)
            assert page.locator("body").evaluate("e=>e.classList.contains('loan-editing')"),(width,key)
            page.locator(".page-heading h1").tap()
            page.locator("#nav").wait_for(state="visible",timeout=5000)
        reason=form.locator("[name=reason]")
        reason.scroll_into_view_if_needed()
        reason.focus()
        page.locator("#nav").wait_for(state="hidden")
        reason.fill("Coleta experimental de teste")
        page.screenshot(path=str(EVIDENCE/(prefix+"-loan-mobile-edit.png")),full_page=False)
        reason.blur()
        page.locator("#nav").wait_for(state="visible")
        reason.tap()
        page.locator("#nav").wait_for(state="hidden",timeout=5000)
        page.locator(".page-heading h1").tap()
        page.locator("#nav").wait_for(state="visible",timeout=5000)
        fits("loans")
    if v2 and role=="ic" and width in (320,430):
        tab("loans","Empréstimos")
        page.locator("#loan-form").wait_for()
        form=page.locator("#loan-form")
        loan_mobile_bounds(form)
        page.once("dialog",lambda d:d.accept())
        tab("agenda","Agenda")
    if v2 and width in (390,1280):
        tab("loans","Empréstimos")
        page.locator("#loan-form").wait_for()
        fits("loans")
        page.screenshot(path=str(EVIDENCE/(prefix+"-loans.png")),full_page=True)
        form=page.locator("#loan-form")
        form.locator("[name=item_id]").select_option("test-item")
        form.locator("[name=pickup]").fill(free_day)
        form.locator("[name=due]").fill(free2_day)
        form.locator("[name=reason]").fill("Coleta experimental de teste")
        loan_mobile_bounds(form)
        form.locator("[name=accepted]").check()
        with page.expect_response(lambda r: r.url.endswith("/api/loans") and r.request.method=="POST"):
            form.locator("button[type=submit]").click()
        page.locator(".loan-record h3").filter(has_text="Tascam").wait_for()
        page.locator("[data-loan-tab=request]").click()
        form=page.locator("#loan-form")
        form.locator("[name=kind][value=book]").check()
        form.locator("[name=title]").fill("Livro fictício de fonética")
        form.locator("[name=pickup]").fill(free_day)
        form.locator("[name=due]").fill(free2_day)
        form.locator("[name=accepted]").check()
        fits("loan-form-filled")
        with page.expect_response(lambda r: r.url.endswith("/api/loans") and r.request.method=="POST"):
            form.locator("button[type=submit]").click()
        page.locator(".loan-record h3").filter(has_text="Livro fictício").wait_for()
        assert len(state.get("loans",[]))==2
        if admin:
            tab("loan-admin","Gestão de empréstimos")
            page.locator("[data-loan-tab=catalog]").click()
            page.locator("#loan-catalog-form").wait_for()
            page.screenshot(path=str(EVIDENCE/(prefix+"-loan-catalog.png")),full_page=True)
            page.locator("[data-loan-tab=records]").click()
            fits("loan-admin")
            page.screenshot(path=str(EVIDENCE/(prefix+"-loan-admin.png")),full_page=True)
            record=page.locator('[data-loan-id="loan-0"]')
            for status,label in (("approved","Aprovado"),("collected","Retirado"),("returned","Devolvido")):
                record.locator(".loan-decision summary").click()
                action=record.locator(".loan-action")
                action.locator("[name=status]").select_option(status)
                with page.expect_response(lambda r: "/api/loans/status" in r.url and r.request.method=="PUT"):
                    action.locator("button[type=submit]").click()
                record.locator(".loan-status").filter(has_text=label).wait_for()
                page.locator("#toast").filter(has_text="Registro salvo.").wait_for()
            record=page.locator('[data-loan-id="loan-1"]')
            record.locator(".loan-decision summary").click()
            action=record.locator(".loan-action")
            action.locator("[name=status]").select_option("cancelled")
            with page.expect_response(lambda r: "/api/loans/status" in r.url and r.request.method=="PUT"):
                action.locator("button[type=submit]").click()
            record.locator(".loan-status").filter(has_text="Cancelado").wait_for()
            page.locator("#toast").filter(has_text="Registro salvo.").wait_for()
        page.locator("#nav").wait_for(state="visible")
        tab("agenda","Agenda")
    if not mobile:
        tab("room","Sala")
        page.screenshot(path=str(EVIDENCE/(prefix+"-room.png")),full_page=True)
        page.locator("[data-room-view=week]").click()
        page.locator(".room-matrix").wait_for()
        fits("room-week-desktop")
        page.screenshot(path=str(EVIDENCE/(prefix+"-matrix.png")),full_page=True)
        if admin: tab("team","Gestão" if v2 else "Equipe");page.screenshot(path=str(EVIDENCE/(prefix+"-team.png")),full_page=True)
        if scoped_role and not admin:
            tab("week","Minha semana")
            assert page.locator("#metric").bounding_box()["y"]<page.locator("#editgrid").bounding_box()["y"]
            if role=="ic":
                assert page.locator("#metric small").inner_text().replace(" ","")=="/20h"
                assert page.locator("#submit").is_enabled()
                page.locator("#editgrid [data-slot=\"0-14\"]").press("Enter")
                assert page.locator("#submit").is_disabled()
                page.locator("#editgrid [data-slot=\"0-14\"]").press("Enter")
                assert page.locator("#submit").is_enabled()
                with page.expect_response(lambda r: "/api/plan?" in r.url and r.request.method=="PUT"):
                    page.locator("#save").click()
                page.wait_for_function("document.getElementById('save') && !document.getElementById('save').disabled && !document.getElementById('dirty').classList.contains('unsaved')")
            page.screenshot(path=str(EVIDENCE/(prefix+"-week.png")),full_page=True)
        tab("report","Relatório semestral")
        page.locator("#report-csv").wait_for()
        fits("report-desktop")
        page.screenshot(path=str(EVIDENCE/(prefix+"-report.png")),full_page=True)
        print(f"PASS {browser.browser_type.name} {width}x{height} {role} desktop",flush=True)
        ctx.close()
        return
    if v2:
        tab("meetings","Reuniões")
        assert page.locator('[data-choose="m"]').count()==0
        assert page.get_by_text("Data reservada",exact=False).count()>=1
        page.locator('[data-choose="free"]').click()
    else: page.locator("[data-choose]").first.click()
    page.locator("#talk-form").wait_for()
    page.locator('#talk-form input[name="title"]').fill("Título fictício")
    page.locator('#talk-form textarea[name="abstract"]').fill("Conteúdo fictício")
    if v2: page.locator('#talk-form select[name="visibility"]').select_option("public")
    page.locator('#talk-form input[name="public"]').check()
    page.locator('#talk-form button.primary').click()
    page.wait_for_function("document.body.textContent.includes('Título fictício')")
    assert any(x[0]=="agenda/presentation" and x[1]["public"] for x in state["posts"])
    fits("presentation")
    page.screenshot(path=str(EVIDENCE/(prefix+"-presentation.png")),full_page=True)
    if v2:
        page.locator("#move-to").select_option("free2")
        assert page.locator('#move-to option[value="m"]').count()==0
        page.once("dialog",lambda d:d.accept())
        page.locator("#move-talk").click()
        page.wait_for_function("document.querySelector('[data-choose=free]')?.textContent.includes('Agendar')")
        assert any(p=="agenda/move" and b["to"]=="free2" for p,b in state["posts"])
        page.once("dialog",lambda d:d.accept())
        page.locator("#remove-talk").click()
        page.wait_for_function("document.querySelector('[data-choose=free2]')?.textContent.includes('Agendar')")
        assert any(p=="agenda/presentation" and b.get("remove") for p,b in state["posts"])
        fits("booking-release")
    tab("activities","Pesquisa" if v2 else "Atividades")
    tab("archive","Acervo")
    if v2:
        page.locator("#archive-kind").select_option("Resultados")
        assert page.get_by_text("Apresentação histórica de teste",exact=True).count()==1
        page.locator("#archive-outcome").select_option("cancelled")
        assert page.get_by_text("Apresentação histórica de teste",exact=True).count()==0
        fits("archive-filter")
        page.locator("#archive-reset").click()
        tab("report","Relatório semestral")
        page.locator("#report-csv").wait_for()
        fits("report")
        page.screenshot(path=str(EVIDENCE/(prefix+"-report.png")),full_page=True)
    tab("availability","Disponibilidade")
    if v2:
        tab("room","Sala")
        assert page.locator(".room-roster").get_by_text("Pesquisadora de teste").is_visible()
        page.screenshot(path=str(EVIDENCE/(prefix+"-room.png")),full_page=True)
        page.locator("[data-room-view=week]").click()
        page.locator(".room-matrix").wait_for()
        assert page.locator(".room-matrix tbody tr").count()<=24
        page.locator("#room-hours").click()
        page.wait_for_function("document.querySelectorAll('.room-matrix tbody tr').length === 24")
        page.locator("#room-hours").click()
        page.locator(".room-matrix").wait_for()
        fits("room-week")
        page.screenshot(path=str(EVIDENCE/(prefix+"-matrix.png")),full_page=True)
        page.locator("[data-room-view=day]").click()
        page.locator("#room-day-form").wait_for(state="attached")
        page.locator("summary").filter(has_text="Alterar horários deste dia").click()
        page.locator("#day-empty").click()
        page.wait_for_function("document.getElementById('day-empty') !== null")
        assert any(x[0]=="calendar/room-day" and x[1]["slots"]=={} for x in state["posts"])
        if not scoped_role or admin:
            page.locator("summary").filter(has_text="Horários habituais").click()
            page.locator("#room-week-form button").click()
            assert page.locator("#weekly-ranges button").count()==1
            page.locator("#weekly-save").click()
            page.wait_for_function("document.getElementById('weekly-save') !== null")
            assert any(x[0]=="calendar/room-weekly" for x in state["posts"])
        tab("attendance","Frequência na sala")
        page.locator("#attendance-form").wait_for()
        fits("attendance")
        page.screenshot(path=str(EVIDENCE/(prefix+"-attendance.png")),full_page=True)
    if not admin and (not v2 or scoped_role):
        tab("week","Minha semana")
        if v2:
            assert (page.locator("#metric small").count()==1)==(role=="ic")
            assert ("Confirmar" in page.locator("#submit").inner_text())==(role!="ic")
            if not page.locator(".period-entry").evaluate("e=>e.open"): page.locator(".period-entry summary").click()
            page.locator("#period-entry button").click()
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
        if v2: assert save.bounding_box()["y"]+save.bounding_box()["height"]<=page.locator("#nav").bounding_box()["y"]+1
        save.click()
        page.wait_for_function("document.getElementById('save') && !document.getElementById('save').disabled")
        assert any(x[0]=="plan" for x in state["posts"])
        page.locator("#mobile-view").click()
        assert page.locator("#editgrid .slot:visible").count()==210
        fits("week")
        tab("history","Histórico")
    elif admin:
        tab("team","Gestão" if v2 else "Equipe")
        name=page.get_by_text(team[0]["name"],exact=False).first
        assert name.is_visible()
        assert page.locator('[data-review][data-action="approve"]').is_visible()
        assert page.locator(".list tr").last.evaluate("e=>e.getBoundingClientRect().width")<=width
        assert page.locator("[data-review][data-action=approve]").evaluate("e=>e.closest('tr').textContent.includes('Nome de bolsista fictício')")
        page.screenshot(path=str(EVIDENCE/(prefix+"-team.png")),full_page=True)
        tab("group-admin","Acessos")
        if v2 and width==390:
            f=page.locator("[data-operation=delegate]")
            f.locator("[name=email]").select_option("member@example.org")
            with page.expect_response(lambda r: "/api/calendar/delegates" in r.url and r.request.method=="PUT"):
                f.locator("button.primary").click()
            page.locator("#delegate-list").wait_for()
            assert any(p=="calendar/delegates" and b["email"]=="member@example.org" for p,b in state["posts"])
            page.locator("[data-operation=stipend]").wait_for()
            f=page.locator("[data-operation=stipend]")
            f.locator("[name=email]").select_option("member@example.org")
            f.locator("[name=label]").fill("IC teste")
            f.locator("[name=primary]").select_option("scope")
            f.locator("[name=scopes]").check()
            with page.expect_response(lambda r: "/api/calendar/stipends" in r.url and r.request.method=="PUT"):
                f.locator("button.primary").click()
            page.locator("#stipend-editor").wait_for()
            assert any(p=="calendar/stipends" and b["primary"]=="scope" for p,b in state["posts"])
            tab("activities","Pesquisa")
            f=page.locator("[data-operation=qualification]")
            f.evaluate("e=>e.closest('details').open=true")
            f.locator("[name=email]").fill("member@example.org")
            f.locator("[name=scope]").select_option("scope")
            with page.expect_response(lambda r: "/api/group/qualification" in r.url and r.request.method=="PUT"):
                f.locator("button.primary").click()
            page.locator("[data-operation=qualification]").wait_for(state="attached")
            page.locator("[data-operation=qualification]").evaluate("e=>e.closest('details').open=true")
            assert any(p=="group/qualification" and b["scope"]=="scope" for p,b in state["posts"])
            fits("management")
            page.screenshot(path=str(EVIDENCE/(prefix+"-management.png")),full_page=True)
        tab("admin","Administração")
        if v2 and width in (390,1280):
            page.locator("#membership-audit").click()
            page.locator(".membership-row").filter(has_text="Integrante fictício").wait_for()
            assert page.locator(".membership-row").count()==1
            fits("membership-audit")
            page.screenshot(path=str(EVIDENCE/(prefix+"-membership-audit.png")),full_page=True)
    tab("profile","Perfil")
    print(f"PASS {browser.browser_type.name} {width}x{height} {role or ('coordenação' if admin else 'bolsista')}",flush=True)
    ctx.close()

with sync_playwright() as p:
    # Exercise the previously failing WebKit IC narrow screen first,
    # without dropping or duplicating any scenario in the complete matrix.
    for engine in (p.webkit,p.chromium):
        browser=engine.launch()
        run(browser,390,844,False,"unclassified")
        if os.environ.get("TEMPO_PLAN_SMOKE_ONLY")=="1":
            browser.close()
            continue
        if engine.name=="webkit":
            run(browser,320,740,False,"ic")
        for width,height in ((320,740),(390,844),(430,932)):
            for admin in (False,True):
                run(browser,width,height,admin)
            for role in ("ic","postgraduate","researcher","collaborator","admin"):
                if engine.name=="webkit" and width==320 and role=="ic": continue
                run(browser,width,height,role=="admin",role)
        for role in ("ic","researcher","admin"):
            run(browser,1280,900,role=="admin",role)
        browser.close()
server.shutdown()
