import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  CONDITIONS,
  deferred,
  failure,
  fakeApi,
  fakeKakao,
  renderApp,
} from '../test/helpers.jsx'

const URL = 'GET /conditions'
const card = () => screen.findByRole('region', { name: '러닝 지수' })
const text = async () => (await card()).textContent

/** 40.5점 예시에서 일부만 바꾼 답. */
const conditions = ({ index, weather, air, ...rest } = {}) => ({
  ...CONDITIONS,
  index: { ...CONDITIONS.index, ...index },
  weather: weather === null ? null : { ...CONDITIONS.weather, ...weather },
  air: air === null ? null : { ...CONDITIONS.air, ...air },
  ...rest,
})
const NO_SCORE = { score: null, grade: null, low_factors: [] }

async function open(body, expected) {
  const calls = fakeApi({ [URL]: typeof body === 'function' ? body : { body } })
  renderApp('/')
  await waitFor(async () => expect(await text()).toContain(expected))
  return calls
}

describe('보여주는 것', () => {
  test('점수, 등급, 안내, 점수를 낮춘 것, 네 값과 기준 시각', async () => {
    await open(CONDITIONS, '40.5')
    const shown = await text()
    for (const part of [
      '주의',
      '가볍게 뛰는 편이 좋아요.',
      '점수를 낮춘 것: 높은 기온, 초미세먼지 나쁨',
      '30°C',
      '초미세먼지 나쁨',
      '강수확률 20%',
      '약해요',
      '14:00 기준',
    ]) {
      expect(shown).toContain(part)
    }
  })

  test('요약을 누르면 자세히 펼쳐진다', async () => {
    await open(CONDITIONS, '40.5')
    const summary = screen.getByRole('button', { name: /주의 40.5 · 30°C/ })
    expect(summary.getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(summary)
    expect(summary.getAttribute('aria-expanded')).toBe('true')
  })

  test.each([
    [['rain'], {}, '비가 오고 있어요'],
    [['snow'], {}, '눈이 오고 있어요'],
    [['air_very_bad'], { air: { pm10_grade: 'very_bad' } }, '미세먼지가 매우 나쁨이에요'],
    [['heat_alert'], {}, '폭염 특보가 내려졌어요'],
    [['cold_alert'], {}, '한파 특보가 내려졌어요'],
  ])('위험하면(%s) 점수 없이 실내 운동을 권한다', async (reasons, change, reason) => {
    const index = { ...NO_SCORE, status: 'indoor', reasons }
    await open(conditions({ index, ...change }), '지금은 실내 운동을 권장해요')
    const shown = await text()
    expect(shown).toContain(reason)
    expect(shown).toContain('30°C')
    expect(shown).not.toMatch(/40\.5|null/)
  })

  test('오래된 대기질은 표시하고 점수에 넣지 않았다고 알린다', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-28T18:20:00+09:00'))
    const body = conditions({ index: { score: 46.2, low_factors: ['temperature'] }, air: { stale: true } })
    await open(body, '오래된 정보')
    expect(await text()).toContain('4시간 전 값이라 점수에 넣지 않았어요.')
  })

  test('빠진 값은 알 수 없음으로, 특보를 모르면 확인하지 못했다고 보여준다', async () => {
    const weather = { precipitation_probability: null, wind_speed_ms: null }
    await open(conditions({ weather, air: null, missing: ['forecast', 'air', 'alerts'] }), '40.5')
    const shown = await text()
    expect(shown).toContain('강수확률 알 수 없음')
    expect(shown).toContain('특보를 확인하지 못했어요. 기상청에서 확인해 주세요.')
    const values = within(await card()).getAllByRole('definition').map((dd) => dd.textContent)
    expect(values.filter((value) => value === '알 수 없음')).toHaveLength(2)
    expect(shown).not.toMatch(/null|undefined|NaN/)
  })

  test('날씨가 모두 없어도 화면이 열린다', async () => {
    const index = { ...NO_SCORE, status: 'unavailable' }
    const missing = ['weather', 'forecast', 'air', 'alerts']
    await open(conditions({ index, weather: null, air: null, missing }), '계산할 수 없어요')
    expect(await text()).not.toMatch(/null|undefined|NaN|기준/)
  })
})

