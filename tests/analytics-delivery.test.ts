import assert from "node:assert/strict";
import test from "node:test";
import { deliveryRetryDelay } from "../lib/analytics/delivery";

const now = Date.parse("2026-07-01T15:00:00Z");

test("only transient responses and transport failures retry, with a bounded attempt count", () => {
  for (const status of [undefined, 408, 429, 500, 503]) {
    assert.equal(deliveryRetryDelay(1, status, null, now, 0), 750);
    assert.equal(deliveryRetryDelay(2, status, null, now, 1), 3000);
    assert.equal(deliveryRetryDelay(3, status, null, now, 0), null);
  }
  for (const status of [200, 400, 403, 413, 415]) {
    assert.equal(deliveryRetryDelay(1, status, null, now, 0), null);
  }
});

test("Retry-After supports both wire formats and stays within the retry budget", () => {
  assert.equal(deliveryRetryDelay(1, 429, "20", now, 0), 20_000);
  assert.equal(deliveryRetryDelay(1, 503, "Wed, 01 Jul 2026 15:00:25 GMT", now, 0), 25_000);
  assert.equal(deliveryRetryDelay(1, 429, "9999", now, 0), 60_000);
  assert.equal(deliveryRetryDelay(1, 429, "unknown", now, 0), 750);
});
