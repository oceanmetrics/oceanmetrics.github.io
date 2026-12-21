// a film page (layouts/videos/single.html): each chapter time seeks the player to it and starts it
document.addEventListener('DOMContentLoaded', () => {
  const film = document.getElementById('film')
  if (!film) return
  for (const b of document.querySelectorAll('.video-chapters__t')) {
    b.addEventListener('click', () => {
      film.currentTime = Number(b.dataset.t)
      film.play().catch(() => {})
      film.focus({ preventScroll: true })
      film.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    })
  }
})
