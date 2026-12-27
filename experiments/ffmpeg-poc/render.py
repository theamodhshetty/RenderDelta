#!/usr/bin/env python3
"""Local scene cache and MP4 assembler. Python stdlib + ffmpeg/ffprobe."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
from fractions import Fraction

VERSION = 1
HEX = re.compile(r"^[0-9a-fA-F]{6}$")

def run(argv, *, cwd=None):
    return subprocess.check_output([str(x) for x in argv], stderr=subprocess.PIPE, cwd=cwd)

def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def hash_json(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=False, allow_nan=False).encode()).hexdigest()

def require(condition, msg):
    if not condition:
        raise ValueError(msg)

def fields(obj, allowed, required):
    require(isinstance(obj, dict), "expected object")
    require(required <= set(obj) <= allowed, f"invalid keys: {set(obj)}; required {required}")

def int_range(n, min_, max_, field):
    require(type(n) is int and min_ <= n <= max_, f"invalid {field}")
    return n

def load_manifest(path, allow_external):
    root = path.resolve().parent
    doc = json.loads(path.read_text())
    fields(doc, {"video", "scenes"}, {"video", "scenes"})
    v = doc["video"]
    fields(v, {"width", "height", "fps"}, {"width", "height", "fps"})
    for k in ["width", "height"]:
        int_range(v[k], 2, 8192, k)
        require(v[k] % 2 == 0, f"{k} must be even")
    int_range(v["fps"], 1, 120, "fps")
    require(isinstance(doc["scenes"], list) and doc["scenes"], "scenes must be nonempty")
    seen = set()
    for s in doc["scenes"]:
        fields(s, {"id","frames","kind","color","source","argv","deps"}, {"id","frames","kind"})
        require(isinstance(s["id"], str) and re.fullmatch(r"[a-zA-Z0-9_-]+", s["id"]), "invalid scene id")
        require(s["id"] not in seen, "duplicate scene id")
        seen.add(s["id"])
        int_range(s["frames"], 1, 216000, "frames")
        kind = s["kind"]
        if kind == "color":
            fields(s, {"id","frames","kind","color"}, {"id","frames","kind","color"})
            require(isinstance(s["color"], str) and HEX.fullmatch(s["color"]), "color must be six hex digits")
        elif kind == "testsrc":
            fields(s, {"id","frames","kind"}, {"id","frames","kind"})
        elif kind == "image":
            fields(s, {"id","frames","kind","source"}, {"id","frames","kind","source"})
            local_file(root, s["source"])
        elif kind == "external":
            fields(s, {"id","frames","kind","argv","deps"}, {"id","frames","kind","argv","deps"})
            require(allow_external, "external renderers disabled; use --allow-external ONLY for trusted manifests")
            require(isinstance(s["argv"], list) and s["argv"] and all(isinstance(a,str) and a for a in s["argv"]), "argv must be list of strings")
            require(s["argv"].count("{output}") == 1, "argv requires exactly one {output} argument")
            require(isinstance(s["deps"], list) and s["deps"] and all(isinstance(a,str) for a in s["deps"]), "external renderers must declare dependencies")
            for p in s["deps"]:
                local_file(root,p)
        else:
            raise ValueError(f"unknown scene kind {kind}")
    return doc, root

def local_file(root, relative):
    require(isinstance(relative,str) and not Path(relative).is_absolute(), "dependency must be relative")
    p = (root / relative).resolve()
    require(p.is_relative_to(root) and p.is_file(), f"missing or nonlocal dependency {relative}")
    return p

def executable(name, root=None):
    if "/" in name:
        p = (root / name).resolve() if root and not Path(name).is_absolute() else Path(name).resolve()
        require(p.is_file(), f"executable missing: {name}")
        return str(p)
    p = shutil.which(name)
    require(p is not None, f"executable missing: {name}")
    return str(Path(p).resolve())

def signature(path, v, frames, ffprobe, decode=False):
    info = json.loads(run([ffprobe, "-v", "error"] + (["-count_frames"] if decode else []) + ["-show_streams", "-show_data", "-of", "json", path]))
    streams = info["streams"]
    require(len(streams) == 1, f"silent-video contract: exactly one stream required: {path}")
    s = streams[0]
    for k,x in {"codec_type":"video","codec_name":"h264","width":v["width"],"height":v["height"],
                "pix_fmt":"yuv420p","has_b_frames":0}.items():
        require(s.get(k)==x, f"{path}: {k} is {s.get(k)}, expected {x}")
    require(Fraction(s["avg_frame_rate"]) == v["fps"], f"incorrect frame rate: {path}")
    require(Fraction(s["time_base"]) == Fraction(1, v["fps"] * 1000), "unexpected time base")
    require(int(s["nb_read_frames"] if decode else s["nb_frames"]) == frames, f"wrong frame count: {path}")
    require(int(s["duration_ts"]) == frames * 1000, f"wrong duration: {path}")
    return {k:s.get(k) for k in ["codec_name","width","height","pix_fmt","profile","level","time_base",
                                 "sample_aspect_ratio","extradata","color_space","color_range","color_primaries","color_transfer"]}

def scene_inputs(s, root):
    files = []
    if s["kind"] == "image":
        files.append(s["source"])
    if s["kind"] == "external":
        files.extend(s["deps"])
    hashes = {p:sha(local_file(root,p)) for p in sorted(set(files))}
    if s["kind"] == "external":
        cmd = executable(s["argv"][0], root)
        hashes["executable"] = sha(cmd)
    return hashes

def render_scene(s,v,root,out,ffmpeg,ffprobe):
    size = f'{v["width"]}x{v["height"]}'
    fps = str(v["fps"])
    base = [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y"]
    kind = s["kind"]
    with tempfile.TemporaryDirectory(prefix="scene-source-") as d:
        if kind == "color":
            src = ["-f","lavfi","-i",f'color=c=0x{s["color"]}:s={size}:r={fps}']
        elif kind == "testsrc":
            src = ["-f","lavfi","-i",f"testsrc2=size={size}:rate={fps}"]
        elif kind == "image":
            src = ["-loop","1","-framerate",fps,"-i",str(local_file(root,s["source"]))]
        else:
            source = Path(d)/"source.mp4"
            argv = [executable(s["argv"][0],root)] + [
                {"{output}":str(source),"{frames}":str(s["frames"]),"{fps}":fps,
                 "{width}":str(v["width"]),"{height}":str(v["height"])}.get(a,a)
                for a in s["argv"][1:]]
            subprocess.run(argv,cwd=root,check=True)
            require(source.is_file(), "external renderer did not generate source.mp4")
            streams = json.loads(run([ffprobe,"-v","error","-show_streams","-of","json",source]))["streams"]
            require(len(streams)==1 and streams[0]["codec_type"]=="video", "external renderer must output one silent video stream")
            src = ["-i", str(source)]
        # Normalize all chunks, do not pad insufficient frames. No B-frames, fixed
        # timescale and closed GOP simplify exact stream-copy concatenation.
        run(base+src+["-map","0:v:0","-an","-sn","-dn","-map_metadata","-1",
            "-vf",f"fps={fps},scale={size.replace('x',':')},setsar=1,format=yuv420p",
            "-frames:v",str(s["frames"]),"-c:v","libx264","-preset","fast","-crf","18",
            "-threads","2","-bf","0","-g",str(v["fps"]*2),"-sc_threshold","0",
            "-video_track_timescale",str(v["fps"]*1000),"-movflags","+faststart",out])
    signature(out,v,s["frames"],ffprobe,decode=True)

def atomic_temp(parent, suffix):
    fd, name = tempfile.mkstemp(prefix=".working-",suffix=suffix,dir=parent)
    os.close(fd)
    return Path(name)

def render(manifest, cache, output, allow_external=False, force=False):
    start = time.perf_counter()
    doc, root = load_manifest(manifest,allow_external)
    v = doc["video"]
    ffmpeg, probe = executable("ffmpeg"), executable("ffprobe")
    tool_id = {"version": VERSION, "renderer_sha": sha(Path(__file__)),
               "ffmpeg": run([ffmpeg,"-version"]).decode(),
               "ffprobe": run([probe,"-version"]).decode(),
               "ffmpeg_binary":sha(ffmpeg), "ffprobe_binary":sha(probe)}
    cache.mkdir(parents=True,exist_ok=True)
    output.parent.mkdir(parents=True,exist_ok=True)
    require(not output.is_relative_to(cache), "output must not live inside cache")
    details, chunks, sig = [], [], None
    for s in doc["scenes"]:
        before = time.perf_counter()
        deps = scene_inputs(s,root)
        key = hash_json({"tool":tool_id,"video":v,"scene":s,"deps":deps})
        chunk = cache/(key+".mp4")
        metadata = cache/(key+".json")
        hit = False
        if not force and chunk.is_file() and metadata.is_file():
            try:
                record=json.loads(metadata.read_text())
                require(record=={"key":key,"sha256":sha(chunk)}, "cache checksum mismatch")
                current = signature(chunk,v,s["frames"],probe)
                hit=True
            except (ValueError,OSError,KeyError,subprocess.CalledProcessError):
                hit=False
        if not hit:
            temp = atomic_temp(cache,".mp4")
            meta = atomic_temp(cache,".json")
            try:
                render_scene(s,v,root,temp,ffmpeg,probe)
                require(scene_inputs(s,root)==deps,"scene dependencies changed during render")
                meta.write_text(json.dumps({"key":key,"sha256":sha(temp)}))
                os.replace(temp,chunk)
                os.replace(meta,metadata)
            finally:
                temp.unlink(missing_ok=True)
                meta.unlink(missing_ok=True)
        if not hit:
            current = signature(chunk,v,s["frames"],probe)
        require(sig is None or sig==current, f"incompatible encoded scene: {s['id']}")
        sig = current
        chunks.append(chunk)
        details.append({"id":s["id"],"key":key,"cache":"hit" if hit else "rendered",
                        "seconds":round(time.perf_counter()-before,3)})
    # Whole output is assembled to a temporary sibling, validated, then published.
    # Concatenation paths are fixed hex names, relative to the cache directory.
    listpath = atomic_temp(cache,".ffconcat")
    tmpout = atomic_temp(output.parent,".mp4")
    try:
        listpath.write_text("ffconcat version 1.0\n"+"".join(f"file {c.name}\n" for c in chunks))
        t=time.perf_counter()
        # FFmpeg resolves relative concat entries as URLs. A literal # in the
        # absolute list path can be interpreted as a fragment and discard the
        # cache directory. Start inside the cache and pass only the safe name.
        run([ffmpeg,"-hide_banner","-loglevel","error","-nostdin","-y","-f","concat","-safe","1",
             "-i",listpath.name,"-map","0:v:0","-c","copy","-map_metadata","-1",
             "-video_track_timescale",str(v["fps"]*1000),"-movflags","+faststart",tmpout.absolute()],cwd=cache)
        signature(tmpout,v,sum(s["frames"] for s in doc["scenes"]),probe,decode=True)
        os.replace(tmpout,output)
    finally:
        listpath.unlink(missing_ok=True)
        tmpout.unlink(missing_ok=True)
    return {"output":str(output),"scenes":details,"frames":sum(s["frames"] for s in doc["scenes"]),
            "rendered":sum(x["cache"]=="rendered" for x in details),"hits":sum(x["cache"]=="hit" for x in details),
            "assemble_seconds":round(time.perf_counter()-t,3),"total_seconds":round(time.perf_counter()-start,3)}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifest",type=Path)
    p.add_argument("--cache",type=Path,default=Path(".scene-cache"))
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--allow-external",action="store_true")
    p.add_argument("--force",action="store_true")
    args=p.parse_args()
    try:
        result=render(args.manifest.resolve(),args.cache.resolve(),args.output.resolve(),args.allow_external,args.force)
        print(json.dumps(result,indent=2))
    except (OSError,ValueError,KeyError,subprocess.CalledProcessError) as e:
        p.exit(1,f"render failed: {e}\n"+(e.stderr.decode(errors="replace") if getattr(e,"stderr",None) else ""))
if __name__=="__main__":
    main()
