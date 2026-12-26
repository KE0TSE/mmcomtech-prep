// Small helpers: DOM building, distances, dates

// h("div", {class: "x", onclick: fn}, child, "text") - text is always set as text, never as HTML
export function h(tag, attrs = {}, ...kids) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs || {})) {
		if (v == null || v === false) continue;
		if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
		else if (k === "class") el.className = v;
		else if (k === "html") throw new Error("no html");
		else if (v === true) el.setAttribute(k, "");
		else el.setAttribute(k, String(v));
	}
	for (const kid of kids.flat(Infinity)) {
		if (kid == null || kid === false) continue;
		el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
	}
	return el;
}

export function esc(s) {
	return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export const $ = (sel, root = document) => root.querySelector(sel);

// Great-circle distance in miles
export function miles(lat1, lon1, lat2, lon2) {
	const R = 3958.8, rad = Math.PI / 180;
	const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
	const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(a));
}

export function bearing(lat1, lon1, lat2, lon2) {
	const rad = Math.PI / 180;
	const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
	const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
	const deg = (Math.atan2(y, x) / rad + 360) % 360;
	return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
}

export function ago(t) {
	const s = Math.round((Date.now() - new Date(t).getTime()) / 1000);
	if (!Number.isFinite(s)) return "";
	if (s < 90) return "just now";
	if (s < 5400) return `${Math.round(s / 60)} min ago`;
	if (s < 129600) return `${Math.round(s / 3600)} h ago`;
	return `${Math.round(s / 86400)} days ago`;
}

export function when(t) {
	const d = new Date(t);
	return Number.isFinite(d.getTime()) ? d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
}

export function download(name, text, type = "text/plain") {
	const url = URL.createObjectURL(new Blob([text], { type }));
	const a = h("a", { href: url, download: name });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// fetch with a time limit; JSON back
export async function getJson(url, opts = {}, ms = 20000) {
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), ms);
	try {
		const r = await fetch(url, { ...opts, signal: ctl.signal });
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		return await r.json();
	} finally {
		clearTimeout(timer);
	}
}
