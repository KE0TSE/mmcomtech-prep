// Roads: conditions near a place now and over the next hours, from several sources (../roads.js has the rules)
import { h, ago, when, bearing, esc } from "../util.js";
import { load } from "../store.js";
import * as feeds from "../feeds.js";
import * as R from "../reports.js";
import { ROAD, alertFloor, outlook, rate } from "../roads.js";

const COLORS = ["#34d399", "#3aa0ff", "#facc15", "#fb923c", "#f87171"];
const LAST = "mmct-prep-roads";
// Each state's own road site: the word of the people who plow it. Others go to the federal list
const DOT = { CO: ["COtrip (CDOT)", "https://www.cotrip.org/"], WY: ["WyoRoad", "https://www.wyoroad.info/"], NE: ["Nebraska 511", "https://www.511.nebraska.gov/"],
	KS: ["KanDrive", "https://www.kandrive.gov/"], OK: ["OK Traffic", "https://www.oktraffic.org/"], NM: ["NMRoads", "https://nmroads.com/"], UT: ["UDOT Traffic", "https://www.udottraffic.utah.gov/"] };
let root = null, map = null, run = 0, pick = 0, extra = null;

export function lastRoads() {
	try {
		return JSON.parse(localStorage.getItem(LAST) || "null");
	} catch {
		return null;
	}
}

const places = () => {
	const s = load();
	return [...(s.home ? [{ ...s.home, label: s.home.label || "Home" }] : []), ...s.rally.filter((r) => r.lat != null).map((r) => ({ lat: r.lat, lon: r.lon, label: `Rally: ${r.name}` })), ...(extra ? [extra] : [])];
};

export function render(el) {
	root = el;
	draw();
}
export function leave() {
	run++;
	map?.remove();
	map = root = null;
}

function draw() {
	const list = places();
	if (pick >= list.length) pick = 0;
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const zip = h("input", { inputmode: "numeric", maxlength: 5, size: 7, placeholder: "ZIP code", "aria-label": "Check a ZIP code" });
	const out = h("div", {});
	root.replaceChildren(
		h("div", { class: "row map-head" }, h("h1", { style: "margin:0" }, "Road conditions"), h("span", { style: "flex:1" }),
			list.length ? h("select", { "aria-label": "Place", onchange: (e) => { pick = Number(e.target.value); draw(); } }, list.map((p, i) => h("option", { value: i, selected: i === pick }, p.label))) : "",
			zip, h("button", { onclick: async () => {
				if (!/^\d{5}$/.test(zip.value.trim())) return (msg.textContent = "Enter a 5-digit ZIP code.");
				try {
					extra = await feeds.zipLookup(zip.value.trim());
					pick = places().length - 1;
					draw();
				} catch (e) {
					msg.textContent = `Couldn't find that ZIP code (${e.message}).`;
				}
			} }, "Check it"),
			list.length ? h("button", { class: "primary", onclick: () => check(list[pick], out) }, "Refresh") : ""),
		msg, out);
	if (!list.length) out.replaceChildren(h("section", { class: "card" }, h("p", {}, "Set your location, or check a ZIP code above."), h("a", { class: "btn primary", href: "#/settings" }, "Set my location")));
	else check(list[pick], out);
}

async function check(p, out) {
	const mine = ++run;
	if (!navigator.onLine) {
		const was = lastRoads();
		out.replaceChildren(h("div", { class: "note stale" }, was ? `You're offline. The last check, for ${was.label} ${ago(was.at)}: ${was.known ? ROAD[was.n].name : "not enough data"}. Roads may have changed since.` : "Road conditions need a connection."));
		return;
	}
	out.replaceChildren(h("p", { class: "muted" }, `Checking sensors, stations, warnings and the forecast near ${p.label}…`));
	let place = {};
	try {
		place = await feeds.nwsPlace(p.lat, p.lon);
	} catch { /* the sensors need the state; what's left still works */ }
	const [read, alerts, hours] = await Promise.all([feeds.roadReadings(p.lat, p.lon, place.state), feeds.weather(p.lat, p.lon, ""), feeds.hourly(p.lat, p.lon)]);
	if (mine !== run || !root) return;
	const readings = [...read.pavement.items, ...read.stations.items];
	const r = rate(readings, alerts.items), next = outlook(hours.items);
	try {
		localStorage.setItem(LAST, JSON.stringify({ at: Date.now(), lat: p.lat, lon: p.lon, label: p.label, known: r.known, n: r.n }));
	} catch { /* storage refused */ }
	show(out, p, place, read, alerts, hours, r, next);
}

const trustText = { good: "Good: several sensors nearby, and most of them agree.", fair: "Fair: only a few sensors nearby, or they don't all agree.", low: "Low: few readings nearby. Check the official report before you go.", none: "" };

