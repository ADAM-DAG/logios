export function webLink(value: string): URL | null {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function imageSource(value: string) {
  const ref = value.trim();
  if (ref.length > 6_000_000) return null;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(ref)) {
    return { kind: "inline", href: ref } as const;
  }
  const link = webLink(ref);
  if (link?.protocol !== "https:") return null;
  return { kind: "link", href: link.href, host: link.host } as const;
}
