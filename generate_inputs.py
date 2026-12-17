"""Export the deterministic fields needed by the standalone browser version."""

import json
from pathlib import Path
from backend.engine import City, Scenario

inputs = {"population": {}, "risk": {}}
for seed in [42, 73, 99]:
    inputs["population"][seed] = list(City(Scenario(seed=seed)).people.values())
for hazard in ["flood", "wildfire"]:
    for severity in (1, 2, 3):
        city = City(Scenario(hazard=hazard, severity=severity))
        frames = []
        for tick in range(31):
            city.t = tick
            city.disaster.step()
            city.rater.step()
            frames.append(list(city.risk.values()))
        inputs["risk"][hazard + str(severity)] = frames
Path("frontend/src/fields.json").write_text(
    json.dumps(inputs, separators=(",", ":")) + "\n"
)
