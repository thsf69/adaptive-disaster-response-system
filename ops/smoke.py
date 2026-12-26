"""Probe the release after a private deployment, without creating or reading room data."""

import argparse
import json
from urllib.request import urlopen


def verify(base):
    def get(path):
        with urlopen(base.rstrip("/") + path, timeout=8) as response:
            return response.read().decode()

    live = json.loads(get("/healthz"))
    ready = json.loads(get("/readyz"))
    metrics = get("/metrics")
    if live != {"status": "alive", "version": "19.0"}:
        raise RuntimeError("Liveness or version check failed")
    if ready["status"] != "ready" or ready["version"] != live["version"]:
        raise RuntimeError("Readiness or storage check failed")
    if (
        "relay_http_requests_total "
        not in metrics.split("# TYPE relay_http_requests_total counter\n")[-1]
    ):
        raise RuntimeError("HTTP counters missing")
    if "<title>Relay V19 " not in get("/"):
        raise RuntimeError("Unexpected dashboard version")
    print("Relay V19 ready", ready["runtime"], ready["storage"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", nargs="?", default="http://127.0.0.1:8000")
    verify(parser.parse_args().url)
