// node --test tests/threat.test.mjs   The level and what the app tells people to do
import test from "node:test";
import assert from "node:assert/strict";
import { assess, ACTIONS } from "../site/js/threat.js";

const w = (event, severity = "Extreme", more = {}) => ({ event, severity, here: true, area: "here", ...more });
const run = (items, override = 0, local = []) => assess({ weather: { items }, local: { items: local } }, override);

test("a tornado warning never turns into bug out, however high the score", () => {
	for (const list of [[w("Tornado Warning")], [w("Tornado Warning"), w("Tornado Watch"), w("Severe Thunderstorm Warning", "Severe")]]) {
		const r = run(list);
		assert.equal(r.level, 4);
		assert.equal(r.action.kind, "shelter");
	}
	assert.equal(run([w("Tornado Warning")], 5).action.kind, "shelter");
});

test("an evacuation order wins over a shelter warning, in either order", () => {
	const a = w("Tornado Warning"), b = w("Evacuation Immediate");
	for (const list of [[a, b], [b, a]]) {
		const r = run(list);
		assert.equal(r.level, 5);
		assert.equal(r.action.kind, "leave");
	}
});

test("surge and flash flood emergencies say higher ground; a tornado warning comes first", () => {
	assert.equal(run([w("Storm Surge Warning")]).action.kind, "high");
	assert.equal(run([w("Storm Surge Warning"), w("Tornado Warning")]).action.kind, "shelter");
	assert.match(ACTIONS.high.say, /higher ground/);
});

test("nuclear and radiological: inside, unless the alert says evacuate", () => {
	const n = (instruction) => run([w("Nuclear Power Plant Warning", "Extreme", { instruction })]).action.kind;
	assert.equal(n("Go inside and stay tuned."), "shelter");
	assert.equal(n("Residents of zone 4 must evacuate now."), "leave");
	assert.equal(n("Do not evacuate. Shelter in place."), "shelter");
	const l = { event: "Radiological Hazard Warning", code: "RHW", severity: "Extreme", active: true, sender: "County", title: "", instruction: "" };
	assert.equal(run([], 0, [l]).action.kind, "shelter");
});

test("with no such warning the score still reaches 5", () => {
	const r = run([w("Red Flag Warning"), w("Fire Weather Watch"), w("High Wind Warning", "Severe")]);
	assert.equal(r.level, 5);
	assert.equal(r.action, null);
});
