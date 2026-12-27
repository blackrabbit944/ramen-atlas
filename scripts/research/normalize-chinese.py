import json, re, sys
from opencc import OpenCC

converter = OpenCC('t2s')
data = json.load(sys.stdin)

def simplify(text):
    protected = []
    def keep(match):
        protected.append(match.group(0))
        return f'__JAPANESE_{len(protected)-1}__'
    text = re.sub(r'「[^」]*[ぁ-んァ-ヶ][^」]*」', keep, text)
    text = converter.convert(text)
    for i, original in enumerate(protected):
        text = text.replace(f'__JAPANESE_{i}__', original)
    return text

for field in ('intro', 'long'):
    data[field]['zh'] = simplify(data[field]['zh'])
for link in data['links']:
    for field in ('title', 'description'):
        link[field]['zh'] = simplify(link[field]['zh'])
json.dump(data, sys.stdout, ensure_ascii=False)
