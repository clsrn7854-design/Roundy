import { useId } from 'react'
import { request } from '../lib/api.js'
import { useForm } from '../lib/useForm.js'
import { Dialog } from './Dialog.jsx'
import { FormMessage, SubmitButton } from './fields.jsx'

const NOTHING = {}

/** 내 목록에서 하나를 지우기 전에 묻는 창. path는 DELETE를 보낼 주소다. */
export function RemoveDialog({ title, path, onRemoved, onClose }) {
  const titleId = useId()

  async function submit() {
    try {
      await request(path, { method: 'DELETE' })
    } catch (error) {
      // 다른 탭에서 이미 지웠다.
      if (error.code !== 'NOT_FOUND') throw error
    }
    onRemoved()
  }

  const { form, message, sending } = useForm({ initial: NOTHING, validate: () => NOTHING, submit })

  return (
    <Dialog labelledBy={titleId} busy={sending} onClose={onClose}>
      <form className="form" {...form}>
        <h2 id={titleId}>{title}</h2>
        {message && <FormMessage>{message}</FormMessage>}
        <div className="dialog-buttons">
          <button className="button" type="button" disabled={sending} onClick={onClose}>
            취소
          </button>
          <SubmitButton kind="danger" sending={sending}>
            {sending ? '삭제 중…' : '삭제'}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  )
}
