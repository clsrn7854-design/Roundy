"""이 PC 안에서만 답하는 가짜 Claude 서버. 실제 API와 같은 모양으로 답한다."""

import json
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def message(text, stop="end_turn", tokens=(600, 40)):
    """Claude가 200으로 보내는 답. 생각한 내용은 비어 있고 답보다 앞에 온다."""
    content = [{"type": "thinking", "thinking": "", "signature": "x"}]
    if text is not None:
        content.append({"type": "text", "text": text})
    return 200, {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "claude-haiku-5-5",
        "content": content,
        "stop_reason": stop,
        "stop_sequence": None,
        "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1]},
    }


def error(status, kind="api_error"):
    return status, {"type": "error", "error": {"type": kind, "message": "비밀-오류-글"}}


class FakeClaude:
    def __init__(self):
        self.replies = []  # 앞에서부터 하나씩 쓰고, 마지막 것은 계속 쓴다
        self.requests = []
        self.delay = 0

    def next(self):
        return self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]


@contextmanager
def fake_claude():
    fake = FakeClaude()

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            fake.requests.append(json.loads(body))
            time.sleep(fake.delay)
            status, reply = fake.next()
            data = json.dumps(reply).encode()
            try:
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except OSError:
                pass  # 기다리다 끊은 요청

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()
    fake.url = f"http://127.0.0.1:{server.server_port}"
    try:
        yield fake
    finally:
        server.shutdown()
        server.server_close()
