// The live sources. Each returns { items, status } and never throws: a source that fails says so in its status.
// Items: { cat, id, title, detail, time, lat, lon, geometry?, severity?, event?, url?, ... }
import { getJson, miles } from "./util.js";
import { misnamed, pavement, skyScore } from "./roads.js";

const NWS = "https://api.weather.gov";
const USGS = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson";
const NIFC = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query";
const PERIMS = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query";
const FEMA = "https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries";
const SWPC = "https://services.swpc.noaa.gov/products/noaa-scales.json";

const ok = (items, note = "") => ({ items, status: { ok: true, note } });
const fail = (e) => ({ items: [], status: { ok: false, note: String(e?.message || e) } });

// Where the location is, as the Weather Service sees it: the state, the county's name and zone
export async function nwsPlace(lat, lon) {
	const p = await getJson(`${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
	const pr = p.properties || {};
	const rel = pr.relativeLocation?.properties || {};
	let county = "";
	try {
		if (pr.county) county = (await getJson(pr.county)).properties?.name || "";
	} catch { /* the county name is a nicety */ }
	return { state: rel.state || "", city: rel.city || "", county, countyZone: pr.county?.split("/").pop() || "", cwa: pr.cwa || "" };
}

function nwsItem(f, here) {
	const p = f.properties || {};
	return {
		cat: "weather", id: p.id || f.id, here,
		event: p.event || "Alert", title: p.event || "Alert", severity: p.severity || "Unknown",
		urgency: p.urgency, certainty: p.certainty,
		detail: p.headline || p.areaDesc || "", area: [...new Set((p.areaDesc || "").split(/;\s*/))].join("; "),
		time: p.onset || p.effective || p.sent, ends: p.ends || p.expires,
		instruction: p.instruction || "", description: p.description || "",
		geometry: f.geometry || null, zones: p.affectedZones || [],
	};
}

// The alerts at the location, and the state's others (marked here: false)
export async function weather(lat, lon, state) {
	try {
		const at = await getJson(`${NWS}/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`);
		const items = (at.features || []).map((f) => nwsItem(f, true));
		const seen = new Set(items.map((i) => i.id));
		if (state) {
			try {
				const area = await getJson(`${NWS}/alerts/active?area=${encodeURIComponent(state)}`);
				for (const f of area.features || []) {
					const it = nwsItem(f, false);
					if (!seen.has(it.id)) items.push(it);
				}
			} catch { /* the state's list is extra */ }
		}
		return ok(items);
	} catch (e) {
		return fail(e);
	}
}

// The shapes of alerts that come without one: their zones' outlines (up to max zones, cached for the session)
const zoneCache = new Map();
export async function alertShapes(items, max = 24) {
	let left = max;
	for (const it of items) {
		if (it.geometry || !it.zones.length) continue;
		const polys = [];
		for (const z of it.zones) {
			if (left-- <= 0) break;
			try {
				if (!zoneCache.has(z)) zoneCache.set(z, (await getJson(z)).geometry || null);
				const g = zoneCache.get(z);
				if (g) polys.push(g);
			} catch { /* one zone missing is fine */ }
		}
		if (polys.length) it.shapes = polys;
	}
}

export async function quakes(lat, lon, radius) {
	try {
		const j = await getJson(USGS);
		const items = [];
		for (const f of j.features || []) {
			const [qlon, qlat, depth] = f.geometry.coordinates;
			const d = miles(lat, lon, qlat, qlon);
			if (d > radius) continue;
			const p = f.properties;
			items.push({
				cat: "quake", id: f.id, title: `M${p.mag?.toFixed(1)} earthquake`, mag: p.mag, detail: p.place || "",
				time: p.time, lat: qlat, lon: qlon, depth, dist: d, url: p.url, tsunami: p.tsunami === 1, alert: p.alert,
			});
		}
		return ok(items.sort((a, b) => b.time - a.time));
	} catch (e) {
		return fail(e);
	}
}

export async function fires(lat, lon, radius) {
	try {
		const q = new URLSearchParams({
			where: "IncidentTypeCategory='WF'",
			geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
			distance: String(radius), units: "esriSRUnit_StatuteMile",
			outFields: "IncidentName,IncidentSize,PercentContained,FireDiscoveryDateTime,POOState,POOCounty,UniqueFireIdentifier",
			outSR: "4326", f: "geojson", resultRecordCount: "200",
		});
		const j = await getJson(`${NIFC}?${q}`);
		const items = (j.features || []).filter((f) => f.geometry).map((f) => {
			const p = f.properties;
			const [flon, flat] = f.geometry.coordinates;
			return {
				cat: "fire", id: p.UniqueFireIdentifier || p.IncidentName, title: `${p.IncidentName || "Wildfire"} fire`,
				acres: p.IncidentSize, contained: p.PercentContained, time: p.FireDiscoveryDateTime,
				detail: [p.POOCounty, p.POOState?.replace("US-", "")].filter(Boolean).join(", "),
				lat: flat, lon: flon, dist: miles(lat, lon, flat, flon),
			};
		});
		return ok(items.sort((a, b) => a.dist - b.dist));
	} catch (e) {
		return fail(e);
	}
}

// Fire perimeters near the location, for the map only
export async function firePerimeters(lat, lon, radius) {
	try {
		const q = new URLSearchParams({
			where: "1=1", geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326",
			spatialRel: "esriSpatialRelIntersects", distance: String(Math.min(radius, 200)), units: "esriSRUnit_StatuteMile",
			outFields: "poly_IncidentName,poly_GISAcres", outSR: "4326", f: "geojson", geometryPrecision: "4",
			maxAllowableOffset: "0.002", resultRecordCount: "100",
		});
		return (await getJson(`${PERIMS}?${q}`)).features || [];
	} catch {
		return [];
	}
}

// FEMA declarations in the state in the last 60 days; those naming the county marked
export async function fema(state, county) {
	if (!state) return ok([], "needs a US location");
	try {
		const since = new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10) + "T00:00:00.000Z";
		const q = `$filter=state eq '${state}' and declarationDate ge '${since}'&$orderby=declarationDate desc&$top=200`;
		const j = await getJson(`${FEMA}?${q.replace(/ /g, "%20")}`);
		const byNumber = new Map();
		const want = county.replace(/ County$| Parish$| Borough$/i, "").toLowerCase();
		for (const d of j.DisasterDeclarationsSummaries || []) {
			const key = d.femaDeclarationString;
			const it = byNumber.get(key) || {
				cat: "fema", id: key, title: `${d.declarationTitle} (${key})`, incident: d.incidentType,
				time: d.declarationDate, ended: d.incidentEndDate, inCounty: false, areas: [],
				url: `https://www.fema.gov/disaster/${d.disasterNumber}`,
			};
			const area = (d.designatedArea || "").replace(/ \(.*\)$/, "");
			it.areas.push(area);
			if (want && area.toLowerCase() === want) it.inCounty = true;
			byNumber.set(key, it);
		}
		const items = [...byNumber.values()].map((it) => ({
			...it, detail: `${it.incident}${it.inCounty ? ", includes your county" : ""}; ${it.areas.slice(0, 6).join(", ")}${it.areas.length > 6 ? "…" : ""}`,
		}));
		return ok(items);
	} catch (e) {
		return fail(e);
	}
}

