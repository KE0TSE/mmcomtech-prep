// Reports from Locals: a form for what people see near them, and the list and map of what others sent. Unverified, and
// kept apart from the threat level
import { h, ago, when, bearing, esc } from "../util.js";
import { load } from "../store.js";
import { zipLookup } from "../feeds.js";
import * as R from "../reports.js";

const EVERY = 2 * 60e3;
let root = null, map = null, layer = null, pin = null, timer = null, run = 0;
let place = null, radius = 50, filter = "", trustedOnly = false, items = [], at = 0, choosing = false;
let ui = {};

export async function render(el) {
	root = el;
	const mineRun = ++run;
	el.replaceChildren(h("h1", {}, "Reports from Locals"), h("p", { class: "muted" }, "Loading…"));
	let cfg;
	try {
		cfg = await R.config();
	} catch (e) {
		if (mineRun === run) el.replaceChildren(h("h1", {}, "Reports from Locals"), h("section", { class: "card" }, h("p", {}, e.message), h("button", { onclick: () => render(el) }, "Try again")));
		return;
	}
	if (mineRun !== run) return;
	if (!cfg.enabled) return el.replaceChildren(h("h1", {}, "Reports from Locals"), h("section", { class: "card" }, h("p", {}, "This section isn't open right now.")));
	const s = load();
	place ||= s.home ? { lat: s.home.lat, lon: s.home.lon, label: s.home.label || "Home" } : null;
	draw();
	if (place) refresh();
	timer = setInterval(() => navigator.onLine && !document.hidden && place && refresh(), EVERY);
}

export function leave() {
	run++;
	clearInterval(timer);
	map?.remove();
	map = layer = pin = root = null;
	choosing = false;
	ui = {};
}

function draw() {
	const zip = h("input", { inputmode: "numeric", maxlength: 5, size: 7, placeholder: "ZIP code", "aria-label": "ZIP code" });
	ui.msg = h("p", { class: "small", role: "status" });
	ui.list = h("div", {});
	ui.where = h("b", {}, place?.label || "not set");
	ui.check = h("div", {});
	const box = h("div", { id: "roadmap", role: "region", "aria-label": "Map of local reports" });
	const setPlace = (p) => {
		place = p;
		ui.where.textContent = p.label;
		map?.setView([p.lat, p.lon], 10);
		refresh();
	};
	const byZip = async () => {
		if (!/^\d{5}$/.test(zip.value.trim())) return (ui.msg.textContent = "Enter a 5-digit ZIP code.");
		try {
			setPlace(await zipLookup(zip.value.trim()));
		} catch {
			ui.msg.textContent = "Couldn't find that ZIP code.";
		}
	};
	root.replaceChildren(
		h("div", { class: "row map-head" }, h("h1", { style: "margin:0" }, "Reports from Locals"), h("span", { style: "flex:1" }),
			h("button", { class: "primary", onclick: () => { ui.form.open = true; ui.form.scrollIntoView({ behavior: "smooth", block: "start" }); } }, "Report something")),
		h("div", { class: "note" }, h("b", {}, "In an emergency, call 911. "), "Nobody here sends help. These reports come from the public and nobody has checked them, so they don't change your threat level. ", h("b", {}, "Trusted reporter"), " means MM ComTech knows the sender. It isn't an official source."),
		h("div", { class: "row", style: "margin-bottom:.75rem" }, h("span", {}, "Near ", ui.where),
			h("select", { "aria-label": "Distance", onchange: (e) => { radius = Number(e.target.value); if (place) refresh(); } }, [10, 25, 50, 100, 200].map((n) => h("option", { value: n, selected: n === radius }, `Within ${n} miles`))),
			h("button", { onclick: () => locate(setPlace) }, "Use my location"), zip, h("button", { onclick: byZip }, "Go")),
		ui.msg, ui.check,
		h("div", { class: "grid cols-2" }, h("section", { class: "card" }, h("h2", {}, "What people are reporting"), ui.list), h("section", { class: "card" }, h("h2", {}, "Map"), box)),
		formCard(), ownerCard());
	if (window.L) {
		map = L.map(box).setView(place ? [place.lat, place.lon] : [39, -98], place ? 10 : 4);
		L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "© OpenStreetMap contributors" }).addTo(map);
		layer = L.layerGroup().addTo(map);
		map.on("click", (e) => {
			if (!choosing) return;
			const p = e.latlng.wrap();
			setPin(p.lat, p.lng);
			ui.spotNote.textContent = "Spot chosen. Tap the map again to move it.";
		});
	}
	list();
}

