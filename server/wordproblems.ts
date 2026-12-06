// 國小加減乘除應用題罐題庫：沒有 LLM 時，數學教室用這份題庫給「引導式」回覆。
// 題庫放在 server/word-problems.json，可直接編輯、重新部署即可生效。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type WordProblemType = 'addition' | 'subtraction' | 'multiplication' | 'division'

export interface WordProblem {
  id: string
  type: WordProblemType
  /** 1 = 低年級、2 = 中年級、3 = 高年級 */
  level: 1 | 2 | 3
  question: string
  /** 引導提示（不直接給答案） */
  hint: string
  answer: number
  /** 完整解法（學生卡住時使用） */
  solving: string
  /** 比對學生問題用的關鍵字 */
  keywords: string[]
}

interface WordProblemFile {
  version: number
  description?: string
  items: WordProblem[]
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FILE = path.join(__dirname, 'word-problems.json')

let cache: WordProblem[] | null = null

/** 讀取題庫（首次呼叫時載入並快取；檔案不存在或格式錯誤時回空陣列） */
export function loadWordProblems(): WordProblem[] {
  if (cache) return cache
  try {
    const raw = fs.readFileSync(FILE, 'utf8')
    const parsed = JSON.parse(raw) as WordProblemFile
    cache = Array.isArray(parsed.items) ? parsed.items : []
  } catch (error) {
    console.error('[math] 載入應用題題庫失敗', error instanceof Error ? error.message : error)
    cache = []
  }
  return cache
}

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

/** 依難度隨機抽一題；省略 level 則從全部題庫抽。題庫為空時回 null。 */
export function pickWordProblem(level?: 1 | 2 | 3): WordProblem | null {
  const all = loadWordProblems()
  if (all.length === 0) return null
  const pool = level ? all.filter((p) => p.level === level) : all
  const list = pool.length > 0 ? pool : all
  return pick(list)
}

/** 用關鍵字比對最相近的題目（命中越多越優先）；完全沒命中回 null。 */
export function matchWordProblem(text: string): WordProblem | null {
  const all = loadWordProblems()
  if (all.length === 0) return null
  const lower = text.toLowerCase()
  let best: WordProblem | null = null
  let bestScore = 0
  for (const problem of all) {
    let score = 0
    for (const keyword of problem.keywords) {
      if (lower.includes(keyword.toLowerCase())) score += 1
    }
    if (score > bestScore) {
      best = problem
      bestScore = score
    }
  }
  return bestScore > 0 ? best : null
}

/** 引導式提示回覆（不直接給答案） */
export function wordProblemHintReply(problem: WordProblem): string {
  return [
    '來練習一題應用題：',
    problem.question,
    `💡 提示：${problem.hint}`,
    '想好之後把你的算法或答案打出來，我幫你看看 🙂',
  ].join('\n')
}

/** 完整解法（學生卡住、或想直接看算法時使用） */
export function wordProblemSolvingReply(problem: WordProblem): string {
  return [
    `這題的算法是：${problem.solving}`,
    `所以答案是 ${problem.answer}。`,
    '想再練一題可以輸入 /數學小考，或直接問我別的數學題 🎯',
  ].join('\n')
}

/**
 * 沒有 LLM 時的數學回覆：
 * - 問句：優先比對題庫中相近的應用題；比對不到就隨機抽一題引導。
 * - 非問句（招呼、閒聊）：回原本的數學教室招呼語，不硬出題。
 * 回傳 null 代表交回呼叫端的預設回覆。
 */
export function wordProblemFallbackReply(text: string, question: boolean): string | null {
  if (!question) return null
  const problem = matchWordProblem(text) ?? pickWordProblem()
  return problem ? wordProblemHintReply(problem) : null
}
