// films (layouts/videos/single.html, layouts/partials/video-card.html)
document.addEventListener('DOMContentLoaded', () => {
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches

  // a film's page: each chapter time seeks the player to it and starts it
  const film = document.getElementById('film')
  if (film) for (const b of document.querySelectorAll('.video-chapters__t')) {
    b.addEventListener('click', () => {
      film.currentTime = Number(b.dataset.t)
      film.play().catch(() => {})
      film.focus({ preventScroll: true })
      film.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' })
    })
  }

  // a film card's poster: plays the film in its dialog (the link to the film's page stays the fallback)
  for (const a of document.querySelectorAll('[data-film-modal]')) {
    const dlg = document.getElementById(a.dataset.filmModal)
    if (!dlg || typeof dlg.showModal !== 'function') continue
    const v = dlg.querySelector('video')
    const open = () => {
      document.documentElement.classList.add('film-modal-open')   // the page behind does not scroll
      dlg.showModal()
      v.play().catch(() => {})
    }
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return   // a new tab still opens the page
      e.preventDefault(); open()
    })
    a.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); open() } })   // Space too, as on a button
    dlg.querySelector('[data-film-close]')?.addEventListener('click', () => dlg.close())
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close() })   // a click on the backdrop
    dlg.addEventListener('close', () => { v.pause(); document.documentElement.classList.remove('film-modal-open'); a.focus() })
  }
})
