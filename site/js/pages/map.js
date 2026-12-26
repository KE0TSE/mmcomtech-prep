// The live map: threats across the country, one layer per kind, with a list of the biggest ones. The level (Threats
// page) is worked out for the home location only; nothing here changes it
import { h, ago, when, esc, miles } from "../util.js";
import { load, save } from "../store.js";
import * as feeds from "../feeds.js";
import { CIVIL } from "../threat.js";
import * as R from "../reports.js";

const EVERY = 5 * 60e3;
const US = [[25.5, -123], [48.5, -69]];
const LAYERS = [
	["alerts", "Weather alerts", "#f59e0b", true], ["radar", "Weather radar", "#22c55e", false], ["fire", "Wildfires", "#fb923c", true],
	["quake", "Earthquakes", "#c084fc", true], ["volcano", "Volcanoes", "#f43f5e", true], ["storm", "Hurricanes", "#38bdf8", true],
	["tfr", "Flight restrictions", "#94a3b8", false], ["nuclear", "Nuclear plants", "#34d399", false],
	["local", "Local alerts (a day old)", "#fda4af", false], ...(R.wasOff() ? [] : [["trusted", "Trusted reporters", R.RING, true], ["people", "Other local reports (not verified)", "#fef08a", true]]), ["mine", "Home and rally points", "#3aa0ff", true],
];
let root = null, map = null, groups = {}, timer = null, items = [], locals = [], filter = "all", at = 0, status = {}, run = 0, listEl = null, noteEl = null;

const shown = () => ({ ...Object.fromEntries(LAYERS.map(([k, , , on]) => [k, on])), ...(load().mapLayers || {}) });

export function render(el) {
	root = el;
	const on = shown();
	listEl = h("div", { class: "map-list" }, h("p", { class: "muted small" }, "Loading the live sources…"));
	noteEl = h("p", { class: "status", "aria-live": "polite" });
	const box = h("div", { id: "bigmap", role: "region", "aria-label": "Live threat map of the United States" });
	el.replaceChildren(
		h("div", { class: "row map-head" }, h("h1", { style: "margin:0" }, "Live threat map"), h("span", { style: "flex:1" }),
			h("button", { onclick: () => map?.fitBounds(US) }, "Whole US"),
			load().home ? h("button", { onclick: () => map?.setView([load().home.lat, load().home.lon], 8) }, "My area") : h("a", { class: "btn", href: "#/settings" }, "Set my location"),
			h("button", { class: "primary", onclick: refresh }, "Refresh")),
		h("div", { class: "map-wrap" }, box,
			h("aside", { class: "card map-side" },
				h("details", { open: innerWidth > 860 }, h("summary", {}, "Layers"),
					h("div", { class: "map-layers" }, LAYERS.map(([k, label, color]) => h("label", { class: "inline" },
						h("input", { type: "checkbox", checked: on[k], onchange: (e) => {
							save({ mapLayers: { ...shown(), [k]: e.target.checked } });
							if (e.target.checked) groups[k].addTo(map);
							else map.removeLayer(groups[k]);
						} }), h("span", { class: "dot", style: `background:${color}` }), label)))),
				h("h2", { style: "margin-top:.75rem" }, "Biggest right now"), listEl)),
		noteEl,
		h("p", { class: "small muted" }, "Tap anywhere in the US to see the Weather Service alerts for that spot. This map is for awareness: your threat level comes only from what's near your own location."));
	if (!window.L) {
		box.textContent = "The map couldn't load.";
		return;
	}
	map = L.map(box, { worldCopyJump: true, zoomSnap: 0.5 }).fitBounds(US);
	L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "© OpenStreetMap contributors" }).addTo(map);
	groups = {};
	for (const [k] of LAYERS) {
		groups[k] = L.layerGroup();
		if (on[k]) groups[k].addTo(map);
	}
	map.on("click", atPoint);
	home();
	if (groups.trusted) R.follow(map, R.everywhere, (all) => {
		for (const k of ["trusted", "people"]) groups[k].clearLayers();
		locals = [];
		for (const r of all) {
			const layer = R.mark(r).addTo(groups[r.trusted ? "trusted" : "people"]), K = R.KINDS[r.kind] || R.KINDS.other;
			if (r.trusted) locals.push({ k: "trusted", rank: 58, layer, lat: r.lat, lon: r.lon, title: r.type && r.type !== "Other" ? r.type : K.name, sub: `${r.text} · ${ago(r.seen)}` });
		}
		if (items.length || locals.length) list();
	});
	refresh();
	timer = setInterval(() => navigator.onLine && !document.hidden && refresh(), EVERY);
}

