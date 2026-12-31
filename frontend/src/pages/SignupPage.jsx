import { Link, useLocation } from 'react-router'
import { FormMessage, PasswordField, SubmitButton, TextField } from '../components/fields.jsx'
import { Page } from '../components/Page.jsx'
import { request } from '../lib/api.js'
import { emailError, newPasswordError, nicknameError } from '../lib/rules.js'
import { startSession } from '../lib/session.js'
import { useForm } from '../lib/useForm.js'

const INITIAL = { email: '', password: '', nickname: '' }

const validate = ({ email, password, nickname }) => ({
  email: emailError(email),
  password: newPasswordError(password),
  nickname: nicknameError(nickname),
})

async function submit({ email, password, nickname }) {
  const body = { email: email.trim(), password, nickname: nickname.trim() }
  // 가입하면 바로 로그인된다. 그다음 GuestOnly가 보던 화면으로 보낸다.
  startSession(await request('/auth/signup', { method: 'POST', body }))
}

export function SignupPage() {
  const { state } = useLocation()
  const { form, field, message, sending } = useForm({
    initial: INITIAL,
    validate,
    submit,
    explain: ({ code, message: text }) =>
      code === 'EMAIL_TAKEN'
        ? {
            email: (
              <>
                {text}{' '}
                <Link to="/login" state={state} replace>
                  로그인하기
                </Link>
              </>
            ),
          }
        : undefined,
  })

  return (
    <Page title="회원가입" backTo="/login" backState={state}>
      <form className="form" {...form}>
        <TextField label="이메일" type="email" autoComplete="email" {...field('email')} />
        <PasswordField
          label="비밀번호"
          autoComplete="new-password"
          hint="8자 이상. 잊으면 되찾을 수 없으니 꼭 기억해 두세요."
          {...field('password')}
        />
        <TextField
          label="닉네임"
          type="text"
          autoComplete="nickname"
          hint="20자까지"
          {...field('nickname')}
        />
        {message && <FormMessage>{message}</FormMessage>}
        <SubmitButton sending={sending}>{sending ? '가입 중…' : '가입하고 시작하기'}</SubmitButton>
      </form>
    </Page>
  )
}
