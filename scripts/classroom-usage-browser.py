"""Local fixture only; never signs in to or writes to the production website."""
import functools
import json
from pathlib import Path
import subprocess
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
fixture = json.loads(subprocess.check_output(
    ['node', '-e', 'process.stdout.write(JSON.stringify(require("./test/fixtures/classroom-usage-report")()))'], cwd=ROOT))
output = ROOT / 'browser-test-output'
output.mkdir(exist_ok=True)
server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(SimpleHTTPRequestHandler, directory=str(ROOT / 'public')))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=1)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.add_init_script('''sessionStorage.setItem('fptbnAdminToken','fixture-admin');
            sessionStorage.setItem('fptbnAdmin',JSON.stringify({id:1,full_name:'Admin minh họa'}));''')

        def api(route):
            url = route.request.url
            if '/analytics/classrooms' in url:
                data = fixture
            elif '/analytics/health' in url:
                data = {'success': True, 'runtime': {'database_ms': 1}}
            elif '/analytics' in url:
                return route.fulfill(status=503, json={'success': False, 'message': 'Kiểm thử giao diện buổi học'})
            elif '/classroom-access' in url:
                data = {'success': True, 'settings': {'enabled': True, 'revisionMode': False}}
            else:
                data = {'success': True, 'students': [], 'teachers': [], 'classes': [],
                        'school_years': [{'id': 2, 'name': '2026-2027', 'is_current': 1}]}
            route.fulfill(json=data)

        page.route('**/api/admin/**', api)
        page.goto(f'http://127.0.0.1:{server.server_port}/admin/')
        page.locator('[data-page="analytics"]').click()
        page.locator('#usageReport:not([hidden])').wait_for()
        for width in [1440, 768, 390]:
            page.set_viewport_size({'width': width, 'height': 1000})
            page.screenshot(path=str(output / f'usage-{width}.png'), full_page=True)
            dimensions = page.evaluate('''() => ({width:innerWidth,scroll:document.documentElement.scrollWidth,
                cards:document.querySelectorAll('#usageReport .analytics-metric').length})''')
            assert dimensions['scroll'] <= width, dimensions
            assert dimensions['cards'] == 8, dimensions
            print(dimensions)
        page.evaluate("document.body.classList.add('printing-classroom-usage');document.querySelector('#usageReport .report-definitions').open=true")
        page.pdf(path=str(output / 'usage-print.pdf'), prefer_css_page_size=True, print_background=True)
        pdf_text = '\n'.join(page.extract_text() for page in PdfReader(output / 'usage-print.pdf').pages)
        assert 'FPTBN MONITOR' in pdf_text and '27 / 30' in pdf_text, pdf_text[:500]
        assert 'Mật khẩu' not in pdf_text and 'Hoạt động ôn tập, thi thử & trạng thái hệ thống' not in pdf_text
        assert not errors, errors
        print('Desktop, tablet, mobile and PDF checks passed.')
        browser.close()
finally:
    server.shutdown()
    server.server_close()
