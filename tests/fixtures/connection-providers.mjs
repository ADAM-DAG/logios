// Loaded only in the isolated board subprocess by connections-ui.mjs.
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  if (init.redirect !== "error") throw Error("Redirects forbidden");
  if (
    url.pathname === "/functions/v1/enkrio-mcp/mcp-key" &&
    init.method === "POST" &&
    init.headers.Authorization?.startsWith("Bearer ekc_")
  ) {
    const { id, method, params } = JSON.parse(init.body);
    const rpc = (result) => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "initialize")
      return rpc({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
      });
    if (method === "notifications/initialized")
      return new Response(null, { status: 202 });
    if (
      method === "tools/call" &&
      params.name === "list_tasks" &&
      params.arguments.completed === false
    )
      return rpc({
        structuredContent: {
          items: [
            "Prepare the release notes",
            "Review the onboarding flow",
            "Plan next week",
          ].map((name, i) => ({
            name,
            completed: false,
            steps: i ? [] : [{ done: true }, { done: true }, { done: false }],
            description: "not-for-the-board",
            legacy_due_at: new Date(
              Date.now() + 3600000 * (i + 1) * 12,
            ).toISOString(),
          })),
        },
      });
    throw Error("Unexpected MCP method");
  }
  if ((init.method ?? "GET") !== "GET") throw Error("Unexpected request");
  if (
    url.host === "api.github.com" &&
    url.pathname === "/repos/studio/workbench/pulls"
  ) {
    return Response.json(
      [
        "Restore the sidebar on small screens",
        "Add keyboard navigation to search",
        "Fix time zones in recurring reminders",
        "Update the setup guide",
        "Keep the last active tab on reload",
      ].map((title, i) => ({
        title,
        number: 84 - i,
        draft: i === 1,
        body: "not-for-the-board",
        html_url: "https://ignore.example",
      })),
    );
  }
  if (
    url.host === "git.example.org" &&
    url.pathname === "/api/v1/repos/studio/workbench/pulls"
  )
    return Response.json([
      { title: "Add weekly backup checks", number: 17 },
      { title: "Connect the activity feed", number: 16 },
    ]);
  if (url.host === "media.example.org" && url.pathname === "/status")
    return Response.json({
      stats: { running: 3, queue: 0 },
      token: "not-for-the-board",
    });
  if (url.host === "status.example.org") {
    if (url.pathname === "/api/status-page/home")
      return Response.json({
        publicGroupList: [
          {
            monitorList: [
              { id: 1, name: "Website" },
              { id: 2, name: "Media server" },
              { id: 3, name: "Mail" },
            ],
          },
        ],
      });
    if (url.pathname === "/api/status-page/heartbeat/home")
      return Response.json({
        heartbeatList: {
          1: [{ status: 1 }],
          2: [{ status: 0 }],
          3: [{ status: 1 }],
        },
        uptimeList: { "1_24": 1, "2_24": 0.9961, "3_24": 1 },
      });
  }
  if (
    url.host === "pve.example.org" &&
    url.pathname === "/api2/json/cluster/resources" &&
    init.headers.Authorization?.startsWith("PVEAPIToken=test@pve!board=")
  )
    return Response.json({
      data: [
        { type: "node", status: "online" },
        { type: "qemu", status: "running" },
        { type: "lxc", status: "running" },
        { type: "lxc", status: "stopped" },
      ],
    });
  if (!init.headers.Authorization) return new Response(null, { status: 401 });
  if (url.host === "tasks.example.org" && url.pathname === "/api/v1/tasks") {
    return Response.json(
      [
        "Renew the studio certificate",
        "Send the weekly update",
        "Review deployment notes",
      ].map((title, i) => ({
        title,
        id: 100 + i,
        description: "not-for-the-board",
        due_date: new Date(
          Date.now() + [-3600000, 3600000, 86400000][i],
        ).toISOString(),
      })),
    );
  }
  if (url.host === "home.example.org") {
    const id = url.pathname.split("/").at(-1);
    const entry = {
      "sensor.study": ["Study", "21.4", "°C"],
      "sensor.solar": ["Solar output", "2.8", "kW"],
      "light.hall": ["Hall light", "Off", ""],
      "sensor.garden": ["Garden", "unavailable", ""],
    }[id];
    if (entry)
      return Response.json({
        entity_id: id,
        state: entry[1],
        attributes: {
          friendly_name: entry[0],
          unit_of_measurement: entry[2],
          other: "not-for-the-board",
        },
      });
  }
  return new Response(null, { status: 404 });
};