function show(out, p, place, read, alerts, hours, r, next) {
	const dot = DOT[place.state] || ["Your state's 511 page", "https://highways.dot.gov/traffic-info"];
	const official = h("a", { class: "btn", href: dot[1], target: "_blank", rel: "noopener" }, `${dot[0]}: closures, plows, cameras`);
	const L = ROAD[r.n];
	const bad = [["pavement sensors", read.pavement], ["weather stations", read.stations], ["Weather Service alerts", alerts], ["the hourly forecast", hours]].filter(([, x]) => !x.status.ok).map(([n]) => n);
	const now = h("section", { class: "card" },
		r.known ? h("div", { class: "level" }, h("div", { class: `road-n rd${r.n}`, "aria-hidden": "true" }), h("div", {},
			h("div", { class: "small muted" }, `Now, near ${p.label}`), h("div", { class: "name" }, L.name), h("div", {}, L.what)))
			: h("div", {}, h("h2", {}, "Not enough data to rate the roads here"), h("p", {}, "No working pavement sensor or bad-weather report nearby. That isn't the same as clear roads: check the official report.")),
		bad.length ? h("div", { class: "note stale small" }, `No answer from ${bad.join(", ")}, so the rating may be too low.`) : "",
		r.why.length ? [h("h2", { style: "margin-top:1rem" }, "Why"), h("ul", {}, r.why.map((w) => h("li", {}, w)))] : "",
		r.known ? h("p", { class: "small" }, h("b", {}, "How sure: "), trustText[r.trust]) : "",
		h("h2", { style: "margin-top:1rem" }, "Next 12 hours"),
		h("p", {}, !hours.status.ok ? "No forecast right now." : next.score >= 0.5 ? [h("span", { class: `tag rd${next.n}` }, ROAD[next.n].name), ` ${next.text} around ${when(next.time)}, ${next.temp}°F${next.chance ? `, ${next.chance}% chance` : ""}.`] : "Nothing in the forecast that should make roads worse.",
			hours.status.ok && next.score < 0.5 && (hours.items || []).slice(0, 12).some((x) => x.temperature <= 32) ? " It will be below freezing, so anything wet now can turn to ice." : ""),
		h("div", { class: "row" }, official),
		h("p", { class: "small muted", style: "margin-top:.75rem" }, "Sensors are mostly on highways: side streets and shaded roads can be worse. Never rely on this alone. ", h("a", { href: "#/about" }, "How the rating works")));
	const rows = [...read.pavement.items.filter((x) => x.score != null || x.pave != null), ...read.stations.items.filter((x) => x.score != null)].sort((a, b) => a.dist - b.dist);
	const list = h("section", { class: "card" }, h("h2", {}, "Readings nearby"),
		rows.length ? h("ul", { class: "feed" }, rows.slice(0, 40).map((x) => h("li", {}, h("span", { class: "dot", style: `background:${x.score == null ? "#64748b" : COLORS[Math.round(x.score)]}` }), " ", h("b", {}, x.title),
			h("div", { class: "small" }, line(x)), h("div", { class: "small muted" }, `${x.kind === "pavement" ? "In the pavement" : `Weather station · ${Math.round(x.dist)} mi ${bearing(p.lat, p.lon, x.lat, x.lon)}`} · ${ago(x.time)}`))))
			: h("p", { class: "muted small" }, "None within 60 miles."));
	const warn = alerts.items.filter((a) => alertFloor(a.event));
	const box = h("div", { id: "roadmap", role: "region", "aria-label": "Road sensors map" });
	out.replaceChildren(h("div", { class: "grid cols-main" },
		h("div", { class: "grid" }, now, h("section", { class: "card" }, h("h2", {}, "Sensor map"), box, R.wasOff() ? "" : h("p", { class: "small muted" }, "A green ring is a report from a trusted reporter. It isn't part of the rating."))),
		h("div", { class: "grid" },
			warn.length ? h("section", { class: "card" }, h("h2", {}, "Warnings that affect driving"), h("ul", { class: "feed" }, warn.map((a) => h("li", {}, h("b", {}, a.event), h("div", { class: "small muted" }, a.ends ? `Until ${when(a.ends)}` : ""), a.instruction ? h("p", { class: "small" }, a.instruction) : "")))) : "",
			list)));
	map?.remove();
	map = null;
	if (!window.L) return;
	map = window.L.map(box).setView([p.lat, p.lon], 9);
	window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "© OpenStreetMap contributors · Sensors: state DOTs via Iowa Environmental Mesonet" }).addTo(map);
	window.L.circleMarker([p.lat, p.lon], { radius: 8, color: "#fff", weight: 2, fillColor: "#3aa0ff", fillOpacity: 1 }).bindPopup(esc(p.label)).addTo(map);
	for (const x of [...rows].reverse()) window.L.circleMarker([x.lat, x.lon], { radius: x.kind === "pavement" ? 9 : 6, color: "#0b1220", weight: 1.5, fillColor: x.score == null ? "#64748b" : COLORS[Math.round(x.score)], fillOpacity: 0.95 })
		.bindPopup(`<b>${esc(x.title)}</b><br>${esc(line(x))}<br>${esc(ago(x.time))}`).addTo(map);
	R.trustedOn(map, window.L.layerGroup().addTo(map), p.lat, p.lon, 60);
}

const SKY = [[/FZRA|FZDZ/, "freezing rain"], [/PL/, "sleet"], [/UP/, "unknown icy precipitation"], [/BLSN|DRSN/, "blowing snow"], [/\+SN/, "heavy snow"], [/-SN/, "light snow"], [/SN|SG|GS/, "snow"], [/FZFG/, "freezing fog"], [/RA|DZ/, "rain"]];
function line(x) {
	const f = (t) => `${Math.round(t)}°F`;
	const said = x.kind === "pavement" ? (x.says ? `Road: ${x.says}` : "Road: no surface report") : SKY.find(([re]) => re.test(x.says))?.[1]?.replace(/^./, (c) => c.toUpperCase()) || "Low visibility";
	return [said, x.pave != null ? `pavement ${f(x.pave)}` : "", x.air != null ? `air ${f(x.air)}` : "", x.gust >= 30 ? `gusts ${x.gust} mph` : "", x.vis != null && x.vis > 0 && x.vis < 1 && x.kind === "weather" ? `visibility ${x.vis} mi` : ""].filter(Boolean).join(", ");
}
