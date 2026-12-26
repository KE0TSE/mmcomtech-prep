// Bug-out plan: the level that means go, a level set by hand, rally points and routes, the go-bag checklist
import { h, getJson } from "../util.js";
import { load, save } from "../store.js";
import { LEVELS } from "../threat.js";
import { currentReport, setOverride } from "./threats.js";
import { zipLookup } from "../feeds.js";

const KIT = [
	["Water", ["Water: 1 gallon per person per day, at least 3 days", "Water filter or purification tablets", "Collapsible container"]],
	["Food", ["3 days of food that needs no cooking", "Can opener, utensils", "Food for pets"]],
	["Health", ["First aid kit", "Prescription medicines, 7 days, and a list of them", "Glasses or contacts", "Masks (N95)", "Hygiene items, wipes, trash bags"]],
	["Power and light", ["Flashlight or headlamp, spare batteries", "Power bank and charging cables", "Hand-crank or battery NOAA weather radio"]],
	["Comms", ["Handheld radios charged, spare batteries", "Radios programmed with the comms plan (Comms page)", "Printed frequency card and comms plan", "Whistle"]],
	["Documents and money", ["Copies of IDs, insurance, deeds, medical records (paper and USB)", "Cash in small bills", "Spare keys", "Paper maps with routes marked"]],
	["Shelter and clothing", ["Change of clothes, sturdy shoes", "Rain gear", "Emergency blankets or sleeping bag", "Work gloves"]],
	["Tools", ["Multi-tool or knife", "Duct tape", "Fire starter, lighter", "Wrench to shut off gas and water"]],
	["Vehicle", ["Fuel tank at least half full", "Jumper cables, tire repair", "Vehicle phone charger"]],
];

export function render(el) {
	const s = load();
	const r = currentReport();

	const threshold = h("select", { id: "bo", onchange: (e) => { save({ bugout: Number(e.target.value) }); render(el); } },
		[3, 4, 5].map((n) => h("option", { value: n, selected: s.bugout === n }, `Level ${n}: ${LEVELS[n].name}`)));
	const override = h("select", { id: "ov" }, h("option", { value: 0 }, "None: the live level"),
		[2, 3, 4, 5].map((n) => h("option", { value: n, selected: s.override === n }, `Level ${n}: ${LEVELS[n].name}`)));
	const ovNote = h("input", { id: "ovn", value: s.overrideNote || "", placeholder: "Why (power out, civil unrest, word from family…)", style: "width:100%" });

	const levels = h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Level"), h("th", {}, "What to do"))),
		h("tbody", {}, [1, 2, 3, 4, 5].map((n) => h("tr", {}, h("td", {}, h("span", { class: `tag`, style: `color:var(--l${n})` }, `${n} ${LEVELS[n].name}`), n === s.bugout ? h("div", { class: "small" }, "← bug out") : ""), h("td", {}, LEVELS[n].what)))));

	el.replaceChildren(
		h("h1", {}, "Bug-out plan"),
		h("div", { class: "grid cols-2" },
			h("section", { class: "card" },
				h("h2", {}, "When to go"),
				h("p", { class: "muted" }, r ? `Now: level ${r.level}, ${LEVELS[r.level].name}.` : "No check yet: set your location in Settings."),
				h("label", { for: "bo" }, "Bug out at"), threshold,
				h("p", { class: "small muted", style: "margin-top:.5rem" }, "An official evacuation order for your location puts the level at 5 whatever the score. A tornado, shelter-in-place, hazmat or nuclear warning means stay and shelter, and a storm surge or flash flood emergency means higher ground: the app says so instead of telling you to bug out, unless officials say evacuate."),
				levels),
			h("section", { class: "card" },
				h("h2", {}, "Set the level by hand"),
				h("p", { class: "small muted" }, "For what no feed sees: a long power outage, unrest nearby, word from family. It never lowers the live level."),
				h("label", { for: "ov" }, "Level"), override,
				h("label", { for: "ovn" }, "Note"), ovNote,
				h("div", { class: "row", style: "margin-top:.75rem" },
					h("button", { class: "primary", onclick: () => { setOverride(Number(override.value), ovNote.value); render(el); } }, "Set"),
					h("button", { onclick: () => { setOverride(0, ""); render(el); } }, "Clear")),
				s.override ? h("p", { class: "small", style: "margin-top:.5rem" }, `Set by hand: level ${s.override}${s.overrideNote ? ` (${s.overrideNote})` : ""}.`) : "")),
		h("section", { class: "card", style: "margin-top:1rem" }, h("h2", {}, "Rally points and routes"),
			h("p", { class: "small muted" }, "Where the family meets, in order. Pick at least one close by and one out of the area. They show on the threat map."),
			rallyEditor(el)),
		h("section", { class: "card", style: "margin-top:1rem" }, h("h2", {}, "Go-bag checklist"),
			h("p", { class: "small muted" }, "Ticks stay in this browser. Print it to keep with the bags."),
			kitList(),
			h("div", { class: "row noprint", style: "margin-top:.75rem" }, h("button", { onclick: () => print() }, "Print the plan"))),
	);
}

