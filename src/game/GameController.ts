import { GameState } from '../types/game';
import { createInitialGameState } from './GameState';
import { eventBus } from './EventBus';
import { stepSimulation } from '../systems/SimulationEngine';
import {
  getActiveSaveSlotId,
  loadGame,
  saveGame,
  setActiveSaveSlotId,
} from '../systems/SaveSystem';
import { audioManager } from '../audio/AudioManager';
import { getLanguage, setLanguage } from '../i18n';

export class GameController {
  public state: GameState;
  private autoSaveTimer = 0;
  private isPlaying = false;

  constructor() {
    this.state = createInitialGameState();
    this.state.language = getLanguage();
    eventBus.on('sound:play', (payload) => {
      audioManager.playSfx(payload.key as Parameters<typeof audioManager.playSfx>[0]);
    });
  }

  public startNewGame(slotId = getActiveSaveSlotId(), label?: string): void {
    setActiveSaveSlotId(slotId);
    const activeLang = getLanguage();
    this.state = createInitialGameState();
    this.state.language = activeLang;
    this.state.hasStarted = true;
    this.isPlaying = true;
    audioManager.applySettings(this.state.audio);
    audioManager.startMusic();
    saveGame(this.state, slotId, label);
    eventBus.emit('game:start');
    eventBus.emit('state:changed', this.state);
  }

  public continueGame(slotId = getActiveSaveSlotId()): boolean {
    setActiveSaveSlotId(slotId);
    const loaded = loadGame(slotId);
    if (!loaded) return false;
    this.state = loaded;
    setLanguage(this.state.language ?? 'en');
    this.state.hasStarted = true;
    this.isPlaying = true;
    audioManager.applySettings(this.state.audio);
    audioManager.startMusic();
    eventBus.emit('game:start');
    eventBus.emit('state:changed', this.state);
    return true;
  }

  public loadState(newState: GameState, slotId = getActiveSaveSlotId()): void {
    setActiveSaveSlotId(slotId);
    this.state = newState;
    setLanguage(this.state.language ?? 'en');
    this.state.hasStarted = true;
    this.isPlaying = true;
    audioManager.applySettings(this.state.audio);
    saveGame(this.state, slotId);
    eventBus.emit('game:start');
    eventBus.emit('state:changed', this.state);
  }

  public update(realDeltaSeconds: number): void {
    if (!this.isPlaying) return;
    stepSimulation(this.state, realDeltaSeconds);
    this.autoSaveTimer += realDeltaSeconds;
    if (this.autoSaveTimer >= 25) {
      this.autoSaveTimer = 0;
      saveGame(this.state);
    }
  }

  public saveNow(): boolean {
    return saveGame(this.state);
  }

  public stopPlaying(): void {
    this.isPlaying = false;
    audioManager.stopMusic();
  }
}

export const gameController = new GameController();
