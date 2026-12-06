// 英文單字聊天練習：題庫來自 Y-CC-k/1200（public/vocab/grade3~6.json）
// 機器人用句子語音引導，學生聽句子後填入缺少的單字，機器人即時回饋。
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { isSpeechSupported, speakText, stopSpeaking } from '../utils/speechVoices'

interface VocabEntry {
  word: string
  phonetic: string
  pos: string
  chinese: string
  sentence: string
}

interface VocabWeek {
  week: number
  content: VocabEntry[]
}

interface VocabGrade {
  gradeName: string
  weeks: VocabWeek[]
}

interface Question {
  entry: VocabEntry
  /** 句子中挖空後的樣子 */
  blanked: string
  /** 正確答案（句子裡實際出現的詞，可能是複數／變化形） */
  answer: string
  attempts: number
}

interface TrainerMessage {
  id: number
  role: 'bot' | 'student'
  text: string
  entry?: VocabEntry
  kind?: 'question' | 'feedback' | 'info'
}

interface SpeechPart {
  text: string
  lang: 'en-US' | 'zh-TW'
  rate?: number
}

const GRADES = [3, 4, 5, 6] as const
const WORD_RE = /[A-Za-z][A-Za-z'’\-]*/g
const BLANK = '_____'

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 把單字拆成可接受的拼法（含複數、進行式、過去式、比較級等常見變化） */
function wordForms(raw: string): Set<string> {
  const forms = new Set<string>()
  const parts = raw
    .toLowerCase()
    .split(/[(),;/]/)
    .map((s) => s.trim())
    .filter(Boolean)

  const addPart = (part: string) => {
    if (!part) return
    forms.add(part)
    // 多字詞（post office / living room…）也接受其中的單字
    for (const piece of part.split(/\s+/)) if (piece) forms.add(piece)

    forms.add(part + 's')
    forms.add(part + 'es')
    forms.add(part + 'd')
    forms.add(part + 'ed')
    forms.add(part + 'ing')
    if (part.endsWith('e')) {
      const stem = part.slice(0, -1)
      forms.add(stem + 'ing')
      forms.add(stem + 'ed')
      forms.add(stem + 'er')
      forms.add(stem + 'est')
    }
    if (part.endsWith('y') && part.length > 1) {
      const stem = part.slice(0, -1)
      forms.add(stem + 'ies')
      forms.add(stem + 'ied')
      forms.add(stem + 'ier')
      forms.add(stem + 'iest')
    }
    if (part.endsWith('s') && part.length > 2) forms.add(part.slice(0, -1))
    if (part.length >= 3) {
      const last = part.slice(-1)
      if (!'aeiou'.includes(last)) {
        forms.add(part + last + 'ed')
        forms.add(part + last + 'ing')
      }
    }
  }

  for (const part of parts) {
    addPart(part)
    for (const piece of part.split(/\s+/)) addPart(piece)
  }
  return forms
}

/** 在句子中找出目標單字（含變化形），回傳實際出現的詞與位置 */
function locateWord(sentence: string, rawWord: string): { token: string; index: number } | null {
  const forms = wordForms(rawWord)
  let best: { token: string; index: number } | null = null
  for (const match of sentence.matchAll(WORD_RE)) {
    const token = match[0]
    if (!forms.has(token.toLowerCase())) continue
    if (match.index === undefined) continue
    // 多個命中時取最長（避免只命中 the / a 之類的短字）
    if (!best || token.length > best.token.length) best = { token, index: match.index }
  }
  return best
}

function buildQuestion(entry: VocabEntry): Question | null {
  const located = locateWord(entry.sentence, entry.word)
  if (!located) return null
  const blanked =
    entry.sentence.slice(0, located.index) +
    BLANK +
    entry.sentence.slice(located.index + located.token.length)
  return { entry, blanked, answer: located.token, attempts: 0 }
}

function shuffled<T>(items: T[]): T[] {
  const list = [...items]
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

/** 去掉單字後面括號裡的補充（draw (drew) → draw） */
function displayWord(word: string): string {
  return word.replace(/\s*\(.*?\)\s*/g, '').trim()
}

export function VocabularyTrainer() {
  const [grade, setGrade] = useState<number>(3)
  const [week, setWeek] = useState<number>(1)
  const [data, setData] = useState<VocabGrade | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [messages, setMessages] = useState<TrainerMessage[]>([])
  const [current, setCurrent] = useState<Question | null>(null)
  const [input, setInput] = useState('')
  const [stats, setStats] = useState({ correct: 0, wrong: 0 })
  const [questionNo, setQuestionNo] = useState(0)
  const [answered, setAnswered] = useState(false)
  const [hintUsed, setHintUsed] = useState(false)
  const [autoSpeak, setAutoSpeak] = useState(true)
  const [speaking, setSpeaking] = useState(false)

  const cacheRef = useRef<Record<number, VocabGrade>>({})
  const deckRef = useRef<VocabEntry[]>([])
  const messageIdRef = useRef(0)
  const chatRef = useRef<HTMLDivElement | null>(null)
  const autoSpeakRef = useRef(autoSpeak)
  const mountedRef = useRef(true)
  const speakTimerRef = useRef<number | null>(null)
  /** 每輪開始時的中文招呼：等第一題出現時一起排進語音序列，避免被截斷 */
  const pendingGreetingRef = useRef<string | null>(null)

  useEffect(() => {
    autoSpeakRef.current = autoSpeak
  }, [autoSpeak])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (speakTimerRef.current !== null) window.clearTimeout(speakTimerRef.current)
      stopSpeaking()
    }
  }, [])

  // 訊息更新時自動捲到底
  useEffect(() => {
    const el = chatRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, current])

  const pushMessage = useCallback((message: Omit<TrainerMessage, 'id'>) => {
    messageIdRef.current += 1
    setMessages((prev) => [...prev, { ...message, id: messageIdRef.current }])
  }, [])

  /** 依序朗讀多段文字（例如：中文回饋用中文聲、英文句子用英文聲） */
  const speakParts = useCallback(
    (parts: SpeechPart[], defaultRate = 0.9) => {
      const queue = parts.filter((part) => part.text.trim())
      if (!isSpeechSupported() || queue.length === 0) return
      try {
        if (speakTimerRef.current !== null) window.clearTimeout(speakTimerRef.current)
        setSpeaking(true)
        // 有些裝置不會回報朗讀結束，30 秒後強制復原按鈕狀態
        speakTimerRef.current = window.setTimeout(() => {
          speakTimerRef.current = null
          if (mountedRef.current) setSpeaking(false)
        }, 30000)

        let index = 0
        const playNext = () => {
          if (!mountedRef.current) return
          const part = queue[index]
          index += 1
          if (!part) {
            if (speakTimerRef.current !== null) {
              window.clearTimeout(speakTimerRef.current)
              speakTimerRef.current = null
            }
            setSpeaking(false)
            return
          }
          speakText(part.text, {
            lang: part.lang,
            rate: part.rate ?? defaultRate,
            onEnd: playNext,
          })
        }
        playNext()
      } catch {
        setSpeaking(false)
      }
    },
    [],
  )

  const speak = useCallback(
    (text: string, rate = 0.9, lang: 'en-US' | 'zh-TW' = 'en-US') => {
      speakParts([{ text, lang, rate }], rate)
    },
    [speakParts],
  )

  const speakIfAuto = useCallback(
    (parts: SpeechPart[], rate = 0.9) => {
      if (autoSpeakRef.current) speakParts(parts, rate)
    },
    [speakParts],
  )

  const loadGrade = useCallback(async (g: number): Promise<VocabGrade> => {
    const cached = cacheRef.current[g]
    if (cached) return cached
    const response = await fetch(`/vocab/grade${g}.json`)
    if (!response.ok) throw new Error(`grade${g} ${response.status}`)
    const json = (await response.json()) as VocabGrade
    cacheRef.current[g] = json
    return json
  }, [])

  // 切換年級：載入對應題庫
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    loadGrade(grade)
      .then((loaded) => {
        if (cancelled) return
        setData(loaded)
        setWeek((prev) => (loaded.weeks.some((w) => w.week === prev) ? prev : loaded.weeks[0]?.week ?? 1))
      })
      .catch(() => {
        if (!cancelled) setError('單字題庫載入失敗，請重新整理再試一次。')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [grade, loadGrade])

  const startRound = useCallback(
    (source: VocabGrade, selectedWeek: number) => {
      const weekData = source.weeks.find((w) => w.week === selectedWeek) ?? source.weeks[0]
      if (!weekData) return
      const pool = weekData.content.filter((entry) => buildQuestion(entry) !== null)
      deckRef.current = shuffled(pool.length > 0 ? pool : weekData.content)
      setStats({ correct: 0, wrong: 0 })
      setQuestionNo(0)
      setCurrent(null)
      setAnswered(false)
      setHintUsed(false)
      setInput('')
      stopSpeaking()
      setSpeaking(false)
      messageIdRef.current += 1
      setMessages([
        {
          id: messageIdRef.current,
          role: 'bot',
          text: `嗨！我是英文助教 🤖\n我們用「聽句子 → 填單字」來練習 ${source.gradeName}第 ${weekData.week} 週的單字。\n準備好就開始吧！`,
        },
      ])
      // 中文招呼排進第一題的語音序列：先中文招呼，再英文題目
      pendingGreetingRef.current = `嗨！我是英文助教。我們用聽句子、填單字來練習 ${source.gradeName}第 ${weekData.week} 週的單字。準備好就開始吧！`
    },
    [],
  )

  // 題庫或週次改變：重新開始一輪
  useEffect(() => {
    if (data) startRound(data, week)
  }, [data, week, startRound])

  const nextQuestion = useCallback(() => {
    let deck = deckRef.current
    if (deck.length === 0) {
      const weekData = data?.weeks.find((w) => w.week === week)
      if (!weekData) return
      deck = shuffled(weekData.content.filter((entry) => buildQuestion(entry) !== null))
      deckRef.current = deck
    }
    const entry = deck.pop()
    if (!entry) return
    const question = buildQuestion(entry)
    if (!question) return

    setCurrent(question)
    setAnswered(false)
    setHintUsed(false)
    setInput('')
    setQuestionNo((prev) => prev + 1)
    pushMessage({
      role: 'bot',
      kind: 'question',
      entry,
      text: `第 ${questionNo + 1} 題：請聽句子，把缺少的單字填進去。\n\n「${question.blanked}」\n\n提示：${entry.pos}「${entry.chinese}」`,
    })
    const parts: SpeechPart[] = []
    if (pendingGreetingRef.current) {
      parts.push({ text: pendingGreetingRef.current, lang: 'zh-TW', rate: 0.95 })
      pendingGreetingRef.current = null
    }
    parts.push({ text: `Question ${questionNo + 1}.`, lang: 'en-US', rate: 0.9 })
    parts.push({ text: entry.sentence, lang: 'en-US', rate: 0.88 })
    speakIfAuto(parts)
  }, [data, week, questionNo, pushMessage, speakIfAuto])

  const checkAnswer = useCallback(
    (raw: string) => {
      if (!current) return
      const normalized = normalize(raw)
      const forms = wordForms(current.entry.word)
      const correct = normalized === normalize(current.answer) || forms.has(normalized)

      if (correct) {
        setAnswered(true)
        setStats((prev) => ({ ...prev, correct: prev.correct + 1 }))
        pushMessage({
          role: 'bot',
          kind: 'feedback',
          entry: current.entry,
          text: `✅ 答對了！ ${displayWord(current.entry.word)} ${current.entry.phonetic}（${current.entry.pos}）${current.entry.chinese}\n\n完整句子：${current.entry.sentence}`,
        })
        speakIfAuto([
          {
            text: `答對了！${displayWord(current.entry.word)}，意思是「${current.entry.chinese}」。`,
            lang: 'zh-TW',
            rate: 0.95,
          },
          { text: current.entry.sentence, lang: 'en-US', rate: 0.88 },
        ])
        return
      }

      const attempts = current.attempts + 1
      const next = { ...current, attempts }
      setCurrent(next)

      if (attempts >= 2) {
        setAnswered(true)
        setStats((prev) => ({ ...prev, wrong: prev.wrong + 1 }))
        pushMessage({
          role: 'bot',
          kind: 'feedback',
          entry: current.entry,
          text: `答案是「${current.answer}」，意思是「${current.entry.chinese}」。\n${displayWord(current.entry.word)} ${current.entry.phonetic}（${current.entry.pos}）\n\n${current.entry.sentence}\n\n把這個字記下來，下一題再加油 💪`,
        })
        speakIfAuto([
          {
            text: `答案是 ${current.answer}，意思是「${current.entry.chinese}」。`,
            lang: 'zh-TW',
            rate: 0.95,
          },
          { text: current.entry.sentence, lang: 'en-US', rate: 0.8 },
        ])
        return
      }

      setHintUsed(true)
      pushMessage({
        role: 'bot',
        kind: 'feedback',
        entry: current.entry,
        text: `❌ 再聽一次句子，注意聽缺少的那個字。\n💡 提示：${current.answer[0].toUpperCase()} 開頭，共 ${current.answer.length} 個字母，意思是「${current.entry.chinese}」。`,
      })
      speakIfAuto([
        {
          text: `再聽一次句子。提示：意思是「${current.entry.chinese}」，${current.answer[0].toUpperCase()} 開頭，共 ${current.answer.length} 個字母。`,
          lang: 'zh-TW',
          rate: 0.95,
        },
        { text: current.entry.sentence, lang: 'en-US', rate: 0.68 },
      ])
    },
    [current, pushMessage, speakIfAuto],
  )

  // 重新開始一輪後，自動出第一題
  useEffect(() => {
    if (!data || current || messages.length === 0) return
    const timer = window.setTimeout(() => nextQuestion(), 700)
    return () => window.clearTimeout(timer)
  }, [data, current, messages.length, nextQuestion])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = input.trim()
    if (!text) return
    if (!current || answered) return
    pushMessage({ role: 'student', text })
    setInput('')
    checkAnswer(text)
  }

  function handleHint() {
    if (!current || answered) return
    setHintUsed(true)
    pushMessage({
      role: 'bot',
      kind: 'feedback',
      entry: current.entry,
      text: `💡 小提示：這個字是 ${current.entry.pos}「${current.entry.chinese}」，${current.answer[0].toUpperCase()} 開頭、共 ${current.answer.length} 個字母。\n再聽一次句子看看 🙂`,
    })
    speakParts([
      {
        text: `提示：這個字是「${current.entry.chinese}」，${current.answer[0].toUpperCase()} 開頭、共 ${current.answer.length} 個字母。`,
        lang: 'zh-TW',
        rate: 0.95,
      },
      { text: current.entry.sentence, lang: 'en-US', rate: 0.65 },
    ])
  }

  function handleRestart() {
    if (data) startRound(data, week)
  }

  const weekOptions = data?.weeks ?? []
  const currentWeek = data?.weeks.find((w) => w.week === week)
  const wordCount = currentWeek?.content.length ?? 0
  const totalAnswered = stats.correct + stats.wrong

  return (
    <div className="vocab-trainer">
      <div className="vt-top">
        <div className="vt-heading">
          <h2>🗣️ 英文單字聊天練習</h2>
          <p>聽句子 → 填單字 → 機器人立即回饋</p>
        </div>
        <div className="vt-controls">
          <label>
            年級
            <select value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {g} 年級
                </option>
              ))}
            </select>
          </label>
          <label>
            週次
            <select value={week} onChange={(e) => setWeek(Number(e.target.value))} disabled={weekOptions.length === 0}>
              {weekOptions.map((w) => (
                <option key={w.week} value={w.week}>
                  第 {w.week} 週（{w.content.length} 字）
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="vt-btn ghost" onClick={handleRestart} disabled={!data}>
            🔄 重新開始
          </button>
        </div>
        <div className="vt-stats">
          <span>✅ 答對 {stats.correct}</span>
          <span>❌ 需加強 {stats.wrong}</span>
          <span>
            {totalAnswered > 0 ? `正確率 ${Math.round((stats.correct / totalAnswered) * 100)}%` : `本週 ${wordCount} 個單字`}
          </span>
        </div>
      </div>

      {loading && <div className="vt-placeholder">📚 正在載入單字題庫…</div>}
      {error && <div className="vt-placeholder error">⚠️ {error}</div>}

      {!loading && !error && (
        <>
          <div className="vt-chat" ref={chatRef}>
            {messages.map((message) => (
              <div key={message.id} className={`vt-msg ${message.role}`}>
                {message.role === 'bot' && <div className="vt-avatar">🤖</div>}
                <div className="vt-bubble">
                  <div className="vt-text">{message.text}</div>
                  {message.entry && message.kind !== 'info' && (
                    <div className="vt-audio-actions">
                      <button type="button" onClick={() => speak(message.entry!.sentence, 0.9)}>
                        🔊 聽句子
                      </button>
                      <button type="button" onClick={() => speak(message.entry!.sentence, 0.62)}>
                        🐢 慢速
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {answered && (
              <div className="vt-next-row">
                <button type="button" className="vt-btn primary" onClick={nextQuestion}>
                  下一題 ▶
                </button>
              </div>
            )}
          </div>

          <form className="vt-composer" onSubmit={handleSubmit}>
            <div className="vt-input-row">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  current && !answered
                    ? '輸入缺少的英文單字，按 Enter 送出…'
                    : answered
                      ? '按「下一題」繼續練習'
                      : '按「下一題」開始'
                }
                disabled={!current || answered}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
              <button type="submit" className="vt-btn primary" disabled={!input.trim() || !current || answered}>
                送出
              </button>
            </div>
            <div className="vt-tools">
              <button type="button" onClick={handleHint} disabled={!current || answered || hintUsed}>
                💡 提示
              </button>
              <button
                type="button"
                onClick={() => (current ? speak(current.entry.sentence, 0.9) : nextQuestion())}
              >
                {speaking ? '🔊 朗讀中…（可重播）' : current ? '🔊 重聽句子' : '▶ 開始'}
              </button>
              <button type="button" onClick={nextQuestion} disabled={!answered}>
                ⏭ 下一題
              </button>
              <label className="vt-auto">
                <input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} />
                自動朗讀
              </label>
              <span className="vt-tip">💡 先聽句子，再從發音找出缺少的單字</span>
            </div>
          </form>
        </>
      )}
    </div>
  )
}
