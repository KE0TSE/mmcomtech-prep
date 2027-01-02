# MM ComTech Prep

A free preparedness web app from MM ComTech (KE0TSE). It works on a phone or computer, installs like an app, and keeps working offline.

- **Threats:** a live map and a 1 to 5 threat level for your location, from the National Weather Service, a look back at local authorities' phone alerts (FEMA IPAWS, which publishes them 24 hours late), USGS earthquakes, NIFC wildfires, FEMA declarations, NOAA space weather, DHS NTAS, CISA, FBI, DOJ and FAA flight restrictions, plus nuclear plants nearby. The About page lists exactly how the level is worked out.
- **Live map:** the whole country at once: Weather Service alerts, radar, wildfires, earthquakes, volcanoes, hurricanes, flight restrictions and nuclear plants, with a list of the biggest ones.
- **Bug-out plan:** pick the level that means leave, rally points with directions, a go-bag checklist, print it all.
- **Roads:** conditions near you now and for the next 12 hours, from highway pavement sensors, weather stations, warnings and the forecast (rules in `site/js/roads.js`).
- **Web Flasher/CPS:** the MM ComTech web flasher (KE0TSE/RadioFoundry) in the page, with links to the codeplug editor and the MM ComTech CPS. The menu waits while a radio is being read or written.
- **Reports from Locals:** a form for what people see near them (closures, disasters, police or government activity, outages) and the list and map of it. Trusted reporters' reports also show on the Threats, Live map and Roads maps. The service is `service/reports.js`, part of the MM ComTech Cloudflare Worker; its switches are in the comment at the top.
- **Library:** survival manuals and government guides to save for offline use, a private place for your own files (kept in the browser), and quick guides built in.
- **SkywarnPlus-NG:** optional; reads your own node's public alert list once the node allows it (Settings has the steps).
- **Comms:** a PACE family comms plan, frequency charts (FRS/GMRS, MURS, CB, NOAA, marine, ham calling), repeater links, a CHIRP file to program radios, Meshtastic setup and a private channel key maker.

Everything you enter stays in your browser. Not an official warning service: follow local officials, and keep your phone's emergency alerts and a NOAA weather radio on.

## Setting it up on GitHub Pages

1. Create a new public repository (for example `mmcomtech-prep`) and upload everything in this folder, including the hidden `.github` folder.
2. In the repository: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
3. Run **Actions > Build and publish the site > Run workflow** (it also runs on every push and every hour, though GitHub often starts scheduled runs late).
4. The site is at `https://<your-user>.github.io/<repo>/`.

Each run of the workflow fetches the feeds browsers aren't allowed to read directly (NTAS, CISA, FBI, DOJ, FAA, nuclear plants) and downloads the library documents into the site, so they load from your own site. A source that fails one run is shown as unavailable and tried again next run. A library document an agency won't give to GitHub can be added by hand: put it in `site/library/` as `<id>.pdf` with `git add -f`.

## Layout

| Path | What it is |
|---|---|
| `site/` | The app: plain HTML, CSS and JavaScript modules, no build step |
| `site/js/feeds.js` | Every live source the browser reads |
| `site/js/threat.js` | The threat level rules |
| `site/data/library-sources.json` | The library list; add a document here |
| `tests/` | `node --test tests/threat.test.mjs tests/roads.test.mjs tests/reports.test.mjs` and `python3 tests/feeds_test.py` |
| `tools/fetch_data.py` | The workflow's fetch step (Python 3, no packages) |

To try it on your computer: `cd site` then `python -m http.server 8000` and open http://localhost:8000.

## License

Joseph Bay (KE0TSE) reserves rights to new original work added after
[cffdbe13](https://github.com/KE0TSE/mmcomtech-prep/commit/cffdbe13ac610710d7139a3a09060440bf85b126)
unless expressly licensed otherwise. Existing MIT-licensed code remains under MIT.
See [LICENSE](LICENSE) for the scope of each license and the original MIT notice.

Leaflet is BSD-2-Clause (`site/vendor/leaflet/LICENSE`). Map data © OpenStreetMap contributors.
Library documents belong to their publishers. Add only documents that may be shared.
