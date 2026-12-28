PYTHON ?= python3
NODE ?= node
HOME_DIR ?= demo
OUT_DIR ?= dist/$(notdir $(HOME_DIR))
BLENDER ?= /Applications/Blender.app/Contents/MacOS/Blender

.PHONY: install validate test test-js test-py privacy preview qa bake-ao demo-glb demo-preview demo-qa pack release-check clean

install:
	npm ci --no-fund --no-audit

validate:
	$(PYTHON) -B pipeline/validate.py --home "$(HOME_DIR)"

test-js:
	$(NODE) --test tests/js/*.test.mjs

test-py:
	$(PYTHON) -B -m unittest discover -s tests/py -p 'test_*.py' -v

test: test-py test-js

privacy:
	$(PYTHON) -B pipeline/privacy_check.py --root .

demo-glb:
	"$(BLENDER)" -b --factory-startup --python-exit-code 1 -P demo/build_demo_glb.py -- --out demo/home.glb

bake-ao:
	$(PYTHON) -B pipeline/bake_ao.py --home "$(HOME_DIR)"

preview:
	$(PYTHON) -B pipeline/preview.py --home "$(HOME_DIR)" --out "$(OUT_DIR)/preview.html"

qa: preview
	$(NODE) pipeline/qa.mjs "$(OUT_DIR)/preview.html"

demo-preview:
	$(PYTHON) -B pipeline/preview.py --home demo --out dist/demo/preview.html

demo-qa: demo-preview
	$(NODE) pipeline/qa.mjs dist/demo/preview.html

pack:
	$(PYTHON) -B pipeline/pack.py --home "$(HOME_DIR)" --out "$(OUT_DIR)"

release-check:
	$(PYTHON) -B pipeline/release.py --release "$(OUT_DIR)"

clean:
	rm -rf dist
