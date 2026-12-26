// Threats: the level, why, the map and the feeds
import { h, ago, when, bearing, esc } from "../util.js";
import { load, save, saveLast, loadLast } from "../store.js";
import * as feeds from "../feeds.js";
import { ACTIONS, assess, LEVELS, CIVIL } from "../threat.js";
import { showBanner } from "../app.js";
import * as R from "../reports.js";
import { lastRoads } from "./roads.js";
import { ROAD } from "../roads.js";

const EVERY = 5 * 60e3, KEEP = 12 * 3600e3;
let report = loadLast();	// { level, score, reasons, action, at, place, sources }
let running = null, timer = null, root = null, map = null, layers = null;

const CAT = { local: "Local authority", ntas: "DHS NTAS", weather: "Weather", civil: "Civil / nuclear", quake: "Earthquake", fire: "Wildfire", fema: "FEMA", space: "Space weather", cyber: "Cyber", nuclear: "Nuclear plant" };
const COLOR = { weather: "#3aa0ff", civil: "#f87171", quake: "#c084fc", fire: "#fb923c", fema: "#facc15", nuclear: "#34d399" };

export function startWatch() {
	if (report) showBanner(report);
	const tick = () => {
		if (load().home && navigator.onLine) check();
	};
	tick();
	timer = setInterval(tick, EVERY);
	// Back online, or back to the app after a while: check at once
	window.addEventListener("online", tick);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden && (!report || Date.now() - new Date(report.at).getTime() > EVERY)) tick();
	});
}

export async function check() {
	const s = load();
	if (!s.home || running) return running;
	running = (async () => {
		const { lat, lon } = s.home;
		let place = report?.place && report.place.lat === lat && report.place.lon === lon ? report.place : null;
		if (!place) {
			try {
				place = { lat, lon, ...(await feeds.nwsPlace(lat, lon)) };
			} catch {
				place = { lat, lon, state: "", county: "", city: "" };
			}
		}
		const [weather, local, quake, fire, fema, space, national, nuclear, node] = await Promise.all([
			feeds.weather(lat, lon, place.state), feeds.local(lat, lon), feeds.quakes(lat, lon, s.radius), feeds.fires(lat, lon, s.radius),
			feeds.fema(place.state, place.county), feeds.space(), feeds.national(), feeds.nuclearPlants(lat, lon, s.radius),
			s.node ? feeds.node(s.node) : null,
		]);
		// The node hears the same warnings another way: when the Weather Service doesn't answer here, its list stands in
		if (node?.status.ok && !weather.status.ok) Object.assign(weather, { items: node.items, status: { ok: true, note: "from your node" }, viaNode: true });
		const sources = { ...(node ? { node } : {}), weather, local, quake, fire, fema, space, national, nuclear };
		// A source that didn't answer keeps what it said last time (up to KEEP), marked as old
		const was = report?.place?.lat === lat && report?.place?.lon === lon ? report.sources || {} : {};
		for (const [k, v] of Object.entries(sources)) {
			if (v.status.ok) v.at = Date.now();
			else if (was[k]?.at && Date.now() - was[k].at < KEEP) sources[k] = { ...was[k], stale: true, status: v.status };
		}
		const before = report?.place?.lat === lat && report?.place?.lon === lon && Date.now() - new Date(report.at).getTime() < KEEP ? report : null;
		report = { ...assess(sources, s.override), place, sources };
		if (s.speak && before && sources.weather.status.ok) speakNew(before.sources?.weather?.items, sources.weather.items);
		saveLast(report);
		showBanner(report);
		if (root?.isConnected) draw();
		return report;
	})().finally(() => {
		running = null;
	});
	return running;
}

