// The app: pages by the address's #, the bug-out banner, the background check and the offline worker
import { h, $ } from "./util.js";
import { load } from "./store.js";
import { ACTIONS, LEVELS } from "./threat.js";
import * as threats from "./pages/threats.js";
import * as livemap from "./pages/map.js";
import * as roads from "./pages/roads.js";
import * as reports from "./pages/reports.js";
import { config as reportsConfig, wasOn } from "./reports.js";
import * as plan from "./pages/plan.js";
import * as library from "./pages/library.js";
import * as comms from "./pages/comms.js";
import * as radio from "./pages/radio.js";
import * as settings from "./pages/settings.js";
import * as about from "./pages/about.js";

const PAGES = { "": threats, map: livemap, roads, reports, plan, library, comms, radio, settings, about };
const app = $("#app");
let current = null;

function route() {
	const name = (location.hash.replace(/^#\/?/, "").split("/")[0] || "");
	const page = PAGES[name] || threats;
	current?.leave?.();
	current = page;
	app.replaceChildren();
	for (const a of document.querySelectorAll(".tabs a")) {
		const on = (a.getAttribute("href").replace(/^#\/?/, "") || "") === name;
		if (on) a.setAttribute("aria-current", "page");
		else a.removeAttribute("aria-current");
	}
	document.body.classList.toggle("wide", name === "map");
	page.render(app);
	app.focus({ preventScroll: true });
	window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

// The banner over every page when the level reaches the bug-out level (or a shelter warning is in force)
let lastAlerted = "";
export function showBanner(report) {
	const s = load();
	const el = $("#bugout");
	if (!report) {
		el.hidden = true;
		return;
	}
	// A shelter or higher-ground warning always comes before "go", whatever the level or a level set by hand
	const stay = report.action && report.action.kind !== "leave" ? ACTIONS[report.action.kind] : null;
	const shelter = !!stay;
	const go = report.level >= s.bugout && !shelter;
	if (!go && !shelter) {
		el.hidden = true;
		return;
	}
	el.style.background = shelter ? "var(--l4)" : "var(--l5)";
	el.replaceChildren(
		h("span", {}, shelter ? `${stay.head}: ${report.action.event}. ${stay.say}`
			: `BUG-OUT LEVEL ${report.level} (${LEVELS[report.level].name}). ${report.action?.event ? report.action.event + ". " : ""}Go to your rally point by your planned route.`),
		h("a", { class: "btn", href: "#/plan", style: "background:#1b0606;color:#fff;border-color:#1b0606" }, "Open the plan"),
	);
	el.hidden = false;
	const key = `${report.level} ${report.action?.kind || ""} ${report.action?.event || ""}`;
	if (key !== lastAlerted) {
		lastAlerted = key;
		if (s.sound) tone();
		if (s.notify && "Notification" in window && Notification.permission === "granted") {
			try {
				new Notification(shelter ? stay.head : "Bug-out level reached", { body: el.firstChild.textContent, icon: "icons/icon-192.png", tag: "mmct-level" });
			} catch { /* some browsers need the worker for this */ }
		}
	}
}

function tone() {
	try {
		const ctx = new AudioContext();
		const o = ctx.createOscillator(), g = ctx.createGain();
		o.type = "square";
		o.connect(g).connect(ctx.destination);
		g.gain.value = 0.08;
		for (let i = 0; i < 6; i++) o.frequency.setValueAtTime(i % 2 ? 660 : 880, ctx.currentTime + i * 0.25);
		o.start();
		o.stop(ctx.currentTime + 1.5);
	} catch { /* no audio until the page has been touched */ }
}

// Online or not
function net() {
	const el = $("#net");
	el.textContent = navigator.onLine ? "Online" : "Offline: showing saved data";
	el.classList.toggle("off", !navigator.onLine);
}
window.addEventListener("online", net);
window.addEventListener("offline", net);
net();

// Keep the clock and local weather outside the page router.
import("./local.js").then(m => m.initLocal()).catch(() => {
	document.getElementById("local-weather").hidden = true;
});

// The background check: every 5 minutes while the app is open, on any page
threats.startWatch();

if ("serviceWorker" in navigator) {
	navigator.serviceWorker.register("sw.js").catch(() => { /* works without it, just not offline */ });
}

// Reports from Locals joins the menu once its service answers that it's on
const tab = $("#tab-reports");
tab.hidden = !wasOn();
reportsConfig().then((c) => (tab.hidden = !c.enabled)).catch(() => { /* no answer: as it was last time */ });

route();
