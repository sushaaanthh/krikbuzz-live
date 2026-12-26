import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInningsScorecards,
  resolveNextPredictionOver,
  type ScorecardBallInput,
} from '../apps/api/src/domain/scorecard';

const sampleBalls: ScorecardBallInput[] = [
  {
    innings: 1,
    seq: 1,
    overNumber: 1,
    ballNumber: 1,
    batsman: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    batterRuns: 4,
    extraRuns: 0,
    extrasType: null,
    isWicket: false,
    totalRuns: 4,
  },
  {
    innings: 1,
    seq: 2,
    overNumber: 1,
    ballNumber: 2,
    batsman: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    batterRuns: 0,
    extraRuns: 1,
    extrasType: 'wide',
    isWicket: false,
    totalRuns: 1,
  },
  {
    innings: 1,
    seq: 3,
    overNumber: 1,
    ballNumber: 2,
    batsman: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    batterRuns: 6,
    extraRuns: 0,
    extrasType: null,
    isWicket: false,
    totalRuns: 6,
  },
  {
    innings: 1,
    seq: 4,
    overNumber: 1,
    ballNumber: 3,
    batsman: 'Shubman Gill',
    bowler: 'Mitchell Starc',
    batterRuns: 0,
    extraRuns: 0,
    extrasType: null,
    isWicket: true,
    totalRuns: 0,
  },
];

test('aggregates batting, bowling, extras, boundaries, and overs accurately', () => {
  const [first] = buildInningsScorecards(sampleBalls);
  assert.ok(first);
  assert.equal(first.runs, 11);
  assert.equal(first.wickets, 1);
  assert.equal(first.legalBalls, 3);
  assert.equal(first.overs, '0.3');
  assert.equal(first.fours, 1);
  assert.equal(first.sixes, 1);
  assert.equal(first.extras, 1);
  assert.equal(first.batting[0]?.name, 'Rohit Sharma');
  assert.equal(first.batting[0]?.runs, 10);
  assert.equal(first.batting[0]?.balls, 2);
  assert.equal(first.bowling[0]?.name, 'Mitchell Starc');
  assert.equal(first.bowling[0]?.wickets, 1);
  assert.equal(first.overSummaries[0]?.runs, 11);
});

test('resolves the next open prediction over from the latest recorded delivery', () => {
  assert.equal(resolveNextPredictionOver([], 1), 1);
  assert.equal(resolveNextPredictionOver(sampleBalls, 1), 2);
  assert.equal(resolveNextPredictionOver([{ innings: 1, seq: 120, overNumber: 20 }], 1), null);
});
