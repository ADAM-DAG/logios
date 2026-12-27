// No fetch handler or caches. Private dashboard data stays out of the worker.
self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    // Every push, including one with no readable payload, needs a visible alert.
  }
  event.waitUntil(
    self.registration.showNotification("Logios", {
      body: typeof data?.body === "string" ? data.body : "You have an update.",
      icon: "/logios-192.png",
      data: { route: data?.route === "mail" ? "mail" : "home" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = event.notification.data?.route === "mail" ? "mail" : "home";
  const target = new URL("/#/" + route, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const same = windows.find((client) => client.url === target);
      if (same) return same.focus();
      return self.clients.openWindow(target);
    })(),
  );
});
