import './style.css'

const categories = ['为你推荐', '电影', '电视剧', '综艺', '动漫']
const samples = [
  { title: '内容将在这里呈现', meta: '电影 · 待接入片源', tone: 'poster-a', tag: 'FEATURED' },
  { title: '探索你的下一部', meta: '电视剧 · 待接入片源', tone: 'poster-b', tag: 'SERIES' },
  { title: '发现更多可能', meta: '纪录片 · 待接入片源', tone: 'poster-c', tag: 'DISCOVER' },
  { title: '把好故事收藏起来', meta: '精选 · 待接入片源', tone: 'poster-d', tag: 'COLLECTION' },
]

const app = document.querySelector('#app')
app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="#" aria-label="VELA 首页">
        <span class="brand-mark">V</span>
        <span class="brand-name">VELA</span>
        <span class="brand-by">BY JIEGEX</span>
      </a>
      <nav class="nav" aria-label="主导航">
        ${categories.map((item, i) => `<button class="nav-item ${i === 0 ? 'active' : ''}" data-category="${item}">${item}</button>`).join('')}
      </nav>
      <label class="search">
        <span aria-hidden="true">⌕</span>
        <input id="search" type="search" placeholder="搜索片名" aria-label="搜索片名" />
        <kbd>/</kbd>
      </label>
    </header>

    <main>
      <section class="hero">
        <div class="hero-copy">
          <p class="eyebrow"><span></span> YOUR PERSONAL CINEMA</p>
          <h1>好内容，<br /><em>值得慢慢看。</em></h1>
          <p class="hero-note">一个安静、简单的观影空间。<br />从发现开始，到沉浸其中。</p>
          <button class="discover" id="discover">开始探索 <span>↗</span></button>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="orb orb-one"></div>
          <div class="orb orb-two"></div>
          <div class="art-line"></div>
          <span class="art-word">V</span>
          <span class="art-caption">VISUAL · ENTERTAINMENT · LIBRARY</span>
        </div>
        <div class="hero-index"><span>01</span><i></i><span>04</span></div>
      </section>

      <section class="section">
        <div class="section-heading">
          <div><p class="eyebrow">CURATED FOR YOU</p><h2 id="section-title">正在发现</h2></div>
          <span class="section-count">COLLECTION <b> / 04</b></span>
        </div>
        <div class="cards" id="cards"></div>
      </section>
    </main>

    <footer><span>© 2026 JIEGEX · VELA</span><span>MADE FOR THE BIG SCREEN</span></footer>
  </div>
`

const cards = document.querySelector('#cards')
const search = document.querySelector('#search')
const renderCards = (query = '') => {
  const filtered = samples.filter(item => `${item.title} ${item.meta} ${item.tag}`.toLowerCase().includes(query.toLowerCase()))
  cards.innerHTML = filtered.length ? filtered.map(item => `
    <article class="media-card" tabindex="0">
      <div class="poster ${item.tone}">
        <span class="poster-tag">${item.tag}</span>
        <span class="poster-symbol">V</span>
        <span class="poster-foot">JIEGEX&nbsp; / &nbsp;VELA</span>
      </div>
      <div class="card-info"><h3>${item.title}</h3><p>${item.meta}</p></div>
    </article>
  `).join('') : '<p class="empty">没有找到匹配内容</p>'
}
renderCards()

document.querySelectorAll('.nav-item').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelector('.nav-item.active')?.classList.remove('active')
    button.classList.add('active')
    document.querySelector('#section-title').textContent = button.dataset.category === '为你推荐' ? '正在发现' : button.dataset.category
  })
})
search.addEventListener('input', event => renderCards(event.target.value))
document.querySelector('#discover').addEventListener('click', () => document.querySelector('#cards').scrollIntoView({ behavior: 'smooth', block: 'center' }))
document.addEventListener('keydown', event => {
  if (event.key === '/' && document.activeElement !== search) {
    event.preventDefault()
    search.focus()
  }
})
