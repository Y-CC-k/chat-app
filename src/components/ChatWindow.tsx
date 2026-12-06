import { useEffect, useRef, useState } from 'react'
import { ENGLISH_ROOM_ID, LOBBY_ID, MATH_ROOM_ID, type ChatMessage, type RoomSummary, type ServerUser } from '@shared/protocol'
import type { TypingUser } from '../hooks/useChat'
import { Avatar } from './Avatar'
import { MessageList } from './MessageList'
import { Composer } from './Composer'
import { EnglishStudio } from './EnglishStudio'
import { VocabularyTrainer } from './VocabularyTrainer'

interface ChatWindowProps {
  user: ServerUser
  room: RoomSummary | null
  messages: ChatMessage[]
  audio: Record<string, string>
  typingUsers: TypingUser[]
  error: string | null
  onSend: (text: string) => void
  onSendSticker: (emoji: string) => void
  onSendImage: (file: File) => void
  onTyping: () => void
  onLeave: (roomId: string) => void
  onLogout: () => void
  onClearLocalMessages?: (roomId: string) => void
}

export function ChatWindow({
  user,
  room,
  messages,
  audio,
  typingUsers,
  error,
  onSend,
  onSendSticker,
  onSendImage,
  onTyping,
  onLeave,
  onLogout,
  onClearLocalMessages,
}: ChatWindowProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [englishTab, setEnglishTab] = useState<'vocab' | 'studio'>('vocab')

  // 新訊息時自動捲至底部
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, room?.id, typingUsers.length])

  if (!room) {
    return (
      <div className="chat-window empty">
        <p>選擇左邊的聊天室開始對話</p>
      </div>
    )
  }

  const typingHint =
    typingUsers.length > 0 ? `${typingUsers.map((t) => t.nickname).slice(0, 3).join('、')} 正在輸入…` : null

  const isLobby = room.id === LOBBY_ID

  return (
    <main className="chat-window">
      <header className="chat-header">
        <div className="chat-header-info">
          <h2>{room.name}</h2>
          <span className="chat-header-sub">{room.members.length} 人</span>
        </div>
        <div className="chat-header-members">
          {room.members.slice(0, 5).map((member) => (
            <span key={member.userId} className="member-chip" title={member.nickname}>
              <Avatar name={member.nickname} color={member.color} size={22} />
            </span>
          ))}
          {room.members.length > 5 && <span className="member-more">+{room.members.length - 5}</span>}
        </div>
        {isLobby && onClearLocalMessages && (
          <>
            <button
              type="button"
              className="btn-ghost clear-btn"
              title="清除你畫面上的大廳訊息（只影響你自己）"
              onClick={() => setConfirmClear(true)}
            >
              🗑️ 清除我的畫面
            </button>
            {confirmClear && (
              <div className="confirm-banner">
                確定要清除你畫面上的大廳訊息嗎？這只會清除你自己的畫面，別人仍可看到。
                <button type="button" className="btn-ghost clear-confirm" onClick={() => { onClearLocalMessages(room.id); setConfirmClear(false) }}>
                  確定
                </button>
                <button type="button" className="btn-ghost clear-cancel" onClick={() => setConfirmClear(false)}>
                  取消
                </button>
              </div>
            )}
          </>
        )}
        <button
          type="button"
          className="btn-ghost mail-btn"
          title="以網頁另開啟校內 Gmail（st.tc.edu.tw）"
          onClick={() => window.open('https://mail.google.com/a/st.tc.edu.tw', '_blank', 'noopener,noreferrer')}
        >
          ✉️ 寄信
        </button>
        {room.id !== LOBBY_ID && (
          <button type="button" className="btn-ghost leave-btn" onClick={() => onLeave(room.id)}>
            退出房間
          </button>
        )}
        {room.id === LOBBY_ID && (
          <button type="button" className="btn-ghost leave-btn" title="登出聊天室，換人重新登入" onClick={onLogout}>
            🚪 登出
          </button>
        )}
      </header>

      <div
        className={`chat-scroll${room.id === ENGLISH_ROOM_ID ? ' english-mode' : ''}`}
        ref={scrollRef}
      >
        {room.id === ENGLISH_ROOM_ID ? (
          <div className="english-room">
            <div className="english-tabs">
              <button
                type="button"
                className={englishTab === 'vocab' ? 'active' : ''}
                onClick={() => setEnglishTab('vocab')}
              >
                🗣️ 單字聊天
              </button>
              <button
                type="button"
                className={englishTab === 'studio' ? 'active' : ''}
                onClick={() => setEnglishTab('studio')}
              >
                🀄 翻譯工作台
              </button>
            </div>
            <div className="english-panel">
              <div className={`english-pane${englishTab === 'vocab' ? ' active' : ''}`}>
                <VocabularyTrainer />
              </div>
              <div className={`english-pane${englishTab === 'studio' ? ' active' : ''}`}>
                <EnglishStudio />
              </div>
            </div>
          </div>
        ) : (
          <MessageList messages={messages} user={user} audio={audio} />
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      {room.id === MATH_ROOM_ID && (
        <div className="tutor-banner math-banner">
          ➗ 數學教室中：直接問數學題，數學助教會一步一步引導你想出答案；輸入 /數學小考 開始小考
        </div>
      )}

      {room.id !== ENGLISH_ROOM_ID && (
        <Composer typingHint={typingHint} onSend={onSend} onSendSticker={onSendSticker} onSendImage={onSendImage} onTyping={onTyping} mathMode={room.id === MATH_ROOM_ID} />
      )}
    </main>
  )
}
