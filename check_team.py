"""Exercise three V17 roles on one server or in offline practice tabs."""

import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw, TemporaryDirectory() as directory:
    browser = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM"), args=["--enable-unsafe-swiftshader"]
    )
    url = (
        sys.argv[1] if len(sys.argv) > 1 else Path("Relay-v17.html").resolve().as_uri()
    )
    errors = []
    profile = browser.new_context()
    if url == "test":
        from fastapi.testclient import TestClient
        from backend.main import app

        os.environ.pop("DATABASE_URL", None)
        os.environ["RELAY_ROOMS_PATH"] = directory + "/room.sqlite"
        api = TestClient(app)
        url = "http://relay.test/"

        def endpoint(route):
            request = route.request
            resp = api.request(
                request.method,
                request.url,
                headers=request.headers,
                content=request.post_data_buffer,
            )
            route.fulfill(
                status=resp.status_code, headers=dict(resp.headers), body=resp.content
            )

    def click(p, label):
        p.get_by_role("button", name=label, exact=True).click()

    def shot(p, filename):
        if os.getenv("SCENE_DIR"):
            p.screenshot(path=Path(os.environ["SCENE_DIR"]) / (filename + ".png"))

    def participant(alias, key=None):
        session = profile if url.startswith("file:") else browser.new_context()
        if url == "http://relay.test/":
            session.route("**/*", endpoint)
        p = session.new_page()
        p.set_default_timeout(18000)
        p.set_viewport_size({"width": 1440, "height": 980})
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("dialog", lambda d: d.accept())
        if os.getenv("BASIC_MAP"):
            p.add_init_script(
                "const get=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:get.call(this,t,...a)}"
            )
        p.goto(url)
        click(p, "Team")
        if key:
            click(p, "Join room")
            p.get_by_label("Room key", exact=True).fill(key)
        p.get_by_label("Display name", exact=True).fill(alias)
        if not key:
            shot(p, "lobby")
        click(p, "Join and load plan" if key else "Start session")
        expect(p.locator(".history17 li")).to_have_count(1, timeout=12000)
        return p

    owner = participant("Lead")
    planner = owner.get_by_label("Planner key", exact=True).input_value()
    observer = owner.get_by_label("Observer key", exact=True).input_value()
    assert planner and planner != observer
    shot(owner, "room")
    for width in [
        340,
        375,
        390,
        520,
        530,
        670,
        780,
        816,
        841,
        940,
        1021,
        1161,
        1261,
        1341,
        1440,
        1511,
    ]:
        owner.set_viewport_size({"width": width, "height": 940})
        assert owner.evaluate("document.body.scrollWidth") <= width, width
        if width == 375:
            shot(owner, "phone")
    editor = participant("North", planner)
    reader = participant("South", observer)
    expect(reader.get_by_role("button", name="Publish draft")).to_have_count(0)
    expect(editor.get_by_role("button", name="Close room")).to_have_count(0)
    owner.get_by_label("Routing policy").select_option(label="Forecast")
    click(editor, "Open studio")
    editor.get_by_label("Routing policy").select_option(label="Adaptive")
    click(editor, "Team")
    editor.get_by_label("Revision note").fill("Compare rerouting")
    click(editor, "Publish draft")
    expect(editor.locator(".history17 li")).to_have_count(2)
    click(owner, "Refresh room")
    expect(owner.locator(".stale17")).to_be_visible()
    expect(owner.get_by_role("button", name="Publish draft")).to_be_disabled()
    expect(owner.get_by_label("Routing policy")).to_have_value("0")
    expect(owner.locator(".stale17")).to_contain_text(
        "Conflicting edits in Routing policy"
    )
    shot(owner, "conflict")
    click(owner, "Load latest")
    expect(owner.get_by_label("Routing policy")).to_have_value("3")
    reader.bring_to_front()
    expect(reader.locator(".history17 li")).to_have_count(2, timeout=12000)
    expect(reader.locator(".history17")).to_contain_text("Compare rerouting")
    editor.get_by_label("Scenario", exact=True).select_option("Wildfire")
    click(owner, "Load revision 1")
    click(owner, "Publish draft")
    expect(owner.locator(".history17 li")).to_have_count(3)
    click(editor, "Refresh room")
    click(editor, "Combine edits")
    expect(editor.get_by_label("Scenario", exact=True)).to_have_value("Wildfire")
    expect(editor.get_by_label("Routing policy")).to_have_value("4")
    expect(editor.get_by_role("button", name="Publish draft")).to_be_enabled()
    expect(editor.locator(".history17 li")).to_have_count(3)
    with owner.expect_download() as download:
        click(owner, "History JSON")
    raw = download.value.path().read_text()
    assert planner not in raw and observer not in raw and "hashes" not in raw
    history = json.loads(raw)["history"]
    assert [entry["study"]["policy"] for entry in history] == [
        "Balanced",
        "Adaptive",
        "Balanced",
    ]
    if not owner.locator(".access17 details[open]").count():
        owner.locator(".access17 summary").click()
    click(owner, "Replace guest keys")
    expect(owner.locator(".history17 li")).to_have_count(4)
    click(editor, "Refresh room")
    expect(editor.locator('[role="alert"]')).to_contain_text("invalid or replaced")
    if not owner.locator(".access17 details[open]").count():
        owner.locator(".access17 summary").click()
    click(owner, "Close room")
    expect(owner.locator(".history17 li")).to_have_count(5)
    expect(owner.locator(".draft17")).to_contain_text("Room closed")
    assert not errors, errors
    browser.close()
    print(
        "Three roles, history, conflicts, rotation, closure and responsive layouts passed."
    )