export function leave() {
	clearInterval(timer);
	run++;
	map?.remove();
	map = root = null;
}

// The Weather Service's own map of every watch, warning and advisory, in its official colors
function wwa() {
	const T = L.TileLayer.extend({
		getTileUrl(c) {
			const s = this.getTileSize(), p = c.scaleBy(s), crs = this._map.options.crs;
			const a = crs.project(this._map.unproject(p, c.z)), b = crs.project(this._map.unproject(p.add(s), c.z));
			return `https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/MapServer/export?bbox=${a.x},${b.y},${b.x},${a.y}&bboxSR=3857&imageSR=3857&size=${s.x},${s.y}&layers=show:1&format=png32&transparent=true&f=image`;
		},
	});
	return new T("", { tileSize: 512, opacity: 0.5, maxZoom: 17, attribution: "Alerts: NOAA/NWS" });
}

const pop = (title, lines, url) => `<b>${esc(title)}</b>${lines.filter(Boolean).map((l) => `<br>${esc(l)}`).join("")}${/^https:\/\//.test(url || "") ? `<br><a href="${esc(url)}" target="_blank" rel="noopener">Details</a>` : ""}`;
const dot = (it, r, color) => L.circleMarker([it.lat, it.lon], { radius: r, color: "#0b1220", weight: 1, fillColor: color, fillOpacity: 0.85 });

function home() {
	const s = load(), g = groups.mine;
	g.clearLayers();
	if (s.home) L.circleMarker([s.home.lat, s.home.lon], { radius: 8, color: "#fff", weight: 2, fillColor: "#3aa0ff", fillOpacity: 1 }).bindPopup(esc(s.home.label || "Home")).addTo(g);
	for (const r of s.rally) if (r.lat != null) L.marker([r.lat, r.lon], { title: r.name }).bindPopup(pop(`Rally: ${r.name}`, [r.note])).addTo(g);
}

