// Quick guides written for this app, always available offline. Each follows the official public advice (Ready.gov,
// CDC, FEMA, USGS, NWS); the Library has the full documents.
export const GUIDES = [
	{
		id: "shelter", title: "Shelter in place",
		parts: [
			["When", "A shelter-in-place, hazmat, civil danger or radiological warning, or officials say stay inside."],
			["Do", ["Get everyone and pets inside. Close and lock windows and outside doors.", "Turn off fans, heating and air conditioning that pull in outside air.",
				"Go to an inside room with the fewest windows, above ground for chemicals, in the middle or basement for radiation.",
				"Seal gaps with plastic sheeting and duct tape if officials say so.", "Keep a radio on: NOAA Weather Radio, local broadcast, or your scanner.",
				"Stay until officials say it is safe to come out."]],
		],
	},
	{
		id: "nuclear", title: "Nuclear or radiological emergency",
		parts: [
			["Get inside, stay inside, stay tuned", "Go into the nearest sturdy building, to the middle or the basement, away from walls and roof. Stay at least 24 hours unless officials tell you to leave: fallout is most dangerous in the first hours."],
			["If you were outside", ["Take off the outer layer of clothes and put it in a bag away from people.", "Shower, or wash your hands, face and hair. Use shampoo, not conditioner.", "Blow your nose and wipe your eyelids and ears."]],
			["Food and water", "Sealed food and bottled water are safe. Water in covered containers and pipes is generally safe."],
			["Potassium iodide (KI)", "Take it only when public health officials tell you to. It protects the thyroid from one kind of radiation and nothing else."],
		],
	},
	{
		id: "wildfire", title: "Wildfire: getting out",
		parts: [
			["Before", ["Know two ways out of your neighborhood.", "Park facing out, keys and go-bag in the car, tank full.", "Sign up for your county's alerts."]],
			["When told to go", ["Leave right away: don't wait to see flames.", "Wear long sleeves, long pants, boots, an N95 mask.", "Close windows and doors, leave lights on so firefighters can see the house in smoke.", "Drive with headlights on; watch for crews and fallen lines."]],
			["Trapped", "Call 911. Stay in the car with windows up and air on recirculate, or in a building, away from outside walls. Don't try to outrun a fire on foot."],
		],
	},
	{
		id: "quake", title: "Earthquake",
		parts: [
			["During: drop, cover, hold on", "Drop to your hands and knees, cover your head and neck under a sturdy table, hold on until the shaking stops. Don't run outside."],
			["After", ["Expect aftershocks.", "Check for gas: if you smell it, open windows, leave, and shut the gas off at the meter.", "Text rather than call: networks jam.", "Near the coast: a long or strong quake can mean a tsunami. Go to high ground."]],
		],
	},
	{
		id: "water", title: "Safe drinking water",
		parts: [
			["How much", "Store at least 1 gallon per person per day, for at least 3 days (2 weeks if you can)."],
			["Boil", "Bring clear water to a rolling boil for 1 minute (3 minutes above 6,500 ft). Cloudy water: let it settle and filter it through a cloth first."],
			["Bleach", "Unscented household bleach (6% or 8.25% sodium hypochlorite): use the amount on the label or the CDC chart, stir, wait 30 minutes. It should smell slightly of chlorine."],
			["Hidden water at home", "Water heater, ice cubes, canned fruit and vegetable liquid. Not toilet bowls, waterbeds or pool water for drinking."],
		],
	},
	{
		id: "power", title: "Long power outage",
		parts: [
			["Do", ["Keep fridge and freezer closed: about 4 hours for the fridge, 48 for a full freezer.", "Run generators outside only, 20 feet from windows and doors. Carbon monoxide kills.", "Never heat the house with a stove, oven or grill.", "Unplug electronics so a surge doesn't damage them when power comes back."]],
			["Comms", "Phones and internet can fail with the grid. Have radios charged and the comms plan printed; check in on schedule."],
		],
	},
];
