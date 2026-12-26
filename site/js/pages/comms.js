// Quick comms: channel charts, the family comms plan, repeaters, radio programming, Meshtastic
import { h, download } from "../util.js";
import { load, save } from "../store.js";
import { SETS, TONES, chirpCsv, offsetFor } from "../comms-data.js";

export function render(el) {
	el.replaceChildren(
		h("h1", {}, "Quick comms"),
		h("p", { class: "muted" }, "When phones and internet go down, radios still work. Set this up now, print it, and practice with the family."),
		h("div", { class: "row noprint", style: "margin-bottom:1rem" },
			["#cplan|Comms plan", "#cfreq|Frequency charts", "#crep|Repeaters", "#cprog|Program your radios", "#cmesh|Meshtastic"].map((x) => {
				const [id, t] = x.split("|");
				return h("button", { onclick: () => el.querySelector(id)?.scrollIntoView({ behavior: "smooth" }) }, t);
			})),
		planCard(el), freqCard(), repeaterCard(), programCard(), meshCard(),
	);
}

function planCard(el) {
	const s = load();
	const field = (key, label, ph) => {
		const inp = h("input", { id: `p-${key}`, value: s.pace[key] || "", placeholder: ph, style: "width:100%", onchange: (e) => save({ pace: { ...load().pace, [key]: e.target.value } }) });
		return [h("label", { for: `p-${key}` }, label), inp];
	};
	const people = h("tbody", {}, s.people.map((p, i) => h("tr", {}, h("td", {}, p.name), h("td", { class: "mono" }, p.call || ""), h("td", {}, p.phone || ""), h("td", {}, p.note || ""),
		h("td", { class: "noprint" }, h("button", { class: "small", onclick: () => { save({ people: s.people.filter((_, j) => j !== i) }); render(el); } }, "Remove")))));
	const nm = h("input", { placeholder: "Name", "aria-label": "Name" }), cs = h("input", { placeholder: "Callsign", "aria-label": "Callsign", size: 9 }),
		ph = h("input", { placeholder: "Phone", "aria-label": "Phone", size: 13 }), nt = h("input", { placeholder: "Radio / note", "aria-label": "Note" });
	return h("section", { class: "card", id: "cplan" },
		h("h2", {}, "Family comms plan (PACE)"),
		h("p", { class: "small muted" }, "Primary, Alternate, Contingency, Emergency: what you use, in order, when the one before fails. Saved in this browser."),
		h("div", { class: "grid cols-2" },
			h("div", {}, field("primary", "Primary", "Cell phone and text")), h("div", {}, field("alternate", "Alternate", "GMRS channel 17, tone 141.3")),
			h("div", {}, field("contingency", "Contingency", "2m simplex 146.550, or the county ARES net")),
			h("div", {}, field("emergency", "Emergency", "Meet at rally point 1 at noon, then 6 pm, daily"))),
		h("label", { for: "ci" }, "Check-in schedule"),
		h("input", { id: "ci", value: s.checkins, style: "width:100%", onchange: (e) => save({ checkins: e.target.value }) }),
		h("label", { for: "cw" }, "Code word (means 'this is really me, act on it')"),
		h("input", { id: "cw", value: s.codeword, onchange: (e) => save({ codeword: e.target.value }) }),
		h("h3", { style: "margin-top:1rem" }, "People"),
		h("div", { class: "tbl-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Callsign"), h("th", {}, "Phone"), h("th", {}, "Radio / note"), h("th", { class: "noprint" }, ""))), people)),
		h("div", { class: "row noprint", style: "margin-top:.5rem" }, nm, cs, ph, nt,
			h("button", { onclick: () => { if (!nm.value.trim()) return; save({ people: [...s.people, { name: nm.value.trim(), call: cs.value.trim().toUpperCase(), phone: ph.value.trim(), note: nt.value.trim() }] }); render(el); } }, "Add")),
		channelEditor(el),
		h("div", { class: "row noprint", style: "margin-top:1rem" }, h("button", { onclick: () => print() }, "Print the comms plan")));
}

