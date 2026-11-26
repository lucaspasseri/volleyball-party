import { createHmac } from "node:crypto";

export function opaqueAnalyticsId(domain: "rsvp_completed" | "sticker_placement", id: string, secret: string | undefined) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) return;
  const hash = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(`${domain}:v1:${id}`)
    .digest("hex");
  // Use the UUIDv8 version nibble and retain the RFC variant bits.
  const variant = ((parseInt(hash[16], 16) & 3) | 8).toString(16);
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `${variant}${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join("-");
}
