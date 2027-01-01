"""Runtime smoke test: serves the repo locally, checks every route, then a browser if one is available.

Run from anywhere: python -B tests/runtime_qa.py
Needs only the Python standard library. The local server does not apply `_headers`.
"""
import os
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ROUTE_TIMEOUT = 10
BROWSER_TIMEOUT = 60
WIDTHS = [(1280, 900), (375, 812)]

ROUTES = [
    '/', '/lab/', '/call/', '/call/?id=megger', '/ursa40/', '/ursa40/summary/', '/arch/',
    '/guides/', '/guides/loto-vfd-dcbus/', '/guides/ieee43-420ma/',
    '/guides/dual-channel-safety/', '/guides/industrial-laser-marking/',
    '/guides/crah-airflow-failover/', '/guides/vfd-motor-reversal-and-output/',
    '/bench/', '/tools', '/partners', '/teams', '/about/', '/privacy/', '/changelog/',
    '/LICENSE', '/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt',
    '/manifest.webmanifest', '/sw.js', '/favicon.ico', '/favicon.svg',
]
PAGES = [
    '/', '/tools', '/partners', '/teams/', '/ursa40/', '/ursa40/summary/', '/call/', '/lab/',
    '/arch/', '/guides/', '/guides/loto-vfd-dcbus/', '/guides/ieee43-420ma/',
    '/guides/dual-channel-safety/', '/guides/industrial-laser-marking/',
    '/guides/crah-airflow-failover/', '/guides/vfd-motor-reversal-and-output/',
    '/bench/', '/about/', '/privacy/', '/changelog/',
]
# Set explicitly: the system MIME table can serve .js as text/plain, which breaks modules.
MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
}


def resolve_route(url):
    """Try path, path.html, then path/index.html. Never leave the repo root."""
    clean = unquote(urlsplit(url).path).strip('/')
    if '\0' in clean:
        return None
    if clean:
        candidates = [ROOT / clean, ROOT / (clean + '.html'), ROOT / clean / 'index.html']
    else:
        candidates = [ROOT / 'index.html']
    for candidate in candidates:
        target = candidate.resolve()
        if target.is_relative_to(ROOT) and target.is_file():
            return target
    return None


class SiteHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(send_body=True)

    def do_HEAD(self):
        self.respond(send_body=False)

    def respond(self, send_body):
        target = resolve_route(self.path)
        if target:
            status, body = 200, target.read_bytes()
            mime = MIME_TYPES.get(target.suffix.lower(), 'application/octet-stream')
        else:
            status, body, mime = 404, b'Not found', 'text/plain; charset=utf-8'
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if send_body:
            try:
                self.wfile.write(body)
            except ConnectionError:
                pass  # the browser closed the page before the download finished

    def log_message(self, *args):
        pass


def check_routes(base, failures):
    # An empty ProxyHandler keeps loopback requests away from any system proxy.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for route in ROUTES:
        try:
            with opener.open(base + route, timeout=ROUTE_TIMEOUT) as response:
                response.read()
                status = response.status
        except urllib.error.HTTPError as exc:
            status = exc.code
        except OSError as exc:
            status = f'error: {exc}'
        ok = status == 200
        print(f'{"ok  " if ok else "FAIL"} {status} {route}')
        if not ok:
            failures.append(f'{route}: {status}')


def launch_browser(playwright):
    """Bundled Chromium first, then an installed browser. None if neither starts."""
    for options in ({}, {'channel': 'msedge'}, {'channel': 'chrome'}):
        try:
            return playwright.chromium.launch(**options)
        except Exception as exc:  # Playwright raises its own error type for a missing browser
            reason = (str(exc).strip().splitlines() or ['unknown error'])[0]
            print(f'note: browser launch {options or "bundled"} failed: {reason}')
    return None


