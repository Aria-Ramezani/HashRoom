import { eventBus } from '../game/EventBus';
import { t } from '../i18n';
import type { GameState, NavSection } from '../types/game';

interface TutorialStepDef {
  titleKey: string;
  bodyKey: string;
  targetSection?: NavSection;
  actionKey?: string;
}

const TUTORIAL_STEPS: TutorialStepDef[] = [
  { titleKey: 'tutorial.step1Title', bodyKey: 'tutorial.step1Body' },
  { titleKey: 'tutorial.step2Title', bodyKey: 'tutorial.step2Body', targetSection: 'shop', actionKey: 'tutorial.step2Action' },
  { titleKey: 'tutorial.step3Title', bodyKey: 'tutorial.step3Body', targetSection: 'inventory', actionKey: 'tutorial.step3Action' },
  { titleKey: 'tutorial.step4Title', bodyKey: 'tutorial.step4Body', targetSection: 'shop', actionKey: 'tutorial.step4Action' },
  { titleKey: 'tutorial.step5Title', bodyKey: 'tutorial.step5Body', targetSection: 'mining', actionKey: 'tutorial.step5Action' },
  { titleKey: 'tutorial.step6Title', bodyKey: 'tutorial.step6Body', targetSection: 'market', actionKey: 'tutorial.step6Action' },
  { titleKey: 'tutorial.step7Title', bodyKey: 'tutorial.step7Body', targetSection: 'survival', actionKey: 'tutorial.step7Action' },
  { titleKey: 'tutorial.step8Title', bodyKey: 'tutorial.step8Body', targetSection: 'electricity', actionKey: 'tutorial.step8Action' },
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
        <span class="tutorial-step-badge">${t(def.titleKey)}</span>
        <button class="btn btn-sm" data-tut-action="skip">${t('tutorial.skip')}</button>
      </div>
      <div class="tutorial-text">${t(def.bodyKey)}</div>
      <div class="tutorial-actions">
        ${stepIdx > 0 ? `<button class="btn btn-sm" data-tut-action="prev">${t('tutorial.back')}</button>` : ''}
        ${
          def.targetSection && def.actionKey
            ? `<button class="btn btn-sm btn-amber" data-tut-action="go" data-section="${def.targetSection}">${t(def.actionKey)}</button>`
            : ''
        }
        <button class="btn btn-sm btn-primary" data-tut-action="next">${isLast ? t('tutorial.finish') : t('tutorial.next')}</button>
      </div>
    `;
  }
}
