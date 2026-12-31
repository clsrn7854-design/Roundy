import { Link, useLocation } from 'react-router'
import { FormMessage, PasswordField, SubmitButton, TextField } from '../components/fields.jsx'
import { Page } from '../components/Page.jsx'
import { request } from '../lib/api.js'
import { blankEmailError, blankPasswordError, REJECTED } from '../lib/rules.js'
import { startSession } from '../lib/session.js'
import { useForm } from '../lib/useForm.js'

const INITIAL = { email: '', password: '' }

const validate = ({ email, password }) => ({
  email: blankEmailError(email),
  password: blankPasswordError(password),
})

async function submit({ email, password }) {
  const body = { email: email.trim(), password }
  // 로그인되면 GuestOnly가 보던 화면으로 보낸다.
  startSession(await request('/auth/login', { method: 'POST', body }))
}

/** 서버는 64자가 넘는 비밀번호를 422로 답한다. 가입할 수 없는 비밀번호이므로 틀린 로그인으로 알린다. */
function explain({ fields }) {
  if (fields.includes('email')) return { email: REJECTED.email }
  if (fields.includes('password')) return { form: '이메일이나 비밀번호가 맞지 않아요.' }
}

export function LoginPage() {
  const { state } = useLocation()
  const { form, field, message, sending } = useForm({
    initial: INITIAL,
    validate,
    submit,
    explain,
  })

  return (
    <Page
      title="로그인"
      // 로그인하지 않아도 볼 수 있는 화면에서 왔을 때만 그 화면으로 돌아간다.
      backTo={state?.backState ? state.from : '/'}
      backState={state?.backState}
    >
      {state?.expired && (
        <FormMessage>로그인이 만료됐어요. 다시 로그인하면 보던 화면으로 돌아가요.</FormMessage>
      )}
      <form className="form" {...form}>
        <TextField label="이메일" type="email" autoComplete="email" {...field('email')} />
        <PasswordField label="비밀번호" autoComplete="current-password" {...field('password')} />
        {message && <FormMessage>{message}</FormMessage>}
        <SubmitButton sending={sending}>{sending ? '로그인 중…' : '로그인'}</SubmitButton>
      </form>
      <Link className="button" to="/signup" state={state} replace>
        회원가입
      </Link>
    </Page>
  )
}
