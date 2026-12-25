"""Browser regression test for the V16 planning and district views."""

import csv
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    page = browser.new_page(viewport={"width": 1440, "height": 1100})
    if os.getenv("BASIC_MAP"):
        page.add_init_script(
            "const orig=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:orig.call(this,t,...a)}"
        )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(50000)
    page.goto(
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v16.html").resolve().as_uri()
    )

    def click(s):
        page.get_by_text(s, exact=True).first.click()

    def shot(name):
        if os.getenv("SHOT_DIR"):
            page.evaluate("window.scrollTo(0,0)")
            page.screenshot(path=os.path.join(os.environ["SHOT_DIR"], name + ".png"))

    click("Road plan")
    page.wait_for_selector(".mapInk polyline", state="attached")

    # Select an actual projected segment on both renderers.
    def choose_road(k):
        line = page.locator(".mapInk polyline").nth(k)
        xy = line.evaluate(
            "(e)=>{const p=e.getPointAtLength(e.getTotalLength()/2).matrixTransform(e.getScreenCTM());return [p.x,p.y]}"
        )
        page.mouse.click(*xy)
        expect(page.get_by_label("Road segment")).to_have_value(str(k), timeout=12000)

    choose_road(82)
    page.get_by_label("Road segment").select_option("0")
    click("Close from T4")
    page.wait_for_selector(".edits .current")
    expect(page.locator(".editPanel")).to_contain_text("Scheduled")
    shot("plan7")
    page.get_by_label("Team start").select_option("2")
    click("Compare 5 placements")
    page.wait_for_selector(".ranking")
    assert page.locator(".ranking > div").count() == 6
    page.get_by_label("Ranking objective").select_option("Exposure")
    with page.expect_download() as dl:
        click("↓ 25 runs · CSV")
    rows = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert len(rows) == 25 and len({r["team"] for r in rows}) == 5
    assert all("J1–J2" in r["scheduledClosures"] for r in rows)
    averages = {
        s: sum(int(r["exposure"]) for r in rows if r["team"] == s) / 5
        for s in {r["team"] for r in rows}
    }
    first = page.locator(".ranking>div").nth(1).locator("span").first.inner_text()
    assert averages[first] == min(averages.values())
    print("Matched means", page.locator(".ranking").inner_text(), flush=True)
    if page.locator(".placement .action6").is_enabled():
        page.locator(".placement .action6").click()
    page.get_by_label("Team placement").select_option("2")
    click("Export")
    with page.expect_download() as dl:
        click("Save plan")
    config = json.loads(dl.value.path().read_text())
    assert config["version"] == 11 and config["cfg"]["infrastructure"] == 1
    assert config["plan"] == {
        "team": 2,
        "from": 2,
        "closures": [{"edge": 0, "from": 4, "until": 9}],
    }
    with page.expect_download() as dl:
        page.locator(".report").click()
    html = dl.value.path().read_text()
    assert "Unpowered sector-turns" in html and "Early from hazard" in html
    assert "J1–J2" in html and "Site C from turn 2" in html and "West End" in html
    page.keyboard.press("Escape")
    click("Clear plan")
    assert page.locator(".edits > div").count() == 0

    def load_plan(data):
        click("Export")
        page.locator("input[type=file]").set_input_files(
            {
                "name": "sample.json",
                "mimeType": "application/json",
                "buffer": json.dumps(data).encode(),
            }
        )

    load_plan(config)
    page.wait_for_selector(".edits .current")
    expect(page.get_by_label("Team placement")).to_have_value("2")
    load_plan({"version": 6})
    page.wait_for_selector(".fileError")
    assert page.locator(".edits .current").count() == 1
    page.locator(".fileError").click()
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Remove J1").click()
    expect(page.locator(".edits > div")).to_have_count(0)
    click("Districts")
    page.wait_for_selector(".zonePin")
    shot("zones7")
    page.locator(".zonePin").nth(1).click()
    page.wait_for_selector(".trace")
    page.wait_for_selector(".mapInk circle", state="attached")
    shot("trace7")
    page.locator(".journey button").first.click()
    expect(page.get_by_label("Turn", exact=True)).to_have_value("0")
    click("All districts")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_selector(".zonePin")
    shot("mobile7")
    assert page.evaluate("document.body.scrollWidth") <= 390
    click("Road plan")
    assert page.evaluate("document.body.scrollWidth") <= 390
    page.get_by_role("button", name="Reset", exact=True).click()
    click("Road plan")
    click("Load stress test")
    click("Settings")
    expect(page.locator(".controls select").nth(2)).to_have_value("1800")
    expect(page.locator(".controls select").nth(8)).to_have_value("12")
    click("Done")
    click("Compare 5 placements")
    page.wait_for_selector(".ranking")
    best = page.locator(".ranking > div").nth(1)
    expect(best).to_contain_text("Site A")
    expect(best).to_contain_text("1205.0")
    page.get_by_label("Ranking objective").select_option("Exposure")
    expect(best).to_contain_text("Site B")
    expect(best).to_contain_text("1011.8")
    assert page.evaluate("document.body.scrollWidth") <= 390
    shot("results7")
    assert not errors, errors
    print(
        "Plan round-trip, closures, optimizer, report, district routes and mobile width passed."
    )
    browser.close()
