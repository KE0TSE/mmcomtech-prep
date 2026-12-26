#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Fetch what browsers can't read directly, for the site (the Pages workflow runs this before each deploy).

Writes, under site/:
  data/national.json  DHS NTAS advisories, CISA advisories and known exploited vulnerabilities, FBI and DOJ national
                      press releases, FAA temporary flight restrictions
  data/nuclear.json   nuclear power plants in the US (OpenStreetMap)
  data/hazards.json   volcanoes above normal (USGS) and active hurricanes (NHC), for the live map
  data/tfr.json       FAA flight restriction outlines, for the live map
  data/library.json   the library list with the documents downloaded to library/ (one that fails stays a link)

Each source is fetched on its own: one that fails is reported in the file and the others still go out.
"""
import email.utils
import html
import json
import os
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

SITE = pathlib.Path(__file__).resolve().parent.parent / "site"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 MMComTechPrep/1.0 (+https://github.com/KE0TSE)"

PLAIN_UA = "MMComTechPrep/1.0 (+https://github.com/KE0TSE/mmcomtech-prep)"  # DHS: who we are and nothing else


def get(url, data=None, timeout=60, limit=80 * 1024 * 1024, agent=UA):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": agent, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read(limit + 1)
        if len(body) > limit:
            raise ValueError("too big")
        return body


def iso(text):
    if not text:
        return ""
    try:
        return email.utils.parsedate_to_datetime(text).isoformat()
    except (TypeError, ValueError):
        return text.strip()


def local(tag):
    return tag.rsplit("}", 1)[-1]


def rss(url, n=10, kind=""):
    root = ET.fromstring(get(url))
    out = []
    for it in root.iter():
        if local(it.tag) != "item":
            continue
        f = {local(c.tag): (c.text or "").strip() for c in it}
        out.append({"title": f.get("title", ""), "url": f.get("link") or f.get("guid", ""), "time": iso(f.get("pubDate")), "kind": kind})
    out.sort(key=lambda x: x["time"], reverse=True)
    return out[:n]


def ntas_time(text):
    """NTAS times are GMT, YYYY/MM/DD HH:MM"""
    try:
        return time.strftime("%Y-%m-%dT%H:%M:00Z", time.strptime(text.strip(), "%Y/%m/%d %H:%M"))
    except ValueError:
        return ""


def plain(text):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text or "")).split())


def ntas_parse(body):
    """DHS's consolidated feed: every alert in force, whole (dhs.gov/ntas-api-documentation). The other one, alerts.xml,
    has only times and links, without the type the threat level needs"""
    items = []
    for a in ET.fromstring(body).iter("alert"):
        names = lambda tag: [plain(x.text) for x in a.iter(tag) if plain(x.text)]
        summary, details = plain(a.findtext("summary")), a.find("details")
        items.append({
            "type": a.get("type") or "Advisory", "title": summary or "NTAS advisory", "issued": ntas_time(a.get("start", "")), "expires": ntas_time(a.get("end", "")),
            "url": a.get("link") or "https://www.dhs.gov/national-terrorism-advisory-system",
            "summary": plain("".join(details.itertext()) if details is not None else "")[:600], "locations": names("location"), "sectors": names("sector"),
        })
    return {"items": items, "note": "" if items else "No current NTAS advisory."}


def ntas():
    return ntas_parse(get("https://www.dhs.gov/ntas/1.1/feed.xml", agent=PLAIN_UA))


def kev(n=6):
    j = json.loads(get("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"))
    v = sorted(j.get("vulnerabilities", []), key=lambda x: x.get("dateAdded", ""), reverse=True)[:n]
    return [{"title": f"{x['cveID']}: {x.get('vendorProject', '')} {x.get('product', '')}, {x.get('vulnerabilityName', '')}".strip(),
             "url": f"https://nvd.nist.gov/vuln/detail/{x['cveID']}", "time": x.get("dateAdded", ""), "kind": "Known exploited vulnerability"} for x in v]


def tfr():
    j = json.loads(get("https://tfr.faa.gov/tfrapi/getTfrList"))
    out = []
    for t in j:
        nid = t.get("notam_id", "")
        out.append({"id": nid, "state": t.get("state", ""), "type": t.get("type", ""), "description": t.get("description", ""),
                    "url": f"https://tfr.faa.gov/save_pages/detail_{nid.replace('/', '_')}.html" if nid else "https://tfr.faa.gov/"})
    return out


# Where the monitored US volcanoes are (the notices name them without coordinates)
VOLCANO_AT = {
    "great sitkin": (52.08, -176.13), "shishaldin": (54.76, -163.97), "kilauea": (19.42, -155.29), "mauna loa": (19.48, -155.61), "kupreanof": (56.01, -159.80),
    "spurr": (61.30, -152.25), "pavlof": (55.42, -161.89), "cleveland": (52.82, -169.94), "semisopochnoi": (51.93, 179.58), "akutan": (54.13, -165.99),
    "veniaminof": (56.17, -159.38), "redoubt": (60.49, -152.74), "iliamna": (60.03, -153.09), "augustine": (59.36, -153.43), "katmai": (58.28, -154.96),
    "trident": (58.24, -155.10), "makushin": (53.89, -166.92), "okmok": (53.43, -168.13), "korovin": (52.38, -174.15), "atka volcanic complex": (52.33, -174.14),
    "tanaga": (51.89, -178.15), "takawangha": (51.87, -178.01), "kanaga": (51.92, -177.17), "aniakchak": (56.88, -158.17), "bogoslof": (53.93, -168.03),
    "mount st. helens": (46.20, -122.18), "mount rainier": (46.85, -121.76), "mount hood": (45.37, -121.70), "mount baker": (48.78, -121.81), "mount shasta": (41.41, -122.19),
    "lassen volcanic center": (40.49, -121.51), "yellowstone": (44.43, -110.67), "long valley caldera": (37.70, -118.87), "ahyi seamount": (20.42, 145.03),
}


def volcanoes():
    out = []
    for v in json.loads(get("https://volcanoes.usgs.gov/hans-public/api/volcano/getElevatedVolcanoes")):
        name = v.get("volcano_name", "Volcano")
        at = VOLCANO_AT.get(name.lower())
        out.append({"title": f"{name} volcano", "color": v.get("color_code", ""), "sub": f"{v.get('alert_level', '').title()}, aviation code {v.get('color_code', '').title()}",
                    "url": v.get("notice_url", ""), "lat": at[0] if at else None, "lon": at[1] if at else None})
    return out


KIND = {"HU": "Hurricane", "MH": "Major hurricane", "TS": "Tropical storm", "TD": "Tropical depression", "STS": "Subtropical storm", "STD": "Subtropical depression", "PTC": "Potential tropical cyclone"}


def storms():
    out = []
    for s in json.loads(get("https://www.nhc.noaa.gov/CurrentStorms.json")).get("activeStorms", []):
        if s.get("latitudeNumeric") is None:
            continue
        kn = s.get("intensity")
        out.append({"title": f"{KIND.get(s.get('classification'), 'Tropical system')} {s.get('name', '')}".strip(), "lat": s["latitudeNumeric"], "lon": s["longitudeNumeric"],
                    "sub": f"Winds {round(float(kn) * 1.15078 / 5) * 5} mph" if kn else "", "url": (s.get("publicAdvisory") or {}).get("url") or "https://www.nhc.noaa.gov/"})
    return out


def tfr_shapes():
    q = urllib.parse.urlencode({"service": "WFS", "version": "1.1.0", "request": "GetFeature", "typeName": "TFR:V_TFR_LOC", "maxFeatures": 500, "outputFormat": "application/json", "srsname": "EPSG:4326"})
    out = []
    for x in json.loads(get("https://tfr.faa.gov/geoserver/TFR/ows?" + q)).get("features", []):
        if x.get("geometry"):
            p = x.get("properties", {})
            out.append({"type": "Feature", "geometry": x["geometry"], "properties": {"title": p.get("TITLE", ""), "kind": (p.get("LEGAL") or "").capitalize()}})
    return out


def nuclear():
    q = '[out:json][timeout:120];area["ISO3166-1"="US"][admin_level=2]->.us;nwr["power"="plant"]["plant:source"="nuclear"](area.us);out center tags;'
    for host in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
        try:
            j = json.loads(get(host, data=urllib.parse.urlencode({"data": q}).encode(), timeout=180))
            break
        except Exception as e:  # try the next mirror
            err = e
    else:
        raise err
    plants = []
    for e in j.get("elements", []):
        t = e.get("tags", {})
        if any(k.startswith(("disused", "abandoned", "demolished", "razed")) for k in t) or t.get("plant:status") in ("decommissioned", "closed"):
            continue
        c = e.get("center") or {"lat": e.get("lat"), "lon": e.get("lon")}
        if c.get("lat") is None:
            continue
        plants.append({"name": t.get("name", "Nuclear power plant"), "operator": t.get("operator", ""), "lat": round(c["lat"], 4), "lon": round(c["lon"], 4)})
    return sorted(plants, key=lambda p: p["name"])


NEW = []  # what this run downloaded that the cache didn't have


def library():
    src = json.loads((SITE / "data" / "library-sources.json").read_text())
    out_dir = SITE / "library"
    out_dir.mkdir(exist_ok=True)
    for d in src["docs"]:
        try:
            path = out_dir / f"{d['id']}.pdf"
            body = path.read_bytes() if path.exists() else b""  # kept from an earlier run (the workflow's cache)
            for url in [] if body.startswith(b"%PDF") else [d["url"], *d.get("mirrors", [])]:
                try:
                    body = get(url, timeout=180)
                    if body.startswith(b"%PDF"):
                        break
                    print(f"library: {d['id']}: {url} isn't a PDF", file=sys.stderr)
                except Exception as e:  # the next copy
                    print(f"library: {d['id']}: {url}: {e}", file=sys.stderr)
            if not body.startswith(b"%PDF"):
                raise ValueError("no copy answered")
            if not path.exists():
                NEW.append(d["id"])
            path.write_bytes(body)
            d["file"] = f"library/{d['id']}.pdf"
            d["bytes"] = len(body)
            print(f"library: {d['id']} {len(body)} bytes")
        except Exception as e:
            print(f"library: {d['id']} stays a link ({e})", file=sys.stderr)
    return src


def kept_plants(data):
    """The plant list from an earlier run this week (the workflow's cache): plants don't move"""
    try:
        return bool(json.loads((data / "nuclear.json").read_text()).get("plants"))
    except (OSError, ValueError):
        return False


def main():
    data = SITE / "data"
    data.mkdir(exist_ok=True)
    national = {"updated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "sources": {}}

    def run(name, fn, key=None, default=None):
        try:
            national[key or name] = fn()
            national["sources"][name] = "ok"
        except Exception as e:
            national[key or name] = default
            national["sources"][name] = f"failed: {e}"
            print(f"{name}: {e}", file=sys.stderr)

    run("ntas", ntas, default={"items": [], "note": "The status above is live from DHS. Its details feed couldn't be reached at the last update."})
    run("cisa", lambda: rss("https://www.cisa.gov/cybersecurity-advisories/all.xml", 8, "Advisory"), "cyber", [])
    try:
        national["cyber"] = (national.get("cyber") or []) + kev()
        national["sources"]["kev"] = "ok"
    except Exception as e:
        national["sources"]["kev"] = f"failed: {e}"
    run("fbi", lambda: rss("https://www.fbi.gov/feeds/national-press-releases/rss.xml", 8, "FBI"), default=[])
    run("doj", lambda: rss("https://www.justice.gov/news/rss?m=1", 8, "DOJ"), default=[])
    run("tfr", tfr, default=[])
    (data / "national.json").write_text(json.dumps(national, indent=1))

    hazards = {"updated": national["updated"]}
    for name, fn in (("volcanoes", volcanoes), ("storms", storms), ("tfr shapes", tfr_shapes)):
        try:
            hazards[name] = fn()
        except Exception as e:
            hazards[name] = []
            print(f"{name}: {e}", file=sys.stderr)
        national["sources"][name] = len(hazards[name])
    (data / "tfr.json").write_text(json.dumps({"updated": national["updated"], "features": hazards.pop("tfr shapes")}))
    (data / "hazards.json").write_text(json.dumps(hazards, indent=1))

    try:
        if not kept_plants(data):
            (data / "nuclear.json").write_text(json.dumps({"updated": national["updated"], "plants": nuclear()}, indent=1))
            NEW.append("nuclear")
    except Exception as e:
        print(f"nuclear: {e}", file=sys.stderr)
        if not (data / "nuclear.json").exists():
            (data / "nuclear.json").write_text(json.dumps({"plants": [], "note": str(e)}))

    if "--no-library" not in sys.argv:
        (data / "library.json").write_text(json.dumps(library(), indent=1))
    print(json.dumps(national["sources"], indent=1))
    if NEW and os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write("new=true\n")


if __name__ == "__main__":
    main()