// NOAA space weather scales now: R (radio blackouts), S (radiation storms), G (geomagnetic storms), 0-5
export async function space() {
	try {
		const j = await getJson(SWPC);
		const now = j["0"] || {};
		const s = (k) => Number(now[k]?.Scale || 0);
		const items = [];
		const add = (k, name, what) => {
			const v = s(k);
			if (v > 0) items.push({ cat: "space", id: `${k}${v}`, title: `${k}${v} ${name}`, scale: v, kind: k, detail: what, time: `${now.DateStamp}T${now.TimeStamp}Z` });
		};
		add("G", "geomagnetic storm", "Can disturb power grids, GPS and HF radio");
		add("R", "radio blackout", "HF radio on the sunlit side may be out");
		add("S", "solar radiation storm", "HF radio near the poles; satellites");
		return ok(items, `R${s("R")} S${s("S")} G${s("G")}`);
	} catch (e) {
		return fail(e);
	}
}

// Fetched by the site's scheduled job (tools/fetch_data.py): sources that don't allow a browser to read them
async function siteData(name) {
	return getJson(`data/${name}`, { cache: "no-cache" });
}

// National: DHS NTAS advisories, CISA cyber, FBI and DOJ news, FAA flight restrictions (site job, tools/fetch_data.py)
export async function national() {
	try {
		const j = await siteData("national.json");
		const tag = (cat, list) => (list || []).map((x) => ({ cat, ...x }));
		return {
			items: [], status: { ok: true, note: j.updated ? `updated ${j.updated}` : "" }, updated: j.updated,
			ntas: tag("ntas", j.ntas?.items), ntasNote: j.ntas?.note || "", cyber: tag("cyber", j.cyber), fbi: tag("fbi", j.fbi),
			doj: tag("doj", j.doj), tfr: tag("tfr", j.tfr), sources: j.sources || {},
		};
	} catch (e) {
		return { ...fail(e), ntas: [], cyber: [], fbi: [], doj: [], tfr: [], sources: {} };
	}
}