// New alerts for the location read aloud, and the all clear, the way SkywarnPlus announces them on a repeater
const events = (items) => new Set((items || []).filter((a) => a.here && !(a.ends && Date.parse(a.ends) < Date.now())).map((a) => a.event));
export function speechFor(was, now) {
	const a = events(was), b = events(now);
	const fresh = [...b].filter((e) => !a.has(e));
	if (fresh.length) return `Weather alert for your location. ${fresh.join(". ")}.`;
	return a.size && !b.size ? "All clear. No weather alerts for your location." : "";
}
function speakNew(was, now) {
	const text = speechFor(was, now);
	if (text) say(text);
}
export function say(text) {
	try {
		speechSynthesis.speak(new SpeechSynthesisUtterance(text));
		return true;
	} catch {
		return false;	// no voice on this device
	}
}

export function render(el) {
	root = el;
	draw();
	if (load().home && (!report || Date.now() - new Date(report.at).getTime() > 60e3) && navigator.onLine) check();
}

export function leave() {
	map?.remove();
	map = null;
	root = null;
}

function draw() {
	const s = load();
	map?.remove();
	map = null;
	if (!s.home) {
		root.replaceChildren(h("div", { class: "grid cols-main" }, h("div", { class: "card" },
			h("h1", {}, "Set your location to start"),
			h("p", {}, "The threat level is worked out for one place: your home, or wherever you are. It stays in this browser."),
			h("div", { class: "row" }, h("a", { class: "btn primary", href: "#/settings" }, "Set the location"), h("a", { class: "btn", href: "#/map" }, "See the live US map"))),
			h("section", { class: "card" }, h("h2", {}, "National Terrorism Advisory System (DHS)"), ntasWidget())));
		return;
	}
	if (!report) {
		root.replaceChildren(h("div", { class: "card" }, h("p", {}, `Checking the live sources for ${s.home.label || "your location"}…`)));
		return;
	}
	const L = LEVELS[report.level];
	const scale = h("div", { class: "scale", "aria-hidden": "true" },
		[1, 2, 3, 4, 5].map((n) => h("div", { class: `lv${n}${n <= report.level ? " on" : ""}${n === s.bugout ? " go" : ""}` })));
	const reasons = report.reasons.length ? h("ul", { class: "reasons" }, report.reasons.slice(0, 12).map((r) =>
		h("li", {}, h("span", { class: `tag t-${r.cat}` }, CAT[r.cat] || r.cat), h("span", {}, r.title, r.detail ? h("span", { class: "muted small" }, ` · ${r.detail}`) : ""),
			h("span", { class: "pts" }, `+${r.points}`))))
		: h("p", { class: "muted" }, "Nothing nearby adds to the level.");
	const action = report.action ? h("div", { class: "note" },
		h("b", {}, `${report.action.event}: ${ACTIONS[report.action.kind].short}`),
		report.action.instruction ? h("p", { class: "small", style: "margin:.4rem 0 0" }, report.action.instruction) : "") : "";

	const levelCard = h("section", { class: "card" },
		h("div", { class: "level" },
			h("div", { class: `num lv${report.level}`, "aria-label": `Threat level ${report.level} of 5` }, String(report.level)),
			h("div", {},
				h("div", { class: "name" }, `${L.name}${report.manual ? " (set by hand)" : ""}`),
				h("div", { class: "muted" }, report.action && report.action.kind !== "leave" ? ACTIONS[report.action.kind].say : L.what),
				h("div", { class: "small muted" }, `${report.place?.city ? `Near ${report.place.city}, ${report.place.state}` : s.home.label || ""} · score ${report.score} · checked ${ago(report.at)}`))),
		scale,
		freshness(),
		h("div", { class: "small muted" }, `Bug-out level: ${s.bugout} (${LEVELS[s.bugout].name}). Change it on the Bug-out plan page.`),
		action,
		h("h2", { style: "margin-top:1rem" }, "Why"),
		reasons,
		h("div", { class: "row noprint", style: "margin-top:.75rem" },
			h("button", { onclick: () => { root.querySelector("#status").textContent = "Checking…"; check(); } }, "Check now"),
			h("a", { class: "btn", href: "#/about" }, "How the level works")),
		h("p", { id: "status", class: "status", style: "margin-top:.5rem" }, statusLine()));

	const legend = h("div", { class: "legend" }, Object.entries({ weather: "Alerts", fire: "Wildfires", quake: "Earthquakes", nuclear: "Nuclear plants", rally: "Rally points", ...(R.wasOff() ? {} : { trusted: "Trusted reporters" }) })
		.map(([k, label]) => h("label", { class: "inline" }, h("input", { type: "checkbox", checked: true, onchange: (e) => toggle(k, e.target.checked) }), label)));
	const mapCard = h("section", { class: "card" }, h("div", { class: "row", style: "margin-bottom:.5rem" }, h("h2", { style: "margin:0" }, "Your area"), h("span", { style: "flex:1" }), h("a", { class: "btn", href: "#/map" }, "Open the live US map")),
		h("div", { id: "map", role: "region", "aria-label": "Threat map" }), legend);

	root.replaceChildren(h("div", { class: "grid cols-main" }, h("div", { class: "grid" }, levelCard, mapCard), sidePanels()));
	drawMap();
}

