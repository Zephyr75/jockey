// The file entries of an Explain report, folded: a file's heading (### `path`)
// and the lines right under it (its status, the key ideas it implements and
// what it does) stay; the rest of the entry (its table, what to look at) opens
// with a click on the heading. One button before the first entry opens or
// closes them all.

const MAX_KEPT = 2 // the paragraphs under a heading that stay in sight

// A file's heading: a level-3 heading (level 4 in older reports) that starts with a path in backticks.
function isFileHead(el: Element): el is HTMLElement {
  if (!/^H[34]$/.test(el.tagName) || el.firstElementChild?.tagName !== 'CODE') return false
  for (let n = el.firstChild; n && n !== el.firstElementChild; n = n.nextSibling) if (n.textContent?.trim()) return false
  return true
}

/** foldFiles folds every file entry among the root's children, once per render. */
export function foldFiles(root: HTMLElement) {
  if (root.querySelector(':scope > .foldable')) return // folded already (two renders can finish on the same page)
  const heads = [...root.children].filter(isFileHead)
  let n = 0
  for (const head of heads) {
    const level = Number(head.tagName[1])
    const entry: Element[] = []
    for (let x = head.nextElementSibling; x && !(/^H[1-6]$/.test(x.tagName) && Number(x.tagName[1]) <= level); x = x.nextElementSibling) entry.push(x)
    let kept = 0
    while (kept < Math.min(MAX_KEPT, entry.length) && entry[kept].tagName === 'P') kept++
    const rest = entry.slice(kept)
    if (!rest.length) continue
    const fold = document.createElement('div')
    fold.className = 'fold'
    fold.dataset.fold = head.dataset.fold = String(n++)
    rest[0].before(fold)
    fold.append(...rest)
    head.classList.add('foldable')
    head.tabIndex = 0
    head.setAttribute('role', 'button')
    head.setAttribute('aria-expanded', 'false')
  }
  if (!n) return
  const all = document.createElement('button')
  all.className = 'fold-all'
  all.type = 'button'
  root.querySelector('.foldable')!.before(all)
  label(root)
}

/** setFold opens or closes one file entry, by its fold element or its heading. */
export function setFold(el: HTMLElement, open: boolean) {
  const root = el.parentElement
  const id = el.dataset.fold
  if (!root || id === undefined) return
  root.querySelector(`.fold[data-fold="${id}"]`)?.classList.toggle('open', open)
  root.querySelector(`.foldable[data-fold="${id}"]`)?.setAttribute('aria-expanded', String(open))
  label(root)
}

/** onFoldClick handles a click (or Enter, Space) in the report: on a file's heading, or on the open-all button. */
export function onFoldClick(e: Event): boolean {
  const t = e.target as HTMLElement
  if (t.closest('.pq-slot')) return false
  const head = t.closest<HTMLElement>('.foldable')
  if (head) {
    setFold(head, head.getAttribute('aria-expanded') !== 'true')
    return true
  }
  const all = t.closest<HTMLElement>('.fold-all')
  if (all?.parentElement) {
    const root = all.parentElement
    const open = !everyOpen(root)
    root.querySelectorAll<HTMLElement>(':scope > .foldable').forEach((h) => setFold(h, open))
    return true
  }
  return false
}

function everyOpen(root: HTMLElement) {
  return [...root.querySelectorAll(':scope > .fold')].every((f) => f.classList.contains('open'))
}

function label(root: HTMLElement) {
  const all = root.querySelector<HTMLElement>(':scope > .fold-all')
  if (all) all.textContent = everyOpen(root) ? 'Close all files' : 'Open all files'
}
