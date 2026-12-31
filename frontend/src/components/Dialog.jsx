import { useLayoutEffect, useRef } from 'react'
import './Dialog.css'

/**
 * 화면 가운데의 창. 열려 있을 때만 그린다. labelledBy와 describedBy는 안에 있는 제목과 설명의 id다.
 * busy면(보내는 중) Esc로 닫히지 않는다.
 */
export function Dialog({ labelledBy, describedBy, busy = false, onClose, children }) {
  const ref = useRef(null)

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
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      onClose={({ currentTarget: dialog }) => {
        // Esc를 연달아 누르면 브라우저가 cancel을 막아도 닫는다. 보내는 중이면 다시 연다.
        // 이 신호는 늦게 오므로, 이미 다시 열렸거나 화면에서 빠졌으면 할 일이 없다.
        if (dialog.open || !dialog.isConnected) return
        if (busy) dialog.showModal()
        else onClose()
      }}
    >
      {children}
    </dialog>
  )
}
