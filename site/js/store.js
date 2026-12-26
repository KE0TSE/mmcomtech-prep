// Settings and saved data, kept in this browser (localStorage). Nothing leaves the device.
const KEY = "mmct-prep";

const DEFAULTS = {
	home: null,		// { lat, lon, label }
	radius: 150,		// miles: wildfires and earthquakes within it count
	bugout: 5,		// the threat level that means go
	notify: false,		// a browser notification when the level reaches bugout
	sound: true,		// a tone too
	speak: false,		// read new alerts for the location aloud
	node: "",		// a SkywarnPlus-NG dashboard's address
	rally: [],		// [{ name, lat, lon, note }]
	people: [],		// [{ name, call, phone, note }]
	channels: [],		// [{ name, f, dup, tone }]: the family's own, for the plan and the CHIRP file
	mapLayers: null,	// the live map's layers, once changed
	pace: { primary: "", alternate: "", contingency: "", emergency: "" },
	checkins: "3-3-3: every 3 hours on the hour, for 3 minutes, on FRS/GMRS channel 3",
	codeword: "",
	kit: {},		// checklist item id -> true
	override: 0,		// a level set by hand (0: none)
	overrideNote: "",
};

let cache = null;

export function load() {
	if (cache) return cache;
	let saved = {};
	try {
		saved = JSON.parse(localStorage.getItem(KEY) || "{}");
	} catch { /* storage refused or corrupt */ }
	cache = { ...structuredClone(DEFAULTS), ...saved };
	cache.pace = { ...DEFAULTS.pace, ...(saved.pace || {}) };
	return cache;
}

export function save(patch = {}) {
	const s = load();
	Object.assign(s, patch);
	try {
		localStorage.setItem(KEY, JSON.stringify(s));
	} catch { /* storage full or refused */ }
	return s;
}

export function exportJson() {
	return JSON.stringify(load(), null, 2);
}

export function importJson(text) {
	const data = JSON.parse(text);
	if (!data || typeof data !== "object") throw new Error("not a saved plan");
	cache = null;
	try {
		localStorage.setItem(KEY, JSON.stringify({ ...DEFAULTS, ...data }));
	} catch { /* storage refused */ }
	return load();
}

// The last threat check, for offline viewing
const LAST = "mmct-prep-last";
export function saveLast(report) {
	try {
		localStorage.setItem(LAST, JSON.stringify(report));
	} catch { /* too big or refused */ }
}
export function loadLast() {
	try {
		return JSON.parse(localStorage.getItem(LAST) || "null");
	} catch {
		return null;
	}
}
