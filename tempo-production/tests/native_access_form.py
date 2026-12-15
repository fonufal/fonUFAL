"""Render the actual access queue and submit its native form in Chromium/WebKit.
No external network, OAuth, real account, or production endpoint is used.
"""
from pathlib import Path
import json
import subprocess
from urllib.parse import parse_qs
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
script = """
import {accessQueue} from './tempo-production/access-requests.mjs';
const row={id:'11111111-1111-1111-1111-111111111111',email:'test@example.test',display_name:'Conta fictícia',state:'pending',notice_sent_at:null,notice_attempts:0};
const env={ACCESS_REQUESTS_ENABLED:'true',TEMPO_AGENDA_ENABLED:'true',DB:{prepare(){return {bind(){return this},async all(){return {results:[row]}}}}}};
const response=await accessQueue(env,row.id);
console.log(JSON.stringify({headers:Object.fromEntries(response.headers),body:await response.text()}));
"""
fixture = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=root, text=True))
origin = "https://fixture.test"
path = origin + "/access/requests"
assert fixture["headers"]["referrer-policy"] == "same-origin"
with sync_playwright() as playwright:
    for engine in (playwright.chromium, playwright.webkit):
        browser = engine.launch()
        page = browser.new_page()
        posts = []
        def intercept(route):
            request = route.request
            if request.url.startswith(path):
                if request.method == "POST":
                    posts.append((request.all_headers().get("origin"), parse_qs(request.post_data or "")))
                    route.fulfill(status=200, content_type="text/plain", body="Decisão fictícia")
                else:
                    route.fulfill(status=200, headers=fixture["headers"], body=fixture["body"])
            else:
                route.abort()
        page.route("**/*", intercept)
        page.goto(path)
        page.get_by_role("button", name="Aprovar", exact=True).click()
        assert posts == [(origin, {"id":["11111111-1111-1111-1111-111111111111"], "decision":["approve"]})], (engine.name, posts)
        browser.close()
        print(f"PASS {engine.name}: native decision form sends exact Origin", flush=True)
