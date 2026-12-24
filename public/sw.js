// Lets an exam page reopen without internet. It controls only pages under /exam/.
const CACHE = "exam";
const match = (request) => caches.open(CACHE).then((c) => c.match(request, { ignoreVary: true }));

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function page(request) {
  const network = fetch(request);
  const slow = new Promise((_, stop) => setTimeout(() => stop(new Error("slow")), 8000));
  try {
    const answer = await Promise.race([network, slow]);
    if (answer.status < 500) return answer;
    return (await match(request)) ?? answer;
  } catch {
    return (await match(request)) ?? network;
  }
}
async function file(request) {
  const kept = await match(request);
  if (kept) return kept;
  const answer = await fetch(request);
  if (answer.ok) (await caches.open(CACHE)).put(request, answer.clone());
  return answer;
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") e.respondWith(page(e.request));
  else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/media/")) e.respondWith(file(e.request));
});
