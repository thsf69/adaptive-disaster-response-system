"""Bundle the built dashboard with local computation and no network dependency."""

from pathlib import Path
import sys

root = Path("frontend/dist")
assets = root / "assets"
s = (root / "index.html").read_text()
s = (
    s[: s.index("<script")]
    + "<style>"
    + next(assets.glob("*.css")).read_text()
    + "</style>"
    + s[s.index("</head>") :]
)
s = s.replace("<head>", '<head><meta name="relay-static" content="true">')
s = s.replace(
    "</body>",
    '<script type="module">'
    + next(assets.glob("*.js")).read_text().replace("</script", "<\\/script")
    + "</script></body>",
)
license_text = "\n".join(
    p.read_text() for p in sorted(Path("frontend").glob("*-LICENSE.txt"))
)
Path(sys.argv[1]).write_text(s + f"\n<!-- {license_text} -->")
