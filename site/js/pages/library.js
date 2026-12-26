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

const mb = (n) => `${n < 1048576 ? "under 1" : Math.round(n / 1048576)} MB`;
let find = "", open = null;	// the search text, and the sections left open

export async function render(el) {
	const lib = await docs().catch(() => ({ docs: [], links: [] }));
	const all = lib.docs || [];
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const list = h("div", {});
	let busy = false;

	const saveMany = async (want) => {
		if (busy) return;
		busy = true;
		const failed = [];
		let reason = "", n = 0;
		// Ask the browser not to clear the manuals when the device runs low on space
		await navigator.storage?.persist?.().catch(() => false);
		const mine = want.filter((d) => d.file);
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
		busy = false;
		await fill();
	};

	const item = (d, have) => h("div", { class: "lib-item" },
		h("div", {}, h("b", {}, d.title), h("div", { class: "small muted" }, `${d.by}${d.bytes ? ` · ${mb(d.bytes)}` : ""}`), h("div", { class: "small" }, d.about),
			d.page ? h("a", { class: "small", href: d.page, target: "_blank", rel: "noopener" }, "Agency page") : ""),
		h("div", { class: "act" },
			have ? h("span", { class: "small ok" }, "✓ On this device") : "",
			d.file || d.url ? h("a", { class: "btn", href: src(d), target: "_blank", rel: "noopener" }, "Open") : "",
			!d.file ? h("span", { class: "small muted" }, "Open it, then save or print it from your browser")
				: have ? h("button", { onclick: async () => {
					await (await caches.open(CACHE)).delete(new URL(src(d), location.href).href);
					msg.textContent = `Removed ${d.title} from this device.`;
					fill();
				} }, "Remove") : h("button", { onclick: () => saveMany([d]) }, "Save offline")));

	const fill = async () => {
		const have = new Map(await Promise.all(all.map(async (d) => [d, await saved(src(d)).catch(() => false)])));
		const words = find.toLowerCase().split(/\s+/).filter(Boolean);
		const hits = all.filter((d) => words.every((w) => `${d.title} ${d.by} ${d.about} ${d.cat || ""}`.toLowerCase().includes(w)));
		const cats = [...new Set(hits.map((d) => d.cat || "Documents"))];
		if (!open) open = new Set(cats.slice(0, 1));
		list.replaceChildren(...cats.map((c) => {
			const mine = hits.filter((d) => (d.cat || "Documents") === c);
			const left = mine.filter((d) => d.file && !have.get(d));
			const size = left.reduce((n, d) => n + (d.bytes || 0), 0);
			return h("details", { class: "lib-cat", open: !!words.length || open.has(c), ontoggle: (e) => !words.length && (e.target.open ? open.add(c) : open.delete(c)) },
				h("summary", {}, `${c} `, h("span", { class: "small muted" }, `${mine.length} document${mine.length === 1 ? "" : "s"}${left.length ? "" : " · all on this device"}`)),
				left.length > 1 ? h("button", { style: "margin:.5rem 0", onclick: () => saveMany(mine) }, `Save this section (${mb(size)})`) : "",
				mine.map((d) => item(d, have.get(d))));
		}), hits.length ? "" : h("p", { class: "muted" }, "Nothing matches that search."));
	};

	const total = all.reduce((sum, d) => sum + (d.file && d.bytes || 0), 0);
	el.replaceChildren(
		h("h1", {}, "Survival library"),
		h("p", { class: "muted" }, "Official manuals and classic books, free to copy. Save them before you need them: they open from this device with no connection. Install the app (your browser's Install or Add to Home Screen) so the browser keeps them."),
		h("section", { class: "card" }, h("div", { class: "row" }, h("h2", { style: "margin:0" }, "Documents"), h("span", { style: "flex:1" }),
			h("input", { type: "search", placeholder: "Search, such as water or first aid", "aria-label": "Search the library", value: find, oninput: (e) => { find = e.target.value; fill(); } }),
			h("button", { class: "primary", onclick: () => saveMany(all) }, `Save all for offline${total ? ` (${mb(total)})` : ""}`)), msg, list),
		await ownCard(),
		h("section", { class: "card guide", style: "margin-top:1rem" }, h("h2", {}, "Quick guides"),
			h("p", { class: "small muted" }, "Short versions of the official advice. Always available offline."),
			GUIDES.map((g) => h("details", {}, h("summary", {}, g.title), g.parts.map(([head, body]) => [h("h3", {}, head),
				Array.isArray(body) ? h("ul", {}, body.map((b) => h("li", {}, b))) : h("p", {}, body)])))),
		h("section", { class: "card", style: "margin-top:1rem" }, h("h2", {}, "More from the agencies"),
			h("ul", {}, (lib.links || []).map((l) => h("li", {}, h("a", { href: l.url, target: "_blank", rel: "noopener" }, l.title))))),
	);
	fill();
}

// ---- The person's own documents: kept in this browser only, never uploaded ----
const OWN = "mmct-own";
const ownKey = (name) => new URL(`own/${encodeURIComponent(name)}`, location.href.split("#")[0]).href;

async function ownCard() {
	const box = h("section", { class: "card", style: "margin-top:1rem" });
	if (!("caches" in window)) return box;
	const msg = h("p", { class: "small", "aria-live": "polite" });
	const list = h("div", {});
	const fill = async () => {
		const c = await caches.open(OWN);
		const names = (await c.keys()).map((r) => decodeURIComponent(new URL(r.url).pathname.split("/own/").pop())).sort((a, b) => a.localeCompare(b));
		list.replaceChildren(...names.map((name) => h("div", { class: "lib-item" }, h("div", {}, h("b", {}, name)), h("div", { class: "act" },
			h("button", { onclick: async () => {
				const r = await c.match(ownKey(name));
				if (!r) return fill();
				const url = URL.createObjectURL(await r.blob());
				if (!window.open(url, "_blank")) h("a", { href: url, download: name }).click();
				setTimeout(() => URL.revokeObjectURL(url), 10 * 60e3);
			} }, "Open"),
			h("button", { onclick: async () => {
				if (!confirm(`Remove ${name} from this device's library?`)) return;
				await c.delete(ownKey(name));
				fill();
			} }, "Remove")))), names.length ? "" : h("p", { class: "small muted" }, "None yet."));
	};
	const pick = h("input", { type: "file", multiple: true, accept: ".pdf,application/pdf,image/*,.txt,text/plain", onchange: async (e) => {
		const files = [...e.target.files], bad = [];
		let reason = "";
		await navigator.storage?.persist?.().catch(() => false);
		const c = await caches.open(OWN);
		for (const [i, f] of files.entries()) {
			msg.textContent = `Adding ${i + 1} of ${files.length}: ${f.name}…`;
			try {
				await c.put(ownKey(f.name), new Response(f, { headers: { "content-type": f.type || "application/pdf" } }));
			} catch (err) {
				bad.push(f.name);
				reason = await why(err);
			}
		}
		msg.textContent = bad.length ? `Not added: ${bad.join(", ")}. Reason: ${reason}.` : `Added ${files.length}. They open with no connection.`;
		e.target.value = "";
		fill();
	} });
	box.append(h("h2", {}, "My documents"),
		h("p", { class: "small muted" }, "Books, checklists and guides you already have. They stay in this browser on this device: nobody else sees them and nothing is uploaded. Add them again on each phone or computer."),
		h("label", { class: "btn", style: "display:inline-block" }, "Add files", h("span", { style: "display:none" }, pick)), msg, list);
	fill();
	return box;
}
