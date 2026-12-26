// Road conditions for a place, worked out from several sources. Pure functions: feeds.js gets the data, and
// tests/roads.test.mjs checks these. Scores run 0 (dry) to 4 (don't travel).
//
// A plain average would hide danger: nine dry sensors and one icy bridge average to "nearly dry". So readings are
// averaged by how near and how fresh they are, and then the worst nearby reading and any official warning pull the
// answer up. Nothing pulls it down.
export const ROAD = [
	{ n: 0, name: "Mostly dry", what: "No sign of slick roads nearby. Drive normally and keep watching the weather." },
	{ n: 1, name: "Wet or changing", what: "Wet roads or changing weather. Add following distance." },
	{ n: 2, name: "Slick spots possible", what: "Slow down on bridges, shade, hills and curves. Leave extra time." },
	{ n: 3, name: "Snow or ice", what: "Go only if you need to. Winter tires or chains, a full tank, blankets, water and a charger." },
	{ n: 4, name: "Avoid travel", what: "Stay off the roads unless you're told to evacuate. If you must go, tell someone your route and time." },
];

const NEAR = 60, WORST = 20;		// miles: readings that count, and those close enough to pull the answer up
const FRESH = 2 * 3600e3;		// older readings are left out

// A pavement sensor's words and temperature to a score; null when it says nothing useful
export function pavement(cond, temp) {
	const c = String(cond || "").toLowerCase();
	if (!c || /error|other|unknown|fail|no report/.test(c)) return null;
	const cold = temp != null && temp <= 32;
	if (/ice|icy|black/.test(c) && !/no ice/.test(c)) return 3.4;
	if (/snow/.test(c)) return 3;
	if (/slush|frost/.test(c)) return 2.6;
	if (/chemical/.test(c)) return cold ? 1.6 : 1;
	if (/wet|moist|damp|water|absorption/.test(c)) return cold ? 2.4 : temp != null && temp <= 35 ? 1.7 : /moist|damp|trace/.test(c) ? 0.7 : 1;
	if (/dry/.test(c)) return 0;
	return null;
}

// A weather station's codes (METAR: -SN light snow, FZRA freezing rain) to a score; null for clear: a clear sky says
// nothing about ice left on the road
export function skyScore(codes, temp, vis) {
	const list = (Array.isArray(codes) ? codes : String(codes || "").split(/[\s,]+/)).filter(Boolean);
	let s = null;
	const up = (v) => (s = Math.max(s ?? 0, v));
	for (const c of list) {
		if (/^(VC|RE)/.test(c)) continue;
		if (/FZ(RA|DZ)|UP|PL/.test(c)) up(3.4);
		else if (/BLSN|DRSN/.test(c)) up(2.6);
		else if (/SN|SG|GS/.test(c)) up(temp != null && temp > 36 ? 1.2 : c.startsWith("+") ? 3.4 : c.startsWith("-") ? 2.5 : 3);
		else if (/RA|DZ/.test(c)) up(temp != null && temp <= 32 ? 3 : c.startsWith("+") ? 1.6 : 1);
		else if (/FZFG/.test(c)) up(2.4);
	}
	if (vis != null && vis > 0 && vis < 0.25) up(2.8);
	else if (vis != null && vis > 0 && vis <= 0.5) up(1.8);
	return s;
}

// States reuse sensor numbers, and the feed then shows the new position and readings under the old name and county: one
// named for Loveland that sits by Steamboat Springs (and reads Steamboat's cold). One far from the middle of its named
// county's others, by miles and by comparison, keeps its reading and loses its name
export function misnamed(rows, miles) {
	const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
	const by = new Map(), out = new Set();
	for (const r of rows) if (r.county && r.lat != null && r.lon != null) by.set(r.county, [...(by.get(r.county) || []), r]);
	for (const list of by.values()) {
		if (list.length < 4) continue;
		const lat = mid(list.map((r) => r.lat)), lon = mid(list.map((r) => r.lon));
		const far = list.map((r) => miles(lat, lon, r.lat, r.lon)), usual = mid(far);
		list.forEach((r, i) => far[i] > 50 && far[i] > 3 * usual && out.add(r.station));
	}
	return out;
}

