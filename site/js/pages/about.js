// About: how the level is worked out, and where each piece comes from
import { h } from "../util.js";
import { LEVELS } from "../threat.js";

const SOURCES = [
	["USGS and NHC", "Elevated volcanoes; active hurricanes", "Live map"],
	["Iowa Environmental Mesonet", "NEXRAD radar; state highway pavement sensors (RWIS); airport weather stations", "Live map, Roads"],
	["People near you", "Reports from Locals, on MM ComTech's own service", "What locals say they see. Trusted reporters' also show on the Threats, Live map and Roads maps, with a green ring. Never part of the threat level or the road rating"],
	["Your own SkywarnPlus-NG node", "Its public alert list, if you add its address", "My node; stands in when the Weather Service doesn't answer"],
	["National Weather Service (NOAA)", "api.weather.gov", "Watches, warnings and advisories for your location and state, including civil, hazmat, nuclear plant and evacuation messages"],
	["FEMA IPAWS archive", "OpenFEMA IpawsArchivedAlerts", "Alerts local authorities (sheriffs, police, county and state emergency management) sent to phones and broadcast for your spot, published 24 hours late"],
	["USGS", "earthquake.usgs.gov", "Earthquakes of magnitude 2.5 and up, last 7 days"],
	["NIFC (Interagency Fire Center)", "WFIGS current incidents and perimeters", "Active wildfires, their size, containment and outline"],
	["FEMA", "OpenFEMA disaster declarations", "Major disaster and emergency declarations in your state, last 60 days"],
	["NOAA Space Weather Prediction Center", "services.swpc.noaa.gov", "Geomagnetic storms and radio blackouts"],
	["DHS", "National Terrorism Advisory System", "Bulletins and Elevated or Imminent alerts"],
	["CISA", "Cybersecurity advisories, known exploited vulnerabilities", "National cyber threats"],
	["FBI, Department of Justice", "National press releases", "National law enforcement news"],
	["FAA", "Temporary flight restrictions", "Security, VIP and disaster flight restrictions in your state"],
	["OpenStreetMap", "Map tiles, nuclear power plant locations", "The map, and plants within 50 miles"],
];

export function render(el) {
	el.replaceChildren(
		h("h1", {}, "How it works"),
		h("section", { class: "card" },
			h("h2", {}, "The threat level"),
			h("p", {}, "Everything near your location adds points; the total picks the level. Some official warnings set the level by themselves."),
			h("ul", {},
				h("li", {}, "Weather Service and local authority alerts for your location: Extreme 30, Severe 18, Moderate 8, Minor 3 points. Alerts elsewhere in your state: a quarter, up to 10 in all. A local authority alert that has ended: a third. FEMA publishes those 24 hours late, so nearly all of them have. If a source doesn't answer, its last answer (up to 12 hours old) is used and the app says so."),
				h("li", {}, "Wildfires: by size (2 to 30 points) and distance (×1.5 within 10 miles down to ×0.15 past 100), ×1.3 when under half contained. A fire over 100 acres within 5 miles puts the level at 4 or more."),
				h("li", {}, "Earthquakes: by magnitude (1 to 40 points) and distance, a third after 72 hours."),
				h("li", {}, "FEMA declarations covering your county: 12 each while the incident is open, 6 after (up to 15); elsewhere in the state 2 each (up to 6)."),
				h("li", {}, "Space weather: geomagnetic storms G3-G5 5, 15, 30 points; radio blackouts R3-R5 3, 8, 15."),
				h("li", {}, "DHS NTAS: an Imminent Alert 15 points, an Elevated Alert 5. Cyber, FBI, DOJ and FAA news add nothing: they aren't tied to your location."),
				h("li", {}, "Levels: under 10 is 1, 10 to 24 is 2, 25 to 44 is 3, 45 to 69 is 4, 70 and up is 5.")),
			h("h3", {}, "Warnings that set the level"),
			h("p", {}, "Leave (level 5): Evacuation Immediate, Fire Warning, Tsunami Warning, Volcano Warning, and the same from local authorities."),
			h("p", {}, "Shelter (level 4, and the app says stay): Shelter In Place, Tornado, Extreme Wind, Hazardous Materials, Nuclear Power Plant, Radiological Hazard, Civil Danger, Law Enforcement, Earthquake and Hurricane warnings, among others. A nuclear or radiological warning that says evacuate counts as leave. Higher ground (level 4): Storm Surge Warning and Flash Flood Emergency. While one of these is in force the score alone can't say bug out."),
			h("table", {}, h("tbody", {}, [1, 2, 3, 4, 5].map((n) => h("tr", {}, h("td", {}, `${n} ${LEVELS[n].name}`), h("td", {}, LEVELS[n].what)))))),
		h("section", { class: "card", style: "margin-top:1rem" },
			h("h2", {}, "The road rating"),
			h("p", {}, "It puts together highway pavement sensors, weather stations, Weather Service warnings and the hourly forecast."),
			h("ul", {},
				h("li", {}, "Each reading within 60 miles and 2 hours gets a score from 0 (dry) to 4. Closer and newer readings count more, and pavement sensors count double."),
				h("li", {}, "Those are averaged. Then the worst reading within 20 miles can raise the answer to one step below itself, so one icy bridge is never averaged away."),
				h("li", {}, "A warning in force at the place sets a minimum: Blizzard, Ice Storm and Snow Squall 4; Winter Storm 3; Winter Weather Advisory 2. Nothing lowers the answer."),
				h("li", {}, "Sensors sit mostly on highways. Side streets, driveways and passes between sensors can be much worse. It doesn't change your threat level."))),
		h("section", { class: "card", style: "margin-top:1rem" },
			h("h2", {}, "Sources"),
			h("div", { class: "tbl-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Who"), h("th", {}, "Feed"), h("th", {}, "Used for"))),
				h("tbody", {}, SOURCES.map((r) => h("tr", {}, r.map((c) => h("td", {}, c))))))),
			h("p", { class: "small muted", style: "margin-top:.75rem" }, "Your location and plan stay in your browser. The app asks each source only for what it needs (your coordinates or state). Reports from Locals is asked with your spot rounded to about 7 miles, and a report you send carries its place rounded to about half a mile. Not an official warning service: always follow local officials.")),
		h("section", { class: "card", style: "margin-top:1rem" },
			h("h2", {}, "MM ComTech"),
			h("p", {}, "Built by KE0TSE (Mountain Man ComTech). Radio firmware and the web flasher: ", h("a", { href: "https://ke0tse.github.io/RadioFoundry/" }, "MM ComTech flasher"), ". Support the work on ", h("a", { href: "https://ko-fi.com/ke0tse" }, "Ko-fi"), ".")),
	);
}