// Old or missing data is said plainly, next to the level
function freshness() {
	const age = Date.now() - new Date(report.at).getTime();
	const out = [];
	if (!navigator.onLine) out.push(`You're offline. This is the last check, from ${ago(report.at)} (${when(report.at)}). Things may have changed.`);
	else if (age > 30 * 60e3) out.push(`This check is from ${ago(report.at)}. Checking again…`);
	for (const g of report.gaps || []) out.push(g.at ? `No answer from ${g.name}: using what it said ${ago(g.at)}.` : `No answer from ${g.name}, so the level may be too low.`);
	return out.length ? h("div", { class: "note stale", role: "status" }, out.map((x) => h("div", { class: "small" }, x))) : "";
}

function statusLine() {
	const src = report.sources || {};
	const names = { weather: "NWS", local: "Local (a day late)", quake: "USGS", fire: "NIFC", fema: "FEMA", space: "SWPC", national: "National", nuclear: "Plants" };
	const parts = Object.entries(names).map(([k, n]) => (src[k]?.status?.ok ? `${n} ✓` : src[k]?.stale ? `${n} (old)` : `${n} ✗`));
	const off = navigator.onLine ? "" : " · offline, showing the last check";
	return `Sources: ${parts.join(" · ")}${off}. Updates every 5 minutes while open.`;
}

function feedList(items, fmt, empty) {
	return items.length ? h("ul", { class: "feed" }, items.map(fmt)) : h("p", { class: "muted small" }, empty);
}

