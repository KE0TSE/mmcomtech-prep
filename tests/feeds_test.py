"""python3 tests/feeds_test.py   The NTAS feed as DHS documents it"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "tools"))
import fetch_data as f

SAMPLE = b"""<?xml version="1.0" encoding="UTF-8"?>
<alerts><alert start="2011/04/14 14:39" end="2012/04/14 14:38" type="Elevated Threat" link="https://www.dhs.gov/a.pdf">
<summary><![CDATA[This is a summary]]></summary><details><![CDATA[<p>More &amp; <b>detail</b></p>]]></details>
<locations><location><![CDATA[Denver]]></location></locations><sectors><sector><![CDATA[Transport]]></sector></sectors>
<duration/><detail_sections/></alert></alerts>"""
a = f.ntas_parse(SAMPLE)["items"][0]
assert a["type"] == "Elevated Threat" and a["title"] == "This is a summary" and a["summary"] == "More & detail", a
assert a["issued"] == "2011-04-14T14:39:00Z" and a["locations"] == ["Denver"] and a["sectors"] == ["Transport"], a
assert f.ntas_parse(b'<?xml version="1.0"?><alerts>\n</alerts>') == {"items": [], "note": "No current NTAS advisory."}
print("ok")
