"""Bring Mutopia piano scores into the repo as MusicXML.

Run by hand, like scripts/fetch-sourced.ts, and for the same reason: vendored
files are committed, so the build stays offline and an upstream change can never
break CI. Needs music21, which is not a project dependency because nothing at
runtime uses it:

    python3 -m venv .venv && .venv/bin/pip install music21
    .venv/bin/python scripts/convert-mutopia.py

Mutopia publishes LilyPond, PDF and MIDI, but no MusicXML. The notation
therefore comes from the MIDI, which carries pitch, duration, key and time
signature but no engraving — good enough for simple teaching repertoire with
plain rhythms, and visibly not good enough for anything with complex voicing, so
every converted score is checked by eye before it is committed.

The licence and the typesetter's name come from the LilyPond header rather than
the MIDI, because the MIDI has nowhere to put them. Mutopia's typesetters place
their work in the public domain explicitly, and this refuses anything that
doesn't say so.
"""

from __future__ import annotations

import io
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

from music21 import converter

OUT = Path("src/score/vendor")
FTP = "https://www.mutopiaproject.org/ftp"

# id -> (mutopia path, midi file inside the zip)
#
# LilyPond names the first movement after the file itself and suffixes the rest,
# so `-1` is the second movement, not the first. Checked by key and metre rather
# than assumed: 38 bars in C alla breve is the Spiritoso, 26 in F 3/4 the
# Andante, 70 in C 3/8 the Vivace.
PIECES = {
    "clementi-op36-no1-i": ("ClementiM/O36/sonatina-1", "sonatina-1.mid"),
    "clementi-op36-no1-ii": ("ClementiM/O36/sonatina-1", "sonatina-1-1.mid"),
    "clementi-op36-no1-iii": ("ClementiM/O36/sonatina-1", "sonatina-1-2.mid"),
}


def fetch(url: str) -> bytes:
    return urllib.request.urlopen(url, timeout=60).read()


def header(ly: str, field: str) -> str:
    m = re.search(rf'^\s*{field}\s*=\s*"([^"]*)"', ly, re.M)
    return m.group(1).strip() if m else ""


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)

    for score_id, (path, midi_name) in PIECES.items():
        base = f"{FTP}/{path}"
        slug = path.rsplit("/", 1)[-1]
        ly = fetch(f"{base}/{slug}.ly").decode("utf-8", "replace")

        # The typesetter's own words. Refuse anything that isn't a clear grant.
        if "public domain" not in ly.lower():
            print(f"  SKIP {score_id}: no public-domain statement in the LilyPond source")
            continue

        typesetter = header(ly, "maintainer") or "unknown typesetter"
        title = header(ly, "mutopiatitle") or score_id
        composer = header(ly, "composer") or header(ly, "mutopiacomposer")

        zf = zipfile.ZipFile(io.BytesIO(fetch(f"{base}/{slug}-mids.zip")))
        with zf.open(midi_name) as fh:
            score = converter.parse(fh.read(), format="midi")

        xml = score.write("musicxml")
        text = Path(xml).read_text()

        # Record where it came from inside the file itself, so provenance
        # survives being copied around.
        rights = (
            f"Public domain — typeset by {typesetter} for the Mutopia Project, "
            "placed in the public domain by the typesetter"
        )
        text = text.replace(
            "<identification>",
            f"<identification><rights>{rights}</rights>",
            1,
        )

        (OUT / f"{score_id}.musicxml").write_text(text)
        bars = len(score.parts[0].getElementsByClass("Measure"))
        print(f"  {score_id}: {title} — {bars} bars, typeset by {typesetter}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