def check_page(context, base, route, width, failures):
    page = context.new_page()
    problems = []
    page.on('pageerror', lambda exc: problems.append(f'page error: {exc}'))
    page.on('console', lambda msg: problems.append(f'console error: {msg.text}')
            if msg.type == 'error' else None)
    try:
        page.goto(base + route, wait_until='networkidle', timeout=30000)
        extra = page.evaluate(
            '() => document.documentElement.scrollWidth - document.documentElement.clientWidth')
        if extra > 1:
            problems.append(f'horizontal overflow of {extra}px')
    except Exception as exc:  # report it against this page and keep checking the others
        problems.append(f'load failed: {exc}')
    finally:
        page.close()
    print(f'{"FAIL" if problems else "ok  "} {width}px {route}')
    failures.extend(f'{route} at {width}px: {p}' for p in problems)


def check_with_playwright(base, failures):
    """Return False if Playwright or a browser for it is unavailable."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return False
    with sync_playwright() as playwright:
        browser = launch_browser(playwright)
        if browser is None:
            return False
        try:
            for width, height in WIDTHS:
                # Block the service worker so each page is tested from the server, not a cache.
                context = browser.new_context(
                    viewport={'width': width, 'height': height}, service_workers='block')
                for route in PAGES:
                    check_page(context, base, route, width, failures)
                context.close()
        finally:
            browser.close()
    return True


def find_browser():
    folders = [os.environ.get(n) for n in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA')]
    for binary in ('Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'):
        for folder in filter(None, folders):
            path = Path(folder) / binary
            if path.is_file():
                return path
    return None


def stop_process_tree(process):
    """Child processes outlive a plain kill on Windows and would hold the profile open."""
    if os.name == 'nt':
        subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    if process.poll() is None:
        process.kill()
    process.wait(timeout=10)


def check_with_dump_dom(browser, base, failures, warnings):
    with tempfile.TemporaryDirectory(prefix='runtime-qa-', ignore_cleanup_errors=True) as folder:
        output = Path(folder) / 'dom.html'
        command = [str(browser), '--headless=new', '--disable-gpu', '--no-first-run',
                   f'--user-data-dir={Path(folder) / "profile"}', '--dump-dom', base + '/call/']
        # Output goes to a file: a pipe held open by a child process could block past the timeout.
        with output.open('wb') as stream:
            process = subprocess.Popen(command, stdout=stream, stderr=subprocess.DEVNULL)
            try:
                code = process.wait(timeout=BROWSER_TIMEOUT)
            except subprocess.TimeoutExpired:
                warnings.append(f'/call/ DOM dump timed out after {BROWSER_TIMEOUT}s')
                return
            finally:
                if process.poll() is None:
                    stop_process_tree(process)
        dom = output.read_text(encoding='utf-8', errors='replace')

    if code != 0:
        failures.append(f'/call/ DOM dump: browser exited {code}')
    elif 'id="title"' not in dom or '<h1 id="title"></h1>' in dom:
        # The page script fills this heading, so an empty one means the script did not run.
        failures.append('/call/ DOM dump: page script did not render the fault call')
    else:
        print('ok   /call/ rendered in a headless browser')


def main():
    sys.stdout.reconfigure(errors='replace')
    failures = []
    warnings = []
    server = ThreadingHTTPServer(('127.0.0.1', 0), SiteHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        base = f'http://127.0.0.1:{server.server_port}'
        check_routes(base, failures)
        if not check_with_playwright(base, failures):
            browser = find_browser()
            if browser:
                check_with_dump_dom(browser, base, failures, warnings)
            else:
                warnings.append('no browser available, so only HTTP routes were checked')
    finally:
        server.shutdown()
        server.server_close()

    for warning in warnings:
        print(f'WARNING {warning}')
    for failure in failures:
        print(f'ERROR {failure}')
    print(f'{"FAIL" if failures else "PASS"}: {len(ROUTES)} routes, '
          f'{len(failures)} failures, {len(warnings)} warnings')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
