function loopback(authority: string) {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(
    authority,
  );
}
export function isLocalRequest(request: Request): boolean {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  // Next.js may construct the internal URL from its wildcard bind address.
  // Only permit that exact internal authority in the explicit Compose mode;
  // the original Host must still be loopback and Origin must match it.
  const internalBind =
    process.env.FRAMEPILOT_CONTAINER_STUDIO === "1" &&
    request.headers.has("host") &&
    url.host === "0.0.0.0:3000";
  const fetchSite = request.headers.get("sec-fetch-site");
  if (
    !loopback(host) ||
    (!loopback(url.host) && !internalBind) ||
    url.protocol !== "http:" ||
    fetchSite === "cross-site" ||
    fetchSite === "same-site"
  )
    return false;
  const origin = request.headers.get("origin");
  return origin === null || origin === `http://${host}`;
}
