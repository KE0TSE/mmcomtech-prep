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
	const r = await fetch(abs);
	if (!r.ok) throw new Error(`HTTP ${r.status}`);
	await c.put(abs, r);
}

// Why a save failed, in plain words, with the room the browser gives this site
async function why(err) {
	const e = await navigator.storage?.estimate?.().catch(() => null);
	const left = e?.quota ? Math.round((e.quota - e.usage) / 1048576) : null;
	if (err.name === "QuotaExceededError") return `this browser is out of room for the site${left != null ? ` (about ${left} MB left)` : ""}`;
	return navigator.onLine ? `${err.message}${left != null ? `; about ${left} MB of room left` : ""}` : "no connection";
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
					!d.file ? h("span", { class: "small muted" }, "Open it, then save or print it from your browser") : have ? "" : h("button", { onclick: async (e) => {
						e.target.disabled = true;
						msg.textContent = `Saving ${d.title}…`;
						try {
							await save(src(d));
							msg.textContent = `Saved ${d.title}.`;
						} catch (err) {
							msg.textContent = `Couldn't save it (${await why(err)}). Open it and use your browser's Save instead.`;
						}
						fill();
					} }, "Save offline")));
		})));
	};
	const total = (lib.docs || []).reduce((sum, d) => sum + (d.file && d.bytes || 0), 0);
	const all = h("button", { class: "primary", onclick: async () => {
		all.disabled = true;
		let n = 0;
		const failed = [];
		let reason = "";
		// Ask the browser not to clear the manuals when the device runs low on space
		await navigator.storage?.persist?.().catch(() => false);
		const mine = (lib.docs || []).filter((d) => d.file);
		for (const d of mine) {
			msg.textContent = `Saving ${++n} of ${mine.length}: ${d.title}…`;
			try {
				if (!(await saved(src(d)))) await save(src(d));
			} catch (err) {
				failed.push(d.title);
				reason = await why(err);
			}
		}
		msg.textContent = failed.length ? `Not saved: ${failed.join("; ")}. Reason: ${reason}. You can open each one and use your browser's Save instead.`
			: "Done. Saved documents open with no connection.";
		all.disabled = false;
		fill();
	} }, `Save all for offline${total ? ` (${Math.round(total / 1048576)} MB)` : ""}`);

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