function sidePanels() {
	const src = report.sources || {};
	const home = load().home;
	const dir = (x) => (x.lat != null ? ` ${bearing(home.lat, home.lon, x.lat, x.lon)}` : "");
	const here = (src.weather?.items || []).filter((a) => a.here);
	const civil = (src.weather?.items || []).filter((a) => CIVIL.has(a.event));
	const nat = src.national || {};
	const st = report.place?.state || "";
	const tfr = (nat.tfr || []).filter((t) => !st || t.state === st);
	const news = (list) => feedList(list.slice(0, 6), (x) => h("li", {}, x.url ? h("a", { href: x.url, rel: "noopener", target: "_blank" }, x.title) : h("b", {}, x.title), x.time ? h("div", { class: "small muted" }, when(x.time)) : ""), "Nothing in the last update.");
	return h("div", { class: "grid" },
		h("section", { class: "card" }, h("h2", {}, "National Terrorism Advisory System (DHS)"),
			ntasWidget(),
			(nat.ntas || []).length ? feedList(nat.ntas, (n) => h("li", {}, h("b", {}, `${n.type}: `), n.url ? h("a", { href: n.url, target: "_blank", rel: "noopener" }, n.title) : n.title, h("div", { class: "small muted" }, `${n.issued ? "Issued " + when(n.issued) : ""}${n.expires ? " · expires " + when(n.expires) : ""}`), n.summary ? h("p", { class: "small" }, n.summary) : "", n.locations?.length ? h("p", { class: "small" }, h("b", {}, "Where: "), n.locations.join(", ")) : ""), "")
				: h("p", { class: "small" }, nat.ntasNote || "No current NTAS advisory.", " ", h("a", { href: "https://www.dhs.gov/national-terrorism-advisory-system", target: "_blank", rel: "noopener" }, "Check DHS"))),
		roadCard(),
		R.wasOn() ? localsCard() : "",
		src.node ? nodeCard(src.node) : "",
		h("section", { class: "card" }, h("h2", {}, "Local authorities"),
			h("p", { class: "small muted" }, "Alerts sheriffs, police and emergency managers sent for your exact spot in the last 3 days. FEMA shares these 24 hours late, so this is a look back, not a warning. For live ones, keep Emergency Alerts on in your phone and sign up with your county."),
			feedList(src.local?.items || [], (a) => h("li", {}, h("b", {}, a.event), h("span", { class: "muted" }, ` · ${a.sender}`), a.active ? "" : h("span", { class: "muted small" }, " · ended"),
				h("div", { class: "small" }, a.title !== a.event ? a.title : ""), h("details", {}, h("summary", { class: "small" }, "Details"), h("p", { class: "small" }, a.detail), a.instruction ? h("p", { class: "small" }, h("b", {}, "Do: "), a.instruction) : "", a.url ? h("a", { class: "small", href: a.url, target: "_blank", rel: "noopener" }, "More from the agency") : "")),
				src.local?.status?.ok ? "None in the last 3 days." : "Not available right now."),
			agencyLinks()),
		h("section", { class: "card" }, h("h2", {}, "Alerts for your location"),
			feedList(here, (a) => h("li", {}, h("b", {}, a.event), h("span", { class: "muted" }, ` · ${a.severity}`), h("div", { class: "small muted" }, `${a.ends ? "Until " + when(a.ends) + " · " : ""}${a.area}`)), "No Weather Service alerts for your location.")),
		h("section", { class: "card" }, h("h2", {}, "Civil, nuclear and radiological"),
			feedList(civil, (a) => h("li", {}, h("b", {}, a.event), h("div", { class: "small muted" }, a.area)), "No civil, hazmat, radiological or evacuation warnings in your state."),
			nuclearLine(src.nuclear)),
		h("section", { class: "card" }, h("h2", {}, "Wildfires near you"),
			feedList((src.fire?.items || []).slice(0, 12), (f) => h("li", {}, h("b", {}, f.title), h("div", { class: "small muted" }, `${Math.round(f.dist)} mi${dir(f)} · ${f.acres ? Math.round(f.acres).toLocaleString() + " acres" : "size unknown"}${f.contained != null ? ` · ${f.contained}% contained` : ""}`)), "No active wildfires within your radius.")),
		h("section", { class: "card" }, h("h2", {}, "Earthquakes, last 7 days"),
			feedList((src.quake?.items || []).slice(0, 12), (q) => h("li", {}, h("a", { href: q.url, rel: "noopener", target: "_blank" }, q.title), h("div", { class: "small muted" }, `${Math.round(q.dist)} mi${dir(q)} · ${q.detail} · ${ago(q.time)}`)), "None of magnitude 2.5 or more within your radius.")),
		h("section", { class: "card" }, h("h2", {}, "FEMA declarations, last 60 days"),
			feedList(src.fema?.items || [], (d) => h("li", {}, h("a", { href: d.url, rel: "noopener", target: "_blank" }, d.title), h("div", { class: "small muted" }, `${when(d.time)} · ${d.detail}`)), "None in your state.")),
		h("section", { class: "card" }, h("h2", {}, "Space weather"),
			h("p", { class: "small" }, src.space?.status?.ok ? `NOAA scales now: ${src.space.status.note}. ` : "Not available. ",
				h("span", { class: "muted" }, "G is geomagnetic storms (power grid, GPS), R is HF radio blackouts.")),
			feedList(src.space?.items || [], (x) => h("li", {}, h("b", {}, x.title), h("div", { class: "small muted" }, x.detail)), "")),
		h("section", { class: "card" }, h("h2", {}, `Flight restrictions (FAA)${st ? " in " + st : ""}`),
			h("p", { class: "small muted" }, "Temporary flight restrictions: VIP visits, security areas, disaster and fire operations."),
			feedList(tfr.slice(0, 10), (t) => h("li", {}, h("a", { href: t.url, rel: "noopener", target: "_blank" }, `${t.type} · ${t.id}`), h("div", { class: "small muted" }, t.description)), "None in your state.")),
		h("section", { class: "card" }, h("h2", {}, "Cyber threats (CISA)"),
			h("p", { class: "small muted" }, "National, not tied to your location, so they don't change the level. Watch for ones that hit utilities, banks or phone networks."),
			feedList((nat.cyber || []).slice(0, 8), (x) => h("li", {}, x.url ? h("a", { href: x.url, rel: "noopener", target: "_blank" }, x.title) : h("b", {}, x.title), h("div", { class: "small muted" }, `${x.kind || ""}${x.time ? " · " + when(x.time) : ""}`)), nat.status?.ok ? "Nothing new." : "Comes with the site's next update.")),
		h("section", { class: "card" }, h("h2", {}, "FBI"), news(nat.fbi || [])),
		h("section", { class: "card" }, h("h2", {}, "Department of Justice"), news(nat.doj || []),
			h("p", { class: "small muted", style: "margin-top:.5rem" }, "Line-of-duty deaths: ", h("a", { href: "https://www.odmp.org/", target: "_blank", rel: "noopener" }, "Officer Down Memorial Page"), ".")),
		nat.updated ? h("p", { class: `small ${Date.now() - new Date(nat.updated).getTime() > 12 * 3600e3 ? "err" : "muted"}` }, `CISA, FBI, DOJ and FAA lists updated ${ago(nat.updated)}.`) : "");
}