function locate(done) {
	if (!navigator.geolocation) return (ui.msg.textContent = "This device doesn't share its location. Use a ZIP code.");
	ui.msg.textContent = "Finding you…";
	navigator.geolocation.getCurrentPosition((p) => {
		if (!root) return;
		ui.msg.textContent = "";
		done({ lat: p.coords.latitude, lon: p.coords.longitude, label: "my location" });
	}, () => root && (ui.msg.textContent = "Couldn't get your location. Use a ZIP code."), { timeout: 15000, maximumAge: 60000 });
}

// The spot the form will send, already rounded the way the service keeps it. Always chosen by the sender: never their
// home by default
function setPin(lat, lon) {
	const p = { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
	ui.spot = p;
	if (!map) return;
	pin?.remove();
	pin = choosing ? L.circle([p.lat, p.lon], { radius: 700, color: "#fff", weight: 2, fillColor: "#3aa0ff", fillOpacity: 0.4 }).bindTooltip("Your report's area").addTo(map) : null;
}

async function refresh() {
	const mineRun = run, p = place;
	try {
		const r = await R.near(p.lat, p.lon, radius);
		if (mineRun !== run || p !== place) return;
		items = r;
		at = Date.now();
	} catch (e) {
		if (mineRun === run) ui.msg.textContent = e.message;
	}
	if (mineRun === run) list();
}

const kind = (r) => R.KINDS[r.kind] || R.KINDS.other;

function list() {
	if (!ui.list) return;
	const kinds = Object.keys(R.KINDS).filter((k) => items.some((r) => r.kind === k));
	if (filter && !kinds.includes(filter)) filter = "";
	const show = items.filter((r) => (!filter || r.kind === filter) && (!trustedOnly || r.trusted)), mine = R.mine();
	ui.list.replaceChildren(
		kinds.length > 1 ? h("div", { class: "row chips" }, ["", ...kinds].map((k) => h("button", { class: k === filter ? "on" : "", "aria-pressed": String(k === filter), onclick: () => { filter = k; list(); } }, k ? R.KINDS[k].name : "All"))) : "",
		items.some((r) => r.trusted) || trustedOnly ? h("label", { class: "inline small", style: "margin-bottom:.5rem" }, h("input", { type: "checkbox", checked: trustedOnly, onchange: (e) => { trustedOnly = e.target.checked; list(); } }), "Trusted reporters only") : "",
		!place ? h("p", {}, "Set your location above to see reports near you.")
			: show.length ? h("ul", { class: "feed", style: "max-height:520px" }, show.map((r) => row(r, mine[r.id])))
				: h("p", { class: "muted" }, at ? `Nothing ${trustedOnly ? "from trusted reporters" : "reported"} within ${radius} miles. That doesn't mean nothing is happening.` : "Loading…"),
		at && place ? h("p", { class: "small muted", style: "margin-top:.5rem" }, `Updated ${when(at)}. Refreshes every 2 minutes.`) : "");
	layer?.clearLayers();
	if (map) for (const r of [...show].reverse()) L.circleMarker([r.lat, r.lon], { radius: 9, color: "#0b1220", weight: 1.5, fillColor: kind(r).color, fillOpacity: r.cleared ? 0.35 : 0.95 })
		.bindPopup(`<b>${esc(kind(r).name)}${r.type ? `: ${esc(r.type)}` : ""}</b><br>${esc(r.text)}<br>${esc(ago(r.seen))} · ${esc(R.trustNote(r))}`).addTo(layer);
}

function row(r, own) {
	const msg = h("span", { class: "small", role: "status" }), box = h("div", {});
	const say = (v, label, done) => h("button", { class: "small", onclick: async (e) => {
		if (v === "flag" && !confirm("Report this one as false, abusive, or giving away someone's private details?")) return;
		e.target.disabled = true;
		msg.textContent = "Checking you're not a robot…";
		try {
			const j = await R.vote(r.id, v, await R.human(box, "local_vote"));
			items = j.report ? items.map((x) => (x.id === r.id ? { ...x, ...j.report } : x)) : items.filter((x) => x.id !== r.id);
			list();
			if (ui.msg) ui.msg.textContent = done;
		} catch (err) {
			msg.textContent = err.message;
			e.target.disabled = false;
		}
	} }, label);
	return h("li", {},
		h("div", {}, h("span", { class: "dot", style: `background:${kind(r).color}` }), " ", h("b", {}, r.type && r.type !== "Other" ? r.type : kind(r).name), h("span", { class: "small muted" }, ` · ${kind(r).name}`), r.trusted ? h("span", { class: "tag trust", style: "margin-left:.4rem" }, "✓ Trusted reporter") : "", r.cleared ? h("span", { class: "tag ok", style: "margin-left:.4rem" }, "Cleared") : ""),
		h("div", {}, r.text),
		h("div", { class: "small muted" }, [r.where, `about ${Math.max(1, Math.round(r.dist))} mi ${bearing(place.lat, place.lon, r.lat, r.lon)}`, `seen ${ago(r.seen)}`].filter(Boolean).join(" · ")),
		h("div", { class: "small muted" }, `${R.trustNote(r)}${r.still ? ` · ${r.still} ${r.still === 1 ? "other person says" : "others say"} it's still going on` : ""}${r.clear && !r.cleared ? ` · ${r.clear} ${r.clear === 1 ? "says" : "say"} it's over` : ""}`),
		h("div", { class: "row chips", style: "margin:.35rem 0 0" },
			own ? h("button", { class: "small", onclick: async () => {
				if (!confirm("Take back your report?")) return;
				try {
					await R.remove(r.id);
					items = items.filter((x) => x.id !== r.id);
					list();
				} catch (err) {
					msg.textContent = err.message;
				}
			} }, "Take back my report") : [say("still", "Still happening", "Thanks. That keeps the report up longer."), say("clear", "It's over", "Thanks for the update."), say("flag", "Report a problem", "Thanks. It's hidden once enough people say so.")], msg), box);
}

function formCard() {
	let k = "";
	const types = h("div", {}), hint = h("p", { class: "small muted" }, "What you saw, and what others should do about it.");
	const text = h("textarea", { id: "lr-text", rows: 4, maxlength: 500, style: "width:100%", required: true });
	const count = h("span", { class: "small muted" }, "0 of 500");
	const where = h("input", { id: "lr-where", maxlength: 80, style: "width:100%", placeholder: "Cross streets, mile marker or landmark" });
	const seen = h("select", { id: "lr-seen" }, [["0", "Right now"], ["30", "In the last half hour"], ["60", "About an hour ago"], ["180", "About 3 hours ago"], ["720", "Earlier today"]].map(([v, l]) => h("option", { value: v }, l)));
	const ok = h("input", { type: "checkbox" }), msg = h("p", { role: "status" }), box = h("div", {});
	const btn = h("button", { class: "primary", type: "submit" }, "Send report");
	let type = null;
	ui.spotNote = h("p", { class: "small muted" }, "Tap the map above where it's happening.");
	text.addEventListener("input", () => (count.textContent = `${text.value.length} of 500`));
	const pickKind = h("select", { id: "lr-kind", required: true, onchange: (e) => {
		k = e.target.value;
		const K = R.KINDS[k];
		hint.textContent = K?.hint || "";
		type = K?.types.length ? h("select", { id: "lr-type" }, h("option", { value: "" }, "Choose one"), K.types.map((t) => h("option", { value: t }, t))) : null;
		types.replaceChildren(...(type ? [h("label", { for: "lr-type" }, "More exactly"), type] : []));
	} }, h("option", { value: "" }, "Choose one"), Object.entries(R.KINDS).map(([v, K]) => h("option", { value: v }, K.name)));
	const submit = async (e) => {
		e.preventDefault();
		const say = (m, bad) => { msg.textContent = m; msg.className = bad ? "err" : ""; };
		if (!k) return say("Choose what kind of thing it is.", true);
		if (!ui.spot) return say("Choose where it's happening: tap the map, or use your location.", true);
		if (text.value.trim().length < 10) return say("Say a little more about what you saw.", true);
		if (!ok.checked) return say("Tick the box first.", true);
		btn.disabled = true;
		say("Checking you're not a robot…");
		try {
			const turnstile = await R.human(box, "local_report");
			say("Sending…");
			const j = await R.send({ kind: k, type: type?.value || "", text: text.value, where: where.value, lat: ui.spot.lat, lon: ui.spot.lon, ago: Number(seen.value), turnstile });
			if (!root) return;
			text.value = where.value = "";
			count.textContent = "0 of 500";
			ok.checked = false;
			say(j.waiting ? "Sent. It shows up once it has been looked at." : "Sent. Thank you. Others nearby can see it now. You can take it back from the list.");
			place ||= { ...ui.spot, label: "your report" };
			ui.where.textContent = place.label;
			ui.spot = null;
			pin?.remove();
			pin = null;
			ui.spotNote.textContent = "Tap the map above where it's happening.";
			await refresh();
		} catch (err) {
			say(err.message, true);
		} finally {
			btn.disabled = false;
		}
	};
	const d = h("details", { ontoggle: () => {
		choosing = d.open;
		if (choosing && ui.spot) setPin(ui.spot.lat, ui.spot.lon);
		else { pin?.remove(); pin = null; }
	} }, h("summary", {}, "Report something"),
		h("form", { onsubmit: submit, novalidate: true },
			h("div", { class: "grid cols-2" },
				h("div", {}, h("label", { for: "lr-kind" }, "What is it?"), pickKind, types,
					h("label", { for: "lr-seen" }, "When did you see it?"), seen),
				h("div", {}, h("label", { for: "lr-where" }, "Where? (optional)"), where, ui.spotNote,
					h("button", { type: "button", onclick: () => locate((p) => { setPin(p.lat, p.lon); map?.setView([p.lat, p.lon], 12); ui.spotNote.textContent = "Using your location, rounded to about half a mile."; }) }, "It's where I am"))),
			h("label", { for: "lr-text" }, "What did you see?"), text, h("div", { class: "row" }, hint, h("span", { style: "flex:1" }), count),
			h("p", { class: "small" }, h("b", {}, "Keep people safe: "), "report what you saw yourself. No names, plates, house numbers, phone numbers or descriptions of a person. Everyone can read this."),
			h("label", { class: "inline" }, ok, "I saw this myself, and I've called 911 if someone is in danger."),
			h("div", { style: "margin:.75rem 0" }, btn), box, msg, codeBox(),
			h("p", { class: "small muted" }, "No account or name needed. The place is rounded to about half a mile. The service keeps a scrambled code of your internet address, not the address itself, to limit spam, and deletes it with the report within a week. A sender blocked for abuse stays on the list for 30 days.")));
	ui.form = d;
	return h("section", { class: "card", style: "margin-top:1rem" }, d);
}

// A code the owner gave this person, checked once and then sent with each report
function codeBox() {
	const box = h("div", {});
	const show = (note = "") => {
		if (R.code()) return box.replaceChildren(h("p", { class: "small" }, h("span", { class: "tag trust" }, "✓ Trusted reporter"), " Your reports carry this badge. ", h("button", { type: "button", class: "small", onclick: () => { R.forgetCode(); show("Code removed from this device."); } }, "Remove the code")));
		const code = h("input", { id: "lr-code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", size: 18, placeholder: "ABCD-EFGH-JKLM" }), msg = h("p", { class: "small", role: "status" }, note);
		box.replaceChildren(h("details", {}, h("summary", { class: "small" }, "I have a trusted reporter code"),
			h("label", { for: "lr-code" }, "Your code"), h("div", { class: "row" }, code, h("button", { type: "button", onclick: async () => {
				if (!code.value.trim()) return (msg.textContent = "Enter your code.");
				msg.textContent = "Checking…";
				try {
					await R.saveCode(code.value);
					show();
				} catch (e) {
					msg.textContent = e.message;
				}
			} }, "Save"))), msg);
	};
	show();
	return box;
}

// For the owner: the Worker's ADMIN_KEY, typed here and kept only until the page closes
function ownerCard() {
	const key = h("input", { type: "password", autocomplete: "off", "aria-label": "Owner key", placeholder: "Owner key" }), msg = h("p", { class: "small", role: "status" }), out = h("div", {});
	const act = async (op, id, name) => {
		msg.textContent = "Working…";
		try {
			const { reports, codes, code } = await R.owner(key.value.trim(), op, id, name);
			msg.textContent = `${reports.length} report${reports.length === 1 ? "" : "s"}.`;
			const who = h("input", { "aria-label": "Who the code is for", placeholder: "Name or callsign", maxlength: 40 });
			out.replaceChildren(h("h3", {}, "Trusted reporters"),
				code ? h("div", { class: "note" }, `Code for ${name}: `, h("b", { class: "mono" }, code), h("div", { class: "small" }, "Give it to them now. It can't be shown again, but you can always make another.")) : "",
				h("form", { class: "row", onsubmit: (e) => { e.preventDefault(); if (who.value.trim()) act("code_add", "", who.value.trim()); } }, who, h("button", { type: "submit" }, "Make a code")),
				codes.length ? h("ul", { class: "feed" }, codes.map((c) => h("li", {}, h("b", {}, c.name), h("span", { class: "small muted" }, ` · made ${when(c.made)} · ${c.used ? `last used ${ago(c.used)}` : "not used yet"} `), h("button", { class: "small", onclick: () => confirm(`Turn off the code for ${c.name}? Their reports lose the badge.`) && act("code_off", c.id) }, "Turn off")))) : h("p", { class: "small muted" }, "None yet. Only you see the names."),
				h("h3", { style: "margin-top:1rem" }, "Reports"), h("ul", { class: "feed" }, reports.map((r) => h("li", {}, h("span", { class: "tag" }, r.state), " ", h("b", {}, kind(r).name), r.who ? h("span", { class: "tag trust", style: "margin-left:.4rem" }, r.who) : "", h("span", { class: "small muted" }, ` ${r.where} · ${ago(r.at)} · ${r.flags} problem report${r.flags === 1 ? "" : "s"}`), h("div", {}, r.text),
				h("div", { class: "row chips" }, r.state === "open" || r.state === "cleared" ? h("button", { onclick: () => act("hide", r.id) }, "Hide") : h("button", { onclick: () => act("show", r.id) }, "Show"),
					h("button", { onclick: () => confirm("Delete this report?") && act("delete", r.id) }, "Delete"), h("button", { onclick: () => confirm(`Delete everything from this sender and block them for 30 days?${r.who ? ` This also turns off the code for ${r.who}.` : ""}`) && act("block", r.id) }, "Block sender"))))));
			if (op !== "list" && place) refresh();
		} catch (e) {
			msg.textContent = e.message;
		}
	};
	return h("details", { style: "margin-top:1rem" }, h("summary", { class: "small muted" }, "Site owner"),
		h("form", { class: "row", onsubmit: (e) => { e.preventDefault(); act("list"); } }, key, h("button", { type: "submit" }, "Open")), msg, out);
}