// The family's own channels: a repeater, a simplex spot. Printed with the plan and put in the CHIRP file
function channelEditor(el) {
	const s = load();
	const nm = h("input", { placeholder: "Name (Family 1)", "aria-label": "Channel name", maxlength: 16, size: 14 });
	const fr = h("input", { placeholder: "MHz (462.5500)", "aria-label": "Receive frequency in MHz", inputmode: "decimal", size: 13 });
	const dup = h("select", { "aria-label": "Offset" }, h("option", { value: "" }, "Simplex"), h("option", { value: "+" }, "Repeater, + offset"), h("option", { value: "-" }, "Repeater, - offset"));
	const tone = h("select", { "aria-label": "Tone" }, h("option", { value: "" }, "No tone"), TONES.map((t) => h("option", { value: t }, `${t.toFixed(1)} Hz`)));
	const msg = h("p", { class: "small err", "aria-live": "polite" });
	const add = () => {
		const f = Number(fr.value);
		if (!nm.value.trim()) return (msg.textContent = "Give the channel a name.");
		if (!(f >= 25 && f <= 1300)) return (msg.textContent = "Enter the frequency you listen on, in MHz (like 462.5500).");
		if (dup.value && !offsetFor(f)) return (msg.textContent = "There's no standard repeater offset for that frequency. Use Simplex.");
		save({ channels: [...s.channels, { name: nm.value.trim(), f, dup: dup.value, tone: Number(tone.value) || 0 }] });
		render(el);
		el.querySelector("#cplan")?.scrollIntoView({ block: "nearest" });
	};
	return h("div", {}, h("h3", { style: "margin-top:1rem" }, "Your channels"),
		h("p", { class: "small muted" }, "Your repeaters and meeting channels. They print with this plan and go in the radio file below."),
		s.channels.length ? h("div", { class: "tbl-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["Name", "Listen", "Talk", "Tone"].map((t) => h("th", {}, t)), h("th", { class: "noprint" }, ""))),
			h("tbody", {}, s.channels.map((c, i) => h("tr", {}, h("td", {}, c.name), h("td", { class: "mono" }, c.f.toFixed(4)), h("td", { class: "mono" }, (c.f + (c.dup === "+" ? 1 : c.dup === "-" ? -1 : 0) * offsetFor(c.f)).toFixed(4)), h("td", {}, c.tone ? c.tone.toFixed(1) : ""),
				h("td", { class: "noprint" }, h("button", { class: "small", onclick: () => { save({ channels: s.channels.filter((_, j) => j !== i) }); render(el); } }, "Remove"))))))) : "",
		h("div", { class: "row noprint", style: "margin-top:.5rem" }, nm, fr, dup, tone, h("button", { onclick: add }, "Add")), msg);
}

function freqCard() {
	return h("section", { class: "card", id: "cfreq", style: "margin-top:1rem" },
		h("h2", {}, "Frequency charts"),
		h("p", { class: "small muted" }, "Anyone may listen on any of these. Who may transmit is under each name."),
		SETS.map((set) => h("details", { open: set.id === "frs" || set.id === "noaa" },
			h("summary", {}, set.name),
			h("p", { class: "small" }, h("b", {}, "Transmit: "), set.tx, ". ", h("span", { class: "muted" }, set.note)),
			h("div", { class: "tbl-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Channel"), h("th", {}, "MHz"), h("th", {}, "Mode"))),
				h("tbody", {}, set.ch.map((c) => h("tr", {}, h("td", {}, c.n), h("td", { class: "mono" }, c.f.toFixed(c.f < 100 ? 3 : 4)), h("td", {}, c.mode)))))))));
}

function repeaterCard() {
	const home = load().home;
	const ll = home ? `${home.lat.toFixed(4)},${home.lon.toFixed(4)}` : "";
	return h("section", { class: "card", id: "crep", style: "margin-top:1rem" },
		h("h2", {}, "Repeaters near you"),
		h("p", {}, "Repeaters carry handheld radios across a county or more. Ham repeaters need a license; GMRS repeaters a GMRS license and usually the owner's OK."),
		h("ul", {},
			h("li", {}, h("a", { href: "https://www.repeaterbook.com/", target: "_blank", rel: "noopener" }, "RepeaterBook"), ": ham and GMRS repeaters by location, exports for CHIRP."),
			h("li", {}, h("a", { href: "https://mygmrs.com/repeaters", target: "_blank", rel: "noopener" }, "myGMRS"), ": GMRS repeaters and how to ask for access."),
			h("li", {}, h("a", { href: "https://www.arrl.org/ares", target: "_blank", rel: "noopener" }, "ARRL ARES"), ": find your county's emergency nets."),
			h("li", {}, h("a", { href: `https://www.radioreference.com/db/browse/`, target: "_blank", rel: "noopener" }, "RadioReference"), ": what public safety in your county uses, to program a scanner.")),
		ll ? h("p", { class: "small muted" }, `Your location for searches: ${ll}`) : "",
		h("p", { class: "small muted" }, "A built-in repeater list for your location is planned (the MM ComTech repeater directory)."));
}

