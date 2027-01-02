import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { detailLink } from '../lib/courseDetail.js'
import { accessText, courseName, kmText, paceText, timeText, unverifiedText } from '../lib/courseText.js'
import './CourseCards.css'

// 넘기기가 이만큼 멈춰야 고른다. 지나가는 카드마다 고르면 지도가 계속 움직인다.
const SETTLE_MS = 120

// 상세를 연 결과와 카드. 뒤로 오면 그 카드로 커서를 돌려준다. 새로고침하면 사라진다.
let opened = null

const middle = (element) => {
  const { left, width } = element.getBoundingClientRect()
  return left + width / 2
}

/**
 * 점수순 코스 카드. 모바일은 옆으로 넘겨 가운데 온 카드를, PC는 누른 카드를 onSelect(순서)로 알린다.
 * id는 이 결과의 번호이고, start는 찾을 때의 출발지다. reasons는 AI가 쓴 추천 이유({코스 번호: 글})다.
 */
export function CourseCards({
  id,
  start,
  courses,
  reasons = {},
  selected,
  onSelect,
  pace,
  title,
}) {
  const titleId = useId()
  const list = useRef(null)
  const timer = useRef(null)
  const reasonOf = (course) => reasons[course.id] ?? course.reason

  const settle = useEffectEvent(() => {
    const center = middle(list.current)
    const distances = [...list.current.children].map((card) => Math.abs(middle(card) - center))
    const nearest = distances.indexOf(Math.min(...distances))
    if (nearest !== selected) onSelect(nearest)
  })

  const centerSelected = useEffectEvent(() => {
    const box = list.current
    box.scrollTo({ left: box.scrollLeft + middle(box.children[selected]) - middle(box) })
  })

  // 지도의 번호나 키보드로 골라도 그 카드가 가운데로 온다. 넘겨서 골랐으면 이미 가운데다.
  useEffect(() => {
    centerSelected()
  }, [selected])

  // 카드가 나오자마자 누른 것을 돌아온 것으로 보지 않게, 처음 그릴 때 이미 있던 것만 본다.
  const [before] = useState(() => opened)
  const returnToOpened = useEffectEvent(() => {
    if (opened?.id !== id || opened !== before) return
    const { index } = opened
    opened = null
    list.current.children[index].querySelector('a').focus()
    if (index !== selected) onSelect(index)
  })

  useEffect(() => {
    returnToOpened()
  }, [])

  // 휴대폰을 돌리면 카드 너비가 달라져 다른 카드가 가운데로 온다.
  // 화면을 떠날 때 ref가 비는 것과 함께 끊으려고 useLayoutEffect를 쓴다(useEffect의 정리는 더 늦다).
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => centerSelected())
    observer.observe(list.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const box = list.current
    const onScroll = () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(settle, SETTLE_MS)
    }
    box.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(timer.current)
      box.removeEventListener('scroll', onScroll)
    }
  }, [])

  return (
    <section className="courses" aria-labelledby={titleId}>
      <h2 id={titleId} ref={title} tabIndex={-1} className="visually-hidden">
        추천 코스 {courses.length}개를 찾았어요
      </h2>
      <ol ref={list} className="course-list">
        {courses.map((course, i) => (
          <Card
            key={course.id}
            course={course}
            reason={reasonOf(course)}
            rank={i + 1}
            pace={pace}
            pressed={i === selected}
            onPress={() => onSelect(i)}
            detail={detailLink(course, 'courses', {
              rank: i + 1,
              score: course.score,
              reason: reasonOf(course),
              access_m: course.access_m,
              start,
            })}
            onOpen={() => {
              opened = { id, index: i }
            }}
          />
        ))}
      </ol>
      <p className="courses-note">
        <span>예상 시간은 1km {paceText(pace)} 기준 · 고도 Copernicus DEM</span>
        <span className="courses-ai">
          {courses.some((course) => reasons[course.id]) && '추천 이유는 AI가 코스 데이터로 썼어요'}
        </span>
      </p>
    </section>
  )
}

function Card({ course, reason, rank, pace, pressed, onPress, detail, onOpen }) {
  const name = courseName(course)
  const unverified = unverifiedText(course.unverified_ratio)
  return (
    <li className="course">
      <div className="course-top">
        <h3>
          {/* 버튼을 카드 전체로 넓혀서(CSS) 어디를 눌러도 골라진다. */}
          <button type="button" aria-pressed={pressed} onClick={onPress}>
            <span className="course-rank">{rank}위</span> {name}
          </button>
        </h3>
        <span className="course-score">
          <span className="visually-hidden">추천 점수 </span>
          {course.score.toFixed(1)}점
        </span>
      </div>
      <dl className="course-values">
        <Value name="거리">{kmText(course.distance_m)}</Value>
        <Value name="예상 시간">{timeText(course.distance_m, pace)}</Value>
        <Value name="오르막">{course.elevation_gain_m}m</Value>
        <Value name="입구까지">{accessText(course.access_m)}</Value>
        <Value name="화장실">{course.toilet_count}곳</Value>
      </dl>
      <p className="course-reason">{reason}</p>
      <div className="course-bottom">
        {unverified && (
          <p className="course-caution">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 4l9 16H3z" />
              <path d="M12 10v4.5M12 17v.4" />
            </svg>
            {unverified}
          </p>
        )}
        <Link className="course-more" {...detail} aria-label={`${name} 자세히 보기`} onClick={onOpen}>
          자세히 보기
        </Link>
      </div>
    </li>
  )
}

function Value({ name, children }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  )
}