// DHS's own status widget (dhs.gov/ntas-widget): live from DHS, at least 170 px wide or its picture is cut off. Offline
// it can't load, so only the list below it shows
function ntasWidget() {
	if (!navigator.onLine) return h("p", { class: "small muted" }, "The live DHS status needs a connection.");
	const link = h("p", { class: "small muted" }, "Blank or \"Access Denied\"? DHS blocks some VPNs and networks. ", h("a", { href: "https://www.dhs.gov/national-terrorism-advisory-system", target: "_blank", rel: "noopener" }, "Open the DHS page"), ".");
	return [h("iframe", { class: "ntas", src: "https://www.dhs.gov/ntas/", title: "National Terrorism Advisory System", width: 170, height: 180, loading: "lazy", scrolling: "no" }), link];
}

// Where to look for the location's own agencies
function agencyLinks() {
	const p = report.place || {};
	const links = [
		p.cwa ? ["Your Weather Service office", `https://www.weather.gov/${p.cwa.toLowerCase()}`] : null,
		["Your state's emergency management agency", "https://www.usa.gov/state-emergency-management"],
		["Road conditions (511)", "https://highways.dot.gov/traffic-info"],
		["Your FBI field office", "https://www.fbi.gov/contact-us/field-offices"],
		["Sign up for local alerts", "https://www.ready.gov/alerts"],
	].filter(Boolean);
	return h("div", { class: "small", style: "margin-top:.5rem" }, h("b", {}, `Agencies for ${p.county ? p.county + " County, " : ""}${p.state || "your area"}: `),
		links.map(([t, u], i) => [i ? " · " : "", h("a", { href: u, target: "_blank", rel: "noopener" }, t)]));
}

