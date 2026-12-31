"""로그에 사용자의 위치와 서비스 키가 남지 않게 한다."""

import logging


class DropQueryString(logging.Filter):
    """접속 기록에서 주소의 ? 뒤를 지운다. 컨디션 조회는 좌표를 거기에 담아 보낸다."""

    def filter(self, record: logging.LogRecord) -> bool:
        # uvicorn의 args: (접속 주소, 메서드, 경로, HTTP 버전, 상태 코드)
        if isinstance(record.args, tuple) and len(record.args) == 5:
            client, method, path, *rest = record.args
            record.args = (client, method, str(path).partition("?")[0], *rest)
        return True


def protect_logs() -> None:
    logging.getLogger("uvicorn.access").addFilter(DropQueryString())
    # httpx는 INFO에서 요청 주소를 통째로 남기는데, 거기에 서비스 키가 들어 있다.
    # httpx2는 AI 패키지가 쓰는 같은 도구다.
    for name in ("httpx", "httpx2"):
        logging.getLogger(name).setLevel(logging.WARNING)
