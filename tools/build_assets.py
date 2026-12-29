"""Builds the web version's assets from the masters in ../source (copied from the desktop game, 2026-12-29).

Pictures: the muncher pictures have white backgrounds; the white that touches the edge is made transparent (the same
flood fill the desktop game does when it loads them), then they are shrunk to a web-friendly size.

Sounds: every WAV becomes an MP3, about a tenth of the size. The two music loops need care, because an MP3 encoder adds
a little silence at the start and end, which would put a gap in the loop. So each loop is written with a second of
itself wrapped round on either side (the end of the loop before the start, the start after the end); the page plays
exactly one loop's length from a second in, and because the music either side of that window is the loop's own
continuation, any small shift from the encoder still lands on seamless audio. loops.json gives the page the window.

Run:  python tools\\build_assets.py     (from the manic_muncher_web folder; reads ..\\manic_muncher)
Needs Pillow, numpy, scipy, and MSYS2's ffmpeg at C:\\msys64\\ucrt64\\bin\\ffmpeg.exe
"""
import json
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
GAME = os.path.join(WEB, "source")   # the masters (WAVs, full-size pictures); copied from the desktop game 2026-12-29
FFMPEG = r"C:\msys64\ucrt64\bin\ffmpeg.exe"
IMG_OUT = os.path.join(WEB, "assets", "img")
SND_OUT = os.path.join(WEB, "assets", "audio")

SPRITES = {   # web name: desktop file (up has no closed-mouth picture, so both use the one)
    "up": "Meshy_AI_muncher_facing_up.png",
    "down_open": "Meshy_AI_muncher_facing_down.png",
    "down": "Meshy_AI_muncher_down_closed.png",
    "left_open": "Meshy_AI_muncher_facing_left.png",
    "left": "Meshy_AI_muncher_left_closed.png",
    "right_open": "Meshy_AI_muncher_facing_right.png",
    "right": "Meshy_AI_muncher_right_closed.png",
}
LOOPS = {"menu_tune", "game_medley"}
PAD_S = 1.0


def clear_white(img):
    """White that touches the picture's edge becomes transparent (within 30 of pure white, as the game does)."""
    a = np.array(img.convert("RGBA"))
    near_white = np.all(np.abs(a[:, :, :3].astype(int) - 255) < 30, axis=2)
    labels, _ = ndimage.label(near_white)
    edge = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))) - {0}
    a[np.isin(labels, list(edge)), 3] = 0
    return Image.fromarray(a)


def picture(src, name, size, crop=False):
    img = clear_white(Image.open(src))
    if crop:                       # trim the empty margins, so it centres where it is drawn
        img = img.crop(img.getbbox())
    if size:
        img.thumbnail((size, size), Image.LANCZOS)
    img.save(os.path.join(IMG_OUT, name + ".png"), optimize=True)
    print(f"  {name}.png  {img.size[0]}x{img.size[1]}")


def read_wav(path):
    with wave.open(path) as w:
        sr, ch = w.getframerate(), w.getnchannels()
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, ch)
    return sr, x


def mp3(path_in, path_out, bitrate, mono):
    args = [FFMPEG, "-y", "-loglevel", "error", "-i", path_in, "-codec:a", "libmp3lame", "-b:a", bitrate]
    if mono:
        args += ["-ac", "1"]
    subprocess.run(args + [path_out], check=True)


def is_loop(wav_path):
    """True if CABAL's score beside the WAV (<name>.notes.json, written by make_sound) says it loops.
    The older sounds have no score, so LOOPS still names those."""
    notes = wav_path[:-4] + ".notes.json"
    try:
        with open(notes, encoding="utf-8") as fh:
            return json.load(fh).get("loop") is True
    except (OSError, ValueError, AttributeError):
        return False


def sounds():
    loops = {}
    src_dir = os.path.join(GAME, "muncher sounds")
    for f in sorted(os.listdir(src_dir)):
        if not f.endswith(".wav") or f == "main_tune_single.wav":   # the old single tune is part of the medley now
            continue
        name = f[:-4]
        src = os.path.join(src_dir, f)
        out = os.path.join(SND_OUT, name + ".mp3")
        if name in LOOPS or is_loop(src):
            sr, x = read_wav(src)
            pad = int(PAD_S * sr)
            wrapped = np.concatenate([x[-pad:], x, x[:pad]])
            with tempfile.TemporaryDirectory() as tmp:
                tmp_wav = os.path.join(tmp, "loop.wav")
                with wave.open(tmp_wav, "wb") as w:
                    w.setnchannels(x.shape[1]); w.setsampwidth(2); w.setframerate(sr)
                    w.writeframes(wrapped.astype("<i2").tobytes())
                mp3(tmp_wav, out, "128k", mono=False)
            loops[name] = {"start": PAD_S, "length": len(x) / sr}
        else:
            music = name in ("game_over", "high_score", "round_clear", "ready_go")
            mp3(src, out, "112k" if music else "96k", mono=not music)
        print(f"  {name}.mp3  {os.path.getsize(out) // 1024} KB")
    with open(os.path.join(SND_OUT, "loops.json"), "w") as fh:
        json.dump(loops, fh, indent=2)


if __name__ == "__main__":
    os.makedirs(IMG_OUT, exist_ok=True)
    os.makedirs(SND_OUT, exist_ok=True)
    print("pictures:")
    for name, f in SPRITES.items():
        picture(os.path.join(GAME, "muncher images", f), name, 256)
    picture(os.path.join(GAME, "muncher images", "manic_munchers_title.png"), "title", None)
    picture(os.path.join(GAME, "muncher images", "Meshy_AI_title_muncher_left_title_clear.png"), "title_left", 400)
    picture(os.path.join(GAME, "muncher images", "Meshy_AI_title_muncher_right_title_clear.png"), "title_right", 400)
    picture(os.path.join(GAME, "game_over.png"), "game_over", 1400, crop=True)
    print("sounds:")
    sounds()
