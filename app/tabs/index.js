// Tabs in tab-bar order. Add a tab by importing its module here; nothing else to wire.
import overview from './overview.js';
import analog from './analog.js';
import demod from './demod.js';
import superhet from './superhet.js';
import digital from './digital.js';
import gfsk from './gfsk.js';
import sampling from './sampling.js';
import timefreq from './timefreq.js';
import fft from './fft.js';
import ofdm from './ofdm.js';
import spread from './spread.js';

export const TABS = [overview, analog, demod, superhet, digital, gfsk, ofdm, spread, sampling, timefreq, fft];
