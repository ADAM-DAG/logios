"""Small FLEURS smoke test. Run samples.py first."""
import re
import subprocess
import sys
import time
from worker import load, transcribe, ROOT


def words(s):
    return re.findall(r'\w+', s.lower())


def errors(ref, hyp):
    row = list(range(len(hyp)+1))
    for a in ref:
        new = [row[0]+1]
        for j, b in enumerate(hyp):
            new.append(min(row[j]+(a != b), row[j+1]+1, new[-1]+1))
        row = new
    return row[-1]


t = time.monotonic()
engine = load(sys.argv[1])
print('Load', round(time.monotonic()-t, 3))
for lang in ['nl', 'el', 'en']:
    total = wrong = 0
    for i in range(4):
        path = ROOT/'samples'/(lang+str(i))
        ref = words(path.with_suffix('.txt').read_text())
        data = path.with_suffix('.wav').read_bytes()
        t = time.monotonic()
        result = transcribe(engine, data, 'auto', 'clean')
        wrong += errors(ref, words(result['text']))
        total += len(ref)
        print(path.name, round(time.monotonic()-t, 3), result['text'][:48])
    print(lang, wrong, '/', total)
subprocess.run(['nvidia-smi','--query-compute-apps=used_memory','--format=csv'])
