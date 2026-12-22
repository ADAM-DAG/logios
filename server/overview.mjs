// Retain only probe results in memory. An unchecked interval is a gap, never an outage.
const samples = [];
export function overview(checks, now, options) {
  const services = checks.filter((c) => c.status !== "unknown");
  const sample = {
    at: now,
    up: Object.fromEntries(
      services.map((s) => [
        s.id,
        s.status === "up" && !s.mailboxes?.some((m) => !m.online),
      ]),
    ),
  };
  if (samples.length && now - samples.at(-1).at < 15000) samples.pop();
  samples.push(sample);
  while (samples.length > 60 || samples[0].at < now - 1200000) samples.shift();
  return {
    ...options,
    samples,
    services: services.map(({ mailboxes, ...s }) => ({
      ...s,
      partial: mailboxes?.some((m) => !m.online) && s.status === "up",
    })),
  };
}

export function handledMail(rows, status) {
  return ["waiting", "done"].flatMap((id) => {
    const messages = rows.filter((m) => status[m.id] === id);
    return messages.length
      ? [
          {
            id,
            label: id === "waiting" ? "Waiting for a reply" : "Done",
            count: messages.length,
            detail: "In your recent mail",
            senders: messages.map((m) => m.from),
            entries: messages.map(({ id, from, subject, project }) => ({
              id,
              from,
              subject,
              project,
            })),
          },
        ]
      : [];
  });
}
