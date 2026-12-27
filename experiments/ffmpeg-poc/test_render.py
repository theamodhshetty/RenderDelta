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

    def test_concat_with_literal_hash_in_cache_path(self):
        # FFmpeg treats the hash in an absolute concat list path as a URL
        # fragment. Exercise the actual CLI in a disposable local project.
        with tempfile.TemporaryDirectory(prefix="Café # 東京 ") as d:
            d=Path(d)
            m,cache=d/"m.json",d/"cache # clips"
            doc={"video":{"width":64,"height":64,"fps":12},"scenes":[
                {"id":"a","frames":12,"kind":"color","color":"FF8833"},
                {"id":"b","frames":12,"kind":"color","color":"337755"}]}
            m.write_text(json.dumps(doc))
            a=call(m,cache,d/"cold.mp4")
            b=call(m,cache,d/"warm.mp4")
            self.assertEqual((a["rendered"],a["hits"]),(2,0))
            self.assertEqual((b["rendered"],b["hits"]),(0,2))
            original=frame_hash(d/"cold.mp4")
            self.assertEqual(len(original),24)
            self.assertEqual(original,frame_hash(d/"warm.mp4"))
            doc["scenes"][1]["color"]="224488"
            m.write_text(json.dumps(doc))
            c=call(m,cache,d/"edited.mp4")
            self.assertEqual((c["rendered"],c["hits"]),(1,1))
            call(m,d/"fresh # cache",d/"fresh.mp4")
            edited=frame_hash(d/"edited.mp4")
            self.assertEqual(edited,frame_hash(d/"fresh.mp4"))
            self.assertEqual(edited[:12],original[:12])
            self.assertNotEqual(edited[12:],original[12:])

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

if __name__=="__main__":
    unittest.main()
