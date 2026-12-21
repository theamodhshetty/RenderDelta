import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent

def call(path, cache, out, *args, check=True):
    r = subprocess.run([sys.executable,str(HERE/"render.py"),str(path),"--cache",str(cache),
                        "--output",str(out),*args],capture_output=True,text=True,check=check)
    return json.loads(r.stdout) if check else r

def frame_hash(path):
    # Compare only decoded pixel hashes, not encoded bytes or metadata.
    out = subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-f","framemd5","-"])
    return [l.split(b",")[-1].strip().decode() for l in out.splitlines() if not l.startswith(b"#")]

class TestLocalRender(unittest.TestCase):
    def test_end_to_end(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d)
            m=d/"scene.json"
            doc=json.loads((HERE/"demo.json").read_text())
            m.write_text(json.dumps(doc))
            cache=d/"cache"
            a=call(m,cache,d/"cold.mp4")
            self.assertEqual((a["rendered"],a["hits"]),(3,0))
            b=call(m,cache,d/"warm.mp4")
            self.assertEqual((b["rendered"],b["hits"]),(0,3))
            self.assertEqual(frame_hash(d/"cold.mp4"),frame_hash(d/"warm.mp4"))
            edited=copy.deepcopy(doc)
            edited["scenes"][2]["color"]="337755"
            m.write_text(json.dumps(edited))
            c=call(m,cache,d/"edited.mp4")
            self.assertEqual((c["rendered"],c["hits"]),(1,2))
            self.assertEqual([x["cache"] for x in c["scenes"]],["hit","hit","rendered"])
            baseline=call(m,d/"baseline-cache",d/"baseline.mp4")
            self.assertEqual(baseline["rendered"],3)
            edited_hash=frame_hash(d/"edited.mp4")
            self.assertEqual(edited_hash,frame_hash(d/"baseline.mp4"))
            original_hash=frame_hash(d/"cold.mp4")
            self.assertEqual(len(edited_hash),216)
            self.assertEqual(edited_hash[:144],original_hash[:144])
            self.assertNotEqual(edited_hash[144:],original_hash[144:])
            print("\nBENCHMARK "+json.dumps({k:v["total_seconds"] for k,v in
                  [("cold",a),("warm",b),("one_scene_change",c),("full_baseline",baseline)]}))
            # Corrupted cache entry must rerender; current output remains correct.
            bad=cache/(c["scenes"][1]["key"]+".mp4")
            bad.write_bytes(b"invalid")
            restored=call(m,cache,d/"restored.mp4")
            self.assertEqual((restored["rendered"],restored["hits"]),(1,2))
            self.assertEqual(frame_hash(d/"restored.mp4"),edited_hash)
            # Invalid manifest and untrusted command must fail without replacing output.
            invalid=copy.deepcopy(edited)
            invalid["scenes"][0]["frames"]=0
            m.write_text(json.dumps(invalid))
            self.assertNotEqual(call(m,cache,d/"edited.mp4",check=False).returncode,0)
            self.assertEqual(frame_hash(d/"edited.mp4"),edited_hash)
            invalid["scenes"][0]={"id":"intro","frames":72,"kind":"external",
                                   "argv":["nonexistent-command","{output}"],"deps":[]}
            m.write_text(json.dumps(invalid))
            self.assertIn("external renderers disabled",call(m,cache,d/"edited.mp4",check=False).stderr)

    def test_asset_invalidation(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d)
            img=d/"sample.ppm"
            img.write_bytes(b"P6\n32 32\n255\n"+bytes([100,40,150])*1024)
            # Use a PNG because image2 loop behavior is reliable across FFmpeg builds.
            subprocess.run(["ffmpeg","-v","error","-i",str(img),"-frames:v","1",str(d/"sample.png")],check=True)
            m=d/"m.json"
            m.write_text(json.dumps({"video":{"width":64,"height":64,"fps":12},"scenes":[
                {"id":"image","frames":12,"kind":"image","source":"sample.png"}]}))
            a=call(m,d/"cache",d/"a.mp4")
            img.write_bytes(b"P6\n32 32\n255\n"+bytes([150,40,100])*1024)
            subprocess.run(["ffmpeg","-v","error","-y","-i",str(img),"-frames:v","1",str(d/"sample.png")],check=True)
            b=call(m,d/"cache",d/"b.mp4")
            self.assertEqual(b["rendered"],1)
            self.assertNotEqual(a["scenes"][0]["key"],b["scenes"][0]["key"])
            self.assertNotEqual(frame_hash(d/"a.mp4"),frame_hash(d/"b.mp4"))

    def test_trusted_external_and_dependency_change(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d)
            script=d/"local_renderer.py"
            script.write_text("""import subprocess, sys
from pathlib import Path
color=Path("color.txt").read_text().strip()
subprocess.run(["ffmpeg","-v","error","-y","-f","lavfi","-i","color=c=0x"+color+":s=64x64:r=12","-frames:v","12","-c:v","libx264","-pix_fmt","yuv420p",sys.argv[1]],check=True)
""")
            (d/"color.txt").write_text("B01020")
            m=d/"m.json"
            m.write_text(json.dumps({"video":{"width":64,"height":64,"fps":12},"scenes":[
                {"id":"custom","frames":12,"kind":"external","argv":[sys.executable,"local_renderer.py","{output}"],"deps":["local_renderer.py","color.txt"]}]}))
            a=call(m,d/"cache",d/"a.mp4","--allow-external")
            b=call(m,d/"cache",d/"b.mp4","--allow-external")
            self.assertEqual((a["rendered"],b["hits"]),(1,1))
            self.assertEqual(frame_hash(d/"a.mp4"),frame_hash(d/"b.mp4"))
            (d/"color.txt").write_text("20B010")
            c=call(m,d/"cache",d/"c.mp4","--allow-external")
            self.assertEqual(c["rendered"],1)
            self.assertNotEqual(frame_hash(d/"a.mp4"),frame_hash(d/"c.mp4"))

    def test_short_external_scene_preserves_output(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d)
            m,cache,out=d/"m.json",d/"cache",d/"out.mp4"
            source=d/"scene.rgb"
            frames=[bytes([20*i,40,150])*(64*64) for i in range(12)]
            scene={"id":"custom","kind":"external","frames":12,"deps":["scene.rgb"],
                   "argv":["ffmpeg","-v","error","-nostdin","-f","rawvideo","-pixel_format","rgb24",
                           "-video_size","64x64","-framerate","{fps}","-i","scene.rgb",
                           "-c:v","libx264","-pix_fmt","yuv420p","{output}"]}
            m.write_text(json.dumps({"video":{"width":64,"height":64,"fps":12},"scenes":[scene]}))
            source.write_bytes(b"".join(frames))
            call(m,cache,out,"--allow-external")
            original_frames=frame_hash(out)
            self.assertEqual(len(original_frames),12)
            original=out.read_bytes()

            # Drop one whole frame so the adapter emits a decodable but short video.
            source.write_bytes(b"".join(frames[:-1]))
            failed=call(m,cache,out,"--allow-external",check=False)
            self.assertEqual(failed.returncode,1)
            self.assertIn("wrong frame count",failed.stderr)
            self.assertEqual(out.read_bytes(),original)

            source.write_bytes(b"".join(frames))
            restored=call(m,cache,out,"--allow-external")
            self.assertEqual(restored["hits"],1)
            call(m,d/"clean-cache",d/"clean.mp4","--allow-external")
            self.assertEqual(frame_hash(out),original_frames)
            self.assertEqual(frame_hash(d/"clean.mp4"),original_frames)

if __name__=="__main__":
    unittest.main()
