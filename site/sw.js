// Offline: the app itself is kept on install and refreshed on each visit; the agencies' live data always comes fresh (the app
// keeps its own last check and says how old it is); map tiles you have
// looked at are kept (up to TILE_MAX); library documents are kept only when you save them (library.js, its own cache)
const VERSION = "v14";
const APP = `mmct-app-${VERSION}`;
const DATA = "mmct-site-data";
const TILES = "mmct-tiles";
const TILE_MAX = 1500;

const SHELL = [
	"./", "index.html", "css/app.css", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
	"vendor/leaflet/leaflet.css", "vendor/leaflet/leaflet.js",
	"vendor/leaflet/images/marker-icon.png", "vendor/leaflet/images/marker-icon-2x.png", "vendor/leaflet/images/marker-shadow.png",
	"js/app.js", "js/local.js", "js/util.js", "js/store.js", "js/feeds.js", "js/threat.js", "js/roads.js", "js/reports.js", "js/guides.js", "js/comms-data.js",
	"js/pages/threats.js", "js/pages/map.js", "js/pages/roads.js", "js/pages/reports.js", "js/pages/plan.js", "js/pages/library.js", "js/pages/comms.js", "js/pages/radio.js", "js/pages/settings.js", "js/pages/about.js",
	"data/library-sources.json",
];

self.addEventListener("install", (e) => {
	e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
	e.waitUntil((async () => {
		for (const k of await caches.keys()) if ((k.startsWith("mmct-app-") && k !== APP) || k === "mmct-data") await caches.delete(k);
		await self.clients.claim();
	})());
});

async function trimTiles() {
	const c = await caches.open(TILES);
	const keys = await c.keys();
	for (let i = 0; i < keys.length - TILE_MAX; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", (e) => {
	const req = e.request;
	if (req.method !== "GET") return;
	const url = new URL(req.url);

	// Map tiles: the kept copy first
	if (url.hostname === "tile.openstreetmap.org") {
		e.respondWith((async () => {
			const c = await caches.open(TILES);
			const hit = await c.match(req);
			if (hit) return hit;
			const r = await fetch(req);
			if (r.ok) {
				c.put(req, r.clone());
				trimTiles();
			}
			return r;
		})());
		return;
	}

	// Library documents saved on purpose
	e.respondWith((async () => {
		const lib = await caches.open("mmct-library");
		const saved = await lib.match(req.url);
		if (saved && saved.type !== "opaque") return saved;

		// Any other library document goes straight through: only "Save offline" keeps one, so none is stored twice
		if (url.origin === location.origin && url.pathname.includes("/library/")) return fetch(req);

		// The app: the network first so a new version shows at once, the kept copy offline
		if (url.origin === location.origin && !url.pathname.includes("/data/")) {
			try {
				// Checked with the site each time, so an update never runs half old and half new
				const r = await fetch(req.mode === "navigate" ? req : new Request(req, { cache: "no-cache" }));
				if (r.ok) (await caches.open(APP)).put(req, r.clone());
				return r;
			} catch {
				const hit = await caches.match(req, { ignoreSearch: true });
				if (hit) return hit;
				if (req.mode === "navigate") return caches.match("index.html");
				throw new Error("offline");
			}
		}

		// The agencies' live data: fresh or not at all, so an old answer never passes for a new one
		if (url.origin !== location.origin) return fetch(req);

		// The site job's lists carry their own date: the last good copy when offline
		try {
			const r = await fetch(req);
			if (r.ok) (await caches.open(DATA)).put(req, r.clone());
			return r;
		} catch (err) {
			const hit = await caches.match(req);
			if (hit) return hit;
			throw err;
		}
	})());
});
