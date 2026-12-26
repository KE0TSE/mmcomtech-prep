// Channel charts. Frequencies in MHz. tx: who may transmit there
export const SETS = [
	{
		id: "noaa", name: "NOAA Weather Radio", tx: "Receive only",
		note: "Weather and civil emergency broadcasts, 24/7. Find your station's channel at weather.gov/nwr.",
		ch: [["WX1", 162.55], ["WX2", 162.4], ["WX3", 162.475], ["WX4", 162.425], ["WX5", 162.45], ["WX6", 162.5], ["WX7", 162.525]].map(([n, f]) => ({ n, f, mode: "FM" })),
	},
	{
		id: "frs", name: "FRS / GMRS", tx: "FRS: no license, FRS radios only. GMRS: an FCC GMRS license (no test, covers the family)",
		note: "Channels 1-7 and 15-22 are shared by FRS and GMRS; 8-14 are FRS low power. GMRS repeaters listen 5 MHz up (467.xxx) on 15-22. Many radios label 'privacy codes' (CTCSS) as sub-channels: they don't make a channel private.",
		ch: [
			[1, 462.5625], [2, 462.5875], [3, 462.6125], [4, 462.6375], [5, 462.6625], [6, 462.6875], [7, 462.7125],
			[8, 467.5625], [9, 467.5875], [10, 467.6125], [11, 467.6375], [12, 467.6625], [13, 467.6875], [14, 467.7125],
			[15, 462.55], [16, 462.575], [17, 462.6], [18, 462.625], [19, 462.65], [20, 462.675], [21, 462.7], [22, 462.725],
		].map(([n, f]) => ({ n: `FRS ${n}`, f, mode: n >= 8 && n <= 14 ? "NFM" : "FM" })),
	},
	{
		id: "murs", name: "MURS", tx: "No license, 2 W, MURS-certified radios",
		note: "VHF: better than FRS in woods and hills.",
		ch: [[1, 151.82, "NFM"], [2, 151.88, "NFM"], [3, 151.94, "NFM"], [4, 154.57, "FM"], [5, 154.6, "FM"]].map(([n, f, mode]) => ({ n: `MURS ${n}`, f, mode })),
	},
	{
		id: "ham", name: "Amateur radio calling and simplex", tx: "An FCC amateur license",
		note: "National simplex calling channels: call here, then move off. Many areas also have ARES/RACES nets and linked repeaters; check your county.",
		ch: [["2m call", 146.52, "FM"], ["70cm call", 446.0, "FM"], ["1.25m call", 223.5, "FM"], ["6m call", 52.525, "FM"], ["10m FM call", 29.6, "FM"]].map(([n, f, mode]) => ({ n, f, mode })),
	},
	{
		id: "cb", name: "CB (Citizens Band)", tx: "No license, 4 W AM / 12 W SSB",
		note: "Channel 9 is for emergencies; channel 19 is the highway channel truckers use.",
		ch: [26.965, 26.975, 26.985, 27.005, 27.015, 27.025, 27.035, 27.055, 27.065, 27.075, 27.085, 27.105, 27.115, 27.125, 27.135,
			27.155, 27.165, 27.175, 27.185, 27.205, 27.215, 27.225, 27.255, 27.235, 27.245, 27.265, 27.275, 27.285, 27.295, 27.305,
			27.315, 27.325, 27.335, 27.345, 27.355, 27.365, 27.375, 27.385, 27.395, 27.405].map((f, i) => ({ n: `CB ${i + 1}${i === 8 ? " emergency" : i === 18 ? " highway" : ""}`, f, mode: "AM" })),
	},
	{
		id: "marine", name: "Marine VHF (listen)", tx: "Boats only: a handheld marine radio on land isn't legal to transmit",
		note: "Useful to monitor near the coast or big lakes.",
		ch: [["16 distress", 156.8], ["9 calling", 156.45], ["13 bridge", 156.65], ["22A Coast Guard", 157.1]].map(([n, f]) => ({ n: `Marine ${n}`, f, mode: "FM" })),
	},
];

export const TONES = [67, 69.3, 71.9, 74.4, 77, 79.7, 82.5, 85.4, 88.5, 91.5, 94.8, 97.4, 100, 103.5, 107.2, 110.9, 114.8, 118.8, 123, 127.3, 131.8, 136.5, 141.3,
	146.2, 151.4, 156.7, 162.2, 167.9, 173.8, 179.9, 186.2, 192.8, 203.5, 210.7, 218.1, 225.7, 233.6, 241.8, 250.3];
// The usual repeater offset for a frequency, in MHz
export const offsetFor = (f) => (f >= 462 && f < 468 ? 5 : f >= 420 && f < 450 ? 5 : f >= 222 && f < 225 ? 1.6 : f >= 144 && f < 148 ? 0.6 : f >= 902 && f < 928 ? 25 : f >= 50 && f < 54 ? 0.5 : 0);

// CHIRP's CSV, which most radios' programming software and CHIRP itself import
export function chirpCsv(channels) {
	const head = "Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,DtcsCode,DtcsPolarity,RxDtcsCode,CrossMode,Mode,TStep,Skip,Power,Comment,URCALL,RPT1CALL,RPT2CALL,DVCODE";
	const rows = channels.map((c, i) => [i + 1, c.n.replace(/[",]/g, "").slice(0, 16), c.f.toFixed(6), c.rxOnly ? "off" : c.dup || "", (c.dup ? offsetFor(c.f) : 0).toFixed(6), c.tone ? "Tone" : "", (c.tone || 88.5).toFixed(1), (c.tone || 88.5).toFixed(1), "023", "NN", "023",
		"Tone->Tone", c.mode, "12.50", "", c.power || "", (c.comment || "").replace(/[",]/g, " "), "", "", "", ""].join(","));
	return [head, ...rows].join("\r\n") + "\r\n";
}
