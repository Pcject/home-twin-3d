// Lightweight DOM reconciler for escaped card markup.
const last = new WeakMap()
const keys = ['data-section', 'data-pick', 'data-info', 'data-act', 'data-room', 'data-filter', 'data-key']

function identity(node) {
  if (node.nodeType !== 1) return node.nodeName
  const tag = node.localName
  if (tag === 'label') {
    const control = node.querySelector('[data-do]')
    if (control) return 'label/' + identity(control)
  }
  if (tag === 'option') return 'option/' + node.value
  if (node.hasAttribute('data-do')) return tag + '/' + node.getAttribute('data-key') + '/' + node.getAttribute('data-do')
  for (const attr of keys) if (node.hasAttribute(attr)) return tag + '/' + attr + '/' + node.getAttribute(attr)
  return tag
}

function attributes(node, wanted, editing) {
  if (editing) {
    if (node.disabled !== wanted.disabled) node.disabled = wanted.disabled
    return
  }
  if (node.localName !== 'ha-icon') {
    for (let i = node.attributes.length - 1; i >= 0; --i) {
      const name = node.attributes[i].name
      if (name === 'open' && node.localName === 'details') continue
      if (name !== 'data-editing' && !wanted.hasAttribute(name)) node.removeAttribute(name)
    }
  }
  for (const { name, value } of wanted.attributes) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value)
  }
}

function update(node, wanted) {
  if (node.nodeType !== 1) {
    if (node.nodeValue !== wanted.nodeValue) node.nodeValue = wanted.nodeValue
    return
  }
  const tag = node.localName
  if (tag === 'output' && node.parentElement?.querySelector('input[data-editing]')) return
  const form = tag === 'input' || tag === 'select'
  const editing = form && node.hasAttribute('data-editing')
  attributes(node, wanted, editing)
  if (editing || tag === 'ha-icon') return
  const value = form ? wanted.value : null
  if (node.firstChild || wanted.firstChild) reconcile(node, wanted)
  if (form && node.value !== value) node.value = value
}

function reconcile(parent, fragment) {
  const pool = new Map()
  for (const child of parent.childNodes) {
    const id = identity(child)
    if (!pool.has(id)) pool.set(id, [])
    pool.get(id).push(child)
  }
  const pairs = Array.from(fragment.childNodes, wanted => [pool.get(identity(wanted))?.shift(), wanted])
  for (const leftovers of pool.values()) for (const child of leftovers) child.remove()
  let cursor = parent.firstChild
  for (const [node, wanted] of pairs) {
    if (!node) { parent.insertBefore(wanted, cursor); continue }
    if (node !== cursor) {
      if (parent.moveBefore) parent.moveBefore(node, cursor)
      else parent.insertBefore(node, cursor)
    }
    if (node.localName !== 'article' || node.querySelector('input, select') || !node.isEqualNode(wanted)) update(node, wanted)
    cursor = node.nextSibling
  }
}

export function patch(root, html) {
  const previous = last.get(root)
  const key = root.getAttribute('data-key')
  const switched = previous && previous.key !== key
  if (!switched && previous?.html === html && previous.first === root.firstChild && !previous.deferred) {
    for (const { control, value, output, text } of previous.forms) {
      if (control.hasAttribute('data-editing')) continue
      if (control.value !== value) control.value = value
      if (output && output.textContent !== text) output.textContent = text
    }
    return
  }
  const template = root.ownerDocument.createElement('template')
  template.innerHTML = html
  if (switched || !root.firstChild) root.replaceChildren(template.content)
  else reconcile(root, template.content)
  const deferred = !!root.querySelector('[data-editing]')
  const forms = deferred ? [] : Array.from(root.querySelectorAll('input, select'), control => {
    const output = control.parentElement?.querySelector('output')
    return { control, value: control.value, output, text: output?.textContent }
  })
  last.set(root, { html, key, first: root.firstChild, deferred, forms })
}
