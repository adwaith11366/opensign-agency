import { runMara } from './mara.js';
import { runAndris } from './andris.js';
import { runElina } from './elina.js';
import { runJanis } from './janis.js';
import { runLiva } from './liva.js';
import { runArturs } from './arturs.js';
import { runRita } from './rita.js';
import { runOskars } from './oskars.js';

/** Employee id -> async (task) => { summary, outputLink } */
export const HANDLERS = {
  mara: runMara,
  andris: runAndris,
  elina: runElina,
  janis: runJanis,
  liva: runLiva,
  arturs: runArturs,
  rita: runRita,
  oskars: runOskars,
};
