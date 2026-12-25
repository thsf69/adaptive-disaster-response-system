"""Exercise the Relay studio in a standalone file, or on a local server."""

from pathlib import Path
import csv, os, sys
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM"), args=["--enable-unsafe-swiftshader"]
    )
    p = browser.new_page(viewport={"width": 1440, "height": 1080})
    if os.getenv("BASIC_MAP"):
        p.add_init_script(
            "const orig=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:orig.call(this,t,...a)}"
        )
    errors = []
    p.on(
        "console",
        lambda msg: (
            errors.append(msg.text)
            if msg.type == "error"
            and ("Shader Error" in msg.text or "WebGLProgram" in msg.text)
            else None
        ),
    )
    p.on("pageerror", lambda err: errors.append(str(err)))
    p.set_default_timeout(60000)
    p.goto(
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v17.html").resolve().as_uri()
    )
    p.wait_for_selector("canvas")
    basic = p.locator(".fallback").count()
    if os.getenv("BASIC_MAP"):
        assert basic

    def click(name):
        p.get_by_role("button", name=name, exact=True).first.click()

    def field(label):
        return p.get_by_label(label, exact=True)

    expect(field("Routing policy")).to_have_value("4")

    def scene(name):
        if os.getenv("SCENE_DIR"):
            p.locator(".stage").screenshot(
                path=os.path.join(os.environ["SCENE_DIR"], name + ".png")
            )

    scene("overview")
    click("Open city lifelines")
    panel = p.get_by_role("dialog", name="City lifelines")
    expect(panel).to_contain_text("Quake trip at T00")
    expect(panel).to_contain_text("18 slots")
    field("Lifeline turn").press("End")
    expect(panel).to_contain_text("Closed")
    field("Lifeline turn").press("Home")
    for _ in range(4):
        field("Lifeline turn").press("ArrowRight")
    expect(field("Turn")).to_have_value("4")
    if os.getenv("SCENE_DIR"):
        panel.screenshot(path=os.path.join(os.environ["SCENE_DIR"], "power.png"))
    click("Generator")
    click("Compare generator placements")
    p.wait_for_selector(".trialGrid11")
    best = p.locator(".trialGrid11 > div").nth(1)
    expect(best).to_contain_text("Sector D")
    field("Rank generator placements").select_option("1")
    expect(best).to_contain_text("Sector B")
    with p.expect_download() as dl:
        click("5 runs · CSV")
    trials = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert len(trials) == 5 and trials[2]["exposure"] == "601"
    assert trials[0]["backup"] == "-1" and trials[4]["sheltered"] == "1109"
    p.set_viewport_size({"width": 390, "height": 844})
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    if os.getenv("SCENE_DIR"):
        panel.screenshot(path=os.path.join(os.environ["SCENE_DIR"], "generator.png"))
    click("Apply Sector B")
    expect(p.locator(".powerCard11")).to_contain_text("Backup active")
    click("Open city lifelines")
    expect(panel).to_contain_text("36 slots")
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    click("Households")
    expect(panel).to_contain_text("231 residents ready early")
    panel.get_by_role("button", name="Inspect resident", exact=False).first.click()
    expect(p.locator(".brain8")).to_contain_text("Local hazard")
    p.set_viewport_size({"width": 1440, "height": 1080})
    click("City view")
    click("Settings")
    click("V11 lifelines")
    click("Done")
    field("Turn").press("Home")
    for _ in range(4):
        field("Turn").press("ArrowRight")
    expect(field("Turn")).to_have_value("4")
    field("Explore landmarks").select_option("0")
    expect(p.locator(".shotStatus10")).to_be_visible()
    scene("bridge")
    click("Next landmark")
    expect(field("Explore landmarks")).to_have_value("1")
    scene("hospital")
    click("Previous landmark")
    click("Return to overview")
    field("Scene lighting").select_option("3")
    if not basic:
        click("Street")
        scene("street")
        click("3D")
    field("Explore landmarks").select_option("3")
    scene("freight")
    click("Return to overview")
    field("Scene lighting").select_option("0")
    expect(field("Turn")).to_have_value("4")
    assert not errors, errors
    expect(field("City profile")).to_have_value("1")
    expect(p.locator(".rescue9").first).to_contain_text("2 aircraft")
    field("City profile").select_option("2")
    expect(p.locator(".cityStats9")).to_contain_text("Cedar Heights")
    field("City profile").select_option("3")
    expect(p.locator(".cityStats9")).to_contain_text("Ironhaven")
    if not basic:
        click("Street")
        click("Tour")
        click("Next")
        click("Previous")
        click("3D")
    click("Fleet")
    p.locator(".Helicopter").first.click()
    expect(p.locator(".tracking")).to_contain_text("Helicopter")
    p.locator(".tracking").click()
    field("Dispatch target").select_option("30")
    click("Dispatch from T4")
    expect(p.locator(".edits")).to_contain_text("Helicopter 1")
    click("Cancel order")
    click("City view")
    click("Settings")
    click("10,000 residents")
    click("Done")
    expect(p.locator(".hero7")).to_contain_text("10,000")
    click("Decisions")
    field("Inspect resident").fill("10000")
    field("Inspect resident").press("Enter")
    expect(field("Inspect resident")).to_have_value("10000")
    click("City view")
    click("Settings")
    click("V8 response")
    click("Done")
    click("Decisions")
    expect(p.locator(".why8")).to_contain_text("Why Site B?")
    expect(p.locator(".mapInk polyline")).to_have_count(4)
    click("Compare Site C")
    expect(p.locator(".why8 p").first).to_contain_text("than Site C")
    click("Show four-turn risk")
    expect(p.locator(".mapBadge7")).to_contain_text("Forecast +4")
    click("Next")
    expect(p.locator(".brain8")).to_contain_text("T5")
    click("Previous")
    click("Show current risk")
    field("Routing objective").select_option("1")
    expect(field("Routing objective")).to_have_value("1")
    field("Routing objective").select_option("0")
    p.set_viewport_size({"width": 390, "height": 840})
    assert p.evaluate("document.body.scrollWidth") <= 390
    p.set_viewport_size({"width": 1440, "height": 1080})
    click("City view")
    click("Export")
    with p.expect_download() as dl:
        click("Study report")
    report = dl.value.path().read_text()
    assert (
        "Compound evacuation study" in report
        and "By ambulance" in report
        and "By bus" in report
    )
    assert report.count("<polyline") == 5
    with p.expect_download() as dl:
        click("Results CSV")
    assert len(list(csv.DictReader(dl.value.path().read_text().splitlines()))) == 5
    click("Close dialog")
    if os.getenv("SHOT"):
        p.screenshot(path=os.environ["SHOT"], full_page=True)
    if not basic:
        click("Zoom in")
    canvas = p.locator("canvas")
    rect = canvas.bounding_box()
    canvas.click(position={"x": rect["width"] * 0.43, "y": rect["height"] * 0.43})
    p.wait_for_selector(".inspector")
    click("Close")
    if not basic:
        click("Fit")
    click("Expand")
    p.keyboard.press("Escape")
    p.wait_for_selector(".full7", state="detached")
    click("Layers")
    field("Lighting").select_option("2")
    field("Forecast +2").check()
    field("Crowd density").check()
    click("Close layers")
    click("Top view")
    if not basic:
        click("Drone")
    click("Fleet")
    p.locator(".Bus").first.click()
    p.wait_for_selector(".tracking")
    if not basic:
        click("Ride")
    p.locator(".tracking").click()
    field("Dispatch target").select_option("32")
    click("Dispatch from T4")
    expect(p.locator(".edits")).to_contain_text("Bus 1")
    click("Cancel order")
    expect(p.locator(".edits > div")).to_have_count(0)
    click("City view")
    click("Run")
    p.wait_for_function("Number(document.querySelector('[aria-label=Turn]').value)>4")
    click("Pause")
    click("Experiments")
    click("Run 10 seeds")
    with p.expect_download() as dl:
        click("Download 50 runs · CSV")
    rows = list(csv.DictReader(dl.value.path().read_text().splitlines()))
    assert (
        len(rows) == 50
        and len({r["seed"] for r in rows}) == 10
        and len({r["policy"] for r in rows}) == 5
    )
    print(p.locator("table").last.inner_text(), flush=True)
    expect(p.locator(".difference7 > div")).to_have_count(10)
    expect(p.locator(".pairedStats7")).to_contain_text("8 of 10 seeds")
    field("Comparison measure").select_option("exposure")
    expect(p.locator(".pairedStats7")).to_contain_text("7 of 10 seeds")
    p.set_viewport_size({"width": 390, "height": 844})
    assert p.evaluate("document.body.scrollWidth") <= 390
    click("Replay Adaptive")
    expect(field("Routing policy")).to_have_value("3")
    click("Experiments")
    expect(p.locator(".difference7 > div")).to_have_count(10)
    p.set_viewport_size({"width": 1440, "height": 1080})
    field("Scenario").select_option("Earthquake")
    assert p.locator("table").count() == 1
    click("Settings")
    assert p.locator(".controls select").count() == 28
    for label, value in [
        ("Halt from T5", "0"),
        ("Bridge closure", "5"),
        ("Fire spread", "-1"),
        ("Weather", "2"),
        ("Crew dispatch", "1"),
        ("Rescue dispatch", "1"),
    ]:
        field(label).select_option(value)
    click("Done")
    field("Routing policy").select_option("3")
    click("Saved runs")
    click("Save snapshot")
    expect(p.locator(".entry7").first).to_contain_text("Earthquake · Adaptive")
    if os.getenv("TEST_DATABASE_URL") and sys.argv[1].startswith("http"):
        click("Save to database")
        p.get_by_text("Saved to PostgreSQL.").wait_for()
    p.reload()
    click("Saved runs")
    p.set_viewport_size({"width": 390, "height": 820})
    assert p.evaluate("document.body.scrollWidth") <= 390
    click("Restore")
    expect(field("Scenario")).to_have_value("Earthquake")
    expect(field("Routing policy")).to_have_value("3")
    click("Fleet")
    p.locator(".Engine").first.click()
    p.wait_for_selector(".tracking")
    assert p.evaluate("document.body.scrollWidth") <= 390
    click("Reset")
    assert field("Scenario").input_value() == "Compound"
    assert field("Turn").input_value() == "0"
    p.locator("header a").click()
    p.wait_for_selector(".map")
    p.locator("header a").click()
    p.wait_for_selector("canvas")
    assert not errors, errors
    print("Studio passed on", "canvas" if basic else "WebGL")
    browser.close()
