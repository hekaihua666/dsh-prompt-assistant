window.__ModuleLoader__.load({
  id: 'dsh-prompt-assistant',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useEffect, useLayoutEffect, useRef } = React
    const key = 'dsh-prompt-assistant'
    const defaults = { enabled: true, mode: 'inline', provider: '', model: '', depth: 4, history: true, continueDraft: false, delay: 650,
      followUp: true, historyMin: 1, draftMin: 3, swaps: 3, word: true, showKeys: true,
      timeout: 25, length: 50, guidance: '', accept: 'Tab' }

    function apply(ctx) {
      const listeners = new Set()
      const statusListeners = new Set()
      const dismissed = new Map()
      let preferences = defaults
      let status = '尚未发起预测'
      try {
        preferences = { ...defaults, ...JSON.parse(localStorage.getItem(key) ?? localStorage.getItem('dsh-prompt-hint')) }
      } catch { /* 损坏的本地偏好不影响主输入框。 */ }

      // 两个槽位和设置页共用偏好。保存到当前客户端，不写入聊天记录。
      function usePreferences() {
        return React.useSyncExternalStore(fn => {
          listeners.add(fn)
          return () => listeners.delete(fn)
        }, () => preferences)
      }
      function save(patch) {
        preferences = { ...preferences, ...patch }
        localStorage.setItem(key, JSON.stringify(preferences))
        for (const notify of listeners) notify()
      }
      // 预测状态只用于设置页底部的提示，单独订阅，不写进本地偏好。
      function useStatus() {
        return React.useSyncExternalStore(fn => {
          statusListeners.add(fn)
          return () => statusListeners.delete(fn)
        }, () => status)
      }
      function setStatus(text) {
        status = text
        for (const notify of statusListeners) notify()
      }
      async function request(method, payload, signal) {
        const response = await fetch('api/' + key, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ method, payload }), signal
        })
        const reply = await response.json()
        if (!response.ok) throw new Error(reply.error)
        return reply.value
      }

      // 设置页打开期间，用户在别处增减提供方或模型时自动重读目录。
      const catalogListeners = new Set()
      function notifyCatalog() {
        for (const notify of catalogListeners) notify()
      }
      ctx.inject(['remote'], child => {
        try {
          for (const event of ['llm/adapters-updated', 'llm/models-updated', 'settings/document-updated', 'credentials/record-updated', 'credentials/reference-updated']) {
            child.remote.$on(event, notifyCatalog)
          }
        } catch { /* 宿主未提供事件转发时，退回到打开设置或窗口聚焦时刷新。 */ }
      })

      // 按原文位置切后缀，避免全角符号、大小写和空白差异导致多插或漏插。
      function suffix(full, draft) {
        const fold = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ')
        const prefix = fold(draft)
        if (!fold(full).startsWith(prefix)) return ''
        let end = 0
        for (const char of full) {
          end += char.length
          if (fold(full.slice(0, end)) === prefix) {
            const rest = full.slice(end)
            return /\s$/u.test(draft) ? rest.trimStart() : rest
          }
        }
        return ''
      }

      // 仅在光标位于纯文本末尾时接管按键。选区、命令、输入法候选都交还宿主。
      function atEnd(editor, draft) {
        if (!editor || editor.getAttribute('contenteditable') === 'false') return false
        if (!draft) return !editor.textContent.trim()
        const sel = window.getSelection()
        if (!sel?.isCollapsed || !editor.contains(sel.anchorNode) || editor.textContent !== draft) return false
        const range = sel.getRangeAt(0).cloneRange()
        range.selectNodeContents(editor)
        range.setStart(sel.anchorNode, sel.anchorOffset)
        return !range.toString()
      }

      const words = new Intl.Segmenter('zh', { granularity: 'word' })
      // 以相同的分区 id 注册侧栏图标。使用宿主前景色自动适配明暗主题。
      function AssistantIcon({ size = 16, active }) {
        return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, 'data-assistant-icon': true },
          h('path', { d: 'M12 4H6a3.5 3.5 0 0 0-3.5 3.5V15A3.5 3.5 0 0 0 6 18.5H7V22l5-3.5h5a3.5 3.5 0 0 0 3.5-3.5v-2.5 M7 10h4 M7 14h8' }),
          h('path', { d: 'M18 1.5Q18.7 5.8 23 6.5Q18.7 7.2 18 11.5Q17.3 7.2 13 6.5Q17.3 5.8 18 1.5Z',
            strokeWidth: 1.5, fill: active ? 'currentColor' : 'none' }))
      }

      function Suggestion({ sessionId, useInput, useSession, inputActions, prefs }) {
        const input = useInput(state => state)
        const running = useSession(state => state.running)
        const marker = useRef(null)
        const [history, setHistory] = useState([])
        const [options, setOptions] = useState([])
        const [index, setIndex] = useState(0)
        const [busy, setBusy] = useState(false)
        const [tail, setTail] = useState('')
        const [blocked, setBlocked] = useState(null)
        const [caret, setCaret] = useState(false)
        const [typed, setTyped] = useState(false)
        const [composing, setComposing] = useState(false)
        const [wanted, setWanted] = useState(0)
        const [failed, setFailed] = useState(false)
        const [attempt, setAttempt] = useState(0)
        const draft = input.draft || ''
        const idle = !running && input.phase === 'plain' && !input.attachmentIds.length && !input.queue?.length
        const available = idle && !composing && blocked !== draft &&
          (!draft || (caret && draft.length <= 240 && !/[\r\n]|^\s*[\/@]/u.test(draft)))
        const inline = prefs.mode === 'inline'
        const editorOf = () => marker.current?.closest('[data-conversation-session]')?.querySelector('[data-composer-input]')
        const payload = { sessionId, provider: prefs.provider, model: prefs.model, depth: prefs.depth,
          timeout: prefs.timeout, length: prefs.length, guidance: prefs.guidance }

        useLayoutEffect(() => {
          const editor = editorOf()
          if (!editor) return
          const check = () => setCaret(atEnd(editor, draft))
          // 只为实际编辑过的草稿发起续写，打开会话恢复的旧草稿不会自动上传。
          const edit = () => setTyped(true)
          const start = () => setComposing(true)
          const end = () => { setComposing(false); check() }
          check()
          document.addEventListener('selectionchange', check)
          editor.addEventListener('beforeinput', edit, true)
          editor.addEventListener('compositionstart', start)
          editor.addEventListener('compositionend', end)
          return () => {
            document.removeEventListener('selectionchange', check)
            editor.removeEventListener('beforeinput', edit, true)
            editor.removeEventListener('compositionstart', start)
            editor.removeEventListener('compositionend', end)
          }
        }, [draft, idle])

        // 仅取本会话已发送的用户文字。较新的记录排在前面，不建立跨会话词库。
        useEffect(() => {
          if (!prefs.history || running) return
          const abort = new AbortController()
          request('history', { sessionId }, abort.signal).then(setHistory).catch(() => {})
          return () => abort.abort()
        }, [running, prefs.history])

        useLayoutEffect(() => {
          if (!running) return
          setTyped(false)
          dismissed.delete(sessionId)
          setTail('')
          setOptions([])
          setIndex(0)
          setBlocked(null)
          setFailed(false)
        }, [running])

        // 手动换一条时保留原建议，失败或重复时仍可采纳。回看只在内存中切换。
        useEffect(() => {
          if (running) { setWanted(0); return }
          if (!prefs.followUp || !available || draft || wanted < options.length || wanted > prefs.swaps) return
          const abort = new AbortController()
          setBusy(true)
          request('predict', { ...payload, index: wanted }, abort.signal).then(result => {
            if (abort.signal.aborted) return
            setFailed(false)
            if (!result || dismissed.get(sessionId) === result.turn) return
            setOptions(old => [...old, result])
            setIndex(options.length)
            setStatus('最近一次预测已完成')
          }).catch(() => {
            if (abort.signal.aborted) return
            setFailed(true)
            setStatus('未取得建议，请检查模型和响应时间')
          }).finally(() => { if (!abort.signal.aborted) setBusy(false) })
          return () => { abort.abort(); setBusy(false) }
        }, [running, available, draft, wanted, options.length, prefs.followUp, prefs.swaps, attempt])

        // 用户沿着当前建议输入时直接缩短灰字，其次查历史，最后才考虑付费续写。
        const current = prefs.followUp ? options[index] : undefined
        const local = React.useMemo(() => {
          if (!draft || !available) return ''
          const sources = [tail, current?.text, ...(prefs.history && draft.trim().length >= prefs.historyMin ? history : [])]
          for (const full of sources) {
            if (!full) continue
            const rest = suffix(full, draft)
            if (rest) return rest
          }
          return ''
        }, [draft, available, tail, current, prefs.history, prefs.historyMin, history])

        useEffect(() => {
          // 不让废弃的模型续写变成下一份草稿的历史候选。
          if (!draft || (tail && !tail.startsWith(draft))) setTail('')
          if (!typed || !available || !prefs.continueDraft || local || draft.trim().length < prefs.draftMin) return
          const abort = new AbortController()
          const timer = setTimeout(async () => {
            try {
              const result = await request('continue', { ...payload, draft }, abort.signal)
              if (!abort.signal.aborted && result) setTail(draft + result.text)
            } catch {
              if (!abort.signal.aborted) setStatus('续写未完成，请检查模型和响应时间')
            }
          }, prefs.delay)
          return () => { clearTimeout(timer); abort.abort() }
        }, [typed, available, draft, local, prefs, tail])

        // 不保留对一条旧草稿的屏蔽，用户改写后可再次用相同前缀。
        useEffect(() => {
          if (!draft) setTyped(false)
          if (blocked !== null && blocked !== draft) setBlocked(null)
        }, [draft])

        const text = available && (draft ? local : current?.text)
        // 首次预测失败时没有灰字可显示，直接在输入框里留一条可重试的提示。
        // ↓ 重试不受“换一条次数”限制，所以关闭换一条后也提示按 ↓。
        const notice = prefs.followUp && failed && !current && !draft && available
          ? (busy ? '正在重新预测…' : '预测未完成，按 ↓ 重试') : ''
        const shown = Boolean(text || notice)
        useLayoutEffect(() => {
          if (!shown) return
          const editor = editorOf()
          if (!editor) return
          function onKey(event) {
            const key = event.key
            const accept = prefs.accept === 'Tab' ? key === 'Tab' && !event.ctrlKey
              : key === 'ArrowRight' && event.ctrlKey
            if (event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
                event.shiftKey || (event.ctrlKey && !accept) || event.metaKey || event.altKey ||
                !editor.contains(event.target) || !atEnd(editor, draft)) return
            if (!draft && key === 'ArrowDown' && !busy &&
                (index + 1 < options.length || (prefs.swaps && wanted < prefs.swaps) || failed)) {
              // 候选失败后序号已经前移，这次 ↓ 重试同一个序号，不额外消耗换条次数。
              if (index + 1 < options.length) setIndex(index + 1)
              else if (failed) setAttempt(n => n + 1)
              else setWanted(wanted + 1)
            } else if (!draft && prefs.swaps && key === 'ArrowUp' && index > 0) {
              setIndex(index - 1)
            } else if (!text && key === 'Escape') {
              setFailed(false)
              setBlocked(draft)
            } else if (text && (key === 'Escape' || accept || (prefs.word && key === 'ArrowRight'))) {
              let part = text
              if (!accept && key === 'ArrowRight') {
                for (const token of words.segment(text)) {
                  if (token.isWordLike) { part = text.slice(0, token.index + token.segment.length); break }
                }
              }
              if (key !== 'Escape' && !inputActions.insertText(part, inputActions.captureInsertion())) return
              if (key === 'Escape' || part === text) {
                setTyped(false)
                setBlocked(key === 'Escape' ? draft : draft + text)
                if (!draft && current) {
                  dismissed.set(sessionId, current.turn)
                  setOptions([])
                  setWanted(0)
                  setIndex(0)
                  setFailed(false)
                }
                setTail('')
              } else setTail(draft + text)
            } else return
            event.preventDefault()
            event.stopImmediatePropagation()
          }
          window.addEventListener('keydown', onKey, true)
          return () => window.removeEventListener('keydown', onKey, true)
        }, [shown, text, inputActions, draft, index, busy, wanted, options, prefs, failed])

        // 用编辑器最后一个字符的实际边界定位，字体、缩放、换行与滚动均由浏览器计算。
        useLayoutEffect(() => {
          if (!inline || !shown) return
          const editor = editorOf()
          const box = marker.current
          if (!editor || !box.offsetParent) return
          function position() {
            const parent = box.offsetParent
            if (!parent) return
            const base = parent.getBoundingClientRect()
            const bounds = editor.getBoundingClientRect()
            const style = getComputedStyle(editor)
            const line = parseFloat(style.lineHeight) || 24
            let x = bounds.left + parseFloat(style.paddingLeft)
            let y = bounds.top + parseFloat(style.paddingTop)
            if (draft) {
              const range = document.createRange()
              range.selectNodeContents(editor)
              const last = Array.from(range.getClientRects()).at(-1)
              if (!last) return
              x = last.right
              y = last.top + (last.height - line) / 2
            }
            Object.assign(box.style, {
              left: x - base.left + 'px', top: y - base.top + 'px',
              width: Math.max(0, bounds.right - x) + 'px', font: style.font,
              lineHeight: line + 'px', visibility: y + line < bounds.top || y >= bounds.bottom ? 'hidden' : 'visible'
            })
          }
          position()
          const resize = new ResizeObserver(position)
          resize.observe(editor)
          document.addEventListener('scroll', position, true)
          return () => { resize.disconnect(); document.removeEventListener('scroll', position, true) }
        }, [shown, draft, inline])

        // 还有候选可切换时提示“换一条”，当前序号请求失败则提示“重试”。
        const canDown = prefs.swaps && (index + 1 < options.length || wanted < prefs.swaps)
        const retry = failed && index + 1 >= options.length
        const style = {
          display: shown ? 'flex' : 'none', alignItems: 'center', gap: 8,
          color: 'var(--dsw-alias-label-caption, #9199aa)', pointerEvents: 'none',
          userSelect: 'none', overflow: 'hidden', whiteSpace: 'nowrap',
          ...(inline ? { position: 'absolute', zIndex: 2 } :
            { padding: '5px 14px', fontSize: 14, margin: '0 auto', maxWidth: 'var(--dsh-composer-card-max-width, 952px)' })
        }
        return h('div', { ref: marker, 'data-prompt-hint': shown ? prefs.mode : undefined, style },
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 } }, text || notice),
          text && !draft && prefs.showKeys && h('span', { style: { flexShrink: 0, fontSize: 12 } },
            busy ? '正在换一条…' : prefs.accept + ' 采纳' + (prefs.word ? ' · → 逐词' : '') + (prefs.swaps && index ? ' · ↑ 上一条' : '') +
              (retry ? ' · ↓ 重试' : canDown ? ' · ↓ 换一条' : '')))
      }

      // 提供方与模型都取自当前 Harness 的真实配置；只列出有可用模型的提供方。
      function Settings() {
        const prefs = usePreferences()
        const status = useStatus()
        const [catalog, setCatalog] = useState(null)
        const [error, setError] = useState('')
        const [notice, setNotice] = useState('')
        useEffect(() => {
          let controller
          const load = () => {
            controller?.abort()
            controller = new AbortController()
            const { signal } = controller
            request('providers', {}, signal).then(list => {
              if (signal.aborted) return
              setCatalog(Array.isArray(list) ? list : [])
              setError('')
            }).catch(() => { if (!signal.aborted) setError('无法读取提供方') })
          }
          load()
          const onFocus = () => load()
          window.addEventListener('focus', onFocus)
          catalogListeners.add(onFocus)
          return () => {
            controller?.abort()
            window.removeEventListener('focus', onFocus)
            catalogListeners.delete(onFocus)
          }
        }, [])
        // 已保存的提供方或模型失效时回退到跟随当前会话。
        useEffect(() => {
          if (!catalog) return
          const current = catalog.find(provider => provider.id === prefs.provider)
          if (prefs.provider && !current) {
            save({ provider: '', model: '' })
            setNotice('原选择的提供方当前不可用，已改为跟随当前会话。')
            return
          }
          if (current && prefs.model && !current.models.some(model => model.id === prefs.model)) save({ model: '' })
        }, [catalog, prefs.provider, prefs.model])

        const row = { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center',
          padding: '10px 0', minHeight: 40, borderBottom: '1px solid var(--dsw-alias-border-l1, #8995aa29)', boxSizing: 'border-box' }
        const note = { fontSize: 12, opacity: .72, lineHeight: 1.6 }
        const field = { borderRadius: 8, padding: '5px 9px', font: 'inherit', fontSize: 13,
          border: '1px solid var(--dsw-alias-border-l3, #8995aa60)', color: 'inherit', background: 'transparent', maxWidth: '62%' }
        const select = (label, name, choices, detail) => h('label', { style: row },
          h('span', null, label, detail && h('div', { style: note }, detail)),
          h('select', { value: prefs[name], 'aria-label': label, style: field, onChange: e => {
            const value = e.target.value
            if (name === 'provider') setNotice('')
            save({ [name]: typeof defaults[name] === 'number' ? Number(value) : value,
              ...(name === 'provider' ? { model: '' } : {}) })
          } }, choices.map(([value, title]) => h('option', { key: value, value,
            style: { color: 'CanvasText', background: 'Canvas' } }, title))))
        const toggle = (label, name, detail) => h('label', { style: { ...row, cursor: 'pointer' } },
          h('span', null, label, detail && h('div', { style: note }, detail)),
          h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, 'aria-checked': prefs[name], checked: prefs[name],
            onChange: e => save({ [name]: e.target.checked }), className: 'pa-switch' }))
        const group = (title, summary, ...children) => h('details', { className: 'pa-group' },
          h('summary', null, h('strong', null, title), h('span', { style: note }, summary)),
          h('div', { style: { padding: '0 14px 6px' } }, ...children))
        const counts = (values, unit) => values.map(n => [n, n + ' ' + unit])
        const shortcuts = [[prefs.accept, '采纳'], ['Esc', '忽略']]
        if (prefs.word) shortcuts.push(['→', '逐词'])
        if (prefs.swaps && prefs.followUp) shortcuts.push(['↓', '换一条'], ['↑', '回看'])
        const providers = catalog ?? []
        const selected = providers.find(provider => provider.id === prefs.provider)
        const models = selected?.models ?? []
        const labelOf = item => item.name && item.name !== item.id ? item.name + '（' + item.id + '）' : item.id
        const providerChoices = [['', '跟随当前会话'], ...providers.map(provider => [provider.id, labelOf(provider)])]
        if (prefs.provider && !selected) providerChoices.push([prefs.provider, prefs.provider + (catalog ? '（当前不可用）' : '')])
        const modelChoices = [['', '选择前跟随会话'], ...models.map(model => [model.id, labelOf(model)])]
        if (prefs.provider && prefs.model && !models.some(model => model.id === prefs.model)) {
          modelChoices.push([prefs.model, prefs.model + (catalog ? '（当前不可用）' : '')])
        }
        const providerDetail = error ? '读取失败，保留当前选择；稍后重试。'
          : catalog === null ? '正在读取当前 Harness 中已配置的提供方…'
          : catalog.length ? '按当前 Harness 配置读取，只列出有可用模型的提供方。'
          : '未发现可用提供方，预测将沿用当前会话模型。'
        return h('section', { className: 'pa-settings', style: { maxWidth: 720, padding: '4px 2px 18px', fontSize: 14, lineHeight: 1.55 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 } },
            h('h2', { style: { margin: 0, fontSize: 20, flex: 1 } }, '提示词助手'),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 } },
              prefs.enabled ? '已启用' : '已停用',
              h('input', { type: 'checkbox', role: 'switch', 'aria-label': '启用提示词助手', 'aria-checked': prefs.enabled, className: 'pa-switch',
                checked: prefs.enabled, onChange: e => save({ enabled: e.target.checked }) }))),
          h('div', { style: { display: 'flex', gap: '5px 14px', flexWrap: 'wrap', marginBottom: 8 } },
            shortcuts.map(([k, title]) => h('span', { key: k, style: { fontSize: 12, whiteSpace: 'nowrap' } },
              h('kbd', null, k), ' ', title))),
          toggle('回答后预测下一句', 'followUp', '输入框为空时，每轮最多自动调用一次模型，可能计费。'),
          toggle('当前会话历史补全', 'history', '优先匹配你发过的话，在本地完成。'),
          toggle('停顿后是否让模型续写', 'continueDraft', '会把未发送的草稿交给所选模型，每次停顿都可能计费。'),
          select('显示位置', 'mode', [['inline', '输入框内灰字'], ['dock', '输入框上方']]),
          select('模型提供方', 'provider', providerChoices, providerDetail),
          prefs.provider && select('预测模型', 'model', modelChoices),
          group('预测与风格', '最近 ' + prefs.depth + ' 轮 · 约 ' + prefs.length + ' 字',
            select('上下文', 'depth', [1, 2, 3, 4].map(n => [n, '最近 ' + n + ' 轮'])),
            select('整句建议目标长度', 'length', counts([25, 50, 80, 120], '字')),
            select('整句预测超时', 'timeout', counts([8, 15, 25, 45], '秒')),
            h('label', { style: { display: 'block', padding: '12px 0 6px' } }, '自定义表达偏好',
              h('textarea', { 'aria-label': '自定义表达偏好', value: prefs.guidance, maxLength: 300, rows: 3,
                placeholder: '例如，用我的口吻，优先追问具体例子，少用客套话。',
                style: { ...field, display: 'block', marginTop: 8, width: '100%', maxWidth: '100%', resize: 'vertical', boxSizing: 'border-box' },
                onChange: e => save({ guidance: e.target.value }) }),
              h('div', { style: note }, prefs.guidance.length + '/300 · 随预测请求发送给模型，请勿填写敏感信息。'))),
          group('输入补全', prefs.continueDraft ? '停顿 ' + prefs.delay + ' 毫秒' : '模型续写已关',
            select('历史匹配起始字数', 'historyMin', counts([1, 2, 3, 5, 8], '字')),
            select('续写起始字数', 'draftMin', counts([3, 5, 8, 12, 20], '字')),
            select('停顿时间', 'delay', counts([350, 650, 1000, 1500, 2500], '毫秒')),
            h('p', { style: note }, '停顿时间和续写字数只在开启草稿续写时生效。')),
          group('快捷键与候选', prefs.swaps ? '每轮最多换 ' + prefs.swaps + ' 次' : '关闭切换',
            select('整句采纳', 'accept', [['Tab', 'Tab'], ['Ctrl + →', 'Ctrl + →']]),
            toggle('按 → 逐词采纳', 'word'),
            toggle('在灰字旁显示快捷键', 'showKeys'),
            select('每轮换一条次数', 'swaps', [[0, '关闭'], ...counts([1, 2, 3], '次')]),
            h('p', { style: note }, '按 ↓ 生成新建议会额外调用模型，按 ↑ 回看不计费。')),
          h('div', { role: 'status', style: { ...note, marginTop: 12 } },
            error || notice || (prefs.enabled ? status : '已暂停全部补全')),
          h('div', { style: note }, '设置自动保存。模型会收到近期问答片段，修改后从下一次请求生效。已发出的预测即使取消显示也可能计费。'))
      }

      // 仅在本卡片展示灰字期间隐藏原占位文字。切换模式或卸载时自动恢复。
      ctx.effect(() => {
        const style = document.createElement('style')
        style.textContent = '[data-composer-card]:has([data-prompt-hint="inline"]) [data-composer-placeholder]{visibility:hidden!important}'
        // 样式只覆盖本插件的设置控件，颜色走宿主主题变量并保留浅色兜底。
        style.textContent += `
          .pa-settings .pa-switch{appearance:none;position:relative;flex:none;margin:0;width:34px;height:20px;border:0;border-radius:12px;background:var(--dsw-alias-border-l4, #8995aa65);cursor:pointer}
          .pa-settings .pa-switch:checked{background:var(--dsw-alias-link, #3975ed)}
          .pa-settings .pa-switch:before{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-switch-thumb, white);box-shadow:0 1px 3px #0002;transition:left .15s}
          .pa-settings .pa-switch:checked:before{left:17px}
          .pa-settings kbd{display:inline-block;border-radius:5px;border:1px solid var(--dsw-alias-border-l2, #8995aa45);padding:0 5px;background:var(--dsw-alias-border-l1, #8995aa10);font:inherit;line-height:19px}
          .pa-settings .pa-group{border:1px solid var(--dsw-alias-settings-card-stroke, #8995aa33);border-radius:11px;margin-top:10px}
          .pa-settings summary{display:flex;align-items:center;gap:8px;padding:11px 14px;cursor:pointer;list-style:none}
          .pa-settings summary:hover{background:var(--dsw-alias-interactive-bg-hover, #8995aa0c)}
          .pa-settings summary strong{font-weight:550;margin-right:auto}
          .pa-settings summary:after{content:"";height:6px;width:6px;border-right:1.5px solid;border-bottom:1.5px solid;transform:rotate(45deg);margin:0 3px 3px 4px;opacity:.7}
          .pa-settings details[open] summary:after{transform:rotate(225deg);margin-bottom:-3px}
          .pa-settings :focus-visible{outline:2px solid var(--dsw-alias-link, #3975ed);outline-offset:2px}
          .pa-settings select option{color:CanvasText;background:Canvas}
          @media (prefers-reduced-motion: reduce){.pa-settings .pa-switch:before{transition:none}}
        `
        document.head.append(style)
        return () => style.remove()
      }, 'dsh-Prompt- Assistant · 占位样式')
      function register(slot, component) {
        ctx.slots.inject(slot, () => ctx.slots.register({
          name: slot, id: key, order: 80, label: () => '提示词助手', inject: () => ({})
        }, component))
      }
      for (const [mode, slot] of [['inline', 'conversation.input.overlay'], ['dock', 'conversation.input.dock']]) {
        register(slot, function Mount(props) {
          const prefs = usePreferences()
          return prefs.enabled && prefs.mode === mode && props.sessionId
            ? h(Suggestion, { ...props, key: props.sessionId, prefs }) : null
        })
      }
      register('settings.section', Settings)
      register('settings.section.icon', AssistantIcon)
    }
    return { name: key, inject: ['slots'], apply }
  }
})
