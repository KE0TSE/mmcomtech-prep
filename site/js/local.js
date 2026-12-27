// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Joseph Bay (KE0TSE)
// Device time is independent of the forecast location. Recreate the formatter on each
// minute boundary so changing zones while the tab is open also updates the date.
export function localTime(now) {
	return now.toLocaleString(undefined, {
		weekday: "short", month: "short", day: "numeric", year: "numeric",
		hour: "numeric", minute: "2-digit", timeZoneName: "short"
	});
}

export function startClock(el) {
	let timer;
	function tick() {
		clearTimeout(timer);
		const now = new Date();
		el.dateTime = now.toISOString();
		el.textContent = localTime(now);
		timer = setTimeout(tick, 60000 - Date.now() % 60000);
	}
	tick();
	document.addEventListener("visibilitychange", tick);
}

export function forecastLine(periods, now = Date.now()) {
	const p = periods.find(x => x && Date.parse(x.startTime) <= now && now < Date.parse(x.endTime));
	if (!p || !Number.isFinite(p.temperature)) return "";
	const rain = p.probabilityOfPrecipitation?.value;
	return [p.temperature + "°" + p.temperatureUnit, p.shortForecast,
		p.windSpeed && "Wind " + [p.windDirection, p.windSpeed].filter(Boolean).join(" "),
		Number.isFinite(rain) && rain + "% precip."].filter(Boolean).join(" · ");
}

// Keep only the latest location's forecast. Never display an expired hour as current.
export function weather(area, getPeriods, cacheKey) {
	const place = area.querySelector(".wx-place"), line = area.querySelector(".wx-line");
	let home, token = 0, timer, last;
	try { last = JSON.parse(localStorage.getItem(cacheKey)); } catch { /* optional */ }
	function show(stale) {
		const text = last && last.lat === home.lat && last.lon === home.lon &&
			Array.isArray(last.periods) && forecastLine(last.periods);
		if (!text) return false;
		line.textContent = text + (stale ? " · Saved forecast" : "");
		return true;
	}
	async function update(next) {
		const id = ++token;
		clearTimeout(timer);
		home = next;
		place.textContent = home?.label || (home ? "Local area" : "");
		line.textContent = "";
		if (!home) { last = null; return; }
		if (!show(true)) line.textContent = "Checking forecast…";
		if (navigator.onLine !== false) {
			try {
				const periods = await getPeriods(home);
				if (id !== token) return;
				if (!forecastLine(periods)) throw new Error("No current period");
				last = { lat: home.lat, lon: home.lon, periods: periods.slice(0, 24) };
				show(false);
				try { localStorage.setItem(cacheKey, JSON.stringify(last)); } catch { /* optional */ }
			} catch {
				if (id !== token) return;
				if (!show(true)) line.textContent = "Forecast unavailable · Check your US location or retry.";
			}
		} else if (!show(true)) line.textContent = "Offline · No forecast for this hour";
		if (id === token) timer = setTimeout(refresh, Math.min(900000, 3600000 - Date.now() % 3600000 + 1000));
	}
	function refresh() { if (home) update(home); }
	document.addEventListener("visibilitychange", () => { if (!document.hidden && home && (!Array.isArray(last?.periods) || !forecastLine(last.periods))) refresh(); });
	window.addEventListener("online", refresh);
	window.addEventListener("offline", refresh);
	area.querySelector(".wx-refresh").onclick = refresh;
	return update;
}

import { hourly } from "./feeds.js";
import { load } from "./store.js";

export function initLocal() {
	startClock(document.getElementById("local-clock"));
	const area = document.getElementById("local-weather");
	const update = weather(area, async ({lat, lon}) => (await hourly(lat, lon)).items, "mmct-prep-hourly");
	function sync() {
		const home = load().home;
		const valid = Number.isFinite(home?.lat) && Number.isFinite(home?.lon);
		area.querySelector(".wx-refresh").hidden = !valid;
		area.querySelector("a").textContent = valid ? "Change location" : "Set your location";
		update(valid ? home : null);
	}
	window.addEventListener("mmct-home", sync);
	sync();
}
