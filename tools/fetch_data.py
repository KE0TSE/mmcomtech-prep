#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Fetch what browsers can't read directly, for the site (the Pages workflow runs this before each deploy).

Writes, under site/:
  data/national.json  DHS NTAS advisories, CISA advisories and known exploited vulnerabilities, FBI and DOJ national
                      press releases, FAA temporary flight restrictions
  data/nuclear.json   nuclear power plants in the US (OpenStreetMap)
  data/library.json   the library list with the documents downloaded to library/ (one that fails stays a link)

Each source is fetched on its own: one that fails is reported in the file and the others still go out.
"""
import email.utils
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

SITE = pathlib.Path(__file__).resolve().parent.parent / "site"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 MMComTechPrep/1.0 (+https://github.com/KE0TSE)"


def get(url, data=None, timeout=60, limit=80 * 1024 * 1024):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "*/*"})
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


def ntas():
    """DHS NTAS: the advisories in force (none is the usual answer)"""
    root = ET.fromstring(get("https://www.dhs.gov/ntas/1.1/alerts.xml"))
    items = []
    for a in root.iter():
        if local(a.tag) != "alert":
            continue
        kids = {local(c.tag): " ".join("".join(c.itertext()).split()) for c in a}
        items.append({
            "type": a.get("type") or kids.get("type", "Advisory"), "title": a.get("title") or kids.get("summary", "")[:120] or "NTAS advisory",
            "issued": a.get("start", ""), "expires": a.get("end", ""), "url": a.get("link") or "https://www.dhs.gov/national-terrorism-advisory-system",
            "summary": kids.get("summary", "")[:600],
        })
    return {"items": items, "note": "" if items else "No current NTAS advisory."}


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


def library():
    src = json.loads((SITE / "data" / "library-sources.json").read_text())
    out_dir = SITE / "library"
    out_dir.mkdir(exist_ok=True)
    for d in src["docs"]:
        try:
            body = get(d["url"], timeout=180)
            if not body.startswith(b"%PDF"):
                raise ValueError("not a PDF")
            (out_dir / f"{d['id']}.pdf").write_bytes(body)
            d["file"] = f"library/{d['id']}.pdf"
            d["bytes"] = len(body)
            print(f"library: {d['id']} {len(body)} bytes")
        except Exception as e:
            print(f"library: {d['id']} stays a link ({e})", file=sys.stderr)
    return src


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

    run("ntas", ntas, default={"items": [], "note": "DHS couldn't be reached at the last update."})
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

    try:
        (data / "nuclear.json").write_text(json.dumps({"updated": national["updated"], "plants": nuclear()}, indent=1))
    except Exception as e:
        print(f"nuclear: {e}", file=sys.stderr)
        if not (data / "nuclear.json").exists():
            (data / "nuclear.json").write_text(json.dumps({"plants": [], "note": str(e)}))

    if "--no-library" not in sys.argv:
        (data / "library.json").write_text(json.dumps(library(), indent=1))
    print(json.dumps(national["sources"], indent=1))


if __name__ == "__main__":
    main()
