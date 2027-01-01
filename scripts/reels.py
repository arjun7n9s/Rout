"""Makes resources/motion/reels.txt, the catalogue of the film sounds of the USC Optical Sound Effects Library.

Craig Smith saved them: effects that sound editors in Hollywood recorded from the thirties to the nineties. The Internet
Archive has them on 179 shelves, all under CC0: https://archive.org/details/usc-sound-effect-archive

    python scripts/reels.py resources/motion/reels.txt

A line for each shelf ("# SSE_Library_CLOCKS"), then one for each recording on it: its name and its length in seconds.
"""

import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

AGENT = {"User-Agent": "Rout (https://github.com/arjun7n9s/Rout)"}


def asked(address):
    """An answer of the Internet Archive, with some patience."""
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(address, headers=AGENT), timeout=60) as answer:
                return json.load(answer)
        except OSError:
            time.sleep(3 + attempt * 4)
    raise SystemExit(f"No answer from {address}")


def seconds_of(length):
    """"00:37" or "36.69"."""
    total = 0.0
    for part in str(length or 0).split(":"):
        total = total * 60 + float(part)
    return total


def shelf(name):
    """What is on a shelf: each recording is there as FLAC and as MP3, and one of them knows its length."""
    lengths = {}
    for file in asked(f"https://archive.org/metadata/{name}")["files"]:
        stem, _, ending = file["name"].rpartition(".")
        if ending.lower() == "flac":
            lengths[stem] = seconds_of(file.get("length"))
    return [f"# {name}", *(f"{stem}\t{length:.1f}" for stem, length in sorted(lengths.items()) if length >= 0.1)]


def main(target):
    """Asks for the list of shelves, then for each of them."""
    wanted = urllib.parse.urlencode({"q": "collection:usc-sound-effect-archive AND licenseurl:*zero*", "fl[]": "identifier", "rows": 1000, "output": "json"})
    names = sorted(one["identifier"] for one in asked(f"https://archive.org/advancedsearch.php?{wanted}")["response"]["docs"])
    with ThreadPoolExecutor(6) as pool:
        shelves = list(pool.map(shelf, [name for name in names if not name.startswith("sound-effect-libraries")]))
    Path(target).write_text("\n".join(line for lines in shelves for line in lines) + "\n", encoding="utf-8", newline="\n")
    print(len(shelves), "shelves,", sum(len(lines) - 1 for lines in shelves), "recordings")


if __name__ == "__main__":
    main(sys.argv[1])
