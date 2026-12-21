"""Exercise the street network editor on the portable V14 build or a local server."""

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
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v14.html").resolve().as_uri()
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

    click("Network")
    expect(field("Edit segment")).to_have_value("169")
    assert p.locator(".atlasEdge").count() == 172
    shot("initial")
    click("Flow")
    click("Zoom in")
    click("Fit network")
    click("Risk")
    click("Streets")
    p.locator('[data-edge="163"]').click()
    expect(field("Edit segment")).to_have_value("163")
    p.locator('[data-edge="169"]').click()
    click("Build bridge")
    expect(p.locator(".atlasResult")).to_contain_text("1,103")
    expect(p.locator(".atlasResult")).to_contain_text("610")
    shot("built")
    for w in [1270, 1100, 990, 910, 871, 820, 740, 600, 530, 420, 390, 375, 340, 1440]:
        width(w)
        if w == 390:
            shot("mobile")
    click("Undo network edit")
    expect(p.locator(".atlasResult")).to_contain_text("1,102")
    click("Redo network edit")
    with p.expect_download() as download:
        click("GeoJSON")
    streets = download.value.path().read_bytes()
    assert json.loads(streets)["features"][169]["properties"]["capacity"] == 24
    click("Restore network")

    def load_geo(data):
        field("GeoJSON file").set_input_files(
            {
                "name": "roads.geojson",
                "mimeType": "application/geo+json",
                "buffer": data,
            }
        )

    load_geo(b"{}")
    expect(p.locator(".atlasEdit")).to_contain_text("complete synthetic")
    load_geo(streets)
    expect(p.locator(".atlasHistory")).to_contain_text("J45")
    click("Open in Road plan")
    expect(field("Road segment")).to_have_value("169", timeout=60000)
    click("Close from T4")
    expect(p.locator(".editPanel")).to_contain_text("Scheduled")
    click("Network")
    click("Remove bridge")
    expect(p.locator(".atlasEdit")).to_contain_text("timed closure")
    click("Export")
    with p.expect_download() as dl:
        click("Save plan")
    study = json.loads(dl.value.path().read_text())
    assert study["version"] == 13 and study["plan"]["network"] == [
        {"edge": 169, "capacity": 24}
    ]
    assert study["plan"]["closures"][0]["edge"] == 169
    p.keyboard.press("Escape")
    click("Saved runs")
    click("Save snapshot")
    click("Reset")
    click("Saved runs")
    click("Restore")
    expect(field("Road segment")).to_have_value("169")
    click("Network")
    field("Edit segment").select_option("0")
    click("Close road")
    expect(p.locator(".atlasRead")).to_contain_text("Network closure")
    field("Base capacity").press("End")
    click("Reopen road")
    expect(p.locator(".atlasHistory")).to_contain_text("48 slots")
    click("Reset")
    click("Network")
    click("Compare 9 crossings")
    field("Rank bridges by").select_option("exposure")
    assert p.locator(".atlasTable tbody tr").count() == 10
    expect(p.locator(".atlasTable tbody tr").nth(1)).to_contain_text("J45")
    click("Build J45–J57")
    expect(p.locator(".atlasResult")).to_contain_text("1,103")
    click("Command")
    p.get_by_role("button", name="Compare", exact=False).click()
    p.wait_for_selector(".proposal12")
    with p.expect_download() as dl:
        click("Save selected plan")
    plan = json.loads(dl.value.path().read_text())
    assert plan["version"] == 13 and plan["plan"]["network"] == study["plan"]["network"]
    assert not errors, errors
    print(
        "Network edits, bridge trials, map layers, GeoJSON, closures, snapshots, mobile and command passed."
    )
    browser.close()
