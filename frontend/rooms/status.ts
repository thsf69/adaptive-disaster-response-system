// Counters describe one Worker isolate only. Never retain URLs, keys or request data.
const started = Date.now();
let requests = 0,
  failures = 0,
  durationMs = 0;
const version = "19.0";
export function observed<E>(
  handler: (request: Request, env: E) => Promise<Response>,
  check: (env: E) => Promise<void>,
) {
  return async (request: Request, env: E) => {
    const path = new URL(request.url).pathname;
    const headers = { "Cache-Control": "no-store" };
    if (path === "/healthz")
      return Response.json({ version, status: "alive" }, { headers });
    const uptimeSeconds = Math.max(
      0,
      Math.round((Date.now() - started) / 1000),
    );
    if (path === "/readyz") {
      let ready = true;
      try {
        await check(env);
      } catch {
        ready = false;
      }
      return Response.json(
        {
          version,
          status: ready ? "ready" : "unavailable",
          runtime: "Worker",
          storage: "D1",
          uptimeSeconds,
          requests,
          failures,
          durationMs,
        },
        { status: ready ? 200 : 503, headers },
      );
    }
    if (path === "/metrics") {
      const metrics = [
        ["relay_http_requests_total", "counter", requests],
        ["relay_http_failures_total", "counter", failures],
        [
          "relay_http_request_duration_seconds_total",
          "counter",
          durationMs / 1000,
        ],
        ["relay_uptime_seconds", "gauge", uptimeSeconds],
      ];
      return new Response(
        metrics
          .map(
            ([name, type, value]) =>
              "# TYPE " + name + " " + type + "\n" + name + " " + value + "\n",
          )
          .join(""),
        {
          headers: {
            ...headers,
            "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
          },
        },
      );
    }
    const start = Date.now();
    let status = 500;
    try {
      const response = await handler(request, env);
      status = response.status;
      return response;
    } finally {
      requests++;
      if (status >= 500) failures++;
      durationMs += Math.max(0, Date.now() - start);
    }
  };
}
