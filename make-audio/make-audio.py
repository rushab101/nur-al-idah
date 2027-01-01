"""Records every distinct word of both parts into ../audio (only the ones missing).
Usage: python make-audio.py <ar_JO-clartts-medium.onnx>     Needs: piper-tts, lameenc"""
import json,sys,time
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).parent)); sys.stdout.reconfigure(encoding='utf-8')
from say import phonemes
ROOT=Path(__file__).resolve().parent.parent; OUT=ROOT/'audio'
FILES=['nur-al-idah-tahara.json','nur-al-idah-part2.json']
def all_words():
    parts=[json.loads((ROOT/f).read_text('utf-8')) for f in FILES]
    return list(dict.fromkeys(t['ar'] for d in parts for s in d['sections'] for x in s['sentences'] for t in x['words'] if t['word']))
def name(w):                      # FNV-1a, same as audioName() in app.js
    h=0x811c9dc5
    for b in w.encode('utf-8'): h=((h^b)*0x01000193)&0xffffffff
    return f'{h:08x}'
def main():
    import lameenc
    from piper_tts import PiperVoice,SynthesisConfig
    v=PiperVoice.load(sys.argv[1]); v.use_tashkeel=False; sr=v.config.sample_rate
    words=all_words()
    names={w:name(w) for w in words}; assert len(set(names.values()))==len(words),'name clash'
    OUT.mkdir(exist_ok=True)
    def rec(w):
        f=OUT/(names[w]+'.mp3')
        if f.exists(): return None
        p=phonemes(w,v.phonemize)
        r=v.phoneme_ids_to_audio(v.phonemes_to_ids(list(p)+['.']),SynthesisConfig(length_scale=1.15,noise_w_scale=0.1))
        a=np.asarray(r[0] if isinstance(r,tuple) else r,dtype=np.float32).ravel()
        loud=np.flatnonzero(np.abs(a)>0.015*np.abs(a).max())
        a=a[max(0,loud[0]-int(.03*sr)):loud[-1]+int(.08*sr)]
        n=int(.02*sr); a[-n:]*=np.linspace(1,0,n); a=a*(0.85/np.abs(a).max())
        e=lameenc.Encoder(); e.set_bit_rate(48); e.set_in_sample_rate(sr); e.set_channels(1); e.set_quality(2); e.silence()
        f.write_bytes(bytes(e.encode((a*32767).astype('<i2').tobytes())+e.flush()))
        return w,p,len(a)/sr
    t=time.time(); done=[r for r in map(rec,words) if r]
    print(f'{len(done)} recorded, {len(words)} words, {time.time()-t:.0f}s')
    return done
if __name__=='__main__': main()
