// Puts script.txt into the spreadsheet's Apps Script and points the web app at it, so nobody has to paste it.
// git runs this by itself before every push to main (see hooks/pre-push). By hand: node deploy/sheet.mjs
//
// The settings stay on this Mac and never in this repo, which is public:
//   ~/.config/ironhive/deploy.env   IRONHIVE_SCRIPT_ID and IRONHIVE_DEPLOYMENT_ID
//   ~/.clasprc.json                 the Google sign-in made by `npx @google/clasp login`
//
// Only the file that holds Ironhive is replaced. The address and the app's key stay the same.
// If the web app does not answer as Ironhive afterwards, it goes back to the version it ran before.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HOME = path.join(os.homedir(), '.config', 'ironhive');
const API = 'https://script.googleapis.com/v1/projects/';
const OURS = /^\/\*\*\s+\* Ironhive: connects the phone app/;
// Using one of these for the first time makes Google ask the owner for a new permission.
const ASKS = /\b(SpreadsheetApp|UrlFetchApp|ScriptApp|DriveApp|DocumentApp|FormApp|SlidesApp|MailApp|GmailApp|CalendarApp|ContactsApp|Session)\b/g;

const tidy = s => s.replace(/\r\n/g, '\n').trim();
const asks = s => new Set(s.match(ASKS) || []);

/** The one file in a project that holds Ironhive, or null. */
export function ours(files) {
  const all = files.filter(f => f.type === 'SERVER_JS');
  const mine = all.filter(f => OURS.test(f.source.trimStart()));
  // Another file with its own doPost could answer in place of this one.
  const rival = all.some(f => !mine.includes(f) && /^\s*function\s+doPost\s*\(/m.test(f.source));
  return mine.length === 1 && !rival ? mine[0] : null;
}

/** @returns {Promise<boolean>} whether anything had to change */
export async function deploy({ code, script, web, about, approved, call, knock, log = console.log }) {
  if (!OURS.test(code)) throw new Error('script.txt does not look like the Ironhive script.');
  const base = API + script;
  const { files } = await call('GET', base + '/content');
  const file = ours(files);
  if (!file) throw new Error('Could not tell which file in Apps Script holds Ironhive, so nothing was changed.');
  const now = await call('GET', `${base}/deployments/${web}`);
  const before = now.deploymentConfig.versionNumber;
  if (!before) throw new Error('That deployment is not the web app, so nothing was changed.');
  const running = ours((await call('GET', `${base}/content?versionNumber=${before}`)).files);
  if (running && tidy(running.source) === tidy(code)) { log('Your spreadsheet already runs this script.'); return false; }

  const had = asks(running ? running.source : file.source), more = [...asks(code)].filter(s => !had.has(s));
  if (tidy(file.source) !== tidy(code))
    await call('PUT', base + '/content', { files: files.map(f => ({ name: f.name, type: f.type, source: f === file ? code : f.source })) });
  if (more.length && !approved)
    throw new Error(`The new script needs a permission from you first (${more.join(', ')}). In Apps Script, run setup and approve it, then: node deploy/sheet.mjs --approved`);

  const { versionNumber } = await call('POST', base + '/versions', { description: about });
  const point = n => call('PUT', `${base}/deployments/${web}`, { deploymentConfig: { ...now.deploymentConfig, versionNumber: n, description: about } });
  await point(versionNumber);
  if (!await knock()) {
    await point(before);
    throw new Error(`The web app did not answer after the update, so it is back on version ${before}.`);
  }
  log(`Your spreadsheet now runs the new script (version ${versionNumber}). The address and key are the same.`);
  return true;
}

/** Calls Google, signed in the way clasp is. */
async function google() {
  let t;
  try { t = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.clasprc.json'), 'utf8')).tokens.default; } catch { t = null; }
  const again = 'Sign in to Google again: npx @google/clasp login';
  if (!t) throw new Error(again);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(30000),
    body: new URLSearchParams({ client_id: t.client_id, client_secret: t.client_secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
  });
  if (!res.ok) throw new Error(again);
  const { access_token } = await res.json();
  return async (method, url, body) => {
    const r = await fetch(url, {
      method, signal: AbortSignal.timeout(60000),
      headers: { authorization: 'Bearer ' + access_token, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Google said no (${r.status}): ${out.error ? out.error.message : 'no reason given'}`);
    return out;
  };
}

/** Knocks without a key. Ironhive refuses in its own words; anything else is not Ironhive. */
const knocker = web => async () => {
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise(r => setTimeout(r, 3000));
    try {
      const r = await fetch(`https://script.google.com/macros/s/${web}/exec`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(30000) });
      const out = await r.json();
      if (out.ok === false && out.code === 'key') return true;
    } catch { /* not up yet */ }
  }
  return false;
};

function settings() {
  let text = '';
  try { text = fs.readFileSync(path.join(HOME, 'deploy.env'), 'utf8'); } catch { /* said below */ }
  const get = name => (new RegExp(`^${name}=(\\S+)\\s*$`, 'm').exec(text) || [])[1] || '';
  const script = get('IRONHIVE_SCRIPT_ID'), web = get('IRONHIVE_DEPLOYMENT_ID');
  if (!/^[\w-]{20,}$/.test(script) || !/^AKfycb[\w-]{20,}$/.test(web)) throw new Error('~/.config/ironhive/deploy.env is missing IRONHIVE_SCRIPT_ID or IRONHIVE_DEPLOYMENT_ID.');
  return { script, web };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const piped = process.argv.includes('--stdin'); // the hook hands over the committed file, not the one being edited
  const code = fs.readFileSync(piped ? 0 : new URL('../script.txt', import.meta.url), 'utf8');
  const mark = path.join(HOME, 'deployed'), print = createHash('sha256').update(code).digest('hex');
  try {
    const last = fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').trim() : '';
    if (!piped || last !== print) {
      const { script, web } = settings();
      const version = /'lift-([^']+)'/.exec(fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8'));
      await deploy({ code, script, web, about: 'Ironhive ' + (version ? version[1] : ''), approved: process.argv.includes('--approved'), call: await google(), knock: knocker(web) });
      fs.writeFileSync(mark, print + '\n');
    }
  } catch (err) {
    console.error('Script not deployed. ' + err.message);
    process.exit(1);
  }
}
