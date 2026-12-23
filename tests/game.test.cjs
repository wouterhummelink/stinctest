const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let source = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const needle = "      if (typeof document !== 'undefined') init();";
assert.ok(source.includes(needle));
source = source.replace(needle, `
      globalThis.__test = {
        get state() { return state; },
        set state(value) { state = value; },
        get logEntries() { return logEntries; },
        setBuyMode(value) { buyMode = value; },
        SAVE_KEY,
        OFFLINE_CAP_SECONDS,
        upgrades,
        crew,
        missions,
        achievements,
        createDefaultState,
        normalizeState,
        loadGame,
        saveGame,
        formatNumber,
        formatDuration,
        getBaseDps,
        getMultiplier,
        getDps,
        getClickPower,
        getWarpFactor,
        getUpgradeCost,
        getBulkCost,
        getMaxAffordable,
        getClickUpgradeCost,
        getPrestigeGain,
        getMissionReward,
        earn,
        buyUpgrade,
        buyClickUpgrade,
        hireCrew,
        startMission,
        cancelMission,
        completeMission,
        performPrestige,
        applyOfflineProgress,
        checkAchievements
      };
${needle}`);

let nowMs = 1700000000000;
class MockDate extends Date {
  static now() {
    return nowMs;
  }
}
const store = new Map();
const localStorage = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, String(value));
  },
  removeItem(key) {
    store.delete(key);
  }
};
const context = vm.createContext({ console, Date: MockDate, localStorage });
vm.runInContext(source, context, { filename: 'starfleet-inline.js' });
const api = context.__test;

