"""Makes data/props-1.gz, the catalogue of the prop house: free 3D models with a line about what each one shows.

It is made from three open data sets, downloaded by hand into one folder before this is run:

  metadata/000-000.json.gz to 000-159.json.gz   https://huggingface.co/datasets/allenai/objaverse
  annotated_800k.json                           https://huggingface.co/datasets/cindyxl/ObjaversePlusPlus
  captions.csv                                  https://huggingface.co/datasets/tiange/Cap3D (Cap3D_automated_Objaverse_full.csv)

    python scripts/props.py <that folder> data/props-1.gz

What gets in: models under CC0 or CC BY that somebody looked at and found good, small enough to fetch while one waits, with
a name and a picture, and nobody else's trademark. Then the ones people liked, and a few of every rarer thing.

The file is one gzip: the length of the text (4 bytes), a line of JSON, a line for each model (title, tags, what it shows,
the number of its maker), and then 53 bytes for each: uid, the folder and the file of its picture, and five small numbers.
"""

import csv
import gzip
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

OWNED = re.compile(
    r"\b(pok[eé]mon|pikachu|mario|luigi|sonic the|minecraft|fortnite|roblox|star ?wars|darth|jedi|lightsaber|stormtrooper|marvel"
    r"|avengers|spider-?man|iron ?man|batman|superman|dc comics|disney|mickey|pixar|naruto|goku|dragon ?ball|one piece|genshin"
    r"|hatsune|anime girl|lego|transformers|optimus prime|bumblebee|halo|master chief|call of duty|cod ?mw|gta|counter[- ]?strike"
    r"|csgo|cs:?go|valorant|overwatch|league of legends|warhammer|fallout|skyrim|witcher|zelda|link's|among us|fnaf|freddy|undertale"
    r"|harry potter|hogwarts|simpsons|shrek|spongebob|barbie|hello kitty|godzilla|alien xenomorph|predator|terminator|nsfw|nude|naked"
    r"|sexy|bikini|lingerie|gore|hentai|nazi|hitler|swastika)\b",
    re.I,
)
NAMELESS = re.compile(r"^(untitled|model|test|scene|object|mesh|final|project|sketchfab|new|\W|\d)*$|^[a-z0-9_]{1,4}$", re.I)
IDLE = set("the and for with from old new small big large sci scifi fantasy medieval by version set pack game part one two three high very free without".split())
# Tags that say how a model was made, not what it is.
HOW = set(
    "3d model low poly lowpoly low-poly high highpoly pbr game gameready game-ready asset assets gameasset gameassets blender blender3d maya "
    "3dsmax 3ds max zbrush substance substancepainter substance-painter painter unity unreal unrealengine ue4 textured texture textures render "
    "realistic free download freemodel prop props art artstation design digital cgi sketchfab modelling modeling model3d 3dmodel animation "
    "animated rigged photogrammetry scan 3dscan photoscan metashape agisoft realitycapture photoscanned handpainted hand-painted stylized "
    "gamedev gamedevelopment hardsurface hard-surface highres midpoly cinema4d c4d houdini marmoset subd subdivision vr ar mobile 3dcoat "
    "zbrushcentral polycam scaniverse trnio student school project university class assignment wip test noai".split()
)
PICTURE = re.compile(r"/models/[0-9a-f]{32}/thumbnails/([0-9a-f]{32})/([0-9a-f]{32}|\d+x\d+)\.(?:jpeg|jpg|png)$")
LICENCES = {"by": "by", "cc0": "cc0"}


def title_of(name):
    name = re.sub(r"[_|]+", " ", name)
    name = re.sub(r"\((?:free|download|low ?poly|game ?ready|pbr|textured|wip|updated?)[^)]*\)", " ", name, flags=re.I)
    name = re.sub(r"\b(free download|free model|download free|game ready|low[- ]?poly|pbr|3d model|textured)\b", " ", name, flags=re.I)
    return re.sub(r"\s+", " ", name).strip(" -–—.,!*~")[:56]


def caption_of(words):
    words = re.sub(r"\b(a|an|the) (3d|three-dimensional) (model|render(ing)?|representation|object)( of)?\b", " ", words, flags=re.I)
    words = re.sub(r"^(a|an|the)\s+", "", words.strip(), flags=re.I)
    return re.sub(r"\s+", " ", words).strip(" .")[:70]


def tags_of(tags, title):
    own = set(re.findall(r"[a-z0-9]+", title.lower()))
    plain = (tag.lower().strip() for tag in tags)
    return [tag for tag in plain if 3 <= len(tag) <= 22 and tag not in HOW and tag not in own and re.match(r"^[a-z0-9 \-]+$", tag)][:5]


def words_of(title):
    return set(re.findall(r"[a-z]{3,}", title.lower()))


def picture_of(thumbnails):
    """The folder and the file of the picture that is nearest to 448 wide."""
    found = []
    for image in thumbnails.get("images", []):
        match = PICTURE.search(image.get("url") or "")
        if match and (image.get("width") or 0) >= 200:
            found.append((abs(image["width"] - 448), match.group(1), match.group(2)))
    return min(found)[1:] if found else None


