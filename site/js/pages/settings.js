// Settings: the location, the radius, notifications, and moving the saved plan between devices
import { h, download } from "../util.js";
import { load, save, exportJson, importJson } from "../store.js";
import { zipLookup, node, nodeBase } from "../feeds.js";
import { check, say } from "./threats.js";

export function render(el) {
	const s = load();
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const zip = h("input", { id: "zip", inputmode: "numeric", maxlength: 5, placeholder: "80202", size: 7 });
	const lat = h("input", { id: "lat", value: s.home?.lat ?? "", size: 10, "aria-label": "Latitude" });
	const lon = h("input", { id: "lon", value: s.home?.lon ?? "", size: 10, "aria-label": "Longitude" });
	const set = (home) => {
		save({ home });
		window.dispatchEvent(new Event("mmct-home"));
		msg.textContent = `Location set: ${home.label}. Checking threats…`;
		check().then(() => (msg.textContent = `Location set: ${home.label}.`));
		lat.value = home.lat;
		lon.value = home.lon;
	};
	const radius = h("select", { id: "rad", onchange: (e) => { save({ radius: Number(e.target.value) }); check(); } },
		[25, 50, 100, 150, 250, 400].map((m) => h("option", { value: m, selected: s.radius === m }, `${m} miles`)));
	const notify = h("input", { type: "checkbox", checked: s.notify, onchange: async (e) => {
		if (e.target.checked && "Notification" in window && Notification.permission !== "granted") {
			const p = await Notification.requestPermission();
			if (p !== "granted") {
				e.target.checked = false;
				msg.textContent = "Notifications are blocked in this browser's settings.";
				return;
			}
		}
		save({ notify: e.target.checked });
	} });
	const file = h("input", { type: "file", accept: ".json,application/json", onchange: async (e) => {
		try {
			importJson(await e.target.files[0].text());
			window.dispatchEvent(new Event("mmct-home"));
			msg.textContent = "Plan loaded.";
			render(el);
		} catch (err) {
			msg.textContent = `Couldn't read that file (${err.message}).`;
		}
	} });

	el.replaceChildren(
		h("h1", {}, "Settings"),
		h("section", { class: "card" },
			h("h2", {}, "Your location"),
			h("p", { class: "muted small" }, `Now: ${s.home?.label || "not set"}. Kept in this browser only; the live sources get only the coordinates they need.`),
			h("label", { for: "zip" }, "US ZIP code"),
			h("div", { class: "row" }, zip, h("button", { class: "primary", onclick: async () => {
				if (!/^\d{5}$/.test(zip.value.trim())) return (msg.textContent = "Enter a 5-digit ZIP code.");
				try {
					set(await zipLookup(zip.value.trim()));
				} catch (e) {
					msg.textContent = `Couldn't find that ZIP code (${e.message}).`;
				}
			} }, "Use ZIP code"),
			h("button", { onclick: () => {
				if (!navigator.geolocation) return (msg.textContent = "This browser has no location service.");
				msg.textContent = "Finding you…";
				navigator.geolocation.getCurrentPosition((p) => set({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4), label: "My location (GPS)" }),
					(e) => (msg.textContent = `No location: ${e.message}`), { enableHighAccuracy: false, timeout: 20000 });
			} }, "Use where I am")),
			h("label", {}, "Or latitude, longitude"),
			h("div", { class: "row" }, lat, lon, h("button", { onclick: () => {
				const a = Number(lat.value), b = Number(lon.value);
				if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return (msg.textContent = "Latitude -90 to 90, longitude -180 to 180.");
				set({ lat: a, lon: b, label: `${a.toFixed(3)}, ${b.toFixed(3)}` });
			} }, "Use these")),
			msg,
			h("label", { for: "rad" }, "Wildfires and earthquakes count within"), radius),
		h("section", { class: "card", style: "margin-top:1rem" },
			h("h2", {}, "Warnings"),
			h("label", { class: "inline" }, notify, "Notify me when the bug-out level is reached (while the app is open)"),
			h("label", { class: "inline", style: "margin-top:.5rem" }, h("input", { type: "checkbox", checked: s.sound, onchange: (e) => save({ sound: e.target.checked }) }), "Sound a tone too"),
			h("label", { class: "inline", style: "margin-top:.5rem" }, h("input", { type: "checkbox", checked: s.speak, onchange: (e) => { save({ speak: e.target.checked }); if (e.target.checked) say("Spoken alerts are on."); } }), "Read new Weather Service alerts for my location aloud, and the all clear"),
			h("p", { class: "small muted", style: "margin-top:.5rem" }, "The app checks every 5 minutes while it is open. It is not a replacement for your phone's Wireless Emergency Alerts or a NOAA weather radio: keep those on.")),
		nodeSection(s),
		h("section", { class: "card", style: "margin-top:1rem" },
			h("h2", {}, "Your saved plan"),
			h("p", { class: "small muted" }, "Location, rally points, people, comms plan and checklist. Save it to move it to another phone or computer, or to keep a copy."),
			h("div", { class: "row" }, h("button", { onclick: () => download("mmcomtech-prep-plan.json", exportJson(), "application/json") }, "Save to a file"),
				h("label", { class: "btn", style: "margin:0" }, "Load from a file", h("span", { style: "display:none" }, file))),
			h("button", { class: "danger", style: "margin-top:1rem", onclick: () => {
				if (!confirm("Erase the location, plan and everything saved by this app in this browser?")) return;
				try {
					localStorage.removeItem("mmct-prep");
					localStorage.removeItem("mmct-prep-last");
				} catch { /* refused */ }
				location.reload();
			} }, "Erase everything")),
	);
}