// Alerts local authorities sent to phones and broadcast (IPAWS: sheriffs, county and state emergency management, police)
// for this exact spot in the last 3 days, from FEMA's open archive. The Weather Service's own are left to weather()
const IPAWS = "https://www.fema.gov/api/open/v1/IpawsArchivedAlerts";
// (FEMA publishes that archive 24 hours late on purpose, so these are never news: the app says so wherever it shows them)
export async function local(lat, lon) {
	try {
		const since = new Date(Date.now() - 72 * 3600e3).toISOString().slice(0, 19) + ".000Z";
		const where = `sent ge '${since}' and geo.intersects(searchGeometry, geography'POINT(${lon.toFixed(4)} ${lat.toFixed(4)})')`;
		const q = `$filter=${encodeURIComponent(where)}&$orderby=sent%20desc&$top=50&$select=identifier,sender,sent,status,msgType,info`;
		const j = await getJson(`${IPAWS}?${q}`);
		const items = [];
		const seen = new Set();
		for (const a of j.IpawsArchivedAlerts || []) {
			if (a.status !== "Actual" || a.msgType === "Cancel") continue;
			const info = (a.info || []).find((i) => !i.language || i.language.startsWith("en")) || (a.info || [])[0];
			if (!info) continue;
			const sender = (info.senderName || a.sender || "").replace(/^\d+[,_ ]+/, "").replace(/_/g, " ");
			if (/\bNWS\b|National Weather Service|w-nws/i.test(`${sender} ${a.sender}`)) continue;
			const expires = info.expires ? new Date(info.expires).getTime() : 0;
			const code = (info.eventCode || []).find((c) => c.name === "SAME")?.value || "";
			const key = `${sender}|${info.event}|${info.headline}`;
			if (seen.has(key)) continue;
			seen.add(key);
			items.push({
				cat: "local", id: a.identifier, event: info.event || "Alert", code, title: info.headline || info.event || "Alert",
				sender: sender.replace(/([a-z])([A-Z])/g, "$1 $2"), severity: info.severity || "Unknown", urgency: info.urgency,
				time: a.sent, expires: info.expires, active: !expires || expires > Date.now(),
				detail: (info.description || "").slice(0, 600), instruction: info.instruction || "", url: info.web || "",
				area: (info.area || []).map((x) => x.areaDesc).filter(Boolean).join("; "),
			});
		}
		return ok(items);
	} catch (e) {
		return fail(e);
	}
}

export async function nuclearPlants(lat, lon, radius) {
	try {
		const j = await siteData("nuclear.json");
		const items = (j.plants || []).map((p) => ({ cat: "nuclear", id: p.name, title: p.name, lat: p.lat, lon: p.lon, dist: miles(lat, lon, p.lat, p.lon), detail: p.operator || "" }))
			.filter((p) => p.dist <= Math.max(radius, 50)).sort((a, b) => a.dist - b.dist);
		return ok(items);
	} catch (e) {
		return fail(e);
	}
}

// ---- The whole country, for the live map ----

// The warnings that matter most, with their outlines where they have one. If the list is refused, every Extreme alert
const BIG = ["Tornado Warning", "Severe Thunderstorm Warning", "Flash Flood Warning", "Extreme Wind Warning", "Tsunami Warning", "Hurricane Warning",
	"Storm Surge Warning", "Blizzard Warning", "Ice Storm Warning", "Dust Storm Warning", "Avalanche Warning", "Evacuation Immediate", "Civil Danger Warning",
	"Shelter In Place Warning", "Hazardous Materials Warning", "Nuclear Power Plant Warning", "Radiological Hazard Warning", "Law Enforcement Warning",
	"Fire Warning", "Civil Emergency Message", "Local Area Emergency", "Earthquake Warning", "Volcano Warning"];
export async function usAlerts() {
	try {
		let j;
		try {
			j = await getJson(`${NWS}/alerts/active?status=actual&event=${BIG.map(encodeURIComponent).join(",")}`);
		} catch {
			j = await getJson(`${NWS}/alerts/active?status=actual&severity=Extreme`);
		}
		return ok((j.features || []).map((f) => nwsItem(f, false)).filter((a) => !a.ends || Date.parse(a.ends) > Date.now()));
	} catch (e) {
		return fail(e);
	}
}

