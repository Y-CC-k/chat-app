// 一次性腳本：刪除數學教室今天由測試產生的對話訊息
import { readFileSync } from 'node:fs'

const env = readFileSync('.env', 'utf8')
const get = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? '').trim()
const url = get('SUPABASE_URL').replace(/\/+$/, '')
const key = get('SUPABASE_SERVICE_ROLE_KEY')

const filter = 'room_id=eq.math-room&kind=eq.chat'
const res = await fetch(`${url}/rest/v1/chat_messages?${filter}`, {
  method: 'DELETE',
  headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=representation' },
})
const rows = res.ok ? await res.json() : null
console.log(res.ok ? `已刪除 ${Array.isArray(rows) ? rows.length : 0} 則數學教室測試訊息` : `失敗 HTTP ${res.status}`)