// A SkywarnPlus-NG node: its dashboard's address, a test, and what the node needs
function nodeSection(s) {
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const box = h("input", { id: "node", value: s.node, style: "flex:1 1 220px;min-width:0", placeholder: "192.168.1.50 or https://node.example.com", spellcheck: "false", autocapitalize: "off" });
	const line = `Header always set Access-Control-Allow-Origin "${location.origin}"`;
	return h("section", { class: "card", style: "margin-top:1rem" },
		h("h2", {}, "SkywarnPlus-NG node"),
		h("p", { class: "small muted" }, "Run SkywarnPlus-NG on your AllStarLink node? Its alerts can show on the Threats page, and stand in when this device can't reach the Weather Service. This only reads the node's public alert list: it never needs your password, so don't put one here."),
		h("label", { for: "node" }, "Dashboard address"),
		h("div", { class: "row" }, box, h("button", { class: "primary", onclick: async () => {
			const address = box.value.trim();
			if (!address) {
				save({ node: "" });
				msg.textContent = "Node removed.";
				check();
				return;
			}
			if (!nodeBase(address)) return (msg.textContent = "That doesn't look like a web address.");
			save({ node: address });
			msg.textContent = "Asking your node… If the browser asks to reach devices on your network, allow it.";
			const r = await node(address);
			msg.textContent = r.status.ok ? `Connected: ${r.items.length ? `${r.items.length} active alert${r.items.length === 1 ? "" : "s"}` : "all clear"}.`
				: "Saved, but this page couldn't read the node. The dashboard button still works. See the setup below.";
			if (r.status.ok) check();
		} }, "Save and test"),
		h("button", { onclick: () => nodeBase(box.value) ? window.open(`${nodeBase(box.value)}/`, "_blank", "noopener") : (msg.textContent = "Enter the address first.") }, "Open the dashboard")),
		msg,
		h("details", {}, h("summary", { class: "small" }, "Setup on the node"),
			h("p", { class: "small" }, "SkywarnPlus-NG doesn't let other websites read it until the node's web server says so. On a node that uses Apache (the usual AllStarLink 3 setup), run these three commands on the node:"),
			h("pre", { class: "code" }, `sudo a2enmod headers\necho '<Location /skywarnplus-ng/api/status>\n${line}\n</Location>' | sudo tee /etc/apache2/conf-available/mmct-prep.conf\nsudo a2enconf mmct-prep && sudo systemctl reload apache2`),
			h("p", { class: "small muted" }, "That shares only the alert list, and only with this site. An address that starts with http:// works on the same network as the node. Away from home the node needs an https:// address. While you're there, change the dashboard's password if it's still the one it came with.")));
}
