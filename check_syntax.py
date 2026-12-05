import esprima, sys, pathlib

ok = True
for p in sorted(pathlib.Path('js').glob('*.js')):
    src = p.read_text(encoding='utf-8')
    try:
        esprima.parseScript(src, tolerant=False)
        print(f'OK   {p}  ({len(src.splitlines())} lines)')
    except Exception as e:
        ok = False
        print(f'FAIL {p}: {e}')
sys.exit(0 if ok else 1)
