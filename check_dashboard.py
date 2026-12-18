from playwright.sync_api import sync_playwright
from pathlib import Path
import json, sys, os
from backend.main import compare, Scenario

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    p = b.new_page(viewport={"width": 1400, "height": 1100})
    p.on("pageerror", lambda e: print(e))
    p.set_default_timeout(15000)
    p.goto(
        (sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v10.html").resolve().as_uri())
        + "#v3"
    )
    p.wait_for_selector("svg")

    def check():
        with p.expect_download() as download:
            p.get_by_text("↓ JSON").click()
        out = json.loads(download.value.path().read_text())
        ref = compare(Scenario(**out["config"]))
        for key, frames in ref.items():
            for t, f in enumerate(frames):
                for k in [
                    "evacuated",
                    "queued",
                    "isolated",
                    "assigned",
                    "exposure",
                    "nodes",
                    "shelters",
                    "unassigned",
                ]:
                    assert f[k] == out["runs"][key][t][k], (
                        key,
                        t,
                        k,
                        str(f[k])[:80],
                        str(out["runs"][key][t][k])[:80],
                    )
        print(out["config"], "ok")

    check()
    p.get_by_text("＋ Close road", exact=True).click()
    p.locator(".road").first.click()
    p.wait_for_selector(".event")
    check()
    p.get_by_text("Remove").click()
    p.wait_for_selector("svg")
    for i, v in enumerate(["wildfire", "2", "240", "0", "73"]):
        p.locator(".controls select").nth(i).select_option(v)
        p.wait_for_selector("svg")
        check()
    p.get_by_text("Distance", exact=True).first.click()
    p.locator(".primary").click()
    p.wait_for_selector('small:has-text("TURN 6")')
    p.locator(".primary").click()
    p.set_viewport_size({"width": 390, "height": 820})
    assert p.evaluate("document.body.scrollWidth") <= 390
    b.close()