async function refresh() {
	const mine = ++run;
	if (!navigator.onLine) {
		noteEl.textContent = at ? `Offline. This is from ${ago(at)}.` : "The live map needs a connection.";
		if (!items.length) listEl.replaceChildren(h("p", { class: "muted small" }, "Nothing loaded yet."));
		return;
	}
	noteEl.textContent = "Updating…";
	const next = [];
	const put = (list) => next.push(...list);
	// Each source draws as soon as it answers; one that fails keeps what it drew last time and says so below the map
	const src = {
		alerts: async () => {
			const r = await feeds.usAlerts();
			if (r.status.ok) draw("alerts", (g) => {
				wwa().addTo(g);
				for (const a of r.items) if (a.geometry) a.layer = L.geoJSON(a.geometry, { style: { color: CIVIL.has(a.event) ? "#f43f5e" : "#ef4444", weight: 2, fillOpacity: 0.2 } })
					.bindPopup(pop(a.event, [a.area, a.ends ? `Until ${when(a.ends)}` : ""])).addTo(g);
			});
			put(r.items.map((a) => ({ ...a, k: "alerts", rank: 60 + (CIVIL.has(a.event) ? 40 : 0) + (a.severity === "Extreme" ? 20 : 0) + (a.event === "Tornado Warning" ? 15 : 0), sub: a.area })));
			return r;
		},
		fire: async () => {
			const r = await feeds.usFires();
			if (r.status.ok) draw("fire", (g) => r.items.forEach((f) => (f.layer = dot(f, Math.max(4, Math.min(16, Math.log10((f.acres || 1) + 1) * 3.2)), "#fb923c")
				.bindPopup(pop(f.title, [f.acres ? `${Math.round(f.acres).toLocaleString()} acres` : "", f.contained != null ? `${f.contained}% contained` : "", f.detail])).addTo(g))));
			put(r.items.filter((f) => f.acres >= 1000 && !(f.contained >= 90)).map((f) => ({ ...f, k: "fire", rank: 20 + Math.log10(f.acres) * 9 + (f.contained < 30 ? 10 : 0),
				sub: `${Math.round(f.acres).toLocaleString()} acres${f.contained != null ? `, ${f.contained}% contained` : ""} · ${f.detail}` })));
			return r;
		},
		quake: async () => {
			const r = await feeds.usQuakes();
			if (r.status.ok) draw("quake", (g) => r.items.forEach((q) => (q.layer = dot(q, Math.max(3, (q.mag || 2) * 2.2), "#c084fc").bindPopup(pop(q.title, [q.detail, ago(q.time)], q.url)).addTo(g))));
			put(r.items.filter((q) => q.mag >= (q.us ? 4 : 6.5) && Date.now() - q.time < 2 * 86400e3).map((q) => ({ ...q, k: "quake", rank: (q.mag - 3) * (q.us ? 22 : 11), sub: `${q.detail} · ${ago(q.time)}` })));
			return r;
		},
		hazards: async () => {
			const r = await feeds.hazards();
			if (r.status.ok) {
				draw("volcano", (g) => r.volcanoes.forEach((v) => v.lat != null && (v.layer = dot(v, 8, { RED: "#ef4444", ORANGE: "#fb923c" }[v.color] || "#facc15").bindPopup(pop(v.title, [v.sub], v.url)).addTo(g))));
				draw("storm", (g) => r.storms.forEach((s) => (s.layer = dot(s, 12, "#38bdf8").bindPopup(pop(s.title, [s.sub], s.url)).addTo(g))));
				put(r.volcanoes.map((v) => ({ ...v, k: "volcano", rank: { RED: 95, ORANGE: 45 }[v.color] || 15 })));
				put(r.storms.map((s) => ({ ...s, k: "storm", rank: 90 })));
			}
			return r;
		},
		tfr: async () => {
			const r = await feeds.tfrShapes();
			if (r.status.ok) draw("tfr", (g) => r.features.forEach((f) => L.geoJSON(f, { style: { color: "#cbd5e1", weight: 1.5, fillOpacity: 0.12 } }).bindPopup(pop("Flight restriction", [f.properties?.title, f.properties?.kind], "https://tfr.faa.gov/")).addTo(g)));
			return r;
		},
		nuclear: async () => {
			const r = await feeds.nuclearPlants(39, -98, 9000);
			if (r.status.ok) draw("nuclear", (g) => r.items.forEach((p) => {
				L.circle([p.lat, p.lon], { radius: 16093, color: "#34d399", weight: 1, fillOpacity: 0.08 }).addTo(g);
				dot(p, 5, "#34d399").bindPopup(pop(p.title, ["Nuclear power plant. Ring: its 10-mile planning zone"])).addTo(g);
			}));
			return r;
		},
		local: async () => {
			const r = await feeds.usLocal();
			if (r.status.ok) draw("local", (g) => r.items.forEach((a) => L.geoJSON(a.geometry, { style: { color: "#fda4af", weight: 1.5, fillOpacity: 0.15 } })
				.bindPopup(pop(a.event, [a.sender, a.title, `Sent ${when(a.time)}. FEMA shares these a day late`])).addTo(g)));
			return r;
		},
	};
	draw("radar", (g) => L.tileLayer("https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png", { opacity: 0.6, maxZoom: 17, maxNativeZoom: 12, attribution: "Radar: Iowa Environmental Mesonet" }).addTo(g));

	function draw(k, fn) {
		if (mine !== run || !map) return;
		groups[k].clearLayers();
		fn(groups[k]);
	}
	await Promise.all(Object.entries(src).map(async ([k, fn]) => {
		let r;
		try {
			r = await fn();
		} catch (e) {
			r = { status: { ok: false, note: e.message } };
		}
		if (mine !== run || !root) return;
		status[k] = r.status;
		if (k !== "local" && next.length) {
			items = next.sort((a, b) => b.rank - a.rank);
			list();
		}
	}));
	if (mine !== run || !root) return;
	at = Date.now();
	items = next;
	list();
	const names = { alerts: "weather alerts", fire: "wildfires", quake: "earthquakes", hazards: "volcanoes and hurricanes", tfr: "flight restrictions", nuclear: "nuclear plants", local: "local alerts" };
	const bad = Object.keys(names).filter((k) => !status[k]?.ok).map((k) => names[k]);
	noteEl.replaceChildren(`Updated ${when(at)}. Refreshes every 5 minutes while open.`, bad.length ? h("span", { class: "err" }, ` Couldn't get: ${bad.join(", ")}.`) : "");
}

