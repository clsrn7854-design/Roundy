import { useId } from 'react'
import { Dialog } from '../components/Dialog.jsx'
import { FormMessage, PasswordField, SubmitButton } from '../components/fields.jsx'
import { request } from '../lib/api.js'
import { clearConditions } from '../lib/courseConditions.js'
import { blankPasswordError } from '../lib/rules.js'
import { endSession, getSession } from '../lib/session.js'
import { useForm } from '../lib/useForm.js'

const INITIAL = { password: '' }

const validate = ({ password }) => ({ password: blankPasswordError(password) })

async function submit({ password }) {
  const { token } = getSession()
  await request('/users/me/withdraw', { method: 'POST', body: { password } })
  clearConditions()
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
  const { form, field, message, sending } = useForm({
    initial: INITIAL,
    validate,
    submit,
    explain,
  })

  return (
    <Dialog labelledBy={titleId} describedBy={warningId} busy={sending} onClose={onClose}>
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
    </Dialog>
  )
}
