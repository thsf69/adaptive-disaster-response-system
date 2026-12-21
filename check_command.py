"""Exercise the command center on the portable V15 build or a local server."""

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
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v15.html").resolve().as_uri()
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

    click("Command")
    expect(field("Planning turn")).to_have_value("4")
    expect(p.locator(".map12 button")).to_have_count(96)
    shot("command")
    p.locator(".shortlist12>button").first.click()
    expect(p.locator(".cell12")).to_contain_text("J32")
    for w in [1000, 850, 390, 340, 1440]:
        width(w)
    field("Matched seeds").select_option("3")
    click("Compare 25 plans")
    click("Cancel search")
    field("Matched seeds").select_option("1")
    click("Compare 25 plans")
    p.wait_for_selector(".proposal12")
    expect(p.locator(".proposal12 h2")).to_have_text("Site C intake")
    expect(p.locator(".numbers12")).to_contain_text("1,108")
    assert p.locator(".rows12 button").count() == 25
    shot("results")
    field("Command objective").select_option("queueTurns")
    expect(p.locator(".proposal12 h2")).to_contain_text("Ambulance 1")
    with p.expect_download() as dl:
        click("Trial CSV")
    rows = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert (
        len(rows) == 25
        and rows[0]["queueTurns"] == "2374"
        and rows[0]["objective"] == "queueTurns"
    )
    with p.expect_download() as dl:
        click("Save selected plan")
    plan = dl.value.path().read_text()
    example = json.loads(plan)
    assert example["version"] == 11 and example["turn"] == 4
    assert example["plan"]["team"] == 3 and example["plan"]["orders"][0]["node"] == 12
    for w in [1250, 1050, 390, 340, 390]:
        width(w)
    shot("compact")
    p.locator(".rows12 button").nth(2).click()
    click("Return to recommendation")
    click("Apply to simulation")
    expect(p.locator(".applied12")).to_contain_text("Site D intake")
    expect(field("Turn")).to_have_value("4")
    click("Road plan")
    expect(field("Team placement")).to_have_value("3")
    click("Undo plan")
    expect(field("Team placement")).to_have_value("-1")
    click("Export")
    p.locator("input[type=file]").set_input_files(
        {"name": "study.json", "mimeType": "application/json", "buffer": plan.encode()}
    )
    expect(field("Team placement")).to_have_value("3")
    click("Command")
    field("Planning turn").press("End")
    expect(p.locator(".hint12")).to_contain_text("Replay complete")
    expect(p.locator(".setup12 button")).to_be_disabled()
    field("Planning turn").press("Home")
    expect(p.locator(".shortlist12")).to_contain_text("Site D team retained")
    click("Inspect")
    expect(p.locator(".inspector")).to_be_visible()
    assert not errors, errors
    print(
        "Command forecast, ranking, trial CSV, apply, undo, plan round-trip, terminal turn and responsive widths passed."
    )
    browser.close()
