// 백엔드 호출은 모두 여기를 지난다. 실패하면 화면에 그대로 보여줄 문장을 담은 ApiError를 던진다.
import { endSession, getSession } from './session.js'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
const TIMEOUT_MS = 10_000
const UNREACHABLE = '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'

export class ApiError extends Error {
  /** fields는 422일 때 틀린 칸 이름 목록이다. */
  constructor(status, code, message, fields = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

export async function request(path, { method = 'GET', body, timeoutMs = TIMEOUT_MS } = {}) {
  const token = getSession()?.token
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  let data
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    data = response.status === 204 ? null : await response.json()
  } catch {
    throw new ApiError(0, 'UNREACHABLE', UNREACHABLE)
  }
  if (response.ok) return data

  const error = toApiError(response, data?.detail)
  if (error.code === 'TOKEN_INVALID' && token) endSession('expired', token)
  throw error
}

function toApiError(response, detail) {
  const { status } = response
  if (Array.isArray(detail)) {
    const fields = detail.map(({ loc }) => loc.at(-1))
    return new ApiError(status, 'INVALID_INPUT', '입력한 내용을 확인해 주세요.', fields)
  }
  if (!detail?.message) return new ApiError(status, 'UNREACHABLE', UNREACHABLE)
  const seconds = Number(response.headers.get('Retry-After'))
  const message =
    status === 429 && seconds > 0
      ? `요청이 많아요. ${seconds}초 후 다시 시도해 주세요.`
      : detail.message
  return new ApiError(status, detail.code, message)
}