function roadCard() {
	const r = lastRoads(), fresh = r && Date.now() - r.at < 3 * 3600e3 && Math.abs(r.lat - report.place.lat) < 0.01 && Math.abs(r.lon - report.place.lon) < 0.01;
	return h("section", { class: "card" }, h("h2", {}, "Road conditions"),
		fresh && r.known ? h("p", {}, h("span", { class: `tag rd${r.n}` }, ROAD[r.n].name), h("span", { class: "small muted" }, ` checked ${ago(r.at)}`)) : h("p", { class: "small muted" }, "Pavement sensors, weather stations, warnings and the forecast, put together."),
		h("a", { class: "btn", href: "#/roads" }, "Check the roads"));
}

// What people nearby have reported. Never part of the level
function localsCard() {
	const box = h("div", {}, h("p", { class: "small muted" }, "Looking…"));
	const { lat, lon } = report.place;
	R.near(lat, lon, 25).then((list) => {
		const open = list.filter((r) => !r.cleared);
		box.replaceChildren(open.length ? h("ul", { class: "feed" }, open.slice(0, 4).map((r) => h("li", {}, h("span", { class: "dot", style: `background:${(R.KINDS[r.kind] || R.KINDS.other).color}` }), " ", h("b", {}, r.type && r.type !== "Other" ? r.type : (R.KINDS[r.kind] || R.KINDS.other).name), h("div", { class: "small" }, r.text), h("div", { class: "small muted" }, `${R.trustNote(r)} · ${ago(r.seen)}`))))
			: h("p", { class: "small muted" }, "Nothing reported within 25 miles."));
	}).catch((e) => box.replaceChildren(h("p", { class: "small muted" }, e.message)));
	return h("section", { class: "card" }, h("h2", {}, "Reports from Locals"), box, h("a", { class: "btn", href: "#/reports", style: "margin-top:.5rem" }, "See all or report something"));
}

function nodeCard(n) {
	return h("section", { class: "card" }, h("h2", {}, "My node (SkywarnPlus-NG)"),
		n.status.ok ? [feedList(n.items, (a) => h("li", {}, h("b", {}, a.title), h("span", { class: "muted" }, ` · ${a.severity}`), h("div", { class: "small muted" }, a.detail)), "All clear: your node has no active alerts."),
			n.polled ? h("p", { class: "small muted" }, `Your node last checked ${ago(n.polled)}.`) : ""]
			: h("p", { class: "small muted" }, "Your node didn't answer this time. ", h("a", { href: "#/settings" }, "Check its settings"), "."),
		h("a", { class: "btn", href: `${feeds.nodeBase(load().node)}/`, target: "_blank", rel: "noopener" }, "Open the dashboard"));
}

function nuclearLine(n) {
	const near = (n?.items || []).filter((p) => p.dist <= 50);
	if (!near.length) return h("p", { class: "small muted" }, "No nuclear power plant within 50 miles.");
	const p = near[0];
	return h("p", { class: "small" }, `Nearest nuclear power plant: ${p.title}, ${Math.round(p.dist)} mi. `,
		h("span", { class: "muted" }, p.dist <= 10 ? "You are inside its 10-mile emergency planning zone: know your local siren and evacuation route." : "Inside 50 miles: food and water could be affected in a release."));
}

