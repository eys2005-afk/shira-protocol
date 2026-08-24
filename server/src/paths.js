// כל הנתיבים נגזרים ממיקום הקוד ולא מתיקיית ההרצה, כדי שהעברת התיקייה
// במחשב לא תיצור ספריית data שנייה במקום אחר בלי שאיש ישים לב.

import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const DATA_ROOT = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(here, '..', '..', 'data');

export const SESSIONS_DIR = path.join(DATA_ROOT, 'sessions');
export const CASES_DIR = path.join(DATA_ROOT, 'cases');
