import { request } from './api.js';

export const REMINDER_INTERVAL = 60_000;

// ФР 08 — проверка сроков: сразу после входа, при возврате на вкладку, при восстановлении
// сети, перед открытием раздела «Уведомления» и раз в минуту. Одновременно — одна проверка.
export function createReminders({ onUnread, onExpired }) {
  let timer;
  let running = null;
  function check() {
    if (running) return running;
    running = request('/notifications/check', { method: 'POST', body: {} })
      .then((data) => {
        onUnread(data.unread);
        return data;
      })
      .catch((error) => {
        if (error.status === 401) onExpired();
        return null;
      })
      .finally(() => {
        running = null;
      });
    return running;
  }
  return {
    check,
    start() {
      clearInterval(timer);
      check();
      timer = setInterval(check, REMINDER_INTERVAL);
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
    isActive: () => timer !== undefined,
  };
}
