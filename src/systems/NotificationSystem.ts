import { eventBus } from '../game/EventBus';
import { generateId } from '../game/GameState';
import type {
  GameNotification,
  GameState,
  NotificationSeverity,
} from '../types/game';

const DEDUP_WINDOW_MINUTES = 30;
const MAX_NOTIFICATIONS = 50;

/**
 * Pushes a notification to the player, deduplicating identical unread alerts
 * within 30 in-game minutes and capping the list at 50 entries.
 */
export function pushNotification(
  state: GameState,
  title: string,
  message: string,
  severity: NotificationSeverity,
): void {
  const isDuplicate = state.notifications.some(
    (n) =>
      !n.read &&
      n.title === title &&
      n.message === message &&
      state.time.totalMinutes - n.timestampMinutes < DEDUP_WINDOW_MINUTES,
  );

  if (isDuplicate) {
    return;
  }

  const notification: GameNotification = {
    id: generateId('notif'),
    title,
    message,
    severity,
    timestampMinutes: state.time.totalMinutes,
    read: false,
  };

  state.notifications.unshift(notification);
  if (state.notifications.length > MAX_NOTIFICATIONS) {
    state.notifications.length = MAX_NOTIFICATIONS;
  }

  eventBus.emit('notification:added', notification);
  eventBus.emit('sound:play', {
    key: severity === 'danger' || severity === 'warning' ? 'alert' : 'notification',
  });
}

/**
 * Marks all notifications in the state as read.
 */
export function markAllRead(state: GameState): void {
  for (const notification of state.notifications) {
    notification.read = true;
  }
}
