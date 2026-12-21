"""Exercise the cascade and shared reserve workflows on the portable V15 build or a local server."""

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

    click("Cascades")
    expect(p.locator(".summary15")).to_contain_text("1,099")
    expect(field("Cascade turn")).to_have_value("4")
    expect(p.locator(".clock15 button")).to_have_count(124)
    shot("overview")
    p.locator(".jumps15 button").nth(1).click()
    expect(p.locator(".read15")).to_contain_text("tripped this feeder")
    click("Compare 7 rules")
    p.wait_for_selector(".table15")
    assert p.locator(".table15 button").count() == 7
    click("Preview A first")
    expect(p.locator(".summary15")).to_contain_text("1,114")
    expect(field("Allocation rule")).to_have_value("A first")
    p.locator(".compare15").scroll_into_view_if_needed()
    shot("rules")
    for w in [
        340,
        375,
        390,
        530,
        600,
        650,
        740,
        870,
        900,
        980,
        1051,
        1100,
        1181,
        1280,
        1371,
        1440,
    ]:
        width(w)
        if w == 390:
            p.evaluate("window.scrollTo(0,0)")
            shot("mobile")
    with p.expect_download() as dl:
        click("Power ledger CSV")
    rows = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert len(rows) == 120 and sum(int(r["chargeUsed"]) for r in rows) == 12
    assert {r["reserveRule"] for r in rows} == {"A first"}
    field("Secondary event").select_option("Ignition")
    expect(p.locator(".table15")).to_have_count(0)
    field("Sector").select_option("2")
    field("Charges").select_option("6")
    field("Outputs").select_option("2")
    field("Event turn").select_option("8")
    expect(field("Cascade turn")).to_have_value("8")
    field("Scenario").select_option("Earthquake")
    expect(field("Secondary event")).to_have_value("Ignition")
    expect(field("Event turn")).to_have_value("8")
    click("Apply to city")
    expect(p.locator(".current15")).to_contain_text("Ignition · Sector C · T08")
    expect(field("Turn")).to_have_value("8")
    click("Coordinate response")
    expect(field("Planning turn")).to_have_value("8")
    p.get_by_role("button", name="Compare", exact=False).click()
    p.wait_for_selector(".proposal12")
    with p.expect_download() as dl:
        click("Save selected plan")
    assert (
        json.loads(dl.value.path().read_text())["plan"]["crisis"]["event"] == "Ignition"
    )
    click("Simulation")
    click("Export")
    with p.expect_download() as dl:
        click("Save plan")
    plan = dl.value.path().read_bytes()
    parsed = json.loads(plan)
    assert parsed["version"] == 15 and parsed["plan"]["crisis"] == dict(
        event="Ignition", start=8, area=2, energy=6, channels=2, rule="A first"
    )
    p.locator("input[type=file]").set_input_files(
        {"name": "study.json", "mimeType": "application/json", "buffer": plan}
    )
    expect(p.locator(".current15")).to_contain_text("A first")
    click("Saved runs")
    click("Save snapshot")
    click("Reset")
    click("Saved runs")
    click("Restore")
    click("Edit cascade")
    expect(field("Event turn")).to_have_value("8")
    click("Remove event from city")
    expect(p.locator(".current15")).to_have_count(0)
    assert not errors, errors
    print(
        "Cascade timeline, allocation, ledger, saved plan, archive, restoration and mobile widths passed."
    )
    browser.close()
