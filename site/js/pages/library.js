// Library: quick guides (always offline) and official documents saved to this device on request
import { h, getJson } from "../util.js";
import { GUIDES } from "../guides.js";

const CACHE = "mmct-library";

async function docs() {
	try {
		return await getJson("data/library.json", { cache: "no-cache" });
	} catch {
		return getJson("data/library-sources.json");
	}
}

// Where a document is read from: the site's own copy when the site job got it, else the agency's
const src = (d) => d.file || d.url;

async function saved(url) {
	if (!("caches" in window)) return false;
	const c = await caches.open(CACHE);
	return !!(await c.match(new URL(url, location.href).href));
}

async function save(url) {
	const c = await caches.open(CACHE);
	const abs = new URL(url, location.href).href;
	const same = new URL(abs).origin === location.origin;
	// Another site's file can be kept only as an opaque copy (it opens, but its size is unknown)
	const r = await fetch(abs, same ? {} : { mode: "no-cors" });
	if (same && !r.ok) throw new Error(`HTTP ${r.status}`);
	await c.put(abs, r);
}

export async function render(el) {
	const lib = await docs().catch(() => ({ docs: [], links: [] }));
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const list = h("div", {});
	const fill = async () => {
		list.replaceChildren(...await Promise.all((lib.docs || []).map(async (d) => {
			const have = await saved(src(d)).catch(() => false);
			return h("div", { class: "lib-item" },
				h("div", {}, h("b", {}, d.title), h("div", { class: "small muted" }, `${d.by}${d.bytes ? ` · ${(d.bytes / 1048576).toFixed(1)} MB` : ""}`), h("div", { class: "small" }, d.about),
					d.page ? h("a", { class: "small", href: d.page, target: "_blank", rel: "noopener" }, "Agency page") : ""),
				h("div", { class: "act" },
					have ? h("span", { class: "small ok" }, "✓ On this device") : "",
					h("a", { class: "btn", href: src(d), target: "_blank", rel: "noopener" }, "Open"),
					have ? "" : h("button", { onclick: async (e) => {
						e.target.disabled = true;
						msg.textContent = `Saving ${d.title}…`;
						try {
							await save(src(d));
							msg.textContent = `Saved ${d.title}.`;
						} catch (err) {
							msg.textContent = `Couldn't save it (${err.message}). Open it and use your browser's Save instead.`;
						}
						fill();
					} }, "Save offline")));
		})));
	};
	const all = h("button", { class: "primary", onclick: async () => {
		all.disabled = true;
		let n = 0;
		for (const d of lib.docs || []) {
			msg.textContent = `Saving ${++n} of ${lib.docs.length}: ${d.title}…`;
			try {
				if (!(await saved(src(d)))) await save(src(d));
			} catch { /* reported below by the list */ }
		}
		msg.textContent = "Done. Saved documents open with no connection.";
		all.disabled = false;
		fill();
	} }, "Save all for offline");

	el.replaceChildren(
		h("h1", {}, "Survival library"),
		h("p", { class: "muted" }, "Official U.S. government manuals and guides, free to copy. Save them before you need them: they open from this device with no connection. Install the app (your browser's Install or Add to Home Screen) so the browser keeps them."),
		h("section", { class: "card" }, h("div", { class: "row" }, h("h2", { style: "margin:0" }, "Documents"), h("span", { style: "flex:1" }), all), msg, list),
		h("section", { class: "card guide", style: "margin-top:1rem" }, h("h2", {}, "Quick guides"),
			h("p", { class: "small muted" }, "Short versions of the official advice. Always available offline."),
			GUIDES.map((g) => h("details", {}, h("summary", {}, g.title), g.parts.map(([head, body]) => [h("h3", {}, head),
				Array.isArray(body) ? h("ul", {}, body.map((b) => h("li", {}, b))) : h("p", {}, body)])))),
		h("section", { class: "card", style: "margin-top:1rem" }, h("h2", {}, "More from the agencies"),
			h("ul", {}, (lib.links || []).map((l) => h("li", {}, h("a", { href: l.url, target: "_blank", rel: "noopener" }, l.title))))),
	);
	fill();
}
