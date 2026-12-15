import test from "node:test";
import assert from "node:assert/strict";
import { VISITS_URL, VISIT_KEY, formatVisits, loadVisits } from "./public/visits.mjs";

const site = { protocol: "https:", hostname: "ringtone.apoorvdarshan.com" };
const today = "2026-12-15";

function memoryStorage(entries = {}) {
  const items = new Map(Object.entries(entries));
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => { items.set(key, String(value)); } };
}

async function visit({ location = site, store = memoryStorage(), getStorage = () => store, respond } = {}) {
  const requests = [], shown = [];
  const fetch = async (url, init = {}) => {
    requests.push({ url, ...init });
    return respond ? respond() : Response.json({ site: "ringtone-cropper", visits: 1234 });
  };
  await loadVisits((visits) => shown.push(visits), { location, fetch, getStorage, today });
  return { requests, shown, store };
}

test("the first visit of the day is counted once and remembered", async () => {
  const { requests, shown, store } = await visit();
  assert.deepEqual(requests, [{ url: VISITS_URL, method: "POST", headers: { Accept: "application/json" } }]);
  assert.equal(store.items.get(VISIT_KEY), today);
  assert.deepEqual(shown, [1234]);
});

test("a browser counted today only reads the count; a new day counts again", async () => {
  const again = await visit({ store: memoryStorage({ [VISIT_KEY]: today }) });
  assert.deepEqual(again.requests.map((request) => request.method), ["GET"]);
  assert.deepEqual(again.shown, [1234]);

  const nextDay = await visit({ store: memoryStorage({ [VISIT_KEY]: "2026-12-14" }) });
  assert.deepEqual(nextDay.requests.map((request) => request.method), ["POST"]);
  assert.equal(nextDay.store.items.get(VISIT_KEY), today);
});

test("blocked storage only reads the count", async () => {
  const blocked = () => { throw new DOMException("The operation is insecure.", "SecurityError"); };
  for (const getStorage of [blocked, () => ({ getItem: blocked, setItem: blocked })]) {
    const { requests, shown } = await visit({ getStorage });
    assert.deepEqual(requests.map((request) => request.method), ["GET"]);
    assert.deepEqual(shown, [1234]);
  }
});

test("local development never contacts the counter", async () => {
  for (const location of [
    { protocol: "http:", hostname: "ringtone.apoorvdarshan.com" },
    { protocol: "https:", hostname: "localhost" },
    { protocol: "https:", hostname: "127.0.0.1" },
    { protocol: "https:", hostname: "[::1]" },
    { protocol: "file:", hostname: "" },
  ]) {
    const { requests, shown } = await visit({ location });
    assert.deepEqual({ requests, shown }, { requests: [], shown: [] }, JSON.stringify(location));
  }
});

test("an unavailable count shows nothing, is not remembered, and never rejects", async () => {
  const failures = [
    () => new Response("Forbidden", { status: 403 }),
    () => new Response("Unavailable", { status: 503 }),
    () => Response.json({ visits: 0 }),
    () => Response.json({ visits: "1234" }),
    () => Response.json({}),
    () => Response.json(null),
    () => new Response("not json"),
    () => { throw new TypeError("Failed to fetch"); },
  ];
  for (const respond of failures) {
    const { shown, store } = await visit({ respond });
    assert.deepEqual(shown, []);
    assert.equal(store.items.has(VISIT_KEY), false);
  }
  await assert.doesNotReject(loadVisits(() => { throw new Error("no footer"); }, {
    location: site, fetch: async () => Response.json({ visits: 5 }), getStorage: () => memoryStorage(), today,
  }));
});

test("counts use US digit grouping and a singular for one visitor", () => {
  assert.equal(formatVisits(1), "1 visitor");
  assert.equal(formatVisits(2), "2 visitors");
  assert.equal(formatVisits(1234567), "1,234,567 visitors");
});
