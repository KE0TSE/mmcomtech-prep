// Settings: the location, the radius, notifications, and moving the saved plan between devices
import { h, download } from "../util.js";
import { load, save, exportJson, importJson } from "../store.js";
import { zipLookup } from "../feeds.js";
import { check } from "./threats.js";

export function render(el) {
	const s = load();
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const zip = h("input", { id: "zip", inputmode: "numeric", maxlength: 5, placeholder: "80202", size: 7 });
	const lat = h("input", { id: "lat", value: s.home?.lat ?? "", size: 10, "aria-label": "Latitude" });
	const lon = h("input", { id: "lon", value: s.home?.lon ?? "", size: 10, "aria-label": "Longitude" });
	const set = (home) => {
		save({ home });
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
			h("p", { class: "small muted", style: "margin-top:.5rem" }, "The app checks every 5 minutes while it is open. It is not a replacement for your phone's Wireless Emergency Alerts or a NOAA weather radio: keep those on.")),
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
