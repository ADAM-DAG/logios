import json
from urllib.request import urlopen
from pathlib import Path
out = Path.home()/'.local/share/logios-dictation/samples'
out.mkdir(exist_ok=True)
for locale in ['nl_nl','el_gr','en_us']:
    rows = json.load(urlopen('https://datasets-server.huggingface.co/first-rows?dataset=google%2Ffleurs&config='+locale+'&split='+('test' if locale=='nl_nl' else 'validation')))['rows']
    for i, item in enumerate(rows[:4]):
        row=item['row']
        path=out/(locale[:2]+str(i))
        path.with_suffix('.wav').write_bytes(urlopen(row['audio'][0]['src']).read())
        path.with_suffix('.txt').write_text(row['transcription'])
        print(path.name)
