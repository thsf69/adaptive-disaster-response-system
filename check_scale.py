"""Check large population replays on the portable V17 build or a local server."""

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

    click("Scale")
    expect(field("Scale population")).to_have_value("100000")
    expect(p.locator(".replay16")).to_contain_text("City preview")
    shot("preview")
    click("Run simulation")
    click("Cancel run")
    expect(p.locator(".history16")).to_have_count(0)
    click("Run simulation")
    p.wait_for_selector(".history16")
    expect(p.locator(".replay16")).to_contain_text("100,000 residents")
    expect(p.locator(".finish16")).to_contain_text("18.60 MB")
    shot("scaled")
    click("Play scale replay")
    p.wait_for_function("document.querySelector('.timeline16 input').value > 4")
    click("Pause scale replay")
    click("Show T12")
    field("Trace resident").fill("100000")
    expect(p.locator(".trace16 p")).to_contain_text("moves")
    click("Density")
    click("Top view")
    shot("trace")
    field("Trace resident").fill("")
    click("T30")
    expect(field("Scale replay turn")).to_have_value("30")
    for w in [
        340,
        375,
        390,
        530,
        580,
        600,
        680,
        740,
        761,
        830,
        870,
        930,
        931,
        980,
        1051,
        1100,
        1101,
        1181,
        1261,
        1280,
        1371,
        1391,
        1440,
    ]:
        width(w)
        if w == 375:
            shot("phone")
    field("Capacity model").select_option("10K reference")
    expect(p.locator(".note16")).to_contain_text("88,800")
    click("Run simulation")
    expect(p.locator(".history16 tbody tr")).to_have_count(2, timeout=90000)
    expect(p.locator(".finish16")).to_contain_text("vs Scaled capacity")
    with p.expect_download() as info:
        click("Replay CSV")
    data = list(csv.DictReader(info.value.path().read_text().splitlines()))
    assert len(data) == 31 and all(
        int(row["sheltered"]) + int(row["outside"]) == 100000 for row in data
    )
    assert all(row["capacity"] == "10K reference" for row in data)
    assert json.loads(data[-1]["settings_json"])["beds"] == 2800
    assert json.loads(data[-1]["plan_json"])["closures"] == []
    assert data[-1]["road_queue"] == ""
    expect(p.locator(".finish16")).to_contain_text(
        f"{int(data[-1]['sheltered']):,} sheltered"
    )
    p.locator(".history16").scroll_into_view_if_needed()
    shot("table")
    field("Scale population").select_option("50000")
    field("Capacity model").select_option("City settings")
    click("Run simulation")
    click("Simulation")
    click("Scale")
    expect(p.locator(".history16")).to_have_count(0)
    assert not errors, errors
    print(
        "Scale replays, cancellation, tracing, comparison and CSV passed",
        data[-1]["sheltered"],
    )
    browser.close()
