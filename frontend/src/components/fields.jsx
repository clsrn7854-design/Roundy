import { useId, useState } from 'react'
import './fields.css'

export function TextField({ label, error, hint, children, ...input }) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(' ')
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-row">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...input}
        />
        {children}
      </div>
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
    </div>
  )
}

export function PasswordField(props) {
  const [shown, setShown] = useState(false)
  return (
    <TextField {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" spellCheck={false}>
      <button
        type="button"
        className="field-toggle"
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
      >
        보기
      </button>
    </TextField>
  )
}

/**
 * 보내는 버튼. disabled로 막으면 키보드로 누른 사람의 커서가 사라져서 aria-disabled로 알리기만 한다.
 * 실제로 막는 일은 폼의 onSubmit이 한다. 버튼이 폼 밖에 있으면 form에 폼의 id를 준다.
 */
export function SubmitButton({ kind = 'main', form, sending, blocked = false, children }) {
  return (
    <button
      type="submit"
      form={form}
      className={`button button-${kind}${sending ? ' button-sending' : ''}`}
      aria-disabled={sending || blocked}
    >
      {children}
    </button>
  )
}

/** 오류 안내. 나타나는 순간 화면 낭독기가 바로 읽는다. */
export function FormMessage({ children }) {
  return (
    <p className="form-message form-message-error" role="alert">
      {children}
    </p>
  )
}

/**
 * 성공 안내. 화면 낭독기는 이미 있던 영역의 글이 바뀔 때만 확실히 읽으므로,
 * 알릴 것이 없을 때도 지우지 말고 비워 둔다.
 */
export function StatusMessage({ children }) {
  return (
    <p className="form-message form-message-success" role="status">
      {children}
    </p>
  )
}
