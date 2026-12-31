import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Dialog } from '../components/Dialog.jsx'
import { FormMessage, StatusMessage, SubmitButton, TextField } from '../components/fields.jsx'
import { request } from '../lib/api.js'
import { courseName, kmText } from '../lib/courseText.js'
import { ro } from '../lib/korean.js'
import { COURSE_NAME_MAX, courseNameError } from '../lib/rules.js'
import { getSession, useSession } from '../lib/session.js'
import { useForm } from '../lib/useForm.js'

/** 이 코스의 즐겨찾기. 저장하지 않았으면 undefined. */
async function findFavorite(course) {
  const { items } = await request('/favorites')
  return items.find((item) => item.course.id === course.id)
}

/** 코스를 즐겨찾기에 저장하는 곳. 이미 저장했으면 저장한 이름을 보여준다. */
export function SaveCourse({ course }) {
  const session = useSession()
  // 저장하다가 로그인이 만료됐을 때 적어 둔 이름.
  const [expiredName, setExpiredName] = useState(null)
  if (!session) return <Guest expiredName={expiredName} />
  // 다른 계정으로 로그인하면 그 회원이 저장했는지 다시 확인한다.
  return <Member key={session.token} course={course} onExpired={setExpiredName} />
}

/**
 * 로그인 화면이 상세 자리를 대신하게 한다. 그래서 로그인한 뒤 뒤로 가면 추천 결과가 나온다.
 * save는 돌아왔을 때 저장 창을 열라는 표시이고, 뒤로 돌아올 때는 붙이지 않는다.
 */
function Guest({ expiredName }) {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()

  function goToLogin() {
    const { save: _, ...kept } = state ?? {}
    navigate('/login', {
      replace: true,
      state: {
        from: pathname,
        fromState: { ...kept, save: { name: expiredName } },
        backState: kept,
      },
    })
  }

  return (
    <>
      {expiredName !== null && (
        <FormMessage>로그인이 만료됐어요. 다시 로그인하면 이어서 저장할 수 있어요.</FormMessage>
      )}
      <button type="button" className="button button-main" onClick={goToLogin}>
        로그인하고 저장
      </button>
    </>
  )
}

function Member({ course, onExpired }) {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const [favorite, setFavorite] = useState(null)
  const [checked, setChecked] = useState(false)
  // 저장 창에 채울 이름. 창이 닫혀 있으면 null.
  const [draft, setDraft] = useState(null)
  const button = useRef(null)
  const link = useRef(null)
  const moveFocus = useRef(false)
  const firstName = [...courseName(course)].slice(0, COURSE_NAME_MAX).join('').trim()

  function show(found) {
    moveFocus.current = true
    setDraft(null)
    setFavorite(found)
  }

  useEffect(() => {
    let left = false
    findFavorite(course)
      .then((found) => {
        if (left || !found) return
        // 저장 버튼이 안내로 바뀌므로, 거기 있던 커서를 옮겨 준다.
        moveFocus.current = document.activeElement === button.current
        setFavorite(found)
      })
      // 읽지 못해도 저장할 수 있다. 이미 저장한 코스면 그때 서버가 알려준다.
      .catch(() => {})
      .finally(() => !left && setChecked(true))
    return () => {
      left = true
    }
  }, [course])

  useEffect(() => {
    if (!favorite || !moveFocus.current) return
    moveFocus.current = false
    link.current.focus()
  }, [favorite])

  // 로그인하고 돌아왔으면 저장 창을 연다. 새로고침할 때 또 열리지 않게 표시를 먼저 지운다.
  const openAfterLogin = useEffectEvent(() => {
    const { save, ...kept } = state
    navigate(pathname, { replace: true, state: kept })
    if (!favorite) setDraft(typeof save.name === 'string' ? save.name : firstName)
  })
  const cameToSave = checked && Boolean(state?.save)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (cameToSave) openAfterLogin()
  }, [cameToSave])

  return (
    <>
      <StatusMessage>
        {favorite && `“${favorite.name}”${ro(favorite.name)} 저장했어요`}
      </StatusMessage>
      {favorite ? (
        <Link ref={link} className="button" to="/mypage">
          즐겨찾기에서 보기
        </Link>
      ) : (
        <button
          ref={button}
          type="button"
          className="button button-main"
          onClick={() => setDraft(firstName)}
        >
          이 코스 저장
        </button>
      )}
      {draft !== null && (
        <SaveDialog
          course={course}
          firstName={draft}
          onSaved={show}
          onExpired={onExpired}
          onClose={() => setDraft(null)}
        />
      )}
    </>
  )
}

const validate = ({ name }) => ({ name: courseNameError(name) })

function explain({ code }) {
  if (code === 'NOT_FOUND') {
    return { form: '지워진 코스라 저장할 수 없어요. 코스를 다시 찾아 주세요.' }
  }
}

function SaveDialog({ course, firstName, onSaved, onExpired, onClose }) {
  const titleId = useId()
  const [initial] = useState({ name: firstName })

  async function submit({ name }) {
    let saved
    try {
      saved = await request('/favorites', {
        method: 'POST',
        body: { course_id: course.id, name: name.trim() },
      })
    } catch (error) {
      if (error.code === 'TOKEN_INVALID' && !getSession()) {
        onExpired(name)
        return
      }
      if (error.code !== 'ALREADY_FAVORITE') throw error
      saved = await findFavorite(course).catch(() => null)
      if (!saved) throw error
    }
    onSaved(saved)
  }

  const { form, field, message, sending } = useForm({ initial, validate, submit, explain })

  return (
    <Dialog labelledBy={titleId} busy={sending} onClose={onClose}>
      <form className="form" {...form}>
        <div>
          <h2 id={titleId}>코스 저장</h2>
          <p>
            {courseName(course)} · {kmText(course.distance_m)}
          </p>
        </div>
        <TextField
          label="코스 이름"
          type="text"
          autoComplete="off"
          hint={`${COURSE_NAME_MAX}자까지`}
          {...field('name')}
        />
        {message && <FormMessage>{message}</FormMessage>}
        <div className="dialog-buttons">
          <button className="button" type="button" disabled={sending} onClick={onClose}>
            취소
          </button>
          <SubmitButton sending={sending}>{sending ? '저장 중…' : '저장'}</SubmitButton>
        </div>
      </form>
    </Dialog>
  )
}
