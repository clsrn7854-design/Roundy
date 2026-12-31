"""문장으로 찾기와 추천 이유. AI가 실패해도 200이고, 규칙은 docs/specs/ai.md에 있다."""

import asyncio
import logging
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request

from app.api.deps import limit_explain, limit_parse
from app.core.config import get_settings
from app.db.courses import find_course, parks_on, toilets_near
from app.db.llm_logs import save_log
from app.schemas.ai import (
    ExplainIn,
    ExplainOut,
    ParsedConditions,
    ParseIn,
    ParseOut,
    ReasonOut,
)
from app.services import reasons, sentence
from app.services.llm import LlmClient

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/ai")


@router.post("/parse", dependencies=[Depends(limit_parse)])
async def parse(request: Request, body: ParseIn, background: BackgroundTasks) -> ParseOut:
    connections = request.app.state.connections
    llm: LlmClient = connections.llm
    if not llm.ready:
        return ParseOut(status="unavailable")

    text = sentence.mask(body.text)
    answer = await llm.ask(sentence.Wanted, sentence.PROMPT, text, sentence.MAX_TOKENS)
    found = answer.value and sentence.understand(answer.value)
    conditions = found and found.model_dump()
    # 응답을 보낸 뒤에 기록한다.
    background.add_task(_log, connections.postgres, "parse", llm.model, text, conditions, answer)

    if answer.error:
        return ParseOut(status="unavailable")
    if not found:
        return ParseOut(status="not_understood")
    return ParseOut(status="ok", conditions=ParsedConditions(**conditions))


@router.post("/explain", dependencies=[Depends(limit_explain)])
async def explain(request: Request, body: ExplainIn, background: BackgroundTasks) -> ExplainOut:
    connections = request.app.state.connections
    llm: LlmClient = connections.llm
    if not llm.ready:
        return ExplainOut(items=[])

    # 숫자는 화면이 보낸 값이 아니라 DB에서 읽는다.
    read = await asyncio.gather(*(_facts(connections.postgres, id) for id in body.course_ids))
    known = [(id, facts) for id, facts in zip(body.course_ids, read, strict=True) if facts]
    if not known:
        return ExplainOut(items=[])
    ids = [id for id, _ in known]
    courses = reasons.compare([facts for _, facts in known])

    conditions = body.conditions.model_dump()
    asked = reasons.question(courses, conditions)
    answer = await llm.ask(reasons.Reasons, reasons.PROMPT, asked, reasons.MAX_TOKENS)

    items, dropped, seen = [], {}, set()
    for reason in answer.value.reasons if answer.value else []:
        number, text = reason.course, reason.text.strip()
        if not 1 <= number <= len(courses) or number in seen:
            continue
        seen.add(number)
        course = courses[number - 1]
        others = [other.place for other in courses if other is not course]
        why = reasons.problem(text, course, body.conditions.distance_km, others)
        if why:
            dropped[str(number)] = why
        else:
            items.append(ReasonOut(course_id=ids[number - 1], reason=text))

    response = {**answer.raw, "dropped": dropped} if answer.value else None
    background.add_task(
        _log, connections.postgres, "explain", llm.model, asked, conditions, answer, response
    )
    return ExplainOut(items=items)


async def _facts(engine, id: UUID) -> reasons.Facts | None:
    region = get_settings().service_region
    course = await find_course(engine, region, id)
    if course is None:
        return None
    parks, toilets = await asyncio.gather(
        parks_on(engine, region, id), toilets_near(engine, region, course["line"])
    )
    return reasons.Facts(
        place=course["place"],
        kind=course["kind"],
        laps=course["laps"],
        distance_m=course["distance_m"],
        gain_m=course["elevation_gain_m"],
        toilet_count=len(toilets),
        parks=tuple(park["name"] for park in parks if park["name"]),
    )


async def _log(*args) -> None:
    try:
        await save_log(*args)
    except Exception as e:
        # 오류 글에 문장이 들어 있을 수 있어 종류만 남긴다.
        logger.warning("AI 기록을 남기지 못함: %s", type(e).__name__)
