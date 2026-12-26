export interface ScorecardBallInput {
  innings: number;
  seq: number;
  overNumber: number;
  ballNumber: number;
  batsman: string;
  bowler: string;
  batterRuns: number;
  extraRuns: number;
  extrasType: string | null;
  isWicket: boolean;
  totalRuns: number;
}

export interface BattingEntry {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
}

export interface BowlingEntry {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface OverSummary {
  overNumber: number;
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface InningsScorecard {
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  extras: number;
  batting: BattingEntry[];
  bowling: BowlingEntry[];
  overSummaries: OverSummary[];
}

function isLegalDelivery(extrasType: string | null): boolean {
  return extrasType !== 'wide' && extrasType !== 'no_ball';
}

export function buildInningsScorecards(balls: readonly ScorecardBallInput[]): InningsScorecard[] {
  const inningsNumbers = [...new Set(balls.map((ball) => ball.innings))].sort((a, b) => a - b);

  return inningsNumbers.map((inningsNumber) => {
    const deliveries = balls.filter((ball) => ball.innings === inningsNumber);
    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    let fours = 0;
    let sixes = 0;
    let extras = 0;

    const batters = new Map<string, BattingEntry>();
    const bowlers = new Map<string, { legalBalls: number; runs: number; wickets: number }>();
    const oversMap = new Map<number, OverSummary>();

    for (const ball of deliveries) {
      const legal = isLegalDelivery(ball.extrasType);
      runs += ball.totalRuns;
      extras += ball.extraRuns;
      if (ball.isWicket) wickets += 1;
      if (legal) legalBalls += 1;
      if (ball.batterRuns === 4) fours += 1;
      if (ball.batterRuns === 6) sixes += 1;

      const batter = batters.get(ball.batsman) ?? {
        name: ball.batsman,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
      };
      batter.runs += ball.batterRuns;
      if (ball.extrasType !== 'wide') batter.balls += 1;
      if (ball.batterRuns === 4) batter.fours += 1;
      if (ball.batterRuns === 6) batter.sixes += 1;
      if (ball.isWicket) batter.isOut = true;
      batter.strikeRate = batter.balls ? Number(((batter.runs / batter.balls) * 100).toFixed(1)) : 0;
      batters.set(ball.batsman, batter);

      const bowler = bowlers.get(ball.bowler) ?? { legalBalls: 0, runs: 0, wickets: 0 };
      if (legal) bowler.legalBalls += 1;
      bowler.runs += ball.totalRuns;
      if (ball.isWicket) bowler.wickets += 1;
      bowlers.set(ball.bowler, bowler);

      const over = oversMap.get(ball.overNumber) ?? {
        overNumber: ball.overNumber,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
      };
      over.runs += ball.totalRuns;
      if (ball.isWicket) over.wickets += 1;
      if (legal) over.legalBalls += 1;
      oversMap.set(ball.overNumber, over);
    }

    const batting = [...batters.values()].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const bowling: BowlingEntry[] = [...bowlers.entries()]
      .map(([name, stats]) => ({
        name,
        legalBalls: stats.legalBalls,
        overs: `${Math.floor(stats.legalBalls / 6)}.${stats.legalBalls % 6}`,
        runs: stats.runs,
        wickets: stats.wickets,
        economy: stats.legalBalls ? Number(((stats.runs / stats.legalBalls) * 6).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);
    const overSummaries = [...oversMap.values()].sort((a, b) => a.overNumber - b.overNumber);

    return {
      innings: inningsNumber,
      runs,
      wickets,
      legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls ? Number(((runs / legalBalls) * 6).toFixed(2)) : 0,
      fours,
      sixes,
      extras,
      batting,
      bowling,
      overSummaries,
    };
  });
}

export function resolveNextPredictionOver(
  balls: readonly Pick<ScorecardBallInput, 'innings' | 'seq' | 'overNumber'>[],
  currentInnings: number,
): number | null {
  let latestOver = 0;
  let latestSeq = -1;

  for (const ball of balls) {
    if (ball.innings === currentInnings && ball.seq > latestSeq) {
      latestSeq = ball.seq;
      latestOver = ball.overNumber;
    }
  }

  const nextOver = latestSeq >= 0 ? latestOver + 1 : 1;
  return nextOver <= 20 ? nextOver : null;
}
