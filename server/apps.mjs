// Display the loopback address in the browser. Inside Docker, only these
// approved profiles can route a connection to a Compose service name.
const internal = {
  gitea: 3000,
  kuma: 3001,
  vikunja: 3456,
  homeassistant: 8123,
};
export function installedApps(env) {
  const apps = {};
  const profiles = env.LOGIOS_SERVICES?.split(",") ?? [];
  for (const [id, target] of Object.entries(internal)) {
    const port = Number(env["LOGIOS_" + id.toUpperCase() + "_PORT"]);
    if (
      profiles.includes(id) &&
      Number.isInteger(port) &&
      port >= 1024 &&
      port <= 65535
    )
      apps[id] = {
        port,
        // Cookies are scoped to hosts, not ports. Isolate each app and instance.
        url: `http://${id}-${port}.localhost:${port}`,
        internal: "http://" + id + ":" + target,
      };
  }
  if (profiles.includes("restic")) apps.restic = {};
  return apps;
}
export const apps = installedApps(process.env);
export function localConnection(apps, id, settings) {
  if (apps[id]?.url && settings.url === apps[id].url)
    return { ...settings, localApp: true };
  return settings;
}
export function endpoint(apps, id, settings) {
  if (!settings.localApp) return settings.endpoint ?? settings.url;
  if (!apps[id]?.internal || apps[id].url !== settings.url)
    throw Error("The local app is no longer installed.");
  return apps[id].internal;
}
