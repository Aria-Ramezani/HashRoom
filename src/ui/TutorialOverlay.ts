import { eventBus } from '../game/EventBus';
import type { GameState, NavSection } from '../types/game';

interface TutorialStepDef {
  title: string;
  body: string;
  targetSection?: NavSection;
  actionLabel?: string;
}

const TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    title: '1/8 • Welcome to HASHROOM!',
    body: 'This is your starter mining studio. Use the top HUD to monitor cash, power load, room temperature, and survival. Let’s set up your first rig!',
  },
  {
    title: '2/8 • Buy a Mining Rack',
    body: 'Open the Shop and go to Mining Racks. Buy a Basic Shelf ($250) to hold your mining machines.',
    targetSection: 'shop',
    actionLabel: 'Open Shop',
  },
  {
    title: '3/8 • Place Your Rack',
    body: 'Open Inventory -> Unplaced Racks and click "Place in Room". Click any green floor tile in your room to place the rack.',
    targetSection: 'inventory',
    actionLabel: 'Open Inventory',
  },
  {
    title: '4/8 • Buy & Install a Machine',
    body: 'Buy a MiniHash S1 ($350) in the Shop, then click your placed Rack in the Mining Room to install it into a slot.',
    targetSection: 'shop',
    actionLabel: 'Open Shop',
  },
  {
    title: '5/8 • Monitor Mining & Power',
    body: 'Your rig mines automatically while Power is ONLINE! Check Mining Mgmt to toggle rigs, switch target coins, or repair durability.',
    targetSection: 'mining',
    actionLabel: 'Open Mining Mgmt',
  },
  {
    title: '6/8 • Sell Coins on the Market',
    body: 'Once you mine PIXEL, HASH, or NOVA, open the Market to track live price charts and sell your coins for cash.',
    targetSection: 'market',
    actionLabel: 'Open Market',
  },
  {
    title: '7/8 • Keep Yourself Fed',
    body: 'Don’t forget survival! Your Hunger drops over time. Buy snacks in Shop -> Food & Supplies and eat them in Survival or Inventory.',
    targetSection: 'survival',
    actionLabel: 'Open Survival',
  },
  {
    title: '8/8 • Bills & Expansion',
    body: 'Pay monthly electricity bills on time in Electricity to avoid disconnection. As profits grow, buy cooling, power upgrades, and bigger floors!',
    targetSection: 'electricity',
    actionLabel: 'Open Electricity',
  },
];

export class TutorialOverlay {
  private el: HTMLElement;
  private stateRef: GameState | null = null;
  public onNavigate: ((section: NavSection) => void) | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'tutorial-banner';
    this.el.style.display = 'none';
    this.el.addEventListener('click', this.handleClick);
  }

  public getElement(): HTMLElement {
    return this.el;
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tut-action]');
    if (!btn) return;
    const action = btn.dataset.tutAction;

    if (action === 'skip') {
      state.tutorial.active = false;
      state.tutorial.completed = true;
      eventBus.emit('tutorial:step', { step: state.tutorial.step, completed: true });
      eventBus.emit('state:changed', state);
    } else if (action === 'next') {
      if (state.tutorial.step < TUTORIAL_STEPS.length - 1) {
        state.tutorial.step += 1;
        eventBus.emit('tutorial:step', { step: state.tutorial.step, completed: false });
      } else {
        state.tutorial.active = false;
        state.tutorial.completed = true;
        eventBus.emit('tutorial:step', { step: state.tutorial.step, completed: true });
      }
      eventBus.emit('sound:play', { key: 'click' });
      eventBus.emit('state:changed', state);
    } else if (action === 'prev') {
      if (state.tutorial.step > 0) {
        state.tutorial.step -= 1;
        eventBus.emit('sound:play', { key: 'click' });
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'go') {
      const section = btn.dataset.section as NavSection;
      if (section) {
        this.onNavigate?.(section);
      }
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!state.tutorial.active || state.tutorial.completed) {
      this.el.style.display = 'none';
      return;
    }

    const stepIdx = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, state.tutorial.step));
    const def = TUTORIAL_STEPS[stepIdx];
    const isLast = stepIdx === TUTORIAL_STEPS.length - 1;

    this.el.style.display = 'flex';
    this.el.innerHTML = `
      <div class="tutorial-header">
        <span class="tutorial-step-badge">${def.title}</span>
        <button class="btn btn-sm" data-tut-action="skip">Skip Tutorial</button>
      </div>
      <div class="tutorial-text">${def.body}</div>
      <div class="tutorial-actions">
        ${stepIdx > 0 ? '<button class="btn btn-sm" data-tut-action="prev">Back</button>' : ''}
        ${
          def.targetSection && def.actionLabel
            ? `<button class="btn btn-sm btn-amber" data-tut-action="go" data-section="${def.targetSection}">${def.actionLabel}</button>`
            : ''
        }
        <button class="btn btn-sm btn-primary" data-tut-action="next">${isLast ? 'Finish' : 'Next'}</button>
      </div>
    `;
  }
}
