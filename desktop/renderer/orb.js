/** 悬浮球：单击展开锻炉；按住拖动换位置；右键菜单。 */
const orb = document.getElementById('orb')
const api = window.forge
let gesture = null

orb.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  event.preventDefault()
  orb.setPointerCapture?.(event.pointerId)
  const pointerId = event.pointerId
  gesture = { pointerId, startX: event.screenX, startY: event.screenY, origin: null, moved: false }
  api.getOrbPosition().then((position) => {
    if (gesture?.pointerId === pointerId) gesture.origin = { x: Number(position.x) || 0, y: Number(position.y) || 0 }
  }).catch(() => { /* 取不到窗口原点时不拖动，不影响单击展开 */ })
})

orb.addEventListener('pointermove', (event) => {
  if (!gesture || gesture.pointerId !== event.pointerId || !gesture.origin) return
  const dx = event.screenX - gesture.startX
  const dy = event.screenY - gesture.startY
  if (!gesture.moved && Math.hypot(dx, dy) < 4) return
  gesture.moved = true
  orb.classList.add('dragging')
  api.moveOrb({ x: gesture.origin.x + dx, y: gesture.origin.y + dy })
})

function finish(event, cancelled = false) {
  if (!gesture || (event && gesture.pointerId !== event.pointerId)) return
  const wasDrag = gesture.moved
  gesture = null
  orb.classList.remove('dragging')
  if (!cancelled && !wasDrag) api.expandFromOrb()
}
orb.addEventListener('pointerup', (event) => finish(event))
orb.addEventListener('pointercancel', (event) => finish(event, true))
orb.addEventListener('contextmenu', (event) => { event.preventDefault(); api.showOrbMenu() })
orb.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); api.expandFromOrb() } })
