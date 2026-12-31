"""AI를 부르는 곳은 여기 하나다. 규칙은 docs/specs/ai.md의 "AI 부르기"에 있다.

실패해도 예외를 내지 않고 이유를 돌려준다. 사용자의 문장과 AI의 답은 로그에 남기지 않는다.
"""

import asyncio
import logging
import time
from dataclasses import dataclass

import anthropic
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

logger = logging.getLogger(__name__)

# 다시 부른 시간까지 더한 값. 화면이 기다리는 10초보다 먼저 끝나야 한다.
TIME_LIMIT_SEC = 8
RETRIES = 1


@dataclass(frozen=True)
class Answer[T]:
    value: T | None = None
    raw: dict | str | None = None  # 기록에 남길 AI의 답
    error: str | None = None  # timeout, api_error, refusal, max_tokens, bad_output
    input_tokens: int | None = None
    output_tokens: int | None = None
    latency_ms: int = 0


class LlmClient:
    def __init__(self, model: str, api_key: str, base_url: str | None = None, effort: str = "low"):
        self.model = model
        self._key = api_key
        self._base_url = base_url
        self._effort = effort

    @property
    def ready(self) -> bool:
        return bool(self._key)

    async def ask[T: BaseModel](
        self, schema: type[T], system: str, user: str, max_tokens: int
    ) -> Answer[T]:
        started = time.perf_counter()
        result, error = None, None
        try:
            async with asyncio.timeout(TIME_LIMIT_SEC):
                result = await self._chat(schema, max_tokens).ainvoke(
                    [SystemMessage(system), HumanMessage(user)]
                )
        except (TimeoutError, anthropic.APITimeoutError):
            error = "timeout"
        except anthropic.AnthropicError as e:
            error = "api_error"
            logger.warning("AI 호출 오류: %s", type(e).__name__)
        except Exception as e:
            # 답을 읽다가 난 오류. 오류 글에 답이 들어 있을 수 있어 종류만 남긴다.
            error = "bad_output"
            logger.warning("AI의 답을 읽지 못함: %s", type(e).__name__)
        latency_ms = round((time.perf_counter() - started) * 1000)
        if error:
            return Answer(error=error, latency_ms=latency_ms)
        return _read(result, latency_ms)

    def _chat(self, schema: type[BaseModel], max_tokens: int):
        chat = ChatAnthropic(
            model=self.model,
            api_key=self._key,
            base_url=self._base_url,
            max_tokens=max_tokens,
            max_retries=RETRIES,
            effort=self._effort,
        )
        return chat.with_structured_output(schema, method="json_schema", include_raw=True)


def _read[T](result: dict, latency_ms: int) -> Answer[T]:
    reply, value = result["raw"], result["parsed"]
    # 거절하거나 잘린 답도 200으로 오므로 끝난 이유를 먼저 본다.
    stop = reply.response_metadata.get("stop_reason")
    error = None
    if stop in ("refusal", "max_tokens"):
        error = stop
    elif stop != "end_turn" or value is None:
        error = "bad_output"
    usage = reply.usage_metadata or {}
    return Answer(
        value=None if error else value,
        raw=value.model_dump(mode="json") if value and not error else str(reply.text),
        error=error,
        input_tokens=usage.get("input_tokens"),
        output_tokens=usage.get("output_tokens"),
        latency_ms=latency_ms,
    )
