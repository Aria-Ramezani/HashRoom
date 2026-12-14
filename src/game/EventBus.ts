import type {
  GameNotification,
  GameState,
  GameTimeState,
  NavSection,
  PlaceableCategory,
} from '../types/game';

export interface GameEventMap {
  'scene:changed': 'menu' | 'room';
  'game:start': void;
  'game:menu': void;
  'language:changed': 'en' | 'fa';
  'viewMode:changed': 'interior' | 'yard';
  'camera:zoom': number;
  'camera:zoom-set': number;
  'camera:pan': { dx: number; dy: number };
  'camera:reset': void;
  'state:changed': GameState;
  'time:tick': GameTimeState;
  'notification:added': GameNotification;
  'floor:changed': { floorId: string };
  'property:changed': { propertyId: string };
  'property:preview-start': { propertyDefId: string };
  'property:preview-stop': void;
  'ui:open-section': { section: NavSection; subTab?: string };
  'trader:floatingPnl': {
    traderId: string;
    name: string;
    pnl: number;
    totalPnl: number;
    coin?: string;
    deskX: number;
    deskY: number;
  };
  'placement:start': {
    instanceId: string;
    definitionId: string;
    category: PlaceableCategory;
  };
  'placement:cancel': void;
  'rack:selected': { floorId: string; rackInstanceId: string } | null;
  'sound:play': { key: string; volume?: number };
  'tutorial:step': { step: number; completed: boolean };
  'gameover:recovery': {
    cost: number;
    hungerRestored: number;
    healthRestored: number;
  };
}

export type GameEventName = keyof GameEventMap;
type EventHandler<K extends GameEventName> = (payload: GameEventMap[K]) => void;

/**
 * Lightweight, framework-agnostic typed event bus so core simulation
 * and tests run cleanly in Node without Phaser dependencies.
 */
export class EventBus {
  private listeners = new Map<GameEventName, Set<Function>>();

  on<K extends GameEventName>(event: K, handler: EventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  once<K extends GameEventName>(event: K, handler: EventHandler<K>): () => void {
    const wrapper: EventHandler<K> = (payload) => {
      this.off(event, wrapper);
      handler(payload);
    };
    return this.on(event, wrapper);
  }

  off<K extends GameEventName>(event: K, handler: EventHandler<K>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends GameEventName>(
    event: K,
    ...args: GameEventMap[K] extends void ? [] : [payload: GameEventMap[K]]
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    const payload = args[0] as GameEventMap[K];
    for (const handler of [...set]) {
      (handler as EventHandler<K>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const eventBus = new EventBus();
