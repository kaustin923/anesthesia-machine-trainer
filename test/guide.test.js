// Static checks on the guided flow's words. Run: node test/guide.test.js
// Reads the guide lines out of orapp.js (every H(station, 'line', ...) call) and checks they stay short, plain and consistent with the controls.
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'orapp.js'), 'utf8'), ui = fs.readFileSync(path.join(__dirname, '..', 'ui.js'), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, detail) { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); } }

// ---- pull out the guide lines
const a = src.indexOf('the guide: one short next step'), b = src.indexOf('patient monitor (HUD)', src.indexOf('the guide: one short next step'));
const guide = src.slice(a, b) + src.slice(src.indexOf('function wakeHint('), src.indexOf('\n}', src.indexOf('function wakeHint(')));
// the text of a string or template literal starting at i (returns [text, end]); ${...} parts are kept as written
function lit(s, i) { const q = s[i]; let j = i + 1, depth = 0; for (; j < s.length; j++) { const c = s[j]; if (c === '\\') { j++; continue; } if (q === '`' && c === '$' && s[j + 1] === '{') { depth++; j++; continue; } if (depth) { if (c === '{') depth++; else if (c === '}') depth--; else if (c === "'" || c === '"') { j = lit(s, j)[1]; } continue; } if (c === q) break; } return [s.slice(i + 1, j), j]; }
// a ${...} part counts as its longest quoted alternative, or as one word (a number or a name)
const flat = t => t.replace(/\$\{apl\([^)]*\)\}/g, 'pop-off (APL) valve').replace("${pre || ''}", 'Saturation falling. ').replace(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g, (m, body) => { const alts = body.match(/'[^']*'/g); return alts ? alts.map(x => x.slice(1, -1)).sort((x, y) => y.length - x.length)[0] : 'N'; });
const lines = [];
for (const m of guide.matchAll(/\bH\(\s*(?:'[a-z]*'|null|[A-Za-z_.]+)\s*,\s*(?=['`])/g)) { const [t] = lit(guide, m.index + m[0].length); lines.push(flat(t)); }
for (const m of guide.matchAll(/\b(?:o2Up|aplTo20|aplOpen)\(\s*(?=['`])/g)) { /* helper calls take the reason, not the line */ }
const words = t => t.replace(/[()]/g, ' ').trim().split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;

console.log('Guide lines (' + lines.length + ' found)');
check('found the guide lines', lines.length > 80, 'only ' + lines.length);
const long = lines.filter(t => words(t) > 12);
check('every line is 12 words or fewer', long.length === 0, long.map(t => words(t) + ': ' + t).join(' | '));
const arrows = lines.filter(t => /[→›]/.test(t));
check('no arrows standing in for words', arrows.length === 0, arrows.join(' | '));
const banned = [/Nothing to change here/, /\bNow 0\b/, /\bFGF\b/, /\bRSI\b/, /\bNMB\b/, /\bTOF\b(?! )/, /\btitrate\b/i, /\bensure\b/i, /\butili[sz]e\b/i];
for (const re of banned) { const hit = lines.filter(t => re.test(t)); check('no line contains ' + re, hit.length === 0, hit.join(' | ')); }
check('the old dead-end bar text is gone from the app', !/Nothing to change here/.test(src));

console.log('Terms are explained in the line that first uses them');
const gloss = [['APL', /pop-off \(APL\)/], ['PEEP', /PEEP to 5 \(keeps the lungs open\)/], ['tidal volume', /tidal volume \(breath size\)/], ['MAC', /Gas depth \(MAC\)/], ['EtCO2', /EtCO2 \(breathed-out CO2\)/], ['twitches', /twitches\. 0 of 4 means relaxed/], ['rapid sequence', /Rapid sequence \(no mask breaths\)/], ['cricoid pressure', /cricoid pressure \(a press on the neck\)/], ['sevoflurane', /sevoflurane \(the sleep gas\)/]];
const all = lines.join('\n');
for (const [term, re] of gloss) check(term + ' has its plain words', re.test(all), 'no line matches ' + re);

console.log('Words match the controls');
check('the guide says "Check twitches", and so do the button and the marker', /'Check twitches'/.test(src) && !/'Twitch check'/.test(src) && !/tbtn\('Twitch'/.test(src));
check('the mask marker says what it will do', /'Take mask off'/.test(src));
check('fresh gas is two steps, each naming one knob', /oxygen \(O2\) down to 1 L\/min\./.test(guide) && /air up to 1 L\/min\./.test(guide) && !/Fresh gas down/.test(guide));
check('late antibiotic has its own line', /Antibiotic is late\. Give cefazolin now\./.test(guide));
check('ventilate after a failed look', /Mask back on\./.test(guide) && /Ventilate before you try again\./.test(guide));
check('every machine step names its control for the glow', (guide.match(/H\('machine'/g) || []).length <= (guide.match(/want: '/g) || []).length + 2, (guide.match(/H\('machine'/g) || []).length + ' machine lines, ' + (guide.match(/want: '/g) || []).length + ' with a control');

console.log('Guided guard rails');
check('early induction drug is refused in Guided', /Not yet\. Monitors and oxygen first\./.test(src));
check('ten-fold dose is refused in Guided', /That is ten times the dose\. Check the decimal\./.test(src));
check('the refusals are Guided only', /if \(S\.mode === 'guided' && !S\.quiet\) \{[^\n]*\n[^\n]*\n[^\n]*Not yet\. Monitors and oxygen first\./.test(src));
check('drug rows show this patient\'s range', /`Usual \$\{/.test(src) && /kg dosing weight/.test(src));
check('incision waits for the antibiotic step in Guided', /S\.abxReal < 60/.test(src));
check('the case ends on a button, not by itself', /id="endGo"/.test(fs.readFileSync(path.join(__dirname, '..', 'sim.html'), 'utf8')) && /function endReady\(/.test(src));

console.log('Machine page');
check('one glow: the shortcut does not glow while its control is open', /const outer = !!want && !mine;/.test(ui));
check('a glowing preset closes the control', /if \(asked\) close\(\);/.test(ui));
check('PEEP and rate have presets', /PEEP: \[0, 5, 8, 10\]/.test(ui) && /RR: \[10, 12, 14, 16\]/.test(ui));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