function rallyEditor(el) {
	const s = load();
	const name = h("input", { id: "rn", placeholder: "Grandma's house / Trailhead lot", style: "width:100%" });
	const note = h("input", { id: "rnote", placeholder: "Route, landmarks, what to bring", style: "width:100%" });
	const zip = h("input", { id: "rz", placeholder: "ZIP or lat,lon", style: "width:12rem" });
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const add = async (lat, lon) => {
		if (!name.value.trim()) return (msg.textContent = "Give it a name first.");
		const list = [...s.rally, { name: name.value.trim(), note: note.value.trim(), lat, lon }];
		save({ rally: list });
		render(el);
	};
	const fromBox = async () => {
		const v = zip.value.trim();
		const m = v.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
		if (m) return add(Number(m[1]), Number(m[2]));
		if (/^\d{5}$/.test(v)) {
			try {
				const p = await zipLookup(v);
				return add(p.lat, p.lon);
			} catch (e) {
				return (msg.textContent = `Couldn't find that ZIP code (${e.message}).`);
			}
		}
		if (!v) return add(null, null);
		msg.textContent = "Enter a 5-digit ZIP code or lat,lon (39.74,-104.99), or leave it empty.";
	};
	const here = () => navigator.geolocation?.getCurrentPosition((p) => add(+p.coords.latitude.toFixed(5), +p.coords.longitude.toFixed(5)),
		(e) => (msg.textContent = `No location: ${e.message}`), { enableHighAccuracy: true, timeout: 15000 });
	const rows = s.rally.length ? h("ol", {}, s.rally.map((r, i) => h("li", {},
		h("b", {}, r.name), r.lat != null ? h("span", { class: "muted small mono" }, ` ${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`) : "",
		r.note ? h("div", { class: "small" }, r.note) : "",
		h("div", { class: "row noprint" },
			r.lat != null ? h("a", { class: "small", href: `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lon}`, target: "_blank", rel: "noopener" }, "Directions") : "",
			h("button", { class: "small", onclick: () => { save({ rally: s.rally.filter((_, j) => j !== i) }); render(el); } }, "Remove")))))
		: h("p", { class: "muted" }, "None yet.");
	return h("div", {}, rows,
		h("div", { class: "noprint", style: "margin-top:.75rem" },
			h("label", { for: "rn" }, "Name"), name, h("label", { for: "rnote" }, "Note"), note,
			h("label", { for: "rz" }, "Where"),
			h("div", { class: "row" }, zip, h("button", { onclick: fromBox }, "Add"), h("button", { onclick: here }, "Add where I am now")),
			msg));
}

function kitList() {
	const s = load();
	return h("div", { class: "grid cols-2" }, KIT.map(([group, items]) => h("div", {}, h("h3", {}, group),
		h("ul", { class: "check" }, items.map((it) => {
			const id = `${group}:${it}`;
			return h("li", {}, h("label", { class: "inline" }, h("input", { type: "checkbox", checked: !!s.kit[id], onchange: (e) => save({ kit: { ...load().kit, [id]: e.target.checked } }) }), it));
		})))));
}
