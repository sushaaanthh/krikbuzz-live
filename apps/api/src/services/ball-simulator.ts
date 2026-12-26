import { prisma } from '../db/prisma';
import { broadcastBall, broadcastCommentary } from '../realtime/websocket';
import { scoreCompletedOver } from './prediction-scoring';
import { generateBallCommentary } from './gemini';

const BATTERS = ['Rohit Sharma', 'Shubman Gill', 'Virat Kohli', 'Suryakumar Yadav', 'KL Rahul', 'Hardik Pandya'];
const BOWLERS = ['Mitchell Starc', 'Pat Cummins', 'Josh Hazlewood', 'Adam Zampa'];
const OUTCOMES = [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6];
const TICK_MS = 3000;
interface SimulationState { seq: number; innings: number; overNumber: number; legalBalls: number; wickets: number }

function randomItem<T>(items: readonly T[]): T { return items[Math.floor(Math.random() * items.length)]!; }

async function loadState(): Promise<SimulationState> {
  const match = await prisma.match.findUnique({ where: { id: 'demo' } });
  if (!match) throw new Error('The demo match is missing. Run the database seed first.');
  const [lastGlobal, lastInningsBall] = await Promise.all([
    prisma.ball.findFirst({ where: { matchId: 'demo' }, orderBy: { seq: 'desc' }, select: { seq: true } }),
    prisma.ball.findFirst({ where: { matchId: 'demo', innings: match.currentInnings }, orderBy: { seq: 'desc' }, select: { overNumber: true } }),
  ]);
  if (!lastInningsBall) return { seq: lastGlobal?.seq ?? 0, innings: match.currentInnings, overNumber: 1, legalBalls: 0, wickets: 0 };
  const [overBalls, wickets] = await Promise.all([
    prisma.ball.findMany({ where: { matchId: 'demo', innings: match.currentInnings, overNumber: lastInningsBall.overNumber }, select: { extrasType: true } }),
    prisma.ball.count({ where: { matchId: 'demo', innings: match.currentInnings, isWicket: true } }),
  ]);
  const legalCount = overBalls.filter((ball) => ball.extrasType !== 'wide' && ball.extrasType !== 'no_ball').length;
  return { seq: lastGlobal?.seq ?? 0, innings: match.currentInnings, overNumber: lastInningsBall.overNumber + (legalCount >= 6 ? 1 : 0), legalBalls: legalCount % 6, wickets };
}

async function deliver(state: SimulationState) {
  const isWide = Math.random() < 0.045;
  const isNoBall = !isWide && Math.random() < 0.025;
  const batterRuns = isWide ? 0 : randomItem(OUTCOMES);
  const isWicket = !isWide && !isNoBall && Math.random() < 0.035 && state.wickets < 10;
  const extrasType = isWide ? 'wide' : isNoBall ? 'no_ball' : null;
  const extraRuns = extrasType ? 1 : 0;
  const ball = await prisma.ball.create({
    data: {
      matchId: 'demo', innings: state.innings, seq: state.seq + 1,
      overNumber: state.overNumber, ballNumber: state.legalBalls + 1,
      batsman: randomItem(BATTERS), bowler: randomItem(BOWLERS),
      batterRuns, extraRuns, extrasType, isWicket,
      wicketType: isWicket ? randomItem(['bowled', 'caught', 'lbw', 'run_out']) : null,
      totalRuns: batterRuns + extraRuns,
    },
  });
  state.seq = ball.seq;
  if (isWicket) state.wickets += 1;
  if (!isWide && !isNoBall) {
    state.legalBalls += 1;
    if (state.legalBalls === 6) {
      const completedOver = ball.overNumber;
      state.legalBalls = 0;
      state.overNumber += 1;
      void scoreCompletedOver('demo', state.innings, completedOver).catch((error) => {
        console.error('[predictions] Over scoring failed:', error instanceof Error ? error.message : error);
      });
    }
  }
  if (state.overNumber > 20 || state.wickets >= 10) {
    state.innings = state.innings === 1 ? 2 : 1;
    state.overNumber = 1;
    state.legalBalls = 0;
    state.wickets = 0;
    await prisma.match.update({ where: { id: 'demo' }, data: { currentInnings: state.innings } });
  }
  broadcastBall('demo', ball as unknown as Record<string, unknown> & { seq: number });
  void generateBallCommentary(ball).then(async (commentary) => {
    await prisma.ball.update({ where: { id: ball.id }, data: { commentary } });
    broadcastCommentary('demo', ball.seq, commentary);
  }).catch((error) => console.error('[ai] Ball commentary generation failed:', error instanceof Error ? error.message : error));
  return ball;
}

let timer: NodeJS.Timeout | undefined;
let simulatorState: SimulationState | undefined;
let running = false;
let inFlight = false;

export async function startBallSimulator(): Promise<void> {
  if (running) return;
  simulatorState = await loadState();
  running = true;
  console.log('[simulator] Demo match simulator started (one delivery every 3 seconds).');
  timer = setInterval(() => {
    if (inFlight || !simulatorState) return;
    inFlight = true;
    void deliver(simulatorState).catch((error) => console.error('[simulator] Delivery failed:', error))
      .finally(() => { inFlight = false; });
  }, TICK_MS);
}

export async function simulateBallNow() {
  if (!simulatorState) simulatorState = await loadState();
  if (inFlight) throw new Error('A delivery is already being processed.');
  inFlight = true;
  try { return await deliver(simulatorState); }
  finally { inFlight = false; }
}

export function stopBallSimulator(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
  running = false;
}
