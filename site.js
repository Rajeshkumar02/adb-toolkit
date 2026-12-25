// Shared by the website pages. Page scripts after this one may use $, $$ and calm.
const $ = (selector, from = document) => from.querySelector(selector)
const $$ = (selector, from = document) => [...from.querySelectorAll(selector)]
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

// A fork published on GitHub Pages points at its own repository.
if (location.hostname.endsWith('.github.io')) {
  const user = location.hostname.split('.')[0]
  const first = location.pathname.split('/')[1]
  const repo = first && !first.endsWith('.html') ? first : location.hostname
  if (user.toLowerCase() !== 'rajeshkumar02' || repo !== 'adb-toolkit') {
    const url = `https://github.com/${user}/${repo}`
    for (const link of $$('[data-repo]')) link.href = url
    for (const block of $$('[data-clone]')) block.textContent = `git clone ${url}.git\ncd ${repo}\nnpm install\nnpm run build\nnpm start`
  }
}

// Header, menu and the back-to-top button.
{
  const bar = $('.bar')
  const menu = $('.menu')
  const toTop = $('.to-top')
  const onScroll = () => {
    bar.classList.toggle('scrolled', scrollY > 8)
    toTop.classList.toggle('show', scrollY > 700)
  }
  addEventListener('scroll', onScroll, { passive: true })
  onScroll()
  toTop.addEventListener('click', () => scrollTo({ top: 0 }))

  const setMenu = (open) => {
    bar.classList.toggle('open', open)
    menu.setAttribute('aria-expanded', open)
  }
  menu.addEventListener('click', () => setMenu(!bar.classList.contains('open')))
  addEventListener('click', (e) => { if (!bar.contains(e.target) || e.target.closest('a')) setMenu(false) })
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false) })
}

// Copy buttons on command blocks.
for (const copy of $$('.copy')) {
  const code = $('code', copy.closest('.code'))
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent.trim())
      copy.textContent = 'Copied ✓'
      copy.classList.add('done')
    } catch {
      getSelection().selectAllChildren(code)
      copy.textContent = 'Selected'
    }
    setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('done') }, 1800)
  })
}

// Enlarged screenshots: any [data-zoom] element, with its markers if it has them.
const shots = $$('[data-zoom]')
if (shots.length) {
  document.body.insertAdjacentHTML('beforeend', `
    <dialog class="viewer" aria-label="Enlarged screenshot">
      <div class="zoom-bar">
        <p></p>
        <button type="button" data-step="-1" aria-label="Previous screenshot">‹</button>
        <button type="button" data-step="1" aria-label="Next screenshot">›</button>
        <button type="button" data-close aria-label="Close">✕</button>
      </div>
      <div class="zoom-scroll"></div>
      <p class="zoom-note muted">Swipe sideways to see the whole screenshot.</p>
    </dialog>`)
  const viewer = $('.viewer')
  const scroller = $('.zoom-scroll', viewer)
  let shown = 0
  const center = () => { scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2 }
  const enlarge = (index) => {
    shown = (index + shots.length) % shots.length
    scroller.replaceChildren(shots[shown].firstElementChild.cloneNode(true))
    const image = $('img', scroller)
    image.loading = 'eager'
    image.addEventListener('load', center)
    $('p', viewer).textContent = shots[shown].dataset.caption
    if (!viewer.open) viewer.showModal()
    document.dispatchEvent(new CustomEvent('viewer', { detail: true }))
    requestAnimationFrame(center)
  }
  shots.forEach((shot, i) => shot.addEventListener('click', () => enlarge(i)))
  viewer.addEventListener('click', (e) => {
    if (e.target === viewer || e.target.closest('[data-close]')) return viewer.close()
    const step = e.target.closest('[data-step]')
    if (step) enlarge(shown + Number(step.dataset.step))
  })
  viewer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') enlarge(shown - 1)
    if (e.key === 'ArrowRight') enlarge(shown + 1)
  })
  viewer.addEventListener('close', () => document.dispatchEvent(new CustomEvent('viewer', { detail: false })))
}

// Reveal content as it scrolls into view.
if (!calm) {
  for (const group of $$('[data-stagger]')) {
    $$(':scope > *', group).forEach((item, i) => {
      item.classList.add('reveal')
      item.style.setProperty('--i', i % 3)
    })
  }
  document.documentElement.classList.add('anim')
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      target.classList.add('in')
      seen.unobserve(target)
    }
  }, { rootMargin: '0px 0px -6% 0px' })
  $$('.reveal').forEach((item) => seen.observe(item))
}
