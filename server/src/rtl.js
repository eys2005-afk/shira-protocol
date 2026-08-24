// תיקון עברית שנשלפה מ-PDF בסדר ויזואלי.
//
// מחלצי PDF מחזירים תווים לפי סדר הציור על הדף, ולא לפי סדר הקריאה
// הלוגי. במסמך עברי זה מוציא כל שורה הפוכה: "בבית הדין" הופך ל-
// "ןידה תיבב". טקסט כזה חסר ערך גם לקורא אנושי וגם למודל.
//
// ההחלטה אם להפוך מתקבלת ברמת המסמך כולו ולא לפי שורה: יש שורות קצרות
// שאין בהן שום סימן מזהה, ובדיקה פר-שורה מפספסת אותן. במסמך שלם תמיד
// יש מספיק מילים נפוצות כדי להכריע בביטחון.

const HAS_HEBREW = /[א-ת]/;
const HEBREW_WORD = /[א-ת]{2,}/g;

// אותיות סופיות מופיעות רק בסוף מילה. הופעתן בהתחלה = הטקסט הפוך.
const FINAL_LETTERS = 'ךםןףץ';
const COMMON_PREFIX = 'הבלמושכ';

// מילים נפוצות בעברית כללית ובשפה של בית הדין. זהו הסימן החזק ביותר:
// מילה מהרשימה שמופיעה כמות שהיא מוכיחה שהכיוון תקין.
const COMMON_WORDS = new Set(
  `של את על לא כי זה הוא היא הם הן אשר אני אנו יש אין עם כל בין גם או אם עד
   מה מי כן רק אבל אצל תחת לפי אחרי לפני אחר כמו אלא אולם מאחר הואיל לכן
   בית הדין הרבני האזורי הגדול בפני כבוד הדיין הדיינים אב בד
   תיק תביעה כתב הגנה בקשה החלטה פסק דין פרוטוקול דיון מועד
   התובע התובעת הנתבע הנתבעת המבקש המבקשת המשיב המשיבה הצדדים הצד
   הבעל האישה האשה בעל אישה ילדים ילד ילדה
   גט גירושין כתובה מזונות רכוש משמורת הסדרי שהות מדור שלום
   טוען רבני עורך עו ד ב כ מרשי מרשתי מרשו
   נישאו נישואין הופיע טען טענה הצהיר הודיע ביקש ביקשה
   ניתן היום ביום בתאריך שנה חודש
   סעיף סעיפים נספח מוצג עמוד תצהיר עדות
   הסכם אישור צו עיקול חיוב הוצאות סכום שקל שקלים`
    .split(/\s+/)
    .filter(Boolean)
);

// רצפים לטיניים ומספריים נכתבים משמאל לימין גם בתוך טקסט עברי, ולכן
// ההיפוך צריך להחזיר אותם לסדרם. הביטוי תופס גם "12/05/2010" ו-"3,000".
const KEEP_ORDER = /[A-Za-z0-9]+(?:[.,:/'"-][A-Za-z0-9]+)*/g;

function reverse(str) {
  return [...str].reverse().join('');
}

/** ניקוד כיווניות: ככל שגבוה יותר, כך סביר יותר שהטקסט בסדר הנכון. */
function orientationScore(text) {
  let score = 0;
  for (const word of text.match(HEBREW_WORD) || []) {
    if (COMMON_WORDS.has(word)) score += 10;
    if (FINAL_LETTERS.includes(word[word.length - 1])) score += 3;
    if (FINAL_LETTERS.includes(word[0])) score -= 3;
    if (word.endsWith('ים') || word.endsWith('ות')) score += 2;
    if (word.startsWith('םי') || word.startsWith('תו')) score -= 2;
    if (COMMON_PREFIX.includes(word[0])) score += 1;
  }
  return score;
}

/** הופך שורה אחת, תוך שמירת סדרם של מספרים ומילים לטיניות. */
export function flipLine(line) {
  const flipped = reverse(line);
  return flipped.replace(KEEP_ORDER, (m) => reverse(m));
}

/** האם המסמך כולו נשלף בסדר הפוך. */
export function isReversed(text) {
  if (!text || !HAS_HEBREW.test(text)) return false;
  const asIs = orientationScore(text);
  const flipped = orientationScore(text.split('\n').map(flipLine).join('\n'));
  return flipped > asIs;
}

/** מחזיר את הטקסט בסדר קריאה תקין. טקסט תקין מלכתחילה חוזר כמות שהוא. */
export function fix(text) {
  if (!isReversed(text)) return text;
  return text.split('\n').map(flipLine).join('\n');
}

/** כמה שורות תוקנו — לדיווח למשתמש שהמסמך אכן היה הפוך. */
export function stats(text) {
  if (!isReversed(text)) return { reversed: false, lines: 0 };
  return { reversed: true, lines: text.split('\n').filter((l) => l.trim()).length };
}
