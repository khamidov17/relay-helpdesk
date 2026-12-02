;(() => {
  const script = document.currentScript
  if (!script || !script.dataset.key) return
  const key = script.dataset.key
  const base = new URL(script.src).origin
  const host = document.createElement('div')
  document.body.appendChild(host)
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = `<style>:host{all:initial;position:fixed;inset:auto 20px 20px auto;z-index:2147483645;font:15px/1.45 system-ui;color:#20241e}*{box-sizing:border-box}button,input,textarea{font:inherit}button{cursor:pointer;background:#215943;color:white;border:0;border-radius:9px;padding:9px 15px}#toggle{float:right;box-shadow:0 3px 14px #0003}section{margin-bottom:10px;width:min(330px,calc(100vw - 40px));padding:16px;background:white;border:1px solid #ddd;border-radius:16px;box-shadow:0 5px 30px #0002}h2{font:600 17px system-ui;margin:0 0 8px}input,textarea{display:block;width:100%;margin:5px 0;padding:8px;border:1px solid #aaa;border-radius:6px}textarea{resize:vertical}#feed{max-height:32vh;overflow:auto}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}small{display:block;color:#675050}[hidden]{display:none!important}</style><section hidden aria-label="Support chat"><h2>Contact support</h2><div id="feed" role="log" aria-live="polite"></div><form><div id="identity"><input name="name" placeholder="Your name" aria-label="Your name" required maxlength="120"><input name="email" type="email" placeholder="Email address" aria-label="Email address" required maxlength="254"></div><textarea name="body" placeholder="Write a message…" aria-label="Message" required maxlength="8000"></textarea><button>Send</button><small role="status"></small></form></section><button id="toggle" aria-expanded="false">Chat with us</button>`
  const el = (selector) => shadow.querySelector(selector)
  const random = (size) =>
    Array.from(crypto.getRandomValues(new Uint8Array(size)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('')
  const storageKey = 'relay.chat.' + base + '.' + key
  let token
  try {
    token = localStorage.getItem(storageKey)
  } catch {}
  if (!/^[a-f0-9]{64}$/.test(token || '')) {
    token = random(32)
    try {
      localStorage.setItem(storageKey, token)
    } catch {}
  }
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  let timer,
    cursor = '',
    loading = false,
    pending,
    previous
  function known() {
    el('#identity').hidden = true
    el('[name=name]').required = false
    el('[name=email]').required = false
  }
  async function refresh() {
    if (loading) return
    loading = true
    try {
      const res = await fetch(base + '/api/widget?after=' + cursor, {
        headers,
        credentials: 'omit',
      })
      if (!res.ok) throw Error('Connection interrupted')
      const { messages } = await res.json()
      messages.forEach((m) => {
        const p = document.createElement('p')
        const label = document.createElement('b')
        label.textContent = (m.authorType === 'agent' ? m.authorName || 'Support' : 'You') + ': '
        p.append(label, document.createTextNode(m.body))
        for (const file of m.attachments || []) {
          const button = document.createElement('button')
          button.textContent = 'Download ' + file.filename
          button.onclick = async () => {
            try {
              const res = await fetch(base + '/api/widget/attachment?id=' + file.id, {
                headers,
                credentials: 'omit',
              })
              if (!res.ok) throw Error()
              const url = URL.createObjectURL(await res.blob())
              const link = document.createElement('a')
              link.href = url
              link.download = file.filename
              link.click()
              setTimeout(() => URL.revokeObjectURL(url), 60000)
            } catch {
              el('small').textContent = 'Could not download the attachment.'
            }
          }
          p.append(document.createElement('br'), button)
        }
        el('#feed').append(p)
        cursor = m.id
      })
      if (messages.length) {
        known()
        el('#feed').scrollTop = el('#feed').scrollHeight
      }
    } catch {
      el('small').textContent = 'Reconnecting…'
    } finally {
      loading = false
    }
  }
  el('#toggle').onclick = () => {
    const panel = el('section')
    panel.hidden = !panel.hidden
    el('#toggle').setAttribute('aria-expanded', String(!panel.hidden))
    clearInterval(timer)
    if (!panel.hidden) {
      refresh()
      timer = setInterval(refresh, 2500)
    }
  }
  el('form').onsubmit = async (e) => {
    e.preventDefault()
    const form = el('form')
    const data = Object.fromEntries(new FormData(form))
    if (!pending || previous !== data.body) {
      pending = random(16)
      previous = data.body
    }
    el('form button').disabled = true
    try {
      const res = await fetch(base + '/api/widget', {
        method: 'POST',
        headers,
        credentials: 'omit',
        body: JSON.stringify({ ...data, key, requestId: pending }),
      })
      if (!res.ok) throw Error((await res.json()).error || 'Please try again.')
      known()
      pending = null
      form.elements.body.value = ''
      el('small').textContent = ''
      await refresh()
    } catch (err) {
      el('small').textContent = err.message
    } finally {
      el('form button').disabled = false
    }
  }
})()
