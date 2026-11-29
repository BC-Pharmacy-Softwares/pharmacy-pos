/* Narcotic suggestions from WinRx dispensing.
   Run:  node tests/narcotic-suggestions.test.js

   Asked for: "for suggestion, only suggest ones with N or C as drug type."
   The owner confirmed what DRUG.DGTYPE means on THIS database, which is what
   the narcotic feature deliberately would not assume. N = narcotic,
   C = controlled — the same two letters, same meanings, as McKesson's WEBCAT
   indicator, where gotcha 13 records that "N" has never meant "no".

   The filter is in the SQL, and again in suggestFromWinRx so a route that
   answered unfiltered cannot quietly put ordinary stock in front of a
   pharmacist labelled as a narcotic. */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const Narcotics = require(path.join(ROOT, 'js/utils/narcotics.js'));

let passed = 0, failed = 0;
const check = (name, cond) => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}`); }
};
const eq = (name, a, b) => check(name + (JSON.stringify(a) === JSON.stringify(b) ? '' :
  `  (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`),
  JSON.stringify(a) === JSON.stringify(b));

const mainSrc = fs.readFileSync(path.join(ROOT, 'electron-app/main.js'), 'utf8');
const uiSrc   = fs.readFileSync(path.join(ROOT, 'js/screens/narcotics.js'), 'utf8');

const CANDIDATES = [
  { DIN: '786543', DrugName: 'DILAUDID 8 MG TAB',  ScheduleFlag: 'N', Fills: 40 },
  { DIN: '111111', DrugName: 'RITALIN 10 MG',      ScheduleFlag: 'C', Fills: 30 },
  { DIN: '222222', DrugName: 'AMOXICILLIN 500',    ScheduleFlag: 'A', Fills: 99 },
  { DIN: '333333', DrugName: 'RAMIPRIL 5 MG',      ScheduleFlag: '',  Fills: 80 },
  { DIN: '444444', DrugName: 'NO FLAG AT ALL',     ScheduleFlag: null, Fills: 70 },
  { DIN: '555555', DrugName: 'PADDED LOWERCASE',   ScheduleFlag: ' n ', Fills: 10 },
];

function withApi(resp, registered = []) {
  Narcotics._setDeps({
    DB:  { narcDrugs: () => registered.map(d => ({ din: d })) },
    API: { getDrugCandidates: async () => resp },
  });
}

(async () => {
  console.log('\nonly N and C are offered');
  {
    withApi({ scheduleColumn: 'DGTYPE', filtered: true, codes: ['N', 'C'], drugs: CANDIDATES });
    const res = await Narcotics.suggestFromWinRx({ days: 180 });
    eq('the busiest drug in the pharmacy is left out when it is not scheduled',
      res.rows.map(r => r.din).includes('222222'), false);
    eq('so is a blank flag',   res.rows.map(r => r.din).includes('333333'), false);
    eq('and a missing one',    res.rows.map(r => r.din).includes('444444'), false);
    eq('the narcotic is kept', res.rows.map(r => r.din).includes('786543'), true);
    eq('the controlled drug is kept', res.rows.map(r => r.din).includes('111111'), true);
    eq('a padded, lower-case "n" still counts', res.rows.map(r => r.din).includes('555555'), true);
    eq('nothing else survives', res.rows.length, 3);
  }

  console.log('\nN and C are not the same thing');
  {
    withApi({ scheduleColumn: 'DGTYPE', filtered: true, codes: ['N', 'C'], drugs: CANDIDATES });
    const res = await Narcotics.suggestFromWinRx({ days: 180 });
    const by = Object.fromEntries(res.rows.map(r => [r.din, r]));
    eq('C is classed as controlled', by['111111'].drug_class, 'controlled');
    eq('N is classed as narcotic — "N" never meant "no"', by['786543'].drug_class, 'narcotic');
    eq('the reason shown names the column and the value',
      by['786543'].why, 'WinRx DGTYPE = "N"');
  }

  console.log('\ndrugs already in the register are not offered again');
  {
    withApi({ scheduleColumn: 'DGTYPE', filtered: true, codes: ['N', 'C'], drugs: CANDIDATES }, ['786543']);
    const res = await Narcotics.suggestFromWinRx({ days: 180 });
    eq('the one already registered is dropped', res.rows.map(r => r.din).includes('786543'), false);
    eq('the rest remain', res.rows.length, 2);
  }

  console.log('\nthe client filters even if the route does not');
  {
    // A route that forgot to filter must not reach the pharmacist unfiltered.
    withApi({ scheduleColumn: 'DGTYPE', filtered: true, codes: ['N', 'C'],
              drugs: CANDIDATES.concat([{ DIN: '999999', DrugName: 'SNEAKED THROUGH', ScheduleFlag: 'X', Fills: 5 }]) });
    const res = await Narcotics.suggestFromWinRx({ days: 180 });
    eq('an unscheduled row from the route is still dropped',
      res.rows.map(r => r.din).includes('999999'), false);
  }

  console.log('\nno schedule column: nothing is offered, and it says why');
  {
    withApi({ scheduleColumn: null, filtered: false, codes: ['N', 'C'], drugs: [],
              reason: 'WinRx\'s DRUG table has no column that reads like a schedule flag, so the suggestions cannot be narrowed.' });
    const res = await Narcotics.suggestFromWinRx({ days: 180 });
    eq('no rows', res.rows.length, 0);
    check('the reason is carried to the screen', /no column that reads like a schedule flag/.test(res.reason || ''));
    eq('and it reports itself as unfiltered', res.filtered, false);
  }

  console.log('\nthe route');
  {
    const route = mainSrc.slice(mainSrc.indexOf("expressApp.post('/getDrugCandidates'"),
                                mainSrc.indexOf('  /* NARCOTIC-END */'));
    check('the route was found', route.length > 500);
    check('the codes are N and C', /NARCOTIC_SCHEDULE_CODES = \['N', 'C'\]/.test(mainSrc));
    check('the SQL filters on the schedule column',
      /UPPER\(LTRIM\(RTRIM\(CAST\(d\.\$\{schedCol\} AS varchar\(10\)\)\)\)\) IN/.test(route));
    check('padding and case cannot smuggle a value past it',
      /UPPER\(/.test(route) && /LTRIM\(RTRIM\(/.test(route));
    check('the filter reaches the WHERE clause', /\$\{schedFilter\}/.test(route));
    check('only a resolved column name is interpolated',
      /const schedCol = await drugScheduleColumn\(\)/.test(route));
    check('no schedule column means no suggestions, with a reason',
      /if \(!schedCol && !includeUnclassified\)[\s\S]{0,400}drugs: \[\][\s\S]{0,300}reason:/.test(route));
    check('there is a documented way to ask for the old unfiltered list',
      /IncludeUnclassified/.test(route));
    check('the answer says whether it was filtered', /filtered: !!\(schedCol && !includeUnclassified\)/.test(route));
  }

  console.log('\nwhat the screen tells the pharmacist');
  {
    check('it says the list is narrowed to those codes, not that it is a hint',
      /narcotic or controlled/.test(uiSrc) && /Everything else dispensed is left out/.test(uiSrc));
    check('the old "nothing confirms what those codes mean" wording is gone',
      !/nothing confirms what those codes mean/.test(uiSrc));
    check('each drug is still confirmed by a human',
      /You still confirm each one before it enters the register/.test(uiSrc));
    check('an unfiltered answer is reported as unfiltered',
      /unfiltered/.test(uiSrc));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
