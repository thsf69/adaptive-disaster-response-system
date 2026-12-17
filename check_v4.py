"""Playwright smoke test for a standalone V5 build or a local server."""

from pathlib import Path
import csv, os, sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    p = browser.new_page(viewport={"width": 1440, "height": 1080})
    if os.getenv("BASIC_MAP"):
        p.add_init_script(
            "const orig=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:orig.call(this,t,...a)}"
        )
    errors = []
    p.on("pageerror", lambda err: errors.append(str(err)))
    p.set_default_timeout(45000)
    p.goto(
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v5.html").resolve().as_uri()
    )
    p.wait_for_selector("canvas")
    if os.getenv("BASIC_MAP"):
        p.wait_for_selector(".fallback")
    with p.expect_download() as dl:
        p.locator(".report").click()
    report = dl.value.path().read_text()
    assert "Compound evacuation study" in report and "By ambulance" in report
    assert report.count("<polyline") == 3
    if os.getenv("SHOT"):
        p.screenshot(path=os.environ["SHOT"], full_page=True)
    if p.locator(".harbor").count():
        p.get_by_role("button", name="Zoom in").click()
        p.locator("canvas").click(
            position={
                "x": p.locator("canvas").bounding_box()["width"] * 0.43,
                "y": p.locator("canvas").bounding_box()["height"] * 0.43,
            }
        )
        p.wait_for_selector(".inspector")
        p.get_by_text("Close", exact=True).click()
        p.get_by_text("Fit", exact=True).click()
        p.get_by_text("Expand", exact=True).click()
        p.keyboard.press("Escape")
        p.wait_for_selector(".wide", state="detached")
        p.locator(".Ambulance").first.click()
        p.wait_for_selector(".tracking")
        p.get_by_label("Lighting").select_option("2")
        p.get_by_text("Fit", exact=True).click()
        p.locator(".roads button").first.click()
        p.wait_for_selector(".inspector")
        p.get_by_text("Close", exact=True).click()
    p.get_by_text("Forecast +2", exact=True).click()
    p.get_by_text("Top view", exact=True).click()
    p.locator(".primary").click()
    p.wait_for_selector('small:has-text("TURN 5")')
    p.locator(".primary").click()
    p.get_by_text("Run 10 seeds").click()
    with p.expect_download() as dl:
        p.get_by_text("Download 30 runs · CSV").click()
    rows = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert len(rows) == 30 and len({r["seed"] for r in rows}) == 10
    print(p.locator("table").last.inner_text())
    p.locator(".controls select").first.select_option("Earthquake")
    p.get_by_text("All settings +").click()
    p.locator(".controls select").nth(6).select_option("0")
    assert p.locator("table").count() == 1
    p.locator(".controls select").nth(9).select_option("5")
    p.locator(".controls select").first.select_option("Wildfire")
    p.locator(".controls select").nth(10).select_option("-1")
    p.locator(".controls select").nth(11).select_option("2")
    p.locator(".controls select").nth(15).select_option("1")
    p.locator(".Engine").first.click()
    p.wait_for_selector(".tracking")
    p.locator(".tracking").click()
    p.set_viewport_size({"width": 390, "height": 820})
    assert p.evaluate("document.body.scrollWidth") <= 390
    p.get_by_text("Reset", exact=True).click()
    assert p.locator(".controls select").first.input_value() == "Compound"
    assert p.get_by_label("Turn", exact=True).input_value() == "0"
    p.locator("header a").click()
    p.wait_for_selector(".map")
    p.locator("header a").click()
    p.wait_for_selector("canvas")
    assert not errors, errors
    browser.close()