function list() {
	const all = [...items, ...locals].sort((a, b) => b.rank - a.rank);
	const kinds = [["all", "All"], ["alerts", "Weather"], ["fire", "Fires"], ["quake", "Quakes"], ["volcano", "Volcanoes"], ["storm", "Hurricanes"], ["trusted", "Trusted reporters"]].filter(([k]) => k === "all" || all.some((i) => i.k === k));
	if (!kinds.some(([k]) => k === filter)) filter = "all";
	const pick = all.filter((i) => filter === "all" || i.k === filter);
	const color = Object.fromEntries(LAYERS.map(([k, , c]) => [k, c]));
	listEl.replaceChildren(
		h("div", { class: "row chips" }, kinds.map(([k, t]) => h("button", { class: `small${k === filter ? " on" : ""}`, "aria-pressed": String(k === filter), onclick: () => { filter = k; list(); } }, `${t} ${k === "all" ? all.length : all.filter((i) => i.k === k).length}`))),
		pick.length ? h("ul", { class: "feed" }, pick.slice(0, 60).map((i) => h("li", {}, h("button", { class: "linkish", onclick: () => go(i) }, h("span", { class: "dot", style: `background:${color[i.k]}` }), h("span", {}, h("b", {}, i.title), h("span", { class: "small muted" }, i.sub || ""))))))
			: h("p", { class: "muted small" }, "Nothing major right now."),
		pick.length > 60 ? h("p", { class: "small muted" }, `And ${pick.length - 60} more on the map.`) : "");
}

// To an item on the map. An alert that covers whole counties has no outline of its own: its zones' are fetched
async function go(i) {
	if (!map) return;
	if (!map.hasLayer(groups[i.k])) groups[i.k].addTo(map);
	if (innerWidth <= 860) root.querySelector("#bigmap")?.scrollIntoView({ behavior: "smooth", block: "center" });
	if (!i.layer && i.zones?.length) {
		noteEl.textContent = "Finding the area…";
		await feeds.alertShapes([i], 12);
		noteEl.textContent = "";
		if (!map || !i.shapes) return;
		i.layer = L.featureGroup(i.shapes.map((g) => L.geoJSON(g, { style: { color: "#ef4444", weight: 2, fillOpacity: 0.2 } }))).bindPopup(pop(i.event, [i.area, i.ends ? `Until ${when(i.ends)}` : ""])).addTo(groups[i.k]);
	}
	if (i.layer?.getBounds) map.fitBounds(i.layer.getBounds(), { maxZoom: 9 });
	else if (i.lat != null) map.setView([i.lat, i.lon], 8);
	i.layer?.openPopup?.();
}

async function atPoint(e) {
	const { lat, lng } = e.latlng.wrap();
	const p = L.popup().setLatLng(e.latlng).setContent("Checking alerts here…").openOn(map);
	const r = await feeds.weather(lat, lng, "");
	const s = load().home;
	const dist = s ? `${Math.round(miles(s.lat, s.lon, lat, lng))} mi from home` : "";
	p.setContent(!r.status.ok ? "No Weather Service answer for this spot (it covers the US and its waters)."
		: r.items.length ? r.items.slice(0, 6).map((a) => pop(a.event, [a.ends ? `Until ${when(a.ends)}` : ""])).join("<br>") + `<br><span class="small">${esc(dist)}</span>`
			: `No Weather Service alerts here.${dist ? `<br>${esc(dist)}` : ""}`);
}