function closeTo(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} is not ${expected}`);
}

test.beforeEach(() => {
  nowMs = 1700000000000;
  store.clear();
  api.state = api.createDefaultState();
  api.setBuyMode(1);
});

test('default state and direct earnings', () => {
  assert.equal(api.state.dilithium, 0);
  assert.equal(api.getDps(), 0);
  assert.equal(api.getClickPower(), 1);
  api.earn(100);
  assert.equal(api.state.dilithium, 100);
  assert.equal(api.state.totalEarned, 100);
  assert.equal(api.state.runEarned, 100);
  assert.ok(api.state.achievements.includes('first'));
});

test('invalid earning amounts are ignored', () => {
  api.earn(-10);
  api.earn(Number.NaN);
  api.earn(Number.POSITIVE_INFINITY);
  assert.equal(api.state.dilithium, 0);
  assert.equal(api.state.totalEarned, 0);
});

test('buying an upgrade spends currency and increases production', () => {
  api.state.dilithium = 1000;
  api.state.totalEarned = 1000;
  api.state.runEarned = 1000;
  const core = api.upgrades.find(item => item.id === 'core');
  assert.equal(api.getUpgradeCost(core, 0), 25);
  assert.equal(api.buyUpgrade('core'), true);
  assert.equal(api.state.upgrades.core, 1);
  assert.equal(api.state.dilithium, 975);
  assert.equal(api.getDps(), 1);
});

test('max buying never spends more than the available balance', () => {
  api.state.dilithium = 1000;
  api.state.totalEarned = 1000;
  api.state.runEarned = 1000;
  api.setBuyMode('max');
  const core = api.upgrades.find(item => item.id === 'core');
  const amount = api.getMaxAffordable(core);
  const cost = api.getBulkCost(core, 0, amount);
  assert.ok(amount > 1);
  assert.ok(cost <= 1000);
  assert.ok(cost + api.getUpgradeCost(core, amount) > 1000);
  assert.equal(api.buyUpgrade('core'), true);
  assert.equal(api.state.upgrades.core, amount);
  closeTo(api.state.dilithium, 1000 - cost);
  assert.equal(api.getDps(), amount);
});

test('tricorder upgrades increase click power and respect the cap', () => {
  api.state.dilithium = 1000;
  api.state.totalEarned = 1000;
  assert.equal(api.buyClickUpgrade(), true);
  assert.equal(api.state.clickLevel, 1);
  assert.equal(api.state.dilithium, 900);
  assert.equal(api.getClickPower(), 3);
  api.state.clickLevel = 25;
  assert.equal(api.buyClickUpgrade(), false);
});

test('crew grants a multiplier and can only be hired once', () => {
  api.state.dilithium = 3000;
  api.state.totalEarned = 3000;
  api.state.runEarned = 3000;
  api.state.upgrades.core = 10;
  assert.equal(api.hireCrew('data'), true);
  assert.equal(api.state.dilithium, 500);
  assert.equal(api.getMultiplier(), 1.25);
  assert.equal(api.getDps(), 12.5);
  assert.equal(api.getClickPower(), 1.25);
  assert.equal(api.hireCrew('data'), false);
  assert.ok(api.state.achievements.includes('crew'));
});

test('locked upgrades, crew, and missions cannot be purchased', () => {
  api.state.dilithium = 10000000;
  assert.equal(api.buyUpgrade('replicator'), false);
  assert.equal(api.hireCrew('geordi'), false);
  assert.equal(api.startMission('neutral-zone'), false);
  assert.equal(api.state.upgrades.replicator, 0);
  assert.equal(api.state.crew.length, 0);
  assert.equal(api.state.activeMission, null);
});

test('only one mission can run and rewards are paid after completion', () => {
  const startedAt = nowMs;
  assert.equal(api.startMission('first-contact'), true);
  assert.equal(api.startMission('first-contact'), false);
  assert.equal(api.completeMission(startedAt + 29999), false);
  assert.equal(api.completeMission(startedAt + 30000), true);
  assert.equal(api.state.activeMission, null);
  assert.equal(api.state.missionsCompleted, 1);
  assert.equal(api.state.dilithium, 250);
  assert.ok(api.state.achievements.includes('mission'));
});

test('cancelling a mission gives no reward', () => {
  assert.equal(api.startMission('first-contact'), true);
  assert.equal(api.cancelMission(), true);
  assert.equal(api.state.activeMission, null);
  assert.equal(api.completeMission(nowMs + 31000), false);
  assert.equal(api.state.dilithium, 0);
});

test('Picard increases production and mission rewards', () => {
  api.state.crew = ['picard'];
  api.state.upgrades.core = 10;
  const mission = api.missions.find(item => item.id === 'first-contact');
  assert.equal(api.getDps(), 12.5);
  assert.equal(api.getMissionReward(mission), 1125);
});

test('prestige resets the run and preserves permanent progress', () => {
  api.state.runEarned = 40000;
  api.state.totalEarned = 40000;
  api.state.dilithium = 5000;
  api.state.upgrades.core = 5;
  api.state.clickLevel = 2;
  api.state.crew = ['data'];
  api.state.achievements = ['first'];
  assert.equal(api.getPrestigeGain(), 2);
  assert.equal(api.performPrestige(), true);
  assert.equal(api.state.commandPoints, 2);
  assert.equal(api.state.prestiges, 1);
  assert.equal(api.state.runEarned, 0);
  assert.equal(api.state.dilithium, 0);
  assert.equal(api.state.upgrades.core, 0);
  assert.equal(api.state.clickLevel, 0);
  assert.deepEqual(Array.from(api.state.crew), []);
  assert.ok(api.state.achievements.includes('first'));
  assert.ok(api.state.achievements.includes('prestige'));
  assert.equal(api.getMultiplier(), 1.2);
  assert.ok(store.has(api.SAVE_KEY));
});

test('offline production uses 50 percent efficiency', () => {
  api.state.upgrades.core = 10;
  const earned = api.applyOfflineProgress(3600);
  assert.equal(earned, 18000);
  assert.equal(api.state.dilithium, 18000);
  assert.equal(api.state.playTime, 3600);
});

test('offline production is capped at eight hours', () => {
  api.state.upgrades.core = 10;
  const earned = api.applyOfflineProgress(999999);
  assert.equal(api.OFFLINE_CAP_SECONDS, 28800);
  assert.equal(earned, 144000);
  assert.equal(api.state.playTime, 28800);
});

test('save and load preserve state and detect elapsed time', () => {
  api.state.dilithium = 123;
  api.state.totalEarned = 1000;
  api.state.runEarned = 500;
  api.state.upgrades.core = 4;
  api.state.crew = ['data'];
  api.state.commandPoints = 2;
  assert.equal(api.saveGame(), true);
  nowMs += 60000;
  const loaded = api.loadGame();
  assert.equal(loaded.away, 60);
  assert.equal(loaded.state.dilithium, 123);
  assert.equal(loaded.state.totalEarned, 1000);
  assert.equal(loaded.state.runEarned, 500);
  assert.equal(loaded.state.upgrades.core, 4);
  assert.deepEqual(Array.from(loaded.state.crew), ['data']);
  assert.equal(loaded.state.commandPoints, 2);
});

test('a corrupt save safely falls back to a new state', () => {
  store.set(api.SAVE_KEY, '{broken');
  const loaded = api.loadGame();
  assert.equal(loaded.away, 0);
  assert.equal(loaded.state.dilithium, 0);
  assert.equal(loaded.state.upgrades.core, 0);
});

test('normalization bounds corrupt values and filters IDs', () => {
  const normalized = api.normalizeState({
    dilithium: -5,
    totalEarned: 'invalid',
    clickLevel: 99,
    upgrades: { core: 999, replicator: -2 },
    crew: ['data', 'unknown', 'data'],
    achievements: ['first', 'unknown'],
    activeMission: { id: 'first-contact', startedAt: 100, endsAt: 200 }
  });
  assert.equal(normalized.dilithium, 0);
  assert.equal(normalized.clickLevel, 25);
  assert.equal(normalized.upgrades.core, 100);
  assert.equal(normalized.upgrades.replicator, 0);
  assert.deepEqual(Array.from(normalized.crew), ['data']);
  assert.deepEqual(Array.from(normalized.achievements), ['first']);
  assert.equal(normalized.activeMission.id, 'first-contact');
});

test('click and upgrade achievements unlock', () => {
  api.state.clicks = 100;
  api.state.upgrades.core = 10;
  api.checkAchievements();
  assert.ok(api.state.achievements.includes('clicks'));
  assert.ok(api.state.achievements.includes('engineer'));
});

test('definition IDs are unique', () => {
  for (const collection of [api.upgrades, api.crew, api.missions, api.achievements]) {
    const ids = Array.from(collection, item => item.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test('number and duration formatting remains readable', () => {
  assert.equal(api.formatNumber(999), '999');
  assert.equal(api.formatNumber(1000), '1,00k');
  assert.equal(api.formatNumber(1.25), '1,25');
  assert.equal(api.formatDuration(30), '30 s');
  assert.equal(api.formatDuration(60), '1 min 0 s');
  assert.equal(api.formatDuration(3600), '1 u 0 min');
});