function drawMap() {
	const s = load();
	const el = root.querySelector("#map");
	if (!el || !window.L) return;
	map = L.map(el, { zoomControl: true }).setView([s.home.lat, s.home.lon], 8);
	L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "© OpenStreetMap contributors" }).addTo(map);
	layers = { weather: L.layerGroup(), fire: L.layerGroup(), quake: L.layerGroup(), nuclear: L.layerGroup(), rally: L.layerGroup(), trusted: L.layerGroup() };
	for (const g of Object.values(layers)) g.addTo(map);
	L.circleMarker([s.home.lat, s.home.lon], { radius: 8, color: "#fff", weight: 2, fillColor: "#3aa0ff", fillOpacity: 1 }).bindPopup(s.home.label || "Home").addTo(map);
	L.circle([s.home.lat, s.home.lon], { radius: s.radius * 1609.34, color: "#3aa0ff", weight: 1, fill: false, dashArray: "4 6" }).addTo(map);
	R.trustedOn(map, layers.trusted, s.home.lat, s.home.lon, s.radius);
	const src = report.sources || {};

	for (const a of src.weather?.items || []) {
		const color = CIVIL.has(a.event) ? COLOR.civil : a.severity === "Extreme" || a.severity === "Severe" ? "#f59e0b" : COLOR.weather;
		const shapes = a.geometry ? [a.geometry] : a.shapes || [];
		for (const g of shapes) {
			L.geoJSON(g, { style: { color, weight: 1.5, fillOpacity: a.here ? 0.25 : 0.12 } }).bindPopup(`<b>${esc(a.event)}</b><br>${esc(a.area)}`).addTo(layers.weather);
		}
	}
	for (const f of src.fire?.items || []) {
		const r = Math.max(5, Math.min(18, Math.log10((Number(f.acres) || 1) + 1) * 4));
		L.circleMarker([f.lat, f.lon], { radius: r, color: "#7c2d12", weight: 1, fillColor: COLOR.fire, fillOpacity: 0.85 })
			.bindPopup(`<b>${esc(f.title)}</b><br>${f.acres ? Math.round(f.acres).toLocaleString() + " acres" : ""}${f.contained != null ? `, ${f.contained}% contained` : ""}<br>${Math.round(f.dist)} mi away`).addTo(layers.fire);
	}
	feeds.firePerimeters(s.home.lat, s.home.lon, s.radius).then((polys) => {
		if (!map) return;
		for (const p of polys) L.geoJSON(p, { style: { color: "#ef4444", weight: 1, fillColor: "#fb923c", fillOpacity: 0.35 } }).addTo(layers.fire);
	});
	for (const q of src.quake?.items || []) {
		L.circleMarker([q.lat, q.lon], { radius: Math.max(4, (q.mag || 2) * 2.5), color: "#581c87", weight: 1, fillColor: COLOR.quake, fillOpacity: 0.75 })
			.bindPopup(`<b>${esc(q.title)}</b><br>${esc(q.detail)}<br>${ago(q.time)}`).addTo(layers.quake);
	}
	for (const p of src.nuclear?.items || []) {
		L.circle([p.lat, p.lon], { radius: 16093, color: COLOR.nuclear, weight: 1, fillOpacity: 0.08 }).addTo(layers.nuclear);
		L.circleMarker([p.lat, p.lon], { radius: 6, color: "#064e3b", weight: 1, fillColor: COLOR.nuclear, fillOpacity: 1 })
			.bindPopup(`<b>${esc(p.title)}</b><br>Nuclear power plant, ${Math.round(p.dist)} mi away. Ring: its 10-mile planning zone`).addTo(layers.nuclear);
	}
	for (const r of s.rally) {
		if (r.lat == null) continue;
		L.marker([r.lat, r.lon], { title: r.name }).bindPopup(`<b>Rally: ${esc(r.name)}</b><br>${esc(r.note || "")}`).addTo(layers.rally);
	}
	// Alerts without a shape: their zones' outlines, then the map again
	const need = (src.weather?.items || []).filter((a) => !a.geometry && !a.shapes && (a.here || a.severity === "Extreme" || a.severity === "Severe" || CIVIL.has(a.event)));
	if (need.length && navigator.onLine) feeds.alertShapes(need).then(() => {
		if (!map || !need.some((a) => a.shapes)) return;
		saveLast(report);
		const center = map.getCenter(), zoom = map.getZoom();
		drawMapAgain(center, zoom);
	});
}

function drawMapAgain(center, zoom) {
	map.remove();
	map = null;
	drawMap();
	map?.setView(center, zoom);
}

function toggle(k, on) {
	if (!map || !layers?.[k]) return;
	if (on) layers[k].addTo(map);
	else map.removeLayer(layers[k]);
}

export function currentReport() {
	return report;
}

export function setOverride(level, note) {
	save({ override: level, overrideNote: note || "" });
	if (report) {
		report = { ...report, ...assess(report.sources, level) };
		saveLast(report);
		showBanner(report);
	}
}
