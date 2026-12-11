"""Renders the HTML visuals in docs/visuals to 2x PNGs in docs/images (needs Playwright + Chrome)."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PAGES = {"cover.html": (1280, 640), "architecture.html": (1400, 770), "test-results.html": (1400, 440)}

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for name, (w, h) in PAGES.items():
        src = ROOT / "docs/visuals" / name
        if not src.exists():
            continue
        page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
        page.goto(src.as_uri())
        page.wait_for_timeout(300)
        out = ROOT / "docs/images" / name.replace(".html", ".png")
        page.screenshot(path=str(out), full_page=False)
        print("wrote", out.name)
    browser.close()
