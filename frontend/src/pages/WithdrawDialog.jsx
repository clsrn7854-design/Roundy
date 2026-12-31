import { useId, useLayoutEffect, useRef } from 'react'
import { FormMessage, PasswordField, SubmitButton } from '../components/fields.jsx'
import { request } from '../lib/api.js'
import { blankPasswordError } from '../lib/rules.js'
import { endSession, getSession } from '../lib/session.js'
import { useForm } from '../lib/useForm.js'
import './WithdrawDialog.css'

const INITIAL = { password: '' }

const validate = ({ password }) => ({ password: blankPasswordError(password) })

async function submit({ password }) {
  const { token } = getSession()
  await request('/users/me/withdraw', { method: 'POST', body: { password } })
  // 그다음 RequireLogin이 지도로 보내고 안내를 보여준다.
  endSession('withdrawn', token)
}

/** 64자가 넘는 비밀번호는 서버가 422로 답하지만, 가입할 수 없는 비밀번호이므로 틀린 것으로 알린다. */
function explain({ code, message, fields }) {
  if (code === 'PASSWORD_MISMATCH') return { password: message }
  if (fields.includes('password')) return { password: '비밀번호가 맞지 않아요.' }
}

/** 열려 있을 때만 그린다. 닫으면 적은 비밀번호도 함께 사라진다. */
export function WithdrawDialog({ onClose }) {
  const titleId = useId()
  const warningId = useId()
  const ref = useRef(null)
  const { form, field, message, sending } = useForm({
    initial: INITIAL,
    validate,
    submit,
    explain,
  })

  // showModal은 커서를 창 안에 가두고, close는 창을 연 버튼으로 커서를 돌려보낸다.
  // 화면에서 빠지기 전에 닫아야 해서 useLayoutEffect를 쓴다.
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={warningId}
      onCancel={(event) => {
        event.preventDefault()
        if (!sending) onClose()
      }}
      onClose={({ currentTarget: dialog }) => {
        // Esc를 연달아 누르면 브라우저가 cancel을 막아도 닫는다. 보내는 중이면 다시 연다.
        // 이 신호는 늦게 오므로, 이미 다시 열렸거나 화면에서 빠졌으면 할 일이 없다.
        if (dialog.open || !dialog.isConnected) return
        if (sending) dialog.showModal()
        else onClose()
      }}
    >
      <form className="form" {...form}>
        <h2 id={titleId}>정말 탈퇴할까요?</h2>
        <p id={warningId}>계정과 저장한 장소, 즐겨찾기가 모두 지워지고 되돌릴 수 없어요.</p>
        <PasswordField label="비밀번호" autoComplete="current-password" {...field('password')} />
        {message && <FormMessage>{message}</FormMessage>}
        <div className="dialog-buttons">
          <button className="button" type="button" disabled={sending} onClick={onClose}>
            취소
          </button>
          <SubmitButton kind="danger" sending={sending}>
            {sending ? '탈퇴 중…' : '탈퇴하기'}
          </SubmitButton>
        </div>
      </form>
    </dialog>
  )
}
