"""Exercise V19 checks against FastAPI, a storage failure, a version mismatch and the offline file."""

import json
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient
from playwright.sync_api import expect, sync_playwright

from backend.main import app

with sync_playwright() as pw, TemporaryDirectory() as directory:
    browser = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM"), args=["--enable-unsafe-swiftshader"]
    )
    p = browser.new_page(viewport={"width": 1280, "height": 960})
    p.set_default_timeout(30000)
    p.add_init_script(
        "const get=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:get.call(this,t,...a)}"
    )
    problems = []
    p.on("pageerror", lambda e: problems.append(str(e)))
    os.environ.pop("DATABASE_URL", None)
    room = Path(directory) / "room.sqlite"
    os.environ["RELAY_ROOMS_PATH"] = str(room)
    api = TestClient(app)
    calls = []
    mismatch = False

    def reply(route):
        res = api.get(route.request.url)
        if route.request.url.endswith("/readyz"):
            calls.append(res.status_code)
            if mismatch:
                route.fulfill(
                    json={**res.json(), "version": "18.0", "secret": "private value"}
                )
                return
        route.fulfill(
            status=res.status_code, headers=dict(res.headers), body=res.content
        )

    def click(s):
        p.get_by_role("button", name=s, exact=True).click()

    p.route("http://relay.test/**", reply)
    p.goto("http://relay.test/")
    dialog = p.get_by_role("dialog", name="System status")
    click("System status")
    expect(dialog).to_contain_text("Service ready")
    expect(dialog).to_contain_text("SQLite")
    if os.getenv("SCENE_DIR"):
        p.screenshot(path=Path(os.environ["SCENE_DIR"]) / "status.png")
    room.write_bytes(b"corrupt")
    click("Check now")
    expect(dialog).to_contain_text("Storage unavailable")
    room.unlink()
    mismatch = True
    click("Check now")
    expect(dialog).to_contain_text("Version mismatch")
    mismatch = False
    click("Check now")
    expect(dialog).to_contain_text("Service ready")
    with p.expect_download() as info:
        click("Status JSON")
    raw = info.value.path().read_text()
    assert "private value" not in raw and "relay.test" not in raw
    assert [s["report"]["status"] for s in json.loads(raw)["samples"]][-4:] == [
        "ready",
        "unavailable",
        "ready",
        "ready",
    ]
    for w in (340, 375, 560, 800, 1024, 1271, 1321, 1471, 1521):
        p.set_viewport_size({"width": w, "height": 820})
        assert p.evaluate("document.body.scrollWidth") <= w, w
        assert dialog.evaluate("e=>e.scrollWidth<=e.clientWidth"), w
    p.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    offline = []
    p.on(
        "request", lambda r: offline.append(r.url) if r.url.startswith("http") else None
    )
    p.goto(
        Path(sys.argv[1] if len(sys.argv) > 1 else "Relay-v19.html").resolve().as_uri()
    )
    click("System status")
    expect(dialog).to_contain_text("Offline edition")
    expect(dialog).to_contain_text("31 snapshots passed")
    assert not offline and not problems, (offline, problems)
    print(
        "Service status, recovery, version mismatch, redacted export and offline mode passed."
    )
    browser.close()
