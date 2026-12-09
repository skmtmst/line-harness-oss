// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DEFAULT_CUSTOMER_LOOK, type CustomerLook } from '@line-crm/shared';
import { applyCustomerLook } from './customer-look.js';

const variants = [
  ['natural', '#ffffff', '#1a1a1a', '23px'],
  ['modern', '#f5f5f5', '#111111', '14px'],
  ['gentle', '#ffffff', '#3b2a22', '21px'],
  ['night', '#172a47', '#f2f5fa', '23px'],
  ['line', '#ffffff', '#1d1d1f', '14px'],
] as const;
let bookFails = false;
const css = (selector: string) => getComputedStyle(document.querySelector(selector)!);
beforeEach(() => {
  vi.resetModules(); bookFails = false;
  const style = document.createElement('style'); style.dataset.lookFixture = '';
  style.textContent = readFileSync(join(import.meta.dirname, '../../index.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  document.head.append(style);
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal('liff', { getProfile: async () => ({ userId: 'fixture', displayName: '試験のお客さま' }), getIDToken: () => null });
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: string) => new Response(JSON.stringify(input.includes('/slots')
    ? { success: true, data: [{ startAt: '2099-01-01T01:00:00Z', endAt: '2099-01-01T02:00:00Z', available: true }] }
    : { success: !bookFails }), { status: input.includes('/book') && bookFails ? 503 : 200 })));
});
afterEach(() => {
  vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
  for (const key of ['data-customer-look', 'data-customer-design', 'data-liff-theme']) document.documentElement.removeAttribute(key);
  document.querySelectorAll('#customer-look-style, [data-look-fixture]').forEach(node => node.remove());
});
async function confirm(preset: CustomerLook['preset']) {
  applyCustomerLook({ ...DEFAULT_CUSTOMER_LOOK, preset });
  const { initBooking } = await import('./booking.js'); await initBooking();
  (document.querySelector('.cal-day.active') as HTMLElement).click();
  await vi.waitFor(() => expect(document.querySelector('.slot-btn.available')).toBeTruthy());
  (document.querySelector('.slot-btn.available') as HTMLButtonElement).click();
  expect(document.querySelector('.confirm-card')).toBeTruthy();
}

test.each(variants)('面談の%sは確認から完了まで同じ面色と文字色で読める', async (preset, ground, text, radius) => {
  await confirm(preset);
  expect(['', 'transparent', 'rgba(0, 0, 0, 0)']).toContain(css('.confirm-section').backgroundColor);
  expect(css('.confirm-card').backgroundColor).toBe(ground);
  expect(css('.confirm-card').borderRadius).toBe(radius);
  (document.querySelector('[data-action="confirm-booking"]') as HTMLButtonElement).click();
  await vi.waitFor(() => expect(document.querySelector('.success-card')).toBeTruthy());
  expect(css('.success-card').backgroundColor).toBe(ground);
  expect(css('.success-card').borderRadius).toBe(radius);
  expect(css('.confirm-value').color).toBe(text);
  expect(css('.success-message').color).toBe(text);
  expect(css('.close-btn').backgroundColor).toBe(ground);
  expect(css('.close-btn').color).toBe(document.documentElement.style.getPropertyValue('--customer-primary'));
});

test('面談の夜の型は送信エラーの画面も暗い面と読める文字で出す', async () => {
  bookFails = true; await confirm('night');
  (document.querySelector('[data-action="confirm-booking"]') as HTMLButtonElement).click();
  await vi.waitFor(() => expect(document.querySelector('[data-action="retry"]')).toBeTruthy());
  expect(css('.card').backgroundColor).toBe('#172a47');
  expect(css('.card').borderRadius).toBe('23px');
  expect(css('.close-btn').backgroundColor).toBe('#172a47');
});

test.each(['line', 'custom'] as const)('%sの背景面トークンを白いカード面と混ぜない', preset => {
  applyCustomerLook({ ...DEFAULT_CUSTOMER_LOOK, preset });
  expect(document.documentElement.style.getPropertyValue('--color-ground')).toBe('#f5f5f7');
  expect(document.documentElement.style.getPropertyValue('--customer-ground')).toBe('#ffffff');
});
