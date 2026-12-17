"""Playwright smoke test for a standalone V4 build or a local server."""
from pathlib import Path
import csv,os,sys
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    p=browser.new_page(viewport={"width":1440,"height":1080})
    errors=[]
    p.on("pageerror",lambda err:errors.append(str(err)))
    p.set_default_timeout(10000)
    p.goto(sys.argv[1] if len(sys.argv)>1 else Path("Relay-v4.html").resolve().as_uri())
    p.wait_for_selector('canvas')
    if os.getenv('SHOT'): p.screenshot(path=os.environ['SHOT'],full_page=True)
    p.get_by_text('Forecast +2',exact=True).click()
    p.get_by_text('Top view',exact=True).click()
    p.locator('.primary').click()
    p.wait_for_selector('small:has-text("TURN 5")')
    p.locator('.primary').click()
    p.get_by_text("Run 10 seeds").click()
    with p.expect_download() as dl:
        p.get_by_text("Download 30 runs · CSV").click()
    rows=list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert len(rows)==30 and len({r["seed"] for r in rows})==10
    print(p.locator('table').last.inner_text())
    p.locator('.controls select').first.select_option('Earthquake')
    p.locator('.controls select').nth(6).select_option('0')
    assert p.locator('table').count()==1
    p.set_viewport_size({'width':390,'height':820})
    assert p.evaluate("document.body.scrollWidth")<=390
    p.locator('header a').click()
    p.wait_for_selector('.map')
    p.locator('header a').click()
    p.wait_for_selector('canvas')
    assert not errors,errors
    browser.close()
