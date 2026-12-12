import json

path = "data/catalog/catalog.json"
with open(path, encoding="utf-8") as f:
    d = json.load(f)

def buff(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        r = v * 1.5
        return int(r) if r == int(r) else r
    return v

changed = []
for p in d["petals"]:
    if p.get("sid") == "stinger" and p.get("id") == 6:
        for r in p["rarities"]:
            der = r.get("derived")
            if not isinstance(der, dict):
                continue
            if "damage" in der:
                der["damage"] = buff(der["damage"])
                changed.append("r%s.damage=%s" % (r["rarity"], der["damage"]))
            attrs = der.get("attributes")
            if isinstance(attrs, dict) and "damage" in attrs:
                attrs["damage"] = buff(attrs["damage"])
                changed.append("r%s.attributes.damage=%s" % (r["rarity"], attrs["damage"]))
            body = der.get("body")
            if isinstance(body, dict) and "contact_damage" in body:
                body["contact_damage"] = buff(body["contact_damage"])
                changed.append("r%s.body.contact_damage=%s" % (r["rarity"], body["contact_damage"]))
        break

with open(path, "w", encoding="utf-8") as f:
    f.write(json.dumps(d, ensure_ascii=False, indent=2) + "\n")

print("changed %d fields:" % len(changed))
for c in changed:
    print("  ", c)