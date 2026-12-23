// Loaded only in the isolated board subprocess by connections-ui.mjs.
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  if (init.redirect !== "error" || (init.method ?? "GET") !== "GET")
    throw Error("Unexpected request");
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
