"""Render the real quiz and portal assets with synthetic data; no production API calls.

Requires Python Playwright and Chromium. Set QUIZ_CHROMIUM_PATH for a system binary.
Run from the repository root: python scripts/quiz-layout-browser.py
"""
import json
import os
import re
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SETUP = """
const $=s=>document.querySelector(s),E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let quiz, busy=false, token='fixture', saveFails=false, saves=[];
let pack={id:'fixture',title:'Bộ ôn tập kiểm tra bố cục',content:{questions:[
 {q:'Khi làm việc nhóm, em nên làm gì?',o:['Hoàn thành việc được giao.','Để bạn làm tất cả.','Không giúp đỡ bạn.','Không trao đổi với bạn.'],a:0},
 {q:'Câu hỏi kiểm tra chuyển câu',o:['Lựa chọn A','Lựa chọn B','Lựa chọn C','Lựa chọn D'],a:1}]}};
let attempt={id:'fixture',pos:0,answers:[]};
function quizQuestions(){return pack.content.questions}
function quizAnswersForSave(){return attempt.answers}
function packHome(){document.querySelector('#app').textContent='Về bộ ôn tập'}
function startQuizAttempt(){attempt={id:'retry',pos:0,answers:[]};quiz()}
async function api(path,body){saves.push(body);if(saveFails)throw Error('Mất kết nối thử nghiệm.');return {result:{score:1,total:2}}}
"""


def without_scripts(text):
    return re.sub(r'<script\b[^>]*>.*?</script>', '', text, flags=re.S | re.I)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path.startswith('/__quiz'):
            html = without_scripts((ROOT / 'views/review.html').read_text())
            embedded = 'embedded=1' in self.path
            if embedded:
                html = html.replace('<body>', '<body class="portal-embedded">')
                html = html.replace('</head>', '<style>.portal-embedded>header{display:none!important}</style></head>')
            html = html.replace('</body>', '<script>' + SETUP + '</script><script src="/ot/quiz-play.js"></script><script>quiz()</script></body>')
        elif self.path.startswith('/__portal'):
            html = without_scripts((ROOT / 'public/index.html').read_text())
            html = html.replace('</body>', '''<script>
              document.getElementById('joinPage').hidden=true;
              document.getElementById('classPanel').hidden=true;
              document.getElementById('reviewPanel').hidden=false;
              document.getElementById('studentTabs').hidden=false;
              document.getElementById('studentBadge').textContent='Học sinh thử nghiệm · 5A1';
              document.getElementById('reviewMount').innerHTML='<iframe id="reviewFrame" title="Ôn tập tại nhà" src="/__quiz?embedded=1"></iframe>';
            </script></body>''')
        else:
            return super().do_GET()
        data = html.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def geometry(page, frame, short=False):
    parent = page.evaluate('''() => ({h:innerHeight,w:innerWidth,
      sh:document.documentElement.scrollHeight,sw:document.documentElement.scrollWidth,
      frame:document.querySelector('#reviewFrame')?.getBoundingClientRect().toJSON()})''')
    assert parent['sh'] <= parent['h'] + 1, parent
    assert parent['sw'] <= parent['w'] + 1, parent
    if parent['frame']:
        assert parent['frame']['bottom'] <= parent['h'] + 1, parent
    data = frame.evaluate('''() => {
      const b=document.querySelector('#playNext'),r=b.getBoundingClientRect(),c=document.querySelector('.play-content');
      return {h:innerHeight,w:innerWidth,sh:document.documentElement.scrollHeight,sw:document.documentElement.scrollWidth,
        button:r.toJSON(),hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b,
        contentHeight:c.clientHeight,contentScroll:c.scrollHeight};
    }''')
    assert data['sh'] <= data['h'] + 1, data
    assert data['sw'] <= data['w'] + 1, data
    assert 0 <= data['button']['top'] < data['button']['bottom'] <= data['h'] + 1, data
    assert data['hit'], data
    assert data['contentHeight'] > 0, data
    if short:
        assert data['contentScroll'] <= data['contentHeight'] + 1, data
    return data


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT / 'public')))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    count = 0
    try:
        with sync_playwright() as p:
            options = {'headless': True}
            if os.getenv('QUIZ_CHROMIUM_PATH'):
                options['executable_path'] = os.environ['QUIZ_CHROMIUM_PATH']
            browser = p.chromium.launch(**options)
            for embedded in (False, True):
                for width, height in ((1920,1080),(1366,768),(1280,600),(1024,768),(768,1024),(390,844),(360,640),(320,568),(844,390)):
                    page = browser.new_page(viewport={'width':width,'height':height})
                    page.goto(base + ('/__portal' if embedded else '/__quiz'))
                    frame = page.frame_locator('#reviewFrame') if embedded else page
                    frame.locator('[data-play-answer="0"]').click()
                    current = page.frames[1] if embedded else page.main_frame
                    # Normal questions fit when the review viewport has at least 600px of height.
                    geometry(page, current, short=current.evaluate('innerHeight >= 600'))
                    frame.locator('#playNext').click()
                    assert frame.locator('h1').inner_text() == 'Câu hỏi kiểm tra chuyển câu'
                    # Long unbroken text must remain accessible without pushing navigation away.
                    current.evaluate('''() => {pack.content.questions[1].q='Nội dung dài cần đọc đầy đủ. '.repeat(35);
                      pack.content.questions[1].o=Array(4).fill('Từ_rất_dài_'.repeat(50));quiz()}''')
                    current.evaluate("document.querySelector('[data-play-answer=\"0\"]').click()")
                    data = geometry(page, current)
                    assert data['contentScroll'] > data['contentHeight']
                    current.evaluate("document.querySelector('.play-content').scrollTop=99999")
                    geometry(page, current)
                    # The completion button is usable before scrolling back to the top.
                    frame.locator('#playNext').click()
                    assert 'Em đã hoàn thành!' in frame.locator('#app').inner_text()
                    frame.locator('#playAgain').click()
                    assert frame.locator('[data-play-answer]').count() == 4
                    # A save error remains visible and can be retried without losing answers.
                    current.evaluate('''() => {attempt.pos=1;attempt.answers=[0,1];saveFails=true;quiz()}''')
                    frame.locator('#playNext').click()
                    frame.locator('#playNotice').filter(has_text='Mất kết nối').wait_for()
                    geometry(page, current)
                    current.evaluate('saveFails=false')
                    frame.locator('#playNext').click()
                    assert 'Em đã hoàn thành!' in frame.locator('#app').inner_text()
                    frame.locator('#playHome').click()
                    assert not current.evaluate("document.body.classList.contains('quiz-playing')")
                    if embedded:
                        page.evaluate("document.getElementById('reviewPanel').hidden=true;document.getElementById('classPanel').hidden=false")
                        assert page.evaluate("getComputedStyle(document.body).overflow") != 'hidden'
                    page.close()
                    count += 1
                    print(f'PASS {"portal" if embedded else "standalone"} {width}x{height}')
            browser.close()
    finally:
        server.shutdown()
    print(json.dumps({'layout_scenarios_passed':count,'production_requests':0}))


if __name__ == '__main__':
    main()
