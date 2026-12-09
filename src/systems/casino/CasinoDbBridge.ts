import { databaseService, DEFAULT_SAVE_SLOT } from '../../database';
import {
  generateCasinoId,
  type BlackjackRoundState,
  type RouletteSpinResult,
} from './CasinoEngine';

/**
 * Persists a chip exchange to SQLite via DatabaseService without blocking the UI.
 */
export async function persistCasinoExchangeToDb(
  type: 'BUY_CHIPS' | 'CASH_OUT',
  amount: number,
  description: string,
): Promise<void> {
  try {
    await databaseService.init(DEFAULT_SAVE_SLOT);
    const chipsDelta = type === 'BUY_CHIPS' ? amount : -amount;
    const cashDelta = type === 'BUY_CHIPS' ? -amount : amount;
    await databaseService.casino.recordChipExchange({
      saveSlotId: DEFAULT_SAVE_SLOT,
      txId: generateCasinoId('dbtx'),
      type,
      chipsDelta,
      cashDelta,
      description,
    });
  } catch {
    // Fallback save via SaveSystem still persists full GameState.casino
  }
}

/**
 * Persists a settled Blackjack round atomically to SQLite via DatabaseService.
 */
export async function persistBlackjackRoundToDb(
  round: BlackjackRoundState,
): Promise<void> {
  if (round.phase !== 'SETTLED') return;
  try {
    await databaseService.init(DEFAULT_SAVE_SLOT);
    const existing = await databaseService.casino.getRound(round.roundId);
    if (!existing) {
      await databaseService.casino.commitRound({
        roundId: round.roundId,
        saveSlotId: DEFAULT_SAVE_SLOT,
        gameType: 'blackjack',
        wagerChips: round.totalWager,
        rngSeedHash: round.commitmentHex,
        stateJson: JSON.stringify(round),
        txId: generateCasinoId('dbtx'),
        description: `Blackjack wager (${round.totalWager.toFixed(2)} Chips)`,
      });
    }
    await databaseService.casino.settleRound({
      roundId: round.roundId,
      payoutChips: round.totalPayout,
      stateJson: JSON.stringify(round),
      txId: generateCasinoId('dbtx'),
      description: `Blackjack settlement (${round.totalPayout.toFixed(2)} Chips)`,
    });
  } catch {
    // Ignore DB sync errors; full GameState snapshot is still saved
  }
}

/**
 * Persists a settled Roulette spin atomically to SQLite via DatabaseService.
 */
export async function persistRouletteSpinToDb(
  result: RouletteSpinResult,
): Promise<void> {
  if (!result.ok || !result.roundId) return;
  try {
    await databaseService.init(DEFAULT_SAVE_SLOT);
    const existing = await databaseService.casino.getRound(result.roundId);
    if (!existing) {
      await databaseService.casino.commitRound({
        roundId: result.roundId,
        saveSlotId: DEFAULT_SAVE_SLOT,
        gameType: 'roulette',
        wagerChips: result.totalWager ?? 0,
        rngSeedHash: result.commitmentHex ?? '',
        stateJson: JSON.stringify(result),
        txId: generateCasinoId('dbtx'),
        description: `Roulette wager (${(result.totalWager ?? 0).toFixed(2)} Chips)`,
      });
    }
    await databaseService.casino.settleRound({
      roundId: result.roundId,
      payoutChips: result.totalPayout ?? 0,
      stateJson: JSON.stringify(result),
      txId: generateCasinoId('dbtx'),
      description: `Roulette #${result.winningNumber} payout (${(result.totalPayout ?? 0).toFixed(2)} Chips)`,
    });
  } catch {
    // Ignore DB sync errors; full GameState snapshot is still saved
  }
}