function programCard() {
	const picks = new Set(["noaa", "frs", "murs"]), own = load().channels;
	let mine = own.length > 0;
	const boxes = SETS.map((set) => h("label", { class: "inline", style: "margin-right:1rem" },
		h("input", { type: "checkbox", checked: picks.has(set.id), onchange: (e) => (e.target.checked ? picks.add(set.id) : picks.delete(set.id)) }), set.name));
	return h("section", { class: "card", id: "cprog", style: "margin-top:1rem" },
		h("h2", {}, "Program your radios"),
		h("p", {}, "Download the channels as a CHIRP file: CHIRP (free) programs most handhelds, including Baofeng, and many radios' own software import it."),
		h("div", { class: "noprint" }, own.length ? h("label", { class: "inline", style: "margin-right:1rem" }, h("input", { type: "checkbox", checked: true, onchange: (e) => (mine = e.target.checked) }), `Your channels (${own.length})`) : "", boxes),
		h("div", { class: "row noprint", style: "margin-top:.75rem" },
			h("button", { class: "primary", onclick: () => {
				const ch = SETS.filter((s) => picks.has(s.id)).flatMap((s) => s.ch.map((c) => ({ ...c, rxOnly: s.tx.startsWith("Receive") || s.id === "marine", comment: s.tx.startsWith("Receive") || s.id === "marine" ? "Receive only" : "" })));
				download("MM ComTech prep channels.csv", chirpCsv([...(mine ? own.map((c) => ({ n: c.name, f: c.f, mode: "FM", dup: c.dup, tone: c.tone, comment: "Family channel" })) : []), ...ch]), "text/csv");
			} }, "Download CHIRP file"),
			h("a", { class: "btn", href: "https://chirpmyradio.com/", target: "_blank", rel: "noopener" }, "Get CHIRP")),
		h("p", { class: "small muted", style: "margin-top:.75rem" }, "NOAA and marine channels come set to receive only. Transmit on the others only where you're licensed or the service allows it. CB and HF radios are set by their dials, not by this file."),
		h("p", { class: "small" }, "DMR, P25 and NXDN radios (TYT MD-UV380/390, Retevis RT3S, Baofeng DM-32UV and others): the ",
			h("a", { href: "https://ke0tse.github.io/RadioFoundry/", target: "_blank", rel: "noopener" }, "MM ComTech web flasher and codeplug editor"), " installs the firmware and edits channels, with NOAA weather alerts built in."));
}

function meshCard() {
	const out = h("p", { class: "mono small", "aria-live": "polite", style: "word-break:break-all" });
	return h("section", { class: "card", id: "cmesh", style: "margin-top:1rem" },
		h("h2", {}, "Meshtastic"),
		h("p", {}, "Meshtastic radios are small LoRa radios that pass text messages and GPS positions node to node, no license, no cell service. Each one pairs with a phone app. Range is a few miles per hop, more from high ground; every node in between extends the mesh."),
		h("h3", {}, "Set one up"),
		h("ol", {},
			h("li", {}, "Get a supported radio (Heltec, LilyGO T-Beam or T-Echo, RAK WisBlock, Station G2 and others)."),
			h("li", {}, "Install the firmware from the ", h("a", { href: "https://flasher.meshtastic.org/", target: "_blank", rel: "noopener" }, "Meshtastic web flasher"), " in Chrome or Edge over USB."),
			h("li", {}, "Connect with the Meshtastic app (Android, iOS) or the ", h("a", { href: "https://client.meshtastic.org/", target: "_blank", rel: "noopener" }, "web client"), "."),
			h("li", {}, h("b", {}, "Set the region to US"), " (902-928 MHz) first: the radio stays silent until a region is set."),
			h("li", {}, "Keep the LongFast preset unless your group agrees on another: radios on different presets can't hear each other."),
			h("li", {}, "Set a short name for each person, and turn on position sharing if you want them on the map.")),
		h("h3", {}, "A private family channel"),
		h("p", { class: "small" }, "The default channel is public. Add a secondary channel with its own name and key, and give the same name and key to every family radio (the app's channel QR code shares both). Make a random key here; it never leaves this page."),
		h("div", { class: "row noprint" }, h("button", { onclick: () => {
			const b = crypto.getRandomValues(new Uint8Array(32));
			out.textContent = `Key (AES-256, base64): ${btoa(String.fromCharCode(...b))}`;
		} }, "Make a channel key")),
		out,
		h("p", { class: "small muted" }, "Full documentation: ", h("a", { href: "https://meshtastic.org/docs/", target: "_blank", rel: "noopener" }, "meshtastic.org/docs"), "."));
}