describe('다시 불러오기', () => {
  test('계산할 수 없으면 받은 값과 함께 보여주고 다시 부른다', async () => {
    let body = conditions({ index: { ...NO_SCORE, status: 'unavailable' }, missing: ['forecast'] })
    const calls = await open(() => ({ body }), '러닝 지수를 계산할 수 없어요')
    expect(await text()).toContain('30°C')
    body = CONDITIONS
    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await waitFor(async () => expect(await text()).toContain('40.5'))
    expect(calls).toHaveLength(2)
    // 누른 버튼이 사라져도 커서는 카드에 남는다.
    expect((await card()).contains(document.activeElement)).toBe(true)
  })

  test('요청이 실패하면 서버의 안내와 함께 다시 부른다', async () => {
    let reply = failure(500, 'INTERNAL_ERROR')
    await open(() => reply, '서버가 준 문장')
    reply = { body: CONDITIONS }
    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await waitFor(async () => expect(await text()).toContain('40.5'))
    expect(await text()).not.toContain('서버가 준 문장')
  })
})

describe('부르는 때', () => {
  const FAR = { lat: 37.4922, lng: 127.1181 }

  test('줄인 좌표가 같으면 다시 부르지 않는다', async () => {
    const kakao = fakeKakao()
    const calls = await open(CONDITIONS, '40.5')
    kakao.drag({ lat: 37.5098, lng: 127.1031 })
    await screen.findByRole('button', { name: '출발지 지도에서 고른 곳 바꾸기' })
    expect(await text()).toContain('40.5')
    expect(calls).toHaveLength(1)
  })

  test('옮기면 앞 점수를 바로 치우고, 앞 출발지의 늦은 응답은 버린다', async () => {
    const kakao = fakeKakao()
    const [lake, far] = [deferred(), deferred()]
    fakeApi({ [URL]: ({ search }) => (search.includes('37.49') ? far.promise : lake.promise) })
    renderApp('/')
    await waitFor(() => expect(kakao.marker).not.toBeNull())
    expect(await text()).toContain('러닝 지수를 불러오고 있어요…')
    kakao.drag(FAR)
    await act(async () => lake.resolve({ body: CONDITIONS }))
    expect(await text()).not.toContain('40.5')
    await act(async () =>
      far.resolve({ body: conditions({ index: { score: 82, grade: 'good', low_factors: [] } }) }),
    )
    expect(await text()).toContain('지금 뛰기 좋아요.')

    const next = deferred()
    fakeApi({ [URL]: () => next.promise })
    kakao.drag({ lat: 37.52, lng: 127.12 })
    expect(await text()).not.toContain('지금 뛰기 좋아요.')
  })

  describe('다른 탭에 다녀왔을 때', () => {
    let hidden = false
    const comeBack = () =>
      act(async () => {
        for (hidden of [true, false]) document.dispatchEvent(new Event('visibilitychange'))
      })

    afterEach(() => vi.useRealTimers())

    async function openAndWait(minutes, body) {
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
        hidden ? 'hidden' : 'visible',
      )
      const calls = await open(body, '40.5')
      const later = Date.now() + minutes * 60_000
      vi.spyOn(Date, 'now').mockReturnValue(later)
      return calls
    }

    test('10분이 지났으면 다시 부른다', async () => {
      const calls = await openAndWait(11, CONDITIONS)
      // 점수가 나온 다음에야 돌아온 것을 알아챈다.
      await waitFor(async () => {
        await comeBack()
        expect(calls).toHaveLength(2)
      })
    })

    test('10분이 안 지났으면 부르지 않는다', async () => {
      const calls = await openAndWait(9, CONDITIONS)
      await comeBack()
      expect(calls).toHaveLength(1)
    })

    test('받는 동안과 실패했을 때는 있던 값을 그대로 둔다', async () => {
      let reply = { body: CONDITIONS }
      await openAndWait(11, () => reply)
      const { promise, resolve } = deferred()
      reply = promise
      await comeBack()
      expect(await text()).toContain('40.5')
      await act(async () => resolve(failure(500, 'INTERNAL_ERROR')))
      expect(await text()).toContain('40.5')
      expect(await text()).toContain('14:00 기준')
    })
  })
})
