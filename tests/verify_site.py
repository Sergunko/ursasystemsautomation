"""Static site verifier. Needs only the Python standard library and `node` on PATH.

Run from anywhere: python -B tests/verify_site.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {'.git', 'node_modules'}
SITEMAP_COUNT = 20
NODE_TIMEOUT = 60

CANONICAL_PAGES = [
    'index.html', 'tools.html', 'partners.html', 'teams/index.html',
    'ursa40/index.html', 'ursa40/summary/index.html', 'call/index.html',
    'lab/index.html', 'arch/index.html', 'guides/index.html',
    'guides/loto-vfd-dcbus/index.html', 'guides/ieee43-420ma/index.html',
    'guides/dual-channel-safety/index.html',
    'guides/industrial-laser-marking/index.html',
    'guides/crah-airflow-failover/index.html',
    'guides/vfd-motor-reversal-and-output/index.html',
    'bench/index.html', 'about/index.html', 'privacy/index.html',
    'changelog/index.html',
]
PAGE_MARKERS = [
    'manifest.webmanifest', 'sw.js', 'apple-touch-icon.png', 'og-workbench-17.png',
    'rel="canonical"', 'og:image:width', 'twitter:card', 'application/ld+json',
]
HEADER_MARKERS = [
    'Strict-Transport-Security:', 'X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY',
    'Content-Security-Policy:', 'https://static.cloudflareinsights.com', "'unsafe-inline'",
    '! Cache-Control', 'no-cache, no-store, must-revalidate',
]
LLMS_MARKERS = [
    'plc emulator', 'llms-full.txt', '/guides/', '/bench/', '/about/', '/privacy/',
    '/changelog/', '/ursa40/summary/', '500 vdc', '21.0 ma',
]
OLD_IMAGE = 'og-workbench.png'
STALE_COUNTS = [
    re.compile(r'\b14\s+(?:free|hands-on|interactive|browser|plc)?\s*(?:labs?|exercises?)\b', re.I),
    re.compile(r'\b5\s+(?:60-second\s+)?(?:phone\s+)?(?:fault\s+)?calls\b', re.I),
]
SCRIPT_RE = re.compile(r'<script\b([^>]*)>(.*?)</script\s*>', re.I | re.S)
TYPE_RE = re.compile(r'\btype\s*=\s*["\']?([^"\'\s>]+)', re.I)
SRC_RE = re.compile(r'\bsrc\s*=', re.I)
LINK_RE = re.compile(r'href="(/[^"]*)"')
ESM_RE = re.compile(r'^\s*(?:import\b(?!\s*\()|export\b)', re.M)

ROI_PAGE = 'guides/industrial-laser-marking/index.html'
ROI_TESTS = r"""
import assert from 'node:assert/strict';

const base = { monthlyTags: 40, outsourcedCost: 12, blankCost: 1.5, machineCost: 3500 };
const roi = (overrides) => calcTagRoi({ ...base, ...overrides });

// (a) worked example
assert.deepEqual(roi({}), {
  valid: true, monthlyOutsourced: 480, monthlyInHouse: 60, monthlySavings: 420,
  paybackMonths: 8.3, yearOneNet: 1540
});

// (b) no volume: valid, but never pays back
const idle = roi({ monthlyTags: 0 });
assert.equal(idle.valid, true);
assert.equal(idle.paybackMonths, null);
assert.equal(idle.yearOneNet, -3500);

// (c) blanks cost more than outsourcing
assert.equal(roi({ outsourcedCost: 2, blankCost: 5 }).paybackMonths, null);

// (d) invalid input
for (const key of Object.keys(base)) {
  for (const bad of [NaN, -1, Infinity]) {
    assert.equal(roi({ [key]: bad }).valid, false, `${key}=${bad} must be invalid`);
  }
}
assert.equal(roi({ machineCost: 0 }).valid, false);