export async function usFires() {
	try {
		const q = new URLSearchParams({
			where: "IncidentTypeCategory='WF' AND IncidentSize>=100", outFields: "IncidentName,IncidentSize,PercentContained,FireDiscoveryDateTime,POOState,POOCounty,UniqueFireIdentifier",
			outSR: "4326", f: "geojson", resultRecordCount: "1000", orderByFields: "IncidentSize DESC",
		});
		const j = await getJson(`${NIFC}?${q}`);
		if (j.error) throw new Error(j.error.message || "refused");
		return ok((j.features || []).filter((f) => f.geometry).map((f) => {
			const p = f.properties;
			return { cat: "fire", id: p.UniqueFireIdentifier, title: `${p.IncidentName || "Wildfire"} fire`, acres: Number(p.IncidentSize) || 0, contained: p.PercentContained,
				time: p.FireDiscoveryDateTime, detail: [p.POOCounty, p.POOState?.replace("US-", "")].filter(Boolean).join(", "), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
		}));
	} catch (e) {
		return fail(e);
	}
}

export async function usQuakes() {
	try {
		const j = await getJson(USGS);
		return ok((j.features || []).map((f) => {
			const [lon, lat] = f.geometry.coordinates, p = f.properties;
			const us = (lat > 24 && lat < 50 && lon > -126 && lon < -66) || (lat > 50 && lat < 72 && lon < -129) || (lat > 18 && lat < 23 && lon > -161 && lon < -154) || (lat > 17 && lat < 19.5 && lon > -68.5 && lon < -64);
			return { cat: "quake", id: f.id, title: `M${p.mag?.toFixed(1)} earthquake`, mag: p.mag, detail: p.place || "", time: p.time, lat, lon, us, url: p.url };
		}));
	} catch (e) {
		return fail(e);
	}
}

// Volcanoes above normal (USGS) and hurricanes (NHC), and flight restriction outlines (FAA): from the site job
export async function hazards() {
	try {
		const j = await siteData("hazards.json");
		return { ...ok([]), volcanoes: j.volcanoes || [], storms: j.storms || [], updated: j.updated };
	} catch (e) {
		return { ...fail(e), volcanoes: [], storms: [] };
	}
}
export async function tfrShapes() {
	try {
		return { ...ok([]), features: (await siteData("tfr.json")).features || [] };
	} catch (e) {
		return { ...fail(e), features: [] };
	}
}

// Local authorities' alerts across the country, the last day FEMA has published
export async function usLocal() {
	try {
		const since = new Date(Date.now() - 48 * 3600e3).toISOString().slice(0, 19) + ".000Z";
		const where = `sent ge '${since}' and sender ne 'w-nws.webmaster@noaa.gov'`;
		const j = await getJson(`${IPAWS}?$filter=${encodeURIComponent(where)}&$orderby=sent%20desc&$top=300&$select=sender,sent,status,msgType,searchGeometry,info`, {}, 40000);
		const items = [];
		for (const a of j.IpawsArchivedAlerts || []) {
			const info = (a.info || [])[0];
			if (a.status !== "Actual" || a.msgType === "Cancel" || !info || !a.searchGeometry) continue;
			const code = (info.eventCode || []).find((c) => c.name === "SAME")?.value || "";
			if (/^(RWT|RMT|DMO|NPT|NMN)$/.test(code) || /test/i.test(info.event || "")) continue;
			items.push({ event: info.event || "Alert", title: info.headline || "", sender: (info.senderName || a.sender || "").replace(/^\d+,/, "").replace(/_/g, " "), time: a.sent, geometry: a.searchGeometry });
		}
		return ok(items);
	} catch (e) {
		return fail(e);
	}
}

// A US ZIP code to a place
export async function zipLookup(zip) {
	const j = await getJson(`https://api.zippopotam.us/us/${encodeURIComponent(zip)}`);
	const p = j.places?.[0];
	if (!p) throw new Error("ZIP code not found");
	return { lat: Number(p.latitude), lon: Number(p.longitude), label: `${p["place name"]}, ${p["state abbreviation"]} ${zip}` };
}

// ---- Roads: pavement sensors and weather stations (state DOTs and airports, by way of the Iowa Environmental
// Mesonet), the Weather Service's alerts and its hourly forecast. The scoring is in roads.js ----
const IEM = "https://mesonet.agron.iastate.edu/api/1/currents.json?network=";
const iemCache = new Map();
async function iem(network) {
	const hit = iemCache.get(network);
	if (hit && Date.now() - hit.at < 5 * 60e3) return hit.data;
	const data = (await getJson(IEM + encodeURIComponent(network), {}, 40000)).data || [];
	const wrong = misnamed(data, miles);
	for (const r of data) if (wrong.has(r.station)) r.name = network.endsWith("RWIS") ? "Highway sensor" : "Weather station";
	iemCache.set(network, { at: Date.now(), data });
	return data;
}

// "070E23905RWS1RHS - 0.2 mi E of S CO US CDOT" is Colorado for highway 70, mile 239.05
function siteName(name) {
	const m = String(name || "").match(/^(\d{3})[NSEW](\d{3})(\d{2})/);
	if (m) return `Highway ${Number(m[1])}, mile ${Number(m[2])}`;
	return String(name || "Sensor").replace(/\s*\(\d+\)\s*$/, "").replace(/\s+\w\w US \w+$/, "").trim();
}

export async function roadReadings(lat, lon, state, radius = 60) {
	const out = { pavement: fail("no US state"), stations: fail("no US state") };
	if (!state) return out;
	const get = async (kind, network) => {
		try {
			const items = [];
			for (const r of await iem(network)) {
				const dist = miles(lat, lon, r.lat, r.lon), time = Date.parse(r.utc_valid);
				if (!(dist <= radius) || !(Date.now() - time < 2 * 3600e3)) continue;
				const conds = [r.scond0, r.scond1, r.scond2, r.scond3].filter(Boolean), temps = [r.tsf0, r.tsf1, r.tsf2, r.tsf3].filter((t) => t != null && t > -60 && t < 170);
				const pave = temps.length ? Math.min(...temps) : null, gust = r.gust != null && r.gust < 110 ? Math.round(r.gust * 1.151) : null;
				let score = null, says = "";
				if (kind === "pavement") {
					for (const c of conds) {
						const v = pavement(c, pave);
						if (v != null && (score == null || v > score)) [score, says] = [v, c.toLowerCase()];
					}
				} else {
					score = skyScore(r.wxcodes, r.tmpf, r.vsby);
					says = r.wxcodes ? [r.wxcodes].flat().join(" ") : score != null ? "low visibility" : "";
				}
				items.push({ kind, id: r.station, title: siteName(r.name), lat: r.lat, lon: r.lon, dist, time, score, says, pave, air: r.tmpf, vis: r.vsby, gust });
			}
			return ok(items.sort((a, b) => a.dist - b.dist));
		} catch (e) {
			return fail(e);
		}
	};
	[out.pavement, out.stations] = await Promise.all([get("pavement", `${state}_RWIS`), get("weather", `${state}_ASOS`)]);
	return out;
}

export async function hourly(lat, lon) {
	try {
		const p = await getJson(`${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
		return ok((await getJson(p.properties.forecastHourly)).properties?.periods || []);
	} catch (e) {
		return fail(e);
	}
}

// ---- A SkywarnPlus-NG node's own alert list (its /api/status, which needs no login). The node has to allow this
// site to read it, and an http address works only from the same network, where the browser asks first ----
export function nodeBase(address) {
	let a = String(address || "").trim();
	if (!a) return "";
	if (!/^https?:\/\//i.test(a)) a = `http://${a}`;
	try {
		const u = new URL(a);
		if (!u.hostname) return "";
		const path = u.pathname.replace(/\/(dashboard|alerts|api\/status)?\/?$/, "");
		return `${u.origin}${path || (u.port === "8100" ? "" : "/skywarnplus-ng")}`;
	} catch {
		return "";
	}
}
export async function node(address) {
	const base = nodeBase(address);
	if (!base) return fail("not a web address");
	try {
		const j = await getJson(`${base}/api/status`, { credentials: "omit", ...(base.startsWith("http:") ? { targetAddressSpace: "local" } : {}) }, 8000);
		if (!Array.isArray(j.alerts)) throw new Error("that address isn't a SkywarnPlus-NG dashboard");
		return { ...ok(j.alerts.slice(0, 60).map((a, i) => ({
			cat: "weather", id: `node-${i}-${a.event}`, here: true, event: String(a.event || "Alert").replace(/\s*\([^)]*\)\s*$/, ""), title: String(a.event || "Alert"),
			severity: a.severity || "Unknown", detail: a.headline || "", area: a.headline || "", zones: [], geometry: null,
		}))), polled: j.last_poll || null };
	} catch (e) {
		return fail(e);
	}
}
