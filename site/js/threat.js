// The threat level: points from what is happening near the location, plus official warnings that set a level by
// themselves. The rules are plain on purpose, so anyone can see why the level is what it is (the About page lists them).

export const LEVELS = [
	null,
	{ n: 1, name: "Normal", what: "Routine. Keep kits stocked and plans current." },
	{ n: 2, name: "Monitor", what: "Watch alerts and the news. Charge batteries and radios, top off water." },
	{ n: 3, name: "Prepare", what: "Fuel vehicles, pack go-bags, check in with family on the comms plan, review routes." },
	{ n: 4, name: "Ready", what: "Bags in the vehicle, family together or in contact, route chosen. Be ready to leave on short notice." },
	{ n: 5, name: "Bug out", what: "Leave now for your rally point by your planned route. Follow official evacuation orders." },
];

// Official warnings that mean leave, and those that mean get to shelter where you are. A shelter warning never says
// leave: leaving during a tornado warning or a shelter-in-place order is the dangerous choice
const LEAVE = new Set(["Evacuation Immediate", "Fire Warning", "Tsunami Warning", "Volcano Warning"]);
// Nuclear and radiological: inside is safest until officials say otherwise (Ready.gov), so shelter, unless the alert
// itself says evacuate
const NUCLEAR = new Set(["Nuclear Power Plant Warning", "Radiological Hazard Warning"]);
// Rising water: up, not "stay where you are"
const HIGH_GROUND = new Set(["Storm Surge Warning", "Flash Flood Emergency"]);
const SHELTER = new Set(["Shelter In Place Warning", "Tornado Warning", "Extreme Wind Warning", "Hazardous Materials Warning",
	"Civil Danger Warning", "Law Enforcement Warning", "Earthquake Warning", "Hurricane Warning", "Dust Storm Warning", "Avalanche Warning", "Local Area Emergency", "Civil Emergency Message",
	"Blizzard Warning", "Ice Storm Warning"]);

