import io
s = io.open('data/behaviors/behaviors.json', encoding='utf-8').read()
i = s.index('"wasp": {')
j = s.index('"spider_hel": {')
print(repr(s[i:j]))