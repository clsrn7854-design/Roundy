"""llm_logs 테이블 SQL. 구조는 docs/specs/db-schema.md, 남기는 것은 docs/specs/ai.md에 있다."""

import json

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.services.llm import Answer

SAVE = text(
    """
    INSERT INTO llm_logs (kind, model, request_masked, parsed_conditions, response, success,
                          error_code, input_tokens, output_tokens, latency_ms)
    VALUES (:kind, :model, :request, CAST(:conditions AS jsonb), CAST(:response AS jsonb),
            :success, :error_code, :input_tokens, :output_tokens, :latency_ms)
    """
)
DELETE_OLD = text("DELETE FROM llm_logs WHERE created_at < now() - interval '30 days'")


def _json(value) -> str | None:
    # PostgreSQL의 jsonb는 \0을 저장하지 못한다.
    return None if value is None else json.dumps(value, ensure_ascii=False).replace("\\u0000", "")


async def save_log(
    engine: AsyncEngine,
    kind: str,
    model: str,
    request: str,
    conditions: dict | None,
    answer: Answer,
    response: dict | str | None = None,
) -> None:
    """한 줄을 남기고 30일 지난 기록을 지운다. request는 이미 가린 글이어야 한다."""
    async with engine.begin() as conn:
        await conn.execute(
            SAVE,
            {
                "kind": kind,
                "model": model,
                "request": request,
                "conditions": _json(conditions),
                "response": _json(answer.raw if response is None else response),
                "success": answer.error is None,
                "error_code": answer.error,
                "input_tokens": answer.input_tokens,
                "output_tokens": answer.output_tokens,
                "latency_ms": answer.latency_ms,
            },
        )
        await conn.execute(DELETE_OLD)
