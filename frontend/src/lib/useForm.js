import { useEffect, useRef, useState } from 'react'
import { REJECTED } from './rules.js'

/** 서버가 알려준 틀린 칸을 화면의 칸별 안내로 바꾼다. */
function rejectedFields({ fields }) {
  return Object.fromEntries(
    fields.filter((name) => REJECTED[name]).map((name) => [name, REJECTED[name]]),
  )
}

/**
 * 로그인, 가입, 탈퇴가 함께 쓰는 입력 흐름: 검사하고, 한 번만 보내고, 실패를 알맞은 곳에 보여준다.
 * - validate(values): 칸 이름별 안내 문장. 문제가 없는 칸은 null
 * - submit(values): 서버에 보내기. 실패하면 ApiError를 던진다
 * - explain(error): 서버 오류를 다르게 보여주고 싶을 때 { 칸: 내용 }을 돌려준다. form은 버튼 위에 나온다
 * - others: 이 폼 밖에 있는 칸의 ref. 틀렸을 때 커서를 옮기는 데 쓴다
 */
export function useForm({ initial, validate, submit, explain, others }) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [sending, setSending] = useState(false)
  const formRef = useRef(null)
  // 상태는 다음에 그릴 때 바뀌므로, 연달아 눌러도 한 번만 보내도록 바로 바뀌는 ref로 막는다.
  const busy = useRef(false)
  // 커서를 옮겨야 할 안내. 그 안내가 화면에 나오기 전에 도는 effect가 먼저 써 버리지 않게 안내를 그대로 둔다.
  const moveFocus = useRef(null)

  // 안내가 화면에 나온 뒤에 커서를 옮겨야 화면 낭독기가 칸과 안내를 함께 읽는다.
  useEffect(() => {
    if (moveFocus.current !== errors) return
    moveFocus.current = null
    const first = Object.keys(initial).find((name) => errors[name])
    const input = others?.[first]?.current ?? formRef.current?.elements[first]
    input?.focus()
  }, [errors, initial, others])

  function showErrors(next) {
    moveFocus.current = next
    setErrors(next)
  }

  async function onSubmit(event) {
    event.preventDefault()
    if (busy.current) return
    setMessage(null)
    const wrong = validate(values)
    if (Object.values(wrong).some(Boolean)) {
      showErrors(wrong)
      return
    }

    busy.current = true
    setErrors({})
    setSending(true)
    try {
      await submit(values)
    } catch (error) {
      const { form: text, ...found } = explain?.(error) ?? rejectedFields(error)
      if (Object.keys(found).length) showErrors(found)
      else setMessage(text ?? error.message)
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  const setError = (name, text) => setErrors((now) => ({ ...now, [name]: text }))

  function field(name) {
    return {
      name,
      value: values[name],
      error: errors[name],
      onChange: (event) => {
        const { value } = event.target
        setValues((now) => ({ ...now, [name]: value }))
        setError(name, null)
      },
    }
  }

  return {
    form: { ref: formRef, onSubmit, noValidate: true },
    field,
    setError,
    message,
    clearMessage: () => setMessage(null),
    sending,
  }
}
