import { GameState } from '../types/game';
import { createInitialGameState } from './GameState';
import { eventBus } from './EventBus';
import { stepSimulation } from '../systems/SimulationEngine';
import { loadGame, saveGame } from '../systems/SaveSystem';
import { audioManager } from '../audio/AudioManager';

export class GameController {
  public state: GameState;
  private autoSaveTimer = 0;
  private isPlaying = false;

  constructor() {
    this.state = createInitialGameState();
    eventBus.on('sound:play', (payload) => {
      audioManager.playSfx(payload.key as Parameters<typeof audioManager.playSfx>[0]);
    });
  }

  public startNewGame(): void {
    this.state = createInitialGameState();
    this.state.hasStarted = true;
    this.isPlaying = true;
    audioManager.applySettings(this.state.audio);
    audioManager.startMusic();
    saveGame(this.state);
    eventBus.emit('game:start');
    eventBus.emit('state:changed', this.state);
  }

  public continueGame(): boolean {
    const loaded = loadGame();
    if (!loaded) return false;
    this.state = loaded;
    this.state.hasStarted = true;
    this.isPlaying = true;
    audioManager.applySettings(this.state.audio);
    audioManager.startMusic();
    eventBus.emit('game:start');
    eventBus.emit('state:changed', this.state);
    return true;
  }

  public loadState(newState: GameState): void {
    this.state = newState;
    this.state.hasStarted = true;
    this.isPlaying = true;
    audioManager.applySettings(this.state.audio);
    saveGame(this.state);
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
