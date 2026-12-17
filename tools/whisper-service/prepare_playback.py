"""Build a seekable MP4 from the matching Bilibili video and audio streams."""
from pathlib import Path
import os
import re
import subprocess
import sys
import tempfile
import imageio_ffmpeg

def prepare(key):
    if not re.fullmatch(r"BV[a-zA-Z0-9]{10}-[1-9][0-9]{0,3}", key):
        raise ValueError("invalid video id")
    bv, page = key.split("-")
    folder = Path("data/playback").resolve()
    folder.mkdir(exist_ok=True)
    dest = folder / (key + ".mp4")
    if dest.exists():
        return
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        work = Path(tmp)
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        subprocess.run([sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-playlist",
            "--quiet", "--no-warnings", "--max-filesize", "180M", "--retries", "1",
            "-f", "bv[vcodec^=avc][height<=1080]/bv[vcodec^=avc][width<=1080],ba[ext=m4a]",
            "-o", str(work / "%(ext)s.%(ext)s"), f"https://www.bilibili.com/video/{bv}/?p={page}"],
            check=True, timeout=125)
        subprocess.run([ffmpeg, "-loglevel", "error", "-i", str(work/"mp4.mp4"), "-i", str(work/"m4a.m4a"),
            "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart",
            str(work/"ready.mp4")], check=True, timeout=30)
        os.replace(work/"ready.mp4", dest)

if __name__ == "__main__":
    prepare(sys.argv[1])
