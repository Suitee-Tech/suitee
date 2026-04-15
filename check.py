import glob

files = glob.glob("*/cmd/server/main.go")
for f in files:
    with open(f, 'r') as fp:
        c = f.read() # Bug in my previous python scripts? Ah, fp.read()
        print(f, "Middleware" in fp.read())
