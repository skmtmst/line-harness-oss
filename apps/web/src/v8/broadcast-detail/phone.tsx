import MessagePhonePreview from '@/components/shared/message-phone-preview'
import type { BroadcastBubble, BroadcastMessageButton } from '@/lib/api'

/**
 * 右の欄の「本物のスマホ」（外枠 330×690・黒い島・LINE の上の帯・トーク・下のメニュー）。
 * 一斉配信一覧の右パネルと詳細画面で同じ見え方になるよう、共通の MessagePhonePreview をそのまま使う。
 */
export default function BroadcastPhone({
  broadcast,
  accountName,
  chip,
  time,
}: {
  broadcast: {
    messageType: string
    messageContent: string
    messageBubbles?: BroadcastBubble[] | null
    messageOptions?: { buttons?: BroadcastMessageButton[] | null } | null
  }
  /** 部屋の名（LINE公式アカウントの表示名）。 */
  accountName: string
  /** トークの上の札。例「8/24（月）10:00 に届きます」「送る前の見本」。 */
  chip?: string
  /** 吹き出しの横の時刻。まだ決まっていなければ「—」。 */
  time: string
}) {
  return (
    <MessagePhonePreview
      messageType={broadcast.messageType}
      messageContent={broadcast.messageContent}
      messageBubbles={broadcast.messageBubbles}
      buttons={broadcast.messageOptions?.buttons}
      accountName={accountName.trim() || 'musubo'}
      caption={chip ?? null}
      time={time}
      compact={false}
      title={null}
      emptyText="テキストを入力すると表示されます"
    />
  )
}