// What to do, by kind: the banner and the threat page say the same
export const ACTIONS = {
	leave: { head: "LEAVE NOW", say: "Officials say leave. Go to your rally point by your planned route.", short: "officials say leave." },
	shelter: { head: "SHELTER NOW", say: "Get to the safest room and stay there unless officials tell you to leave.", short: "shelter where you are, unless officials tell you to leave." },
	high: { head: "FLOOD DANGER", say: "Get to higher ground now. Never walk or drive through flood water. Follow any evacuation order.", short: "get to higher ground, and follow any evacuation order." },
};
// The sources the level leans on: one that doesn't answer is named, since the level may then be too low
const GAPS = { weather: "Weather Service alerts", quake: "earthquakes", fire: "wildfires" };
const RANK = { high: 1, shelter: 2, leave: 3 };
const saysEvacuate = (text) => /evacuat/i.test(text) && !/(do not|don't|not) evacuat|shelter in place|stay (inside|indoors)/i.test(text);
export const CIVIL = new Set(["Evacuation Immediate", "Nuclear Power Plant Warning", "Radiological Hazard Warning",
	"Shelter In Place Warning", "Hazardous Materials Warning", "Civil Danger Warning", "Law Enforcement Warning",
	"Local Area Emergency", "Civil Emergency Message", "Fire Warning"]);

const SEV = { Extreme: 30, Severe: 18, Moderate: 8, Minor: 3, Unknown: 3 };
// Local authorities' alerts (IPAWS) by their SAME event code: leave, shelter, or tell (missing persons, tests: no points)
const SAME_LEAVE = new Set(["EVI", "FRW", "TSW", "VOW"]);
const SAME_NUCLEAR = new Set(["NUW", "RHW"]);
const SAME_HIGH = new Set(["SSW", "FFW"]);
const SAME_SHELTER = new Set(["SPW", "CDW", "LEW", "HMW", "CEM", "LAE", "TOR", "EWW", "EQW"]);
const SAME_INFO = new Set(["CAE", "ADR", "BLU", "DMO", "RWT", "RMT", "NPT", "NMN", "MEP"]);

function quakePoints(q) {
	const m = q.mag || 0;
	let base = m >= 7 ? 40 : m >= 6 ? 25 : m >= 5 ? 12 : m >= 4 ? 4 : 1;
	const d = q.dist;
	base *= d < 25 ? 1 : d < 75 ? 0.6 : d < 150 ? 0.3 : 0.15;
	const age = (Date.now() - q.time) / 3600e3;
	if (age > 72) base *= 0.3;
	return base;
}

function firePoints(f) {
	const a = Number(f.acres) || 0;
	let base = a > 100000 ? 30 : a > 10000 ? 20 : a > 1000 ? 10 : a > 100 ? 5 : 2;
	const d = f.dist;
	base *= d < 10 ? 1.5 : d < 25 ? 1 : d < 50 ? 0.6 : d < 100 ? 0.3 : 0.15;
	if (f.contained == null || f.contained < 50) base *= 1.3;
	return base;
}

// sources: { weather, quake, fire, fema, space, cyber, nuclear } as feeds.js returns them; override: a level set by hand
export function assess(sources, override = 0) {
	const reasons = [];
	let floor = 1, action = null;
	const add = (cat, title, points, detail = "") => {
		if (points >= 0.5) reasons.push({ cat, title, points: Math.round(points), detail });
	};

	// The strongest instruction wins: leave, then shelter, then higher ground
	const act = (kind, event, instruction) => {
		floor = Math.max(floor, kind === "leave" ? 5 : 4);
		if (!action || RANK[kind] > RANK[action.kind]) action = { kind, event, instruction };
	};

	// Weather Service alerts: those at the location count in full, the rest of the state's a little (up to 10)
	let stateTotal = 0;
	const over = (t) => !!t && Date.parse(t) < Date.now();
	for (const a of sources.weather?.items || []) {
		if (over(a.ends)) continue;	// an answer kept from earlier: what has ended since doesn't count
		const pts = SEV[a.severity] ?? 3;
		if (a.here) {
			add(CIVIL.has(a.event) ? "civil" : "weather", a.event, pts, a.area);
			if (LEAVE.has(a.event)) act("leave", a.event, a.instruction);
			else if (NUCLEAR.has(a.event)) act(saysEvacuate(`${a.instruction || ""} ${a.description || ""}`) ? "leave" : "shelter", a.event, a.instruction);
			else if (HIGH_GROUND.has(a.event)) act("high", a.event, a.instruction);
			else if (SHELTER.has(a.event)) act("shelter", a.event, a.instruction);
		} else {
			stateTotal += pts / 4;
		}
	}
	if (stateTotal >= 0.5) add("weather", "Other alerts in your state", Math.min(stateTotal, 10));

	// Local authorities: active alerts count in full, those that ended a third (FEMA shares them a day late)
	for (const a of sources.local?.items || []) {
		if (SAME_INFO.has(a.code) || /SAFE Alert|missing|abduct|silver alert|test/i.test(a.event)) continue;
		const pts = (SEV[a.severity] ?? 3) * (a.active ? 1 : 1 / 3);
		add("local", `${a.event} (${a.sender || "local authority"})`, pts, a.area);
		if (!a.active || over(a.expires)) continue;
		const from = `${a.event} from ${a.sender}`, head = `${a.event} ${a.title}`;
		if (SAME_LEAVE.has(a.code) || /evacuat/i.test(head)) act("leave", from, a.instruction);
		else if (SAME_NUCLEAR.has(a.code)) act(saysEvacuate(`${a.instruction || ""} ${a.detail || ""}`) ? "leave" : "shelter", from, a.instruction);
		else if (SAME_SHELTER.has(a.code) || /shelter in place|lockdown/i.test(head)) act("shelter", from, a.instruction);
		else if (SAME_HIGH.has(a.code)) act("high", from, a.instruction);
	}

	// DHS NTAS: an Imminent Alert names a credible, specific and impending threat; an Elevated Alert a credible one.
	// Bulletins describe trends and add nothing
	for (const n of sources.national?.ntas || []) {
		if (/imminent/i.test(n.type)) add("ntas", `NTAS Imminent Alert: ${n.title}`, 15, n.summary || "");
		else if (/elevated/i.test(n.type)) add("ntas", `NTAS Elevated Alert: ${n.title}`, 5, n.summary || "");
	}

	for (const q of sources.quake?.items || []) add("quake", q.title, quakePoints(q), `${Math.round(q.dist)} mi away, ${q.detail}`);
	for (const f of sources.fire?.items || []) {
		add("fire", f.title, firePoints(f), `${Math.round(f.dist)} mi away${f.acres ? `, ${Math.round(f.acres).toLocaleString()} acres` : ""}${f.contained != null ? `, ${f.contained}% contained` : ""}`);
		if (f.dist < 5 && (Number(f.acres) || 0) > 100 && floor < 4) floor = 4;
	}

	let femaCounty = 0, femaState = 0;
	for (const d of sources.fema?.items || []) {
		if (d.inCounty) femaCounty += d.ended ? 6 : 12;
		else femaState += 2;
	}
	if (femaCounty) add("fema", "FEMA declaration covering your county", Math.min(femaCounty, 15));
	if (femaState) add("fema", "FEMA declarations elsewhere in your state", Math.min(femaState, 6));

	for (const s of sources.space?.items || []) {
		const v = s.scale;
		const pts = s.kind === "G" ? [0, 0, 1, 5, 15, 30][v] : s.kind === "R" ? [0, 0, 1, 3, 8, 15][v] : [0, 0, 0, 2, 5, 8][v];
		add("space", s.title, pts, s.detail);
	}

	const score = reasons.reduce((n, r) => n + r.points, 0);
	let level = score >= 70 ? 5 : score >= 45 ? 4 : score >= 25 ? 3 : score >= 10 ? 2 : 1;
	level = Math.max(level, floor);
	// Level 5 says leave: the score alone never gets there while a warning says shelter or higher ground
	if (action && action.kind !== "leave") level = Math.min(level, 4);
	const gaps = Object.keys(GAPS).filter((k) => sources[k]?.status && !sources[k].status.ok).map((k) => ({ name: GAPS[k], at: sources[k].stale ? sources[k].at : 0 }));
	const manual = override > level ? override : 0;
	if (manual) level = manual;
	reasons.sort((a, b) => b.points - a.points);
	return { score, level, reasons, action, manual, gaps, at: new Date().toISOString() };
}
