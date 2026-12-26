// ---------------------------------------------------------------------------------------------------------------
// Reports from Locals (MM ComTech Prep, https://github.com/KE0TSE/mmcomtech-prep: service/reports.js is the source).
// What people see near them, shown to others nearby as unverified. Kept in the D1 database FLASHES, in tables of its own.
//
//   GET  /v1/reports/config            -> {enabled, siteKey, approve}
//   GET  /v1/reports?lat=&lon=&miles=  -> {reports: [...]}   what's current, newest first (the page sends a rounded spot)
//   POST /v1/reports                   {kind, type, text, where, lat, lon, ago, turnstile} -> {report, token}
//   POST /v1/reports/vote              {id, vote: still|clear|flag, turnstile} -> {report|null}
//   POST /v1/reports/remove            {id, token}: the sender takes theirs back
//   POST /v1/reports/owner             {key: ADMIN_KEY, op: list|show|hide|delete|block, id} -> {reports}
//
// On when FLASHES (or RB_DB), TURNSTILE_SECRET and RB_TURNSTILE_SITEKEY are set. REPORTS_ENABLED "0" turns it off at once.
// REPORTS_APPROVE "1": a report waits for the owner before anyone sees it.
//
// No address is kept: a keyed hash of it limits how much one sender can do, and goes with the report. Spots are
// rounded to a hundredth of a degree (about half a mile). Everything is deleted LR.keepMs after it stops showing.

export const LR = {
	hourMax: 3, dayMax: 8, voteDay: 60, allDay: 600, flagsHide: 3, clearsDone: 2,
	lifeMaxMs: 3 * 86400e3, clearedMs: 3600e3, keepMs: 2 * 86400e3, blockMs: 30 * 86400e3, dupMs: 6 * 3600e3,
	textMin: 10, textMax: 500, whereMax: 80, listMax: 200, milesMax: 250, keyTries: 10,
};
// Each kind: how many hours a report shows unless someone says it's still going on
export const LR_KINDS = { disaster: 24, road: 12, police: 4, government: 12, utility: 12, hazard: 12, other: 12 };
const LR_SCHEMA = [
	"CREATE TABLE IF NOT EXISTS lr_reports (id TEXT PRIMARY KEY, at INTEGER NOT NULL, seen INTEGER NOT NULL, expires INTEGER NOT NULL, kind TEXT NOT NULL, type TEXT," +
		" text TEXT NOT NULL, place TEXT, lat REAL NOT NULL, lon REAL NOT NULL, state TEXT NOT NULL, still INTEGER NOT NULL DEFAULT 0, clear INTEGER NOT NULL DEFAULT 0," +
		" flags INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0, uid TEXT NOT NULL, token TEXT NOT NULL)",
	"CREATE INDEX IF NOT EXISTS lr_expires ON lr_reports (expires)",
	"CREATE TABLE IF NOT EXISTS lr_votes (id TEXT NOT NULL, uid TEXT NOT NULL, vote TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (id, uid, vote))",
	"CREATE TABLE IF NOT EXISTS lr_blocks (uid TEXT PRIMARY KEY, until INTEGER NOT NULL)",
	"CREATE TABLE IF NOT EXISTS lr_tries (uid TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL)",
];

export class LrRefusal extends Error {
	constructor(status, code, message) {
		super(message);
		Object.assign(this, { status, code });
	}
}

let lrReady = null;
async function lrDb(env) {
	const d = env.FLASHES || env.RB_DB;
	lrReady ||= d.batch(LR_SCHEMA.map((q) => d.prepare(q))).catch((e) => {
		lrReady = null;
		throw e;
	});
	await lrReady;
	return d;
}

export function lrConfig(env) {
	const on = env.REPORTS_ENABLED !== "0" && !!(env.FLASHES || env.RB_DB) && !!env.TURNSTILE_SECRET && !!env.RB_TURNSTILE_SITEKEY;
	return { enabled: on, siteKey: on ? env.RB_TURNSTILE_SITEKEY : null, approve: env.REPORTS_APPROVE === "1" };
}

const lrHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const lrSha = async (s) => lrHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

