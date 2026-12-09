import type { ApiResponse, BookingNoticeSettings, BookingNoticeTemplates, BroadcastBubble } from '@line-crm/shared'
import { fetchApi } from './transport/request'
import { withAccount } from './booking'
export type BookingNoticeTemplateDetail = { id: string; name: string; messageType: string; messageContent: string; messageBubbles: BroadcastBubble[] | null }
const path = '/api/booking/admin/notice-templates'
export const bookingNoticeApi = {
  get: (accountId: string) => fetchApi<ApiResponse<BookingNoticeSettings>>(withAccount(path, accountId)),
  save: (accountId: string, expectedVersion: number, templates: BookingNoticeTemplates) => fetchApi<ApiResponse<BookingNoticeSettings>>(
    withAccount(path, accountId), { method: 'PUT', body: JSON.stringify({ expectedVersion, templates }) }),
  validate: (accountId: string, templateId: string) => fetchApi<ApiResponse<BookingNoticeTemplateDetail>>(
    withAccount(`${path}/validate`, accountId), { method: 'POST', body: JSON.stringify({ templateId }) }),
}