const FLOOR = [
	[/ice storm warning|blizzard warning|snow squall warning|extreme wind warning/i, 4],
	[/winter storm warning|lake effect snow warning|avalanche warning|flash flood (warning|emergency)|dust storm warning/i, 3],
	[/winter weather advisory|freezing (rain|fog) advisory|freezing fog|high wind warning|flood warning/i, 2],
	[/dense fog advisory|wind advisory|winter storm watch|flood advisory|blowing dust|dense smoke/i, 1],
];
export const alertFloor = (event) => FLOOR.find(([re]) => re.test(event || ""))?.[1] ?? 0;

// Hourly forecast periods to a score for the hours ahead
export function outlook(periods, hours = 12) {
	let best = { score: 0, text: "", time: "" };
	for (const p of (periods || []).slice(0, hours)) {
		const t = p.shortForecast || "", chance = p.probabilityOfPrecipitation?.value ?? 0, cold = p.temperature <= 33;
		let s = 0;
		if (/freezing|ice|sleet/i.test(t)) s = 3.4;
		else if (/blizzard|heavy snow/i.test(t)) s = 3.6;
		else if (/snow|flurr|wintry/i.test(t)) s = cold ? 3 : 1.5;
		else if (/rain|shower|storm|drizzle/i.test(t)) s = p.temperature <= 32 ? 3 : 1;
		else if (/fog/i.test(t)) s = 1.5;
		if (/snow|rain|shower|storm|ice|sleet|freezing|drizzle|wintry/i.test(t) && chance) s *= chance >= 60 ? 1 : chance >= 30 ? 0.75 : 0.5;
		if (s > best.score) best = { score: s, text: t, time: p.startTime, chance, temp: p.temperature };
	}
	return { ...best, n: Math.min(4, Math.round(best.score)) };
}

// readings: [{ kind: "pavement"|"weather", score, dist, time, title }], alerts: [{ event, here }]
export function rate(readings, alerts = [], now = Date.now()) {
	const used = readings.filter((r) => r.score != null && r.dist <= NEAR && now - r.time < FRESH && now - r.time > -600e3)
		.map((r) => ({ ...r, w: (r.kind === "pavement" ? 2 : 1) / (1 + r.dist / 10) / (1 + Math.max(0, now - r.time) / 3600e3) }));
	const sum = used.reduce((n, r) => n + r.w, 0);
	const average = sum ? used.reduce((n, r) => n + r.w * r.score, 0) / sum : null;
	const worst = used.filter((r) => r.dist <= WORST).sort((a, b) => b.score - a.score)[0] || null;
	const here = alerts.filter((a) => a.here).map((a) => ({ event: a.event, floor: alertFloor(a.event) })).filter((a) => a.floor).sort((a, b) => b.floor - a.floor);
	const why = [];
	let score = average ?? 0;
	if (average != null) why.push(`${used.length} nearby reading${used.length === 1 ? "" : "s"} average ${average.toFixed(1)} on a 0 to 4 scale.`);
	if (worst && worst.score - 1 > score) {
		score = worst.score - 1;
		why.push(`Raised: ${worst.title} reports ${worst.says}, ${Math.round(worst.dist)} mi away.`);
	}
	if (here[0] && here[0].floor > score) {
		score = here[0].floor;
		why.push(`Raised: ${here[0].event} is in force.`);
	}
	const pave = used.filter((r) => r.kind === "pavement");
	const close = pave.filter((r) => r.dist <= 25).length;
	const known = average != null || !!here.length;
	const n = Math.max(0, Math.min(4, Math.round(score)));
	// How many readings land on the same step as the answer, or right beside it
	const agree = used.length ? used.filter((r) => Math.abs(r.score - score) <= 1).length : 0;
	const trust = !known ? "none" : close >= 3 && agree / used.length >= 0.6 ? "good" : close >= 1 || used.length >= 3 ? "fair" : "low";
	return { known, n, score, average, worst, used, agree, trust, why, alerts: here };
}
