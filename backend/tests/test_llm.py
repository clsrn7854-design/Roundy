"""docs/specs/ai.md의 "AI 부르기". 실제 AI 대신 이 PC 안의 가짜 서버를 부른다."""

import asyncio
import logging
import time

import pytest
from pydantic import BaseModel

from app.services import llm
from app.services.llm import LlmClient
from tests.fake_claude import error, fake_claude, message


class Shape(BaseModel):
    distance_km: float | None
    flat: bool | None


@pytest.fixture
def claude():
    with fake_claude() as fake:
        yield fake


def ask(claude, max_tokens=1024):
    client = LlmClient("claude-haiku-5-5", "KEY-SECRET", base_url=claude.url)
    return asyncio.run(client.ask(Shape, "지시문", "사용자의 문장", max_tokens))


def test_답을_정한_모양으로_바꾸고_토큰과_시간을_센다(claude):
    claude.replies = [message('{"distance_km": 5, "flat": null}', tokens=(612, 48))]
    answer = ask(claude)
    assert answer.value == Shape(distance_km=5, flat=None)
    assert answer.raw == {"distance_km": 5, "flat": None}
    assert (answer.error, answer.input_tokens, answer.output_tokens) == (None, 612, 48)
    assert answer.latency_ms >= 0


def test_Claude가_받는_모양으로_보낸다(claude):
    claude.replies = [message('{"distance_km": 5, "flat": true}')]
    ask(claude, max_tokens=2048)
    [sent] = claude.requests
    assert sent["model"] == "claude-haiku-5-5"
    assert sent["max_tokens"] == 2048
    assert sent["output_config"]["effort"] == "low"
    schema = sent["output_config"]["format"]
    assert schema["type"] == "json_schema"
    assert schema["schema"]["required"] == ["distance_km", "flat"]
    assert schema["schema"]["additionalProperties"] is False
    # 이 값들을 보내면 Haiku 5.5가 400으로 거절하거나, 답의 모양을 고정하지 못한다.
    assert not {"temperature", "top_p", "top_k", "tools", "tool_choice"} & set(sent)
    # 지시와 사용자의 글을 섞지 않는다.
    assert "사용자의 문장" not in str(sent["system"])
    assert [turn["role"] for turn in sent["messages"]] == ["user"]


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        (message(None, "refusal"), "refusal"),
        (message('{"distance_km": 5', "max_tokens"), "max_tokens"),
        (message(None, "max_tokens"), "max_tokens"),
        (message("미안해요"), "bad_output"),
        (message('{"distance_km": "다섯", "flat": true}'), "bad_output"),
        (message(None), "bad_output"),
        (error(400, "invalid_request_error"), "api_error"),
        (error(401, "authentication_error"), "api_error"),
        (error(500), "api_error"),
    ],
)
def test_쓸_수_없는_답은_예외_대신_이유로_돌려준다(claude, reply, expected, caplog):
    claude.replies = [reply]
    with caplog.at_level(logging.INFO):
        answer = ask(claude)
    assert (answer.value, answer.error) == (None, expected)
    for secret in ("KEY-SECRET", "사용자의 문장", "비밀-오류-글", "미안해요"):
        assert secret not in caplog.text


def test_모양이_틀린_답도_기록할_수_있게_남긴다(claude):
    claude.replies = [message("미안해요", tokens=(600, 9))]
    answer = ask(claude)
    assert (answer.raw, answer.output_tokens) == ("미안해요", 9)


def test_잠깐_실패하면_한_번만_다시_부른다(claude):
    claude.replies = [error(529, "overloaded_error"), message('{"distance_km": 3, "flat": null}')]
    assert ask(claude).value.distance_km == 3
    claude.replies, claude.requests = [error(529, "overloaded_error")], []
    assert ask(claude).error == "api_error"
    assert len(claude.requests) == 2


def test_다시_부른_시간까지_합쳐_제한_시간에_멈춘다(claude, monkeypatch):
    monkeypatch.setattr(llm, "TIME_LIMIT_SEC", 0.5)
    claude.replies, claude.delay = [error(500)], 0.4
    started = time.perf_counter()
    answer = ask(claude)
    assert answer.error == "timeout"
    assert time.perf_counter() - started < 1.5


def test_연결하지_못해도_예외를_내지_않는다():
    client = LlmClient("claude-haiku-5-5", "KEY", base_url="http://127.0.0.1:9")
    assert asyncio.run(client.ask(Shape, "지시문", "문장", 1024)).error == "api_error"


def test_키가_있을_때만_쓸_수_있다():
    assert LlmClient("claude-haiku-5-5", "KEY").ready
    assert not LlmClient("claude-haiku-5-5", "").ready
