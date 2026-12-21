// SPDX-License-Identifier: Apache-2.0
// The teaser's shot list on the song's bars (at(bar, beat), song seconds; the stretches are in beats.mjs). Break 2:
// the logo on its emptiest bar, the tagline a word per beat, the setup script a bar per shot, the install on the
// riser. The brightest groove: a shot per half bar. The outro: the end screen until the music stops on its own.
// Terminal shots name a text that is on their screen (as the scripts' cues do), so they survive a retake.
import { at } from './beats.mjs';

const card = (name, more = {}) => ({ card: name, ...more });
const term = (video, cast, text, more = {}) => ({ video, cast, at: text, ...more });
const tryIt = (cast, text, more) => term('01-try-it', cast, text, more);
const review = (cast, text, more) => term('02-review', cast, text, more);
// A punch line may break with \n.
const punch = (lines) => ({ lines, style: 'word' });
const label = (lines) => ({ lines, style: 'lower' });
// The top left of the terminal window, a third larger: for screens whose lines are at the top.
const TOP = { x: 130, y: 50, w: 1440, h: 810 };

let n = 0;
const s = (from, to, source, effect, text) => ({ id: `s${String(++n).padStart(2, '0')}`, from, to, source, effect, ...(text ? { text } : {}) });

export const SHOTS = [
  // Break 2, 66.275–80.275 s (teaser 0–14 s).
  s(at(33), at(34), card('logo'), 'push-in'),
  ...[1, 2, 3, 4, 5, 6].map((k) => s(at(34, k - 1), k < 6 ? at(34, k) : at(36), card('tagline', { shown: k }), k === 1 ? 'flash' : 'cut')),
  s(at(36), at(37), tryIt('setup', 'python3 openshell-kyma-setup.pyz'), 'push-in', label('One script.')),
  s(at(37), at(38), tryIt('setup', 'Models (the first is the default)'), 'slide-left', label('Your SAP AI Core models.')),
  s(at(38), at(39), tryIt('setup', 'This will:'), 'push-in', label('Every change, shown first.')),
  s(at(39), at(39, 2), tryIt('setup', 'helm upgrade --install demo'), 'cut', label('About 15 minutes.')),
  s(at(39, 2), at(40), tryIt('setup', 'Next steps'), 'glitch'),

  // The brightest groove, 112.275–128.275 s (teaser 14–30 s): a shot per half bar.
  s(at(56), at(56, 2), tryIt('connect', 'sandbox create', { crop: TOP }), 'flash', punch('Sandboxes.')),
  s(at(56, 2), at(57), tryIt('connect', 'sandbox connect first', { plus: 1, crop: TOP }), 'push-in', punch('On your cluster.')),
  s(at(57), at(57, 2), tryIt('claude', 'In two sentences'), 'glitch', punch('Claude Code.')),
  s(at(57, 2), at(58), tryIt('claude', 'containerized environment'), 'push-in', punch('Your own models.')),
  s(at(58), at(58, 2), tryIt('claude', 'develop microservices'), 'pull-out', punch('The key stays\noutside.')),
  s(at(58, 2), at(59), tryIt('policy', 'example.com', { crop: TOP }), 'slide-up', punch('Anything else?')),
  s(at(59), at(59, 2), tryIt('policy', 'Failed to connect to example.com', { crop: TOP }), 'glitch', punch('Refused.')),
  s(at(59, 2), at(60), tryIt('policy', 'Failed to connect to github.com', { crop: TOP }), 'flash', punch('Closed\nby default.')),
  s(at(60), at(60, 2), review('render', 'Rendered 13 files'), 'slide-left', punch('Review first.')),
  s(at(60, 2), at(61), review('look', '11-deployment.yaml', { crop: TOP }), 'push-in', punch('Every manifest.')),
  s(at(61), at(61, 2), review('look', 'key-encryption-key: REDACTED'), 'glitch', punch('No secrets.')),
  s(at(61, 2), at(62), review('install', 'NAME READY STATUS'), 'flash', punch('Exactly\nas reviewed.')),
  s(at(62), at(62, 1), tryIt('cleanup', 'release "demo" uninstalled', { crop: TOP }), 'flash', punch('Clean up.')),
  s(at(62, 1), at(62, 2), tryIt('cleanup', 'namespace "openshell-demo" deleted', { crop: TOP }), 'glitch', punch('Gone.')),
  s(at(62, 2), at(63), card('plain'), 'flash', punch('Upstream OpenShell.')),
  s(at(63), at(64), card('plain'), 'push-in', punch('Open source.')),

  // The outro, 152.275 s to the last note (teaser 30–39.5 s, then END_HOLD): the end screen.
  s(at(76), at(80, 3), card('end'), 'flash')
];