// (e) a dearer machine never pays back sooner
for (const monthlyTags of [1, 10, 40, 250, 5000]) {
  let previous = 0;
  for (const machineCost of [500, 1000, 3500, 3501, 8000, 25000]) {
    const { paybackMonths } = roi({ monthlyTags, machineCost });
    assert.ok(Number.isFinite(paybackMonths), `no payback at ${monthlyTags} tags, cost ${machineCost}`);
    assert.ok(paybackMonths >= previous, `payback fell at ${monthlyTags} tags, cost ${machineCost}`);
    previous = paybackMonths;
  }
}
"""


def read(path):
    return path.read_text(encoding='utf-8')


def rel(path):
    return path.relative_to(ROOT).as_posix()


def walk_files():
    for folder, dirs, names in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(names):
            yield Path(folder) / name


def resolve_site_path(url_path):
    """Map a site path to a file the way the host serves clean URLs, or return None."""
    clean = unquote(re.split(r'[?#]', url_path, maxsplit=1)[0]).strip('/')
    if not clean:
        candidates = [ROOT / 'index.html']
    else:
        candidates = [ROOT / clean, ROOT / clean / 'index.html', ROOT / (clean + '.html')]
    return next((c for c in candidates if c.is_file()), None)


def run_node(node, *args):
    """Return None on success, otherwise the error text."""
    try:
        result = subprocess.run(
            [node, *map(str, args)], capture_output=True, text=True,
            encoding='utf-8', errors='replace', timeout=NODE_TIMEOUT)
    except subprocess.TimeoutExpired:
        return f'node timed out after {NODE_TIMEOUT}s'
    if result.returncode == 0:
        return None
    return (result.stderr or result.stdout).strip() or f'node exited {result.returncode}'


def match_close(source, start):
    """Index of the bracket closing source[start], ignoring strings and comments.

    Regex literals are not recognised, so keep brackets and quotes out of them in extracted code.
    """
    opener = source[start]
    closer = {'{': '}', '(': ')'}[opener]
    depth = 0
    i = start
    while i < len(source):
        char = source[i]
        if source.startswith('//', i):
            end = source.find('\n', i)
            i = len(source) if end < 0 else end
            continue
        if source.startswith('/*', i):
            end = source.find('*/', i + 2)
            i = len(source) if end < 0 else end + 2
            continue
        if char in '\'"`':
            i += 1
            while i < len(source) and source[i] != char:
                i += 2 if source[i] == '\\' else 1
        elif char == opener:
            depth += 1
        elif char == closer:
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise ValueError(f'unbalanced {opener}')


def extract_function(source, name):
    match = re.search(r'\bfunction\s+' + re.escape(name) + r'\s*\(', source)
    if not match:
        raise ValueError(f'function {name} not found')
    # Close the parameter list first: destructured parameters contain braces of their own.
    params_end = match_close(source, match.end() - 1)
    body_start = source.index('{', params_end)
    return source[match.start():match_close(source, body_start) + 1]


def check_html(path, temp, errors, jobs):
    name = rel(path)
    html = read(path)

    for index, (attrs, body) in enumerate(SCRIPT_RE.findall(html), 1):
        found = TYPE_RE.search(attrs)
        script_type = found.group(1).lower() if found else ''
        if script_type == 'application/ld+json':
            try:
                json.loads(body)
            except ValueError as exc:
                errors.append(f'{name}: JSON-LD script #{index}: {exc}')
        elif not SRC_RE.search(attrs):
            suffix = '.mjs' if script_type == 'module' else '.js'
            target = temp / f'inline-{len(jobs)}{suffix}'
            target.write_text(body, encoding='utf-8')
            jobs.append((f'{name}: inline script #{index}', target))

    if OLD_IMAGE in html:
        errors.append(f'{name}: references old image {OLD_IMAGE}')
    for pattern in STALE_COUNTS:
        for match in pattern.finditer(html):
            errors.append(f'{name}: stale count "{match.group(0)}"')
    for link in sorted(set(LINK_RE.findall(html))):
        if not link.startswith('//') and resolve_site_path(link) is None:
            errors.append(f'{name}: broken internal link {link}')


def queue_js(path, temp, jobs):
    source = read(path)
    target = path
    if ESM_RE.search(source):
        # An .mjs copy is parsed as a module by every Node version, whatever package.json says.
        target = temp / f'module-{len(jobs)}.mjs'
        target.write_text(source, encoding='utf-8')
    jobs.append((rel(path), target))


def check_canonical_pages(errors):
    for name in CANONICAL_PAGES:
        path = ROOT / name
        if not path.is_file():
            errors.append(f'{name}: canonical page missing')
            continue
        html = read(path)
        errors.extend(f'{name}: missing {m}' for m in PAGE_MARKERS if m not in html)


def check_sitemap(errors):
    path = ROOT / 'sitemap.xml'
    if not path.is_file():
        errors.append('sitemap.xml: missing')
        return
    locs = re.findall(r'<loc>\s*(.*?)\s*</loc>', read(path), re.S)
    if len(locs) != SITEMAP_COUNT:
        errors.append(f'sitemap.xml: {len(locs)} URLs, expected {SITEMAP_COUNT}')
    if len(set(locs)) != len(locs):
        errors.append('sitemap.xml: duplicate URLs')
    for loc in locs:
        target = resolve_site_path(urlparse(loc).path)
        if target is None:
            errors.append(f'sitemap.xml: no file for {loc}')
        elif 'noindex' in read(target):
            errors.append(f'sitemap.xml: {loc} is marked noindex')


def check_manifest(errors):
    try:
        icons = json.loads(read(ROOT / 'manifest.webmanifest')).get('icons', [])
    except (OSError, ValueError) as exc:
        errors.append(f'manifest.webmanifest: {exc}')
        return
    if not icons:
        errors.append('manifest.webmanifest: no icons')
    for icon in icons:
        src = icon.get('src', '')
        if not src or resolve_site_path(src) is None:
            errors.append(f'manifest.webmanifest: missing icon {src!r}')


def check_service_worker(errors):
    """Return the CACHE version, or None."""
    path = ROOT / 'sw.js'
    if not path.is_file():
        errors.append('sw.js: missing')
        return None
    source = read(path)
    for array in ('REQUIRED_SHELL', 'OPTIONAL_ALIASES'):
        match = re.search(r'\bconst\s+' + array + r'\s*=\s*\[(.*?)\]\s*;', source, re.S)
        body = re.sub(r'/\*.*?\*/|//[^\n]*', '', match.group(1), flags=re.S) if match else ''
        paths = [a or b for a, b in re.findall(r"'([^']*)'|\"([^\"]*)\"", body)]
        if not paths:
            errors.append(f'sw.js: could not read {array}')
        for entry in paths:
            if resolve_site_path(entry) is None:
                errors.append(f'sw.js: {array} lists missing file {entry}')
    cache = re.search(r'\bconst\s+CACHE\s*=\s*[\'"]([^\'"]+)[\'"]', source)
    if not cache:
        errors.append('sw.js: CACHE constant not found')
        return None
    return cache.group(1)


def check_text_files(errors):
    def require(name, markers, ignore_case=False):
        path = ROOT / name
        if not path.is_file():
            errors.append(f'{name}: missing')
            return
        text = read(path)
        if ignore_case:
            text = text.lower()
        errors.extend(f'{name}: missing "{m}"' for m in markers if m not in text)

    require('_headers', HEADER_MARKERS)
    require('.well-known/security.txt', [])
    require('llms.txt', LLMS_MARKERS, ignore_case=True)
    require('llms-full.txt', LLMS_MARKERS, ignore_case=True)
    require('LICENSE', ['(e)', 'classroom'], ignore_case=True)


CRAH_PAGE = 'guides/crah-airflow-failover/index.html'
CRAH_TESTS = r"""
import assert from 'node:assert/strict';
const ok = evalCrahFailover({ runCmd: true, dpInWc: 0.45, dpSetpoint: 0.2, elapsedSec: 15, proofDelaySec: 10, supplyTempF: 68.5, alarmTempF: 80 });
assert.equal(ok.valid, true); assert.equal(ok.airflowOk, true); assert.equal(ok.startStandby, false); assert.equal(ok.highTempAlarm, false);
const ramp = evalCrahFailover({ runCmd: true, dpInWc: 0.05, dpSetpoint: 0.2, elapsedSec: 4, proofDelaySec: 10, supplyTempF: 70, alarmTempF: 80 });
assert.equal(ramp.airflowOk, false); assert.equal(ramp.proofFault, false); assert.equal(ramp.startStandby, false);
const snap = evalCrahFailover({ runCmd: true, dpInWc: 0.02, dpSetpoint: 0.2, elapsedSec: 10, proofDelaySec: 10, supplyTempF: 85, alarmTempF: 80 });
assert.equal(snap.proofFault, true); assert.equal(snap.startStandby, true); assert.equal(snap.highTempAlarm, true);
assert.equal(evalCrahFailover({ runCmd: false, dpInWc: 0, dpSetpoint: 0.2, elapsedSec: 99, proofDelaySec: 10, supplyTempF: 70, alarmTempF: 80 }).startStandby, false);
assert.equal(evalCrahFailover({ runCmd: true, dpInWc: -1, dpSetpoint: 0.2, elapsedSec: 5, proofDelaySec: 10, supplyTempF: 70, alarmTempF: 80 }).valid, false);
assert.equal(evalCrahFailover({ runCmd: true, dpInWc: 0.2, dpSetpoint: 0, elapsedSec: 5, proofDelaySec: 10, supplyTempF: 70, alarmTempF: 80 }).valid, false);
"""

VFD_PAGE = 'guides/vfd-motor-reversal-and-output/index.html'
VFD_TESTS = r"""
import assert from 'node:assert/strict';
const revVfd = diagnoseVfdMotor({ mode: 'vfd', outputHz: 60, outputAmps: 6, shaftState: 'reverse', brakeEnergized: true });
assert.equal(revVfd.valid, true); assert.equal(revVfd.severity, 'warn'); assert.match(revVfd.action, /T1 and T2/);
const revByp = diagnoseVfdMotor({ mode: 'bypass', outputHz: 60, outputAmps: 6, shaftState: 'reverse', brakeEnergized: true });
assert.equal(revByp.valid, true); assert.match(revByp.action, /bypass/i);
const openDisc = diagnoseVfdMotor({ mode: 'vfd', outputHz: 60, outputAmps: 0, shaftState: 'stopped', brakeEnergized: true });
assert.equal(openDisc.severity, 'bad'); assert.match(openDisc.summary, /Open output/);
const brake = diagnoseVfdMotor({ mode: 'vfd', outputHz: 60, outputAmps: 10, shaftState: 'stopped', brakeEnergized: false });
assert.equal(brake.severity, 'bad'); assert.match(brake.summary, /brake/i);
assert.equal(diagnoseVfdMotor({ mode: 'vfd', outputHz: Infinity, outputAmps: 0, shaftState: 'forward', brakeEnergized: true }).valid, false);
"""


def check_guide_fn(node, temp, errors, page, fn_name, test_code):
    try:
        source = extract_function(read(ROOT / page), fn_name)
    except (OSError, ValueError) as exc:
        errors.append(f'{page}: {exc}')
        return
    script = temp / f'{fn_name}-test.mjs'
    script.write_text(source + '\n' + test_code, encoding='utf-8')
    problem = run_node(node, script)
    if problem:
        errors.append(f'{page}: {fn_name} unit tests failed\n{problem}')


def check_roi(node, temp, errors):
    check_guide_fn(node, temp, errors, ROI_PAGE, 'calcTagRoi', ROI_TESTS)
    check_guide_fn(node, temp, errors, CRAH_PAGE, 'evalCrahFailover', CRAH_TESTS)
    check_guide_fn(node, temp, errors, VFD_PAGE, 'diagnoseVfdMotor', VFD_TESTS)


def main():
    sys.stdout.reconfigure(errors='replace')
    node = shutil.which('node')
    if not node:
        print('FAIL: node was not found on PATH')
        return 1

    errors = []
    jobs = []  # (label, file) pairs for `node --check`
    html_count = 0
    with tempfile.TemporaryDirectory(prefix='verify-site-') as folder:
        temp = Path(folder)
        for path in walk_files():
            if path.suffix == '.html':
                html_count += 1
                check_html(path, temp, errors, jobs)
            elif path.suffix == '.js' and path.relative_to(ROOT).parts[0] != 'tests':
                queue_js(path, temp, jobs)

        with ThreadPoolExecutor() as pool:
            results = pool.map(lambda job: run_node(node, '--check', job[1]), jobs)
            for (label, _), problem in zip(jobs, results):
                if problem:
                    errors.append(f'{label}: syntax check failed\n{problem}')

        check_canonical_pages(errors)
        check_sitemap(errors)
        check_manifest(errors)
        cache = check_service_worker(errors)
        check_text_files(errors)
        check_roi(node, temp, errors)

    for error in errors:
        print(f'ERROR {error}')
    print(f'sw.js CACHE: {cache}')
    print(f'{"FAIL" if errors else "PASS"}: {html_count} HTML files, {len(jobs)} scripts, '
          f'{len(CANONICAL_PAGES)} canonical pages, {len(errors)} errors')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
