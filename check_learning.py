"""Exercise the AI policy lab on the portable V17 build or a local server."""

import csv
import json
import os
from pathlib import Path
import sys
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
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v17.html").resolve().as_uri()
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

    click("AI lab")
    expect(field("Forecast turn")).to_have_value("4")
    expect(field("Forecast road")).to_have_value("161")
    expect(p.locator(".score14")).to_contain_text("0.0282")
    expect(p.locator(".score14")).to_contain_text("0.0509")
    shot("lab")
    click("Reveal outcome")
    expect(p.locator(".actual14")).to_contain_text("Within capacity")
    p.locator(".spotList14 button").nth(1).click()
    expect(p.locator(".actual14")).to_contain_text("23 over capacity")
    click("Top road")
    click("Inspect crew 1")
    expect(p.locator(".selected14 button")).to_be_visible()
    field("Forecast turn").press("End")
    expect(p.locator(".empty14")).to_contain_text("last movement turn")
    click("Return to T04")
    field("AI seeds").select_option("10")
    click("Run 150 trials")
    click("Cancel comparison")
    field("AI seeds").select_option("1")
    click("Run 15 trials")
    p.wait_for_selector(".delta14")
    expect(p.locator(".delta14 h2")).to_have_text("Adaptive · Crew MAPPO")
    expect(p.locator(".stats14")).to_contain_text("2,003")
    shot("matrix")
    for w in [340, 375, 390, 530, 600, 740, 870, 900, 980, 1100, 1160, 1440]:
        width(w)
        if w == 390:
            shot("mobile")
    field("AI objective").select_option("sheltered")
    expect(p.locator(".delta14 h2")).to_have_text("Distance · Greedy")
    with p.expect_download() as dl:
        click("Trial CSV")
    rows = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert len(rows) == 15 and {r["seed"] for r in rows} == {"42"}
    assert any(
        r["crewPolicy"] == "Crew MAPPO" and r["queueTurns"] == "2003" for r in rows
    )
    click("Adaptive with Crew MAPPO")
    click("Replay with seed 42")
    expect(field("Turn")).to_have_value("4")
    click("Export")
    with p.expect_download() as dl:
        click("Save plan")
    study = json.loads(dl.value.path().read_text())
    assert study["version"] == 14 and study["cfg"]["dispatch"] == 2
    assert study["policy"] == "Adaptive" and study["turn"] == 4
    p.locator("input[type=file]").set_input_files(dl.value.path())
    click("AI lab")
    expect(p.locator(".labSub14")).to_contain_text("Adaptive · Crew MAPPO")
    click("Road plan")
    expect(field("Team placement")).to_be_visible()
    assert not errors, errors
    print(
        "Road forecasts, comparison, CSV, cancellation, replay, plan transfer and responsive views passed."
    )
    browser.close()
