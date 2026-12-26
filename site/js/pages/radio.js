// Web Flasher/CPS: the MM ComTech web flasher (KE0TSE/RadioFoundry, published next to this site, so the same origin) in a
// frame. The frame is made once and kept: going to another page moves it out of sight and never unloads it, so a radio
// being written is never cut off. While it writes, the menu waits (a busy page can stall the USB link); the bug-out
// banner still opens the plan
import { h, $ } from "../util.js";

const SITE = new URL("../RadioFoundry/", document.baseURI).href;
const CPS = "https://github.com/KE0TSE/ailunce-hd2-cps/releases/latest";
const QUIET = 4000;	// between two parts of a write the flasher can look idle for a moment
let host = null, frame = null, note = null, last = 0, shown = false;

export function busy() {
	let on = false;
	try {
		const w = frame?.contentWindow;
		on = w?.flasherBusy ? !!w.flasherBusy() : !!w?.document.querySelector("#flasher .progress.active");
	} catch { /* the frame is between two pages */ }
	if (on) last = Date.now();
	return on || Date.now() - last < QUIET;
}

// The flasher's own page, without the menu and side bar that this site already has. Its links to other pages open in a
// tab of their own: the codeplug editor stays on the web flasher's site
function dress() {
	const d = frame.contentDocument;
	if (!d?.getElementById("flasher")) return say(navigator.onLine ? "The web flasher didn't load. Try again in a minute." : "You're offline. The web flasher needs a connection.", true);
	say("");
	const css = d.createElement("style");
	css.textContent = ".site-header, .skip { display: none !important } body { padding-left: 0 !important }";
	d.head.append(css);
	d.addEventListener("click", (e) => {
		const a = e.target.closest?.("a[href]"), here = d.location;
		if (a && !a.hasAttribute("download") && /^https?:$/.test(a.protocol) && (a.origin !== here.origin || a.pathname !== here.pathname)) {
			a.target = "_blank";
			a.rel = "noopener";
		}
	}, true);
}

function say(text, retry) {
	note.replaceChildren(text, retry ? h("button", { class: "small", style: "margin-left:.5rem", onclick: load }, "Try again") : "");
	note.hidden = !text;
	frame.style.visibility = retry ? "hidden" : "";
}

function load() {
	say("Loading the web flasher…");
	frame.src = `${SITE}flash/index.html`;
}

function make() {
	note = h("div", { class: "note", role: "status" });
	frame = h("iframe", { title: "MM ComTech web flasher", allow: "usb; serial; bluetooth; screen-wake-lock; clipboard-write" });
	frame.addEventListener("load", () => frame.src && dress());
	const out = (href, text) => h("a", { class: "btn", href, target: "_blank", rel: "noopener" }, text);
	host = h("section", { id: "radio" },
		h("div", { class: "row map-head" }, h("h1", { style: "margin:0" }, "Web Flasher/CPS"), h("span", { style: "flex:1" }),
			out(`${SITE}codeplug/index.html`, "Codeplug editor ↗"), out(CPS, "CPS for Windows ↗"), out(`${SITE}index.html`, "Full flasher site ↗")),
		note, frame);
	// next to the pages, not in them: a page change empties #app
	$("#app").after(host);
	addEventListener("beforeunload", (e) => {
		if (busy()) {
			e.preventDefault();
			e.returnValue = "";
		}
	});
	document.addEventListener("click", (e) => {
		const a = e.target.closest?.('a[href^="#/"]');
		if (!a || !shown || a.getAttribute("href") === "#/radio" || a.closest("#bugout") || !busy()) return;
		e.preventDefault();
		say("Your radio is being read or written. Keep this page open; the other tabs work again when it's done.");
		const t = setInterval(() => {
			if (busy()) return;
			clearInterval(t);
			say("");
		}, 1000);
	}, true);
	load();
}

export function render() {
	if (!host) make();
	else if (!note.hidden && !busy()) load();
	shown = true;
	host.classList.remove("away");
	host.inert = false;
	document.body.classList.add("radio");
}

export function leave() {
	shown = false;
	host.classList.add("away");
	host.inert = true;
	document.body.classList.remove("radio");
}
