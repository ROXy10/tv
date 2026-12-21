'use strict';
// Autonext after the external Програвач (SPEC §4.8): the next Episode and what the Series screen does.
var test = require('node:test');
var assert = require('node:assert/strict');
var core = require('../src/core.js');

var E1 = { n: 1, title: 'Серія 1' };
var E2 = { n: 2, title: 'Серія 2' };
var E3 = { n: 3, title: 'Серія 3' };
var VOICE = { name: 'DniproFilm (1-3)', episodes: [E1, E2, E3] };

function step(o) {
  return core.autoNext(Object.assign({ percent: 95, active: true, enabled: true, voice: VOICE, ep: E1, tab: 0, tabs: 3 }, o));
}

test('nextEpisode: the Episode after it in the same Voice; after the last, or one not in the Voice, nothing', function () {
  assert.equal(core.nextEpisode(VOICE, E1), E2);
  assert.equal(core.nextEpisode(VOICE, E2), E3);
  assert.equal(core.nextEpisode(VOICE, E3), null);
  assert.equal(core.nextEpisode(VOICE, { n: 1, title: 'Серія 1' }), null);
});

test('autoNext: ≥ 90 % on an active screen with playlist_next on → the countdown to the next Episode', function () {
  assert.deepEqual(step({}), { next: E2 });
  assert.deepEqual(step({ percent: 90, ep: E2 }), { next: E3 });
});

test('autoNext: under 90 %, a screen no longer active, or playlist_next off → nothing', function () {
  assert.equal(step({ percent: 89.9 }), null);
  assert.equal(step({ percent: undefined }), null);
  assert.equal(step({ active: false }), null);
  assert.equal(step({ enabled: false }), null);
});

test('autoNext: the last Episode of a Title watched → no countdown, the next tab; on the last tab nothing', function () {
  assert.deepEqual(step({ ep: E3 }), { tab: 1 });
  assert.deepEqual(step({ ep: E3, tab: 1 }), { tab: 2 });
  assert.equal(step({ ep: E3, tab: 2 }), null);
  assert.equal(step({ ep: E3, percent: 50 }), null);
  assert.equal(step({ ep: E3, active: false }), null);
});
