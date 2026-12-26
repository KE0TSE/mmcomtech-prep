import test from "node:test";
import assert from "node:assert/strict";
import { misplaced, pavement, skyScore, alertFloor, outlook, rate } from "../site/js/roads.js";

const now = Date.now();
const r = (score, dist, extra = {}) => ({ kind: "pavement", score, dist, time: now - 600e3, title: "S", says: "x", ...extra });

test("pavement words", () => {
	assert.equal(pavement("Dry", 20), 0);
	assert.ok(pavement("Ice", 20) > 3);
	assert.ok(pavement("Wet", 25) > pavement("Wet", 45));
	assert.equal(pavement(null, 20), null);
	assert.equal(pavement("Error", 20), null);
});
test("weather codes, in either form the feed uses", () => {
	assert.equal(skyScore(["-SN", "BR"], 25), 2.5);
	assert.equal(skyScore("-SN", 25), 2.5);
	assert.ok(skyScore("FZRA", 31) > 3);
	assert.equal(skyScore(null, 20, 10), null);
	assert.ok(skyScore("RA", 30) >= 3);
	assert.equal(skyScore("VCSH", 40), null);
});
test("one icy sensor nearby isn't averaged away", () => {
	const a = rate([...Array(9)].map(() => r(0, 10)).concat(r(3.4, 5, { says: "Ice" })));
	assert.ok(a.average < 1);
	assert.equal(a.n, 2);
	assert.match(a.why.join(" "), /Ice/);
});
test("old and far readings don't count", () => {
	const a = rate([r(3.4, 5, { time: now - 9 * 86400e3 }), r(3.4, 90)]);
	assert.equal(a.known, false);
	assert.equal(a.trust, "none");
});
test("a warning sets a floor, only when it's here", () => {
	assert.equal(rate([r(0, 5)], [{ event: "Blizzard Warning", here: true }]).n, 4);
	assert.equal(rate([r(0, 5)], [{ event: "Blizzard Warning", here: false }]).n, 0);
	assert.equal(rate([], [{ event: "Winter Weather Advisory", here: true }]).known, true);
	assert.equal(alertFloor("Red Flag Warning"), 0);
});
test("all dry is dry, all ice is ice", () => {
	assert.equal(rate([r(0, 3), r(0, 8), r(0, 12)]).n, 0);
	assert.equal(rate([r(0, 3), r(0, 8), r(0, 12)]).trust, "good");
	assert.equal(rate([r(3.4, 3), r(3.4, 8)]).n, 3);
});
test("a sensor listed far outside its county is dropped", () => {
	const s = (station, lat, lon, county = "Larimer") => ({ station, lat, lon, county });
	const rows = [s("a", 40.35, -104.98), s("b", 40.68, -105), s("c", 40.4, -105.08), s("d", 40.55, -105.1), s("bad", 40.49, -106.98), s("alone", 37, -107, "La Plata")];
	const flat = (a, b, c, d) => Math.hypot((a - c) * 69, (b - d) * 53);
	assert.deepEqual([...misplaced(rows, flat)], ["bad"]);
});
test("the hours ahead", () => {
	const p = (shortForecast, temperature, value) => ({ shortForecast, temperature, probabilityOfPrecipitation: { value }, startTime: "x" });
	assert.equal(outlook([p("Sunny", 40, 0)]).n, 0);
	assert.equal(outlook([p("Sunny", 40, 0), p("Snow Likely", 28, 70)]).n, 3);
	assert.ok(outlook([p("Slight Chance Light Snow", 28, 20)]).n < 3);
	assert.equal(outlook([p("Chance Freezing Rain", 30, 80)]).n, 3);
});