def usable(folder):
    """Every model that may be used and is worth it, the best first."""
    with open(folder / "annotated_800k.json", encoding="utf-8") as opened:
        judged = {one["UID"]: one for one in json.load(opened)}
    with open(folder / "captions.csv", encoding="utf-8", newline="") as opened:
        captions = {row[0]: row[1] for row in csv.reader(opened) if len(row) > 1}
    found = []
    for path in sorted((folder / "metadata").glob("000-*.json.gz")):
        with gzip.open(path, "rt", encoding="utf-8") as opened:
            models = json.load(opened)
        for uid, about in models.items():
            licence = LICENCES.get(about.get("license"))
            opinion = judged.get(uid, {})
            glb = (about.get("archives") or {}).get("glb") or {}
            title = title_of(about["name"])
            tags = [tag["name"] for tag in about.get("tags", [])]
            picture = picture_of(about.get("thumbnails") or {})
            faces, size = glb.get("faceCount") or 0, glb.get("size") or 0
            if (
                not licence
                or about.get("isAgeRestricted")
                or opinion.get("score", 0) < 2
                or not 60 <= faces <= 350_000
                or not 3_000 <= size <= 32_000_000
                or not picture
                or OWNED.search(f"{about['name']} {' '.join(tags)}")
                or NAMELESS.match(about["name"])
                or len(title) < 3
                or not re.search(r"[A-Za-z]{3}", title)
            ):
                continue
            likes, picked, scene = about.get("likeCount") or 0, bool(about.get("staffpickedAt")), opinion.get("is_scene") == "true"
            user = about.get("user") or {}
            found.append({
                "uid": uid,
                "part": int(path.name[4:7]),
                "title": title,
                "tags": tags_of(tags, title),
                "caption": caption_of(captions.get(uid, "")),
                "maker": user.get("displayName") or user.get("username") or "Unknown",
                "picture": picture,
                "cc0": licence == "cc0",
                "moves": bool(about.get("animationCount")),
                "scene": scene,
                "figure": opinion.get("is_figure") == "true",
                "several": opinion.get("is_multi_object") == "true",
                "fine": opinion["score"] == 3,
                "picked": picked,
                "likes": likes,
                "faces": faces,
                "size": size,
                "value": (opinion["score"] - 2) * 1.2 + math.log1p(likes) * 0.9 + picked * 2.5 - scene * 0.6 - (size > 15_000_000) * 0.4,
            })
    return sorted(found, key=lambda one: -one["value"])


def choose(models):
    """What people liked, and up to five of everything else that has a name."""
    taken = {one["uid"] for one in models if one["likes"] >= 9 or one["picked"] or (one["fine"] and one["likes"] >= 6)}
    there = Counter(word for one in models for word in words_of(one["title"]))
    counts = Counter(word for one in models if one["uid"] in taken for word in words_of(one["title"]))
    for one in models:
        words = words_of(one["title"])
        if one["uid"] in taken or one["scene"] or len(words) > 5:
            continue
        if any(there[word] >= 9 and counts[word] < 5 for word in words - IDLE):
            taken.add(one["uid"])
            counts.update(words)
    return [one for one in models if one["uid"] in taken]


def packed(models, made):
    makers = sorted({one["maker"] for one in models})
    number = {name: i for i, name in enumerate(makers)}
    sizes = sorted({one["picture"][1] for one in models if len(one["picture"][1]) != 32})
    lines, numbers = [], bytearray()
    for one in models:
        folder, file = one["picture"]
        hashed = len(file) == 32
        flags = [one["cc0"], one["moves"], one["scene"], one["figure"], hashed, one["fine"], one["picked"], one["several"]]
        numbers += bytes.fromhex(one["uid"] + folder) + (bytes.fromhex(file) if hashed else bytes([sizes.index(file)]) + bytes(15))
        numbers += bytes([
            one["part"],
            sum(flag << bit for bit, flag in enumerate(flags)),
            min(255, round(one["size"] / 131072)),
            min(255, round(math.log2(one["faces"]) * 12)),
            min(255, round(math.log2(one["likes"] + 1) * 20)),
        ])
        lines.append("\t".join([one["title"], ",".join(one["tags"]), one["caption"], str(number[one["maker"]])]).replace("\n", " "))
    head = {"made": made, "of": "Objaverse 1.0", "count": len(lines), "each": 53, "sizes": sizes, "makers": makers}
    words = "\n".join([json.dumps(head, ensure_ascii=False), *lines]).encode("utf-8")
    return gzip.compress(len(words).to_bytes(4, "little") + words + bytes(numbers), 9, mtime=0)


if __name__ == "__main__":
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    chosen = choose(usable(source))
    target.write_bytes(packed(chosen, "2027-01-01"))
    print(f"{len(chosen):,} models, {target.stat().st_size / 1e6:.1f} MB")
