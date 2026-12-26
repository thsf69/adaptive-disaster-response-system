"""Check research answers and their replay sources on the portable V19 build or a local server."""

import json
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM"), args=["--enable-unsafe-swiftshader"]
    )
    p = browser.new_page(viewport={"width": 1440, "height": 980})
    p.set_default_timeout(90000)
    if os.getenv("BASIC_MAP"):
        p.add_init_script(
            "const get=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:get.call(this,t,...a)}"
        )
    if os.getenv("NO_WORKER"):
        p.add_init_script(
            "window.Worker=class { constructor() {throw Error('Unavailable')} }"
        )
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v19.html").resolve().as_uri()
    )

    def click(label):
        p.get_by_role("button", name=label, exact=True).click()

    def field(label):
        return p.get_by_label(label, exact=True)

    def shot(name):
        if os.getenv("SCENE_DIR"):
            p.screenshot(path=os.path.join(os.environ["SCENE_DIR"], name + ".png"))

    def width(w):
        p.set_viewport_size({"width": w, "height": 940})
        assert p.evaluate("document.body.scrollWidth") <= w

    def ask(question):
        field("Research question").fill(question)
        click("Ask")

    click("Ask Relay")
    expect(p.locator(".answer18")).to_contain_text(
        "Balanced sheltered 1 more resident than Forecast"
    )
    expect(field("Evidence turn")).to_have_value("16")
    expect(p.locator(".modes18")).to_contain_text("Balanced minus Forecast · T16 -1")
    shot("home")
    click("Totals")
    expect(p.locator(".chart18 polyline")).to_have_count(2)
    click("Difference")
    field("Evidence turn").press("End")
    expect(p.locator(".modes18")).to_contain_text("T30 +1")
    field("Chart metric").select_option("queued")
    expect(p.locator(".modes18")).to_contain_text("T30 —")
    field("Chart metric").select_option("sheltered")
    click("Reset turn")
    click("Check 5 seeds")
    p.wait_for_selector(".seeds18")
    expect(p.locator(".repeat18")).to_contain_text("2 of 5 seeds")
    expect(p.locator(".repeat18")).to_contain_text("includes zero")
    shot("seeds")
    with p.expect_download() as info:
        click("Evidence JSON")
    data = json.loads(info.value.path().read_text())
    assert len(data["replication"]["rows"]) == 10
    assert data["replication"]["statistics"]["mean"] == -1.6
    assert data["answer"]["lines"][0]["points"][30]["sheltered"] == 1102
    assert data["answer"]["lines"][1]["points"][30]["sheltered"] == 1101
    assert data["study"]["cfg"]["seed"] == 42
    click("Where did queues peak?")
    expect(p.locator(".answer18")).to_contain_text("T05")
    expect(p.locator(".answer18")).to_contain_text("J13")
    ask("What happened at T40?")
    expect(p.locator(".error18")).to_contain_text("T30")
    click("Edit question")
    expect(field("Research question")).to_have_value("What happened at T40?")
    ask("Compare Adaptive vs Distance at T07")
    expect(p.locator(".answer18")).to_contain_text("T07")
    expect(p.locator(".repeat18")).to_have_count(0)
    click("Which policy has the lowest exposure?")
    expect(p.locator(".answer18")).to_contain_text("Forecast leads")
    expect(p.locator(".table18 button")).to_have_count(5)
    field("Chart metric").select_option("sheltered")
    for w in [
        340,
        375,
        390,
        500,
        545,
        560,
        670,
        810,
        940,
        951,
        1024,
        1031,
        1100,
        1210,
        1271,
        1341,
        1440,
        1471,
        1511,
    ]:
        width(w)
        if w == 375:
            shot("phone")
    shot("ranking")
    ask("Trace resident #642 at T04")
    expect(p.locator(".answer18")).to_contain_text("Site A")
    p.locator(".links18 button").first.click()
    expect(field("Turn")).to_have_value("4")
    expect(p.locator("select[aria-label='Inspect resident']")).to_have_value("641")
    click("Ask Relay")
    field("Comparison policy").select_option("Reactive")
    expect(p.locator(".answer18")).to_contain_text("Reactive")
    p.locator(".table18 button").last.click()
    expect(field("Routing policy")).to_have_value("1")
    assert not errors, errors
    print(
        "Assistant answers, seed comparison, JSON evidence, source navigation and responsive layout passed."
    )
    browser.close()