// The sender, as a keyed hash of the address. One home or phone on IPv6 is a /64, so its first four groups
export async function lrUid(env, ip) {
	let a = String(ip || "?").toLowerCase();
	if (a.includes(":")) {
		const [l, r = ""] = a.split("::");
		const left = l ? l.split(":") : [], right = r ? r.split(":") : [];
		const all = a.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
		a = all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
	}
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`lr:${env.TURNSTILE_SECRET}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return lrHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(a))).slice(0, 32);
}

const lrClean = (s) => String(s ?? "").normalize("NFKC").replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ").replace(/\s+/g, " ").trim();

// What a public report about a place must not carry: links, and anything that points at one person or home
const LR_NO = [
	[/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|info|io|co|us|me|gov|ly|gg|tv|xyz)\b/i, "Leave out links and web addresses."],
	[/\S+@\S+\.\S+/, "Leave out email addresses."],
	[/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]?\d{4}\b|\b\d{10,}\b/, "Leave out phone numbers."],
	// a number then up to three words then a kind of street, unless a road number or a joining word shows it's something else
	[/(?<!\b(?:hwy|highway|route|rt|us|co|sh|cr|i|interstate|exit|marker|mile|milepost|mp)[\s.-]*)\b\d{1,6}\s+(?!block\b)(?:(?!(?:at|and|on|near|by|to|from|of|in|off|past|between|along|the|closed|miles?|lanes?|cars?|feet|ft|blocks?)\b)[a-z0-9.'-]+\s+){1,3}(?:st|street|ave|avenue|dr|drive|ln|lane|ct|court|cir|circle|pl|place|way|ter|terrace|blvd|boulevard|trl|trail|rd|road)\b/i,
		"Leave out house numbers. Use cross streets, a mile marker or a block, such as \"800 block of Main St\"."],
	[/\b(?:license\s+)?plate\s*(?:#|no\.?|number|is|:)+\s*[a-z0-9-]{4,8}\b/i, "Leave out license plates."],
];

export function lrCheck(body) {
	const bad = (m) => new LrRefusal(422, "bad", m);
	if (!body || typeof body !== "object") throw bad("Fill in the form.");
	if (!Object.hasOwn(LR_KINDS, body.kind)) throw bad("Choose what kind of thing it is.");
	const text = lrClean(body.text), where = lrClean(body.where), type = lrClean(body.type).slice(0, 40);
	if (text.length < LR.textMin) throw bad("Say a little more about what you saw.");
	if (text.length > LR.textMax) throw bad(`Keep it under ${LR.textMax} characters.`);
	if (where.length > LR.whereMax) throw bad("Make the place shorter.");
	for (const [re, m] of LR_NO) if (re.test(text) || re.test(where) || re.test(type)) throw bad(m);
	const lat = body.lat, lon = body.lon;
	if (typeof lat !== "number" || typeof lon !== "number" || !(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180)) throw bad("Choose the place on the map.");
	const ago = Number.isInteger(body.ago) && body.ago >= 0 && body.ago <= 1440 ? body.ago : 0;
	const round = (v) => Math.round(v * 100) / 100;
	return { kind: body.kind, type, text, where, lat: round(lat), lon: round(lon), ago };
}

const lrOrigins = (env) => String(env.ORIGINS || "").split(",").map((s) => s.trim()).filter((s) => /^https:\/\//.test(s));

async function lrHuman(env, token, action, ip, fetchImpl) {
	if (typeof token !== "string" || token.length < 10 || token.length > 2048) return false;
	const form = new FormData();
	form.set("secret", env.TURNSTILE_SECRET);
	form.set("response", token);
	if (ip) form.set("remoteip", ip);
	try {
		const j = await (await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form })).json();
		const hosts = lrOrigins(env).map((o) => new URL(o).hostname);
		return j?.success === true && (!j.hostname || hosts.includes(j.hostname)) && (!j.action || j.action === action);
	} catch {
		return false;
	}
}

const lrOut = (r) => ({ id: r.id, at: r.at, seen: r.seen, expires: r.expires, kind: r.kind, type: r.type || "", text: r.text, where: r.place || "", lat: r.lat, lon: r.lon,
	still: r.still, clear: r.clear, cleared: r.state === "cleared" });

export async function lrPurge(d, now = Date.now()) {
	await d.batch([
		d.prepare("DELETE FROM lr_votes WHERE id IN (SELECT id FROM lr_reports WHERE expires < ?)").bind(now - LR.keepMs),
		d.prepare("DELETE FROM lr_reports WHERE expires < ?").bind(now - LR.keepMs),
		d.prepare("DELETE FROM lr_blocks WHERE until < ?").bind(now),
		d.prepare("DELETE FROM lr_tries WHERE at < ?").bind(now - 86400e3),
	]);
}
export async function lrScheduled(env) {
	if (env.FLASHES || env.RB_DB) await lrPurge(await lrDb(env));
}

export async function lrList(env, url, now = Date.now()) {
	const d = await lrDb(env);
	const lat = parseFloat(url.searchParams.get("lat")), lon = parseFloat(url.searchParams.get("lon"));
	const mi = Math.min(Math.max(parseFloat(url.searchParams.get("miles")) || 100, 1), LR.milesMax);
	const cols = "SELECT * FROM lr_reports WHERE expires > ? AND state IN ('open', 'cleared')";
	let q;
	if (Math.abs(lat) <= 85 && Math.abs(lon) <= 180) {
		const dy = mi / 69, dx = mi / (69 * Math.cos(lat * Math.PI / 180));
		q = d.prepare(`${cols} AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY at DESC LIMIT ${LR.listMax}`).bind(now, lat - dy, lat + dy, lon - dx, lon + dx);
	} else q = d.prepare(`${cols} ORDER BY at DESC LIMIT ${LR.listMax}`).bind(now);
	return { reports: (await q.all()).results.map(lrOut) };
}

const lrCount = async (d, sql, ...args) => (await d.prepare(sql).bind(...args).first())?.n ?? 0;

async function lrNotBlocked(d, uid, now) {
	if (await lrCount(d, "SELECT COUNT(*) AS n FROM lr_blocks WHERE uid = ? AND until > ?", uid, now)) throw new LrRefusal(403, "blocked", "Reports from this connection are turned off.");
}

export async function lrPost(env, body, uid, now = Date.now()) {
	const d = await lrDb(env), r = lrCheck(body);
	await lrNotBlocked(d, uid, now);
	// lr_tries, not the reports, is counted: taking a report back doesn't give another try
	const [hour, day, all, dup] = await Promise.all([
		lrCount(d, "SELECT COUNT(*) AS n FROM lr_tries WHERE uid = ? AND what = 'post' AND at > ?", uid, now - 3600e3),
		lrCount(d, "SELECT COUNT(*) AS n FROM lr_tries WHERE uid = ? AND what = 'post' AND at > ?", uid, now - 86400e3),
		lrCount(d, "SELECT COUNT(*) AS n FROM lr_tries WHERE what = 'post' AND at > ?", now - 86400e3),
		lrCount(d, "SELECT COUNT(*) AS n FROM lr_reports WHERE uid = ? AND text = ? AND at > ?", uid, r.text, now - LR.dupMs),
	]);
	if (dup) throw new LrRefusal(409, "dup", "You already sent that one.");
	if (hour >= LR.hourMax || day >= LR.dayMax) throw new LrRefusal(429, "limit", "That's the most reports one connection can send for now. Try again later.");
	if (all >= LR.allDay) throw new LrRefusal(503, "full", "The report board is full for today.");
	const id = crypto.randomUUID(), token = crypto.randomUUID();
	const state = env.REPORTS_APPROVE === "1" ? "waiting" : "open";
	const row = { id, at: now, seen: now - r.ago * 60e3, expires: now + LR_KINDS[r.kind] * 3600e3, kind: r.kind, type: r.type, text: r.text, place: r.where, lat: r.lat, lon: r.lon, state, still: 0, clear: 0 };
	await d.batch([
		d.prepare("INSERT INTO lr_reports (id, at, seen, expires, kind, type, text, place, lat, lon, state, uid, token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
			.bind(id, row.at, row.seen, row.expires, r.kind, r.type, r.text, r.where, r.lat, r.lon, state, uid, await lrSha(token)),
		d.prepare("INSERT INTO lr_tries (uid, what, at) VALUES (?, 'post', ?)").bind(uid, now),
	]);
	return { report: lrOut(row), waiting: state === "waiting", token };
}

export async function lrVote(env, body, uid, now = Date.now()) {
	const d = await lrDb(env), id = String(body?.id || ""), vote = body?.vote;
	if (!["still", "clear", "flag"].includes(vote)) throw new LrRefusal(422, "bad", "Not a choice.");
	await lrNotBlocked(d, uid, now);
	const r = await d.prepare("SELECT * FROM lr_reports WHERE id = ? AND expires > ? AND state IN ('open', 'cleared')").bind(id, now).first();
	if (!r) throw new LrRefusal(404, "gone", "That report is no longer up.");
	const mine = r.uid === uid;
	if (mine && vote !== "clear") throw new LrRefusal(409, "own", "That's your own report.");
	if (await lrCount(d, "SELECT COUNT(*) AS n FROM lr_tries WHERE uid = ? AND what = 'vote' AND at > ?", uid, now - 86400e3) >= LR.voteDay) throw new LrRefusal(429, "limit", "That's enough for today.");
	const ins = await d.prepare("INSERT OR IGNORE INTO lr_votes (id, uid, vote, at) VALUES (?, ?, ?, ?)").bind(id, uid, vote, now).run();
	if (!ins.meta?.changes) throw new LrRefusal(409, "again", "You already said so.");
	await d.prepare("INSERT INTO lr_tries (uid, what, at) VALUES (?, 'vote', ?)").bind(uid, now).run();
	// Counted from the votes themselves, so two at once can't lose one
	const n = `(SELECT COUNT(*) FROM lr_votes WHERE id = ?1 AND vote = '${vote}')`;
	if (vote === "still") {
		const until = Math.min(r.at + LR.lifeMaxMs, Math.max(r.expires, now + LR_KINDS[r.kind] * 3600e3 / 2));
		await d.prepare(`UPDATE lr_reports SET still = ${n}, state = 'open', expires = MAX(expires, ?2) WHERE id = ?1`).bind(id, until).run();
	} else if (vote === "clear") {
		await d.prepare(`UPDATE lr_reports SET clear = ${n} WHERE id = ?1`).bind(id).run();
		await d.prepare("UPDATE lr_reports SET state = 'cleared', expires = MIN(expires, ?) WHERE id = ? AND state = 'open' AND (? OR clear >= ? + still)")
			.bind(now + LR.clearedMs, id, mine ? 1 : 0, LR.clearsDone).run();
	} else {
		// one the owner has looked at and put back stays up
		await d.prepare(`UPDATE lr_reports SET flags = ${n}, state = CASE WHEN checked = 0 AND ${n} >= ?2 THEN 'hidden' ELSE state END WHERE id = ?1`).bind(id, LR.flagsHide).run();
	}
	const after = await d.prepare("SELECT * FROM lr_reports WHERE id = ?").bind(id).first();
	return { report: after && after.state !== "hidden" ? lrOut(after) : null };
}

export async function lrRemove(env, body) {
	const d = await lrDb(env);
	const r = await d.prepare("DELETE FROM lr_reports WHERE id = ? AND token = ?").bind(String(body?.id || ""), await lrSha(String(body?.token || ""))).run();
	if (!r.meta?.changes) throw new LrRefusal(404, "gone", "That report is no longer up.");
	return {};
}

export async function lrOwner(env, body, uid, now = Date.now()) {
	const d = await lrDb(env), key = String(body?.key || "");
	if (await lrCount(d, "SELECT COUNT(*) AS n FROM lr_tries WHERE uid = ? AND what = 'key' AND at > ?", uid, now - 3600e3) >= LR.keyTries) throw new LrRefusal(429, "limit", "Too many tries. Wait an hour.");
	if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16) throw new LrRefusal(503, "nokey", "The Worker has no ADMIN_KEY secret of 16 characters or more.");
	if ((await lrSha(key)) !== (await lrSha(env.ADMIN_KEY))) {
		await d.prepare("INSERT INTO lr_tries (uid, what, at) VALUES (?, 'key', ?)").bind(uid, now).run();
		throw new LrRefusal(401, "key", "That isn't the owner key.");
	}
	const id = String(body.id || "");
	if (body.op === "show") await d.prepare("UPDATE lr_reports SET state = 'open', checked = 1, expires = MAX(expires, ?) WHERE id = ?").bind(now + 3600e3, id).run();
	else if (body.op === "hide") await d.prepare("UPDATE lr_reports SET state = 'hidden' WHERE id = ?").bind(id).run();
	else if (body.op === "delete") await d.batch([d.prepare("DELETE FROM lr_votes WHERE id = ?").bind(id), d.prepare("DELETE FROM lr_reports WHERE id = ?").bind(id)]);
	else if (body.op === "block") {
		const r = await d.prepare("SELECT uid FROM lr_reports WHERE id = ?").bind(id).first();
		if (r) await d.batch([
			d.prepare("INSERT INTO lr_blocks (uid, until) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET until = excluded.until").bind(r.uid, now + LR.blockMs),
			d.prepare("DELETE FROM lr_votes WHERE id IN (SELECT id FROM lr_reports WHERE uid = ?)").bind(r.uid),
			d.prepare("DELETE FROM lr_reports WHERE uid = ?").bind(r.uid),
		]);
	} else if (body.op !== "list") throw new LrRefusal(422, "bad", "Not an owner action.");
	const { results } = await d.prepare("SELECT * FROM lr_reports WHERE expires > ? ORDER BY CASE state WHEN 'waiting' THEN 0 WHEN 'hidden' THEN 1 ELSE 2 END, at DESC LIMIT 300").bind(now).all();
	return { reports: results.map((r) => ({ ...lrOut(r), state: r.state, flags: r.flags })) };
}

export async function lrHandle(request, env, path, opts = {}) {
	const answer = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
	try {
		const url = new URL(request.url), cfg = lrConfig(env), now = opts.now?.() ?? Date.now();
		if (path === "/v1/reports/config" && request.method === "GET") return answer(cfg);
		if (!cfg.enabled) throw new LrRefusal(503, "off", "Reports from Locals is off for now.");
		if (path === "/v1/reports" && request.method === "GET") return answer(await lrList(env, url, now));
		if (request.method !== "POST") throw new LrRefusal(405, "bad", "not allowed");
		if (!lrOrigins(env).includes(request.headers.get("Origin") || "")) throw new LrRefusal(403, "origin", "Only from the MM ComTech Prep site.");
		const text = await request.text();
		if (text.length > 8192) throw new LrRefusal(413, "bad", "Too long.");
		let body = null;
		try {
			body = JSON.parse(text);
		} catch { /* the checks refuse it */ }
		const ip = request.headers.get("CF-Connecting-IP") || "", uid = await lrUid(env, ip);
		const human = async (action) => {
			if (!(await lrHuman(env, body?.turnstile, action, ip, opts.fetch || globalThis.fetch))) throw new LrRefusal(403, "check", "The robot check didn't pass. Try again.");
		};
		if (path === "/v1/reports") {
			lrCheck(body);	// a mistake in the form is told before the check is spent
			await human("local_report");
			return answer(await lrPost(env, body, uid, now), 201);
		}
		if (path === "/v1/reports/vote") {
			await human("local_vote");
			return answer(await lrVote(env, body, uid, now));
		}
		if (path === "/v1/reports/remove") return answer(await lrRemove(env, body));
		if (path === "/v1/reports/owner") return answer(await lrOwner(env, body, uid, now));
		throw new LrRefusal(404, "bad", "not here");
	} catch (e) {
		if (e instanceof LrRefusal) return answer({ detail: e.message, code: e.code }, e.status);
		return answer({ detail: "The report service had a problem. Try again in a minute.", code: "error" }, 500);
	}
}
