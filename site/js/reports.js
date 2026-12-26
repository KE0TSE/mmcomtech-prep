// Reports from Locals: the service (service/reports.js, on MM ComTech's Cloudflare Worker) and what each kind is called.
// The spot sent when looking for reports is rounded to a tenth of a degree, about 7 miles; the page sorts by distance
import { ago, esc, miles } from "./util.js";

export const API = "https://mmcomtech-builds.call-sign-ke0tse.workers.dev/v1/reports";
export const KINDS = {
	disaster: { name: "Disaster or fire", color: "#fb923c", types: ["Fire or smoke", "Flooding", "Storm damage", "Landslide or avalanche", "Explosion", "Building damage", "Other"], hint: "What you saw, how big it is, and which way it's moving." },
	road: { name: "Road closure or hazard", color: "#facc15", types: ["Closed", "Crash", "Ice or snow", "Debris or tree down", "Flooded", "Heavy backup", "Other"], hint: "Which lanes or direction, and any way around." },
	police: { name: "Police activity", color: "#3aa0ff", types: ["Large police response", "Road or area blocked off", "Shots heard", "Helicopter or search", "Other"], hint: "What area to avoid. Don't describe where officers are hiding or moving, or who is involved." },
	government: { name: "Government activity", color: "#c084fc", types: ["National Guard or military", "Federal agents", "Checkpoint", "Emergency crews staging", "Shelter or aid site open", "Other"], hint: "What you saw and roughly where. No names or plates." },
	utility: { name: "Power, water, gas or phones", color: "#67e8f9", types: ["Power out", "Water out or unsafe", "Gas smell or leak", "Phones or internet down", "Fuel or store shortage", "Other"], hint: "How wide an area, and since when." },
	hazard: { name: "Other threat or danger", color: "#f87171", types: ["Chemical or strange smell", "Dangerous animal", "Unrest or large crowd", "Drones or aircraft", "Other"], hint: "Describe what's happening, not who someone is." },
	other: { name: "Something else", color: "#94a3b8", types: [], hint: "What others nearby should know." },
};

const CFG = "mmct-prep-reports-on", MINE = "mmct-prep-reports-mine";
const read = (k, d) => {
	try {
		return JSON.parse(localStorage.getItem(k)) ?? d;
	} catch {
		return d;
	}
};
const write = (k, v) => {
	try {
		localStorage.setItem(k, JSON.stringify(v));
	} catch { /* storage refused */ }
};

async function ask(path, body) {
	const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
	let r, j;
	try {
		r = await fetch(API + path, { signal: ctl.signal, ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
		j = await r.json();
	} catch {
		throw new Error(navigator.onLine ? "The report service didn't answer. Try again in a minute." : "You're offline. Reports need a connection.");
	} finally {
		clearTimeout(timer);
	}
	if (!r.ok) throw Object.assign(new Error(j.detail || "That didn't work."), { code: j.code });
	return j;
}

// Whether the service is on. The answer is remembered, so the menu doesn't jump each time the site opens
let cfg = null;
export const wasOn = () => read(CFG, false);
export async function config() {
	if (cfg?.enabled) return cfg;
	const c = await ask("/config");
	cfg = { enabled: c.enabled === true, siteKey: c.siteKey, approve: c.approve === true };
	write(CFG, cfg.enabled);
	return cfg;
}

export async function near(lat, lon, radius) {
	const j = await ask(`?lat=${lat.toFixed(1)}&lon=${lon.toFixed(1)}&miles=${radius + 10}`);
	return j.reports.map((r) => ({ ...r, dist: miles(lat, lon, r.lat, r.lon) })).filter((r) => r.dist <= radius).sort((a, b) => b.at - a.at);
}
// Known to be off: until the service has answered, the maps leave room for its reports
export const wasOff = () => read(CFG, null) === false;
export const everywhere = async () => (await ask("")).reports;

// A trusted reporter's code, kept on this device only (not in the plan that Settings exports)
const CODE = "mmct-prep-reports-code";
export const code = () => read(CODE, "");
export const forgetCode = () => write(CODE, "");
export async function saveCode(c) {
	await ask("/code", { code: c });
	write(CODE, c.trim());
}
export const trustNote = (r) => (r.trusted ? "Trusted reporter" : "Not verified");

// A report on a map. A trusted reporter's has a green ring and is a little bigger
export const RING = "#34d399";
export function mark(r, L = window.L) {
	const K = KINDS[r.kind] || KINDS.other;
	return L.circleMarker([r.lat, r.lon], { radius: r.trusted ? 10 : 7, color: r.trusted ? RING : "#0b1220", weight: r.trusted ? 3.5 : 1.5, fillColor: K.color, fillOpacity: r.cleared ? 0.35 : 0.95 })
		.bindPopup(`<b>${esc(K.name)}${r.type ? `: ${esc(r.type)}` : ""}</b><br>${esc(r.text)}${r.where ? `<br>${esc(r.where)}` : ""}<br>${esc(ago(r.seen))} · ${r.trusted ? "✓ " : ""}${esc(trustNote(r))}`);
}

// Runs show(reports) now and every 2 minutes for as long as the map is open, but only when something changed, so an
// open popup isn't closed for nothing. When the service doesn't answer, the map keeps what it has
export function follow(map, get, show) {
	let was = null, gone = false;
	const tick = async () => {
		if (!navigator.onLine || document.hidden) return;
		try {
			const list = (await get()).filter((r) => !r.cleared), now = JSON.stringify(list.map((r) => [r.id, r.trusted]));
			if (gone || now === was) return;
			was = now;
			show(list);
		} catch { /* the rest of the map goes on */ }
	};
	tick();
	const timer = setInterval(tick, 2 * 60e3);
	map.on("unload", () => {
		gone = true;
		clearInterval(timer);
	});
}
// Trusted reporters' reports within so many miles, kept up to date in a map's layer
export const trustedOn = (map, group, lat, lon, radius) => wasOff() || follow(map, () => near(lat, lon, radius), (list) => {
	group.clearLayers();
	for (const r of list) if (r.trusted) mark(r).addTo(group);
});

export const mine = () => read(MINE, {});
export async function send(report) {
	const j = await ask("", { ...report, code: code() });
	const keep = Object.fromEntries(Object.entries(mine()).filter(([, v]) => Date.now() - v.at < 5 * 86400e3));
	write(MINE, { ...keep, [j.report.id]: { token: j.token, at: Date.now() } });
	return j;
}
export const vote = (id, v, turnstile) => ask("/vote", { id, vote: v, turnstile });
export const remove = (id) => ask("/remove", { id, token: mine()[id]?.token || "" });
export const owner = (key, op, id = "", name = "") => ask("/owner", { key, op, id, name });

// Cloudflare's robot check, drawn in the box given. Most people only see it tick itself
let script = null;
const load = () => (script ??= new Promise((ok, bad) => {
	const s = document.createElement("script");
	s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
	s.async = true;
	s.onload = () => ok(window.turnstile);
	s.onerror = () => {
		script = null;
		bad(new Error("The robot check couldn't load. An ad blocker may be stopping it."));
	};
	document.head.append(s);
}));
export async function human(box, action) {
	const t = await load(), c = await config();
	const spot = document.createElement("div");
	box.replaceChildren(spot);
	return new Promise((ok, bad) => {
		const id = t.render(spot, {
			sitekey: c.siteKey, action, theme: "dark",
			callback: (token) => {
				ok(token);
				setTimeout(() => { t.remove(id); spot.remove(); }, 300);
			},
			"error-callback": () => {
				bad(new Error("The robot check didn't work. Reload the page and try again."));
				return true;
			},
		});
	});
}
