import re

with open('js/bluetooth.js') as f: bt = f.read()
with open('js/geometry.js') as f: geo = f.read()
with open('js/draw.js') as f: draw = f.read()
with open('index.html') as f: html = f.read()

# Remove export keywords from modules
bt   = re.sub(r'^export ', '', bt,   flags=re.MULTILINE)
geo  = re.sub(r'^export ', '', geo,  flags=re.MULTILINE)
draw = re.sub(r'^export ', '', draw, flags=re.MULTILINE)

# Remove import lines from draw.js (it imports from geometry)
draw = re.sub(r"^import .*;\n", '', draw, flags=re.MULTILINE)

# Build inline bundle
bundle = f"""// === bluetooth.js ===
{bt}

// === geometry.js ===
{geo}

// === draw.js ===
{draw}
"""

# Replace the <script type="module"> block
# Remove all import lines from main script
main_script_match = re.search(r'<script type="module">(.*?)</script>', html, re.DOTALL)
if main_script_match:
    main_script = main_script_match.group(1)
    # Remove import lines
    main_script = re.sub(r"^import .*;\n", '', main_script, flags=re.MULTILINE)
    # Replace module script with inline bundle + plain script
    replacement = f'<script>\n{bundle}\n</script>\n<script>\n{main_script}\n</script>'
    html = html[:main_script_match.start()] + replacement + html[main_script_match.end():]

# Fix SW paths for potential subdirectory (use relative paths — already done)
with open('index.html', 'w') as f:
    f.write(html)

print(f"Build OK — {len(html)} chars")
