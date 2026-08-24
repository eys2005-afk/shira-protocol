/**
 * בדיקת הגשר: ספרא (דפדפן) → שירה AI (localhost:5050)
 *
 * הדבק את הקובץ הזה בקונסולת הדפדפן *בתוך הלשונית של ספרא*, על מחשב
 * בבית הדין. חשוב שזה ירוץ מהמקור של ספרא ולא מקובץ מקומי — רק כך
 * הדפדפן מפעיל את אותן בדיקות CORS ו-Private Network Access
 * שהוא יפעיל בפועל.
 *
 *     checkBridge()                      // ברירת מחדל: localhost:5050
 *     checkBridge('http://127.0.0.1:5050')
 */

async function checkBridge(base = 'http://localhost:5050') {
  const health = `${base.replace(/\/$/, '')}/api/case-brief/health`;
  const line = (s = '') => console.log(s);

  line(`\nבדיקת הגשר\n  מקור:  ${location.origin}\n  יעד:   ${health}\n`);

  if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
    line('  ! הדף הזה אינו HTTPS — הבדיקה לא תשקף את מה שיקרה בספרא בענן');
  }

  // שלב 1 — האם השרת בכלל שם, בלי לערב CORS.
  // no-cors מחזיר תשובה אטומה: אי אפשר לקרוא אותה, אבל אם היא חזרה
  // בכלל — הדפדפן איפשר את הפנייה לרשת המקומית והשרת ענה.
  let reachable = false;
  try {
    await fetch(health, { mode: 'no-cors', cache: 'no-store' });
    reachable = true;
    line('  ✓ השרת עונה — הדפדפן לא חסם את הפנייה לרשת המקומית');
  } catch {
    line('  ✗ אין תשובה כלל');
  }

  // שלב 2 — הבקשה האמיתית, עם CORS.
  try {
    const res = await fetch(health, { mode: 'cors', cache: 'no-store' });
    const body = await res.text();
    line(`  ✓ הגשר פתוח — HTTP ${res.status}`);
    line(`    תשובה: ${body.slice(0, 200)}`);
    line('\n  זהו. ספרא יכולה לקרוא לשירה AI מהדפדפן הזה.\n');
    return { ok: true, status: res.status, body };
  } catch (err) {
    line(`  ✗ הבקשה נחסמה — ${err.message}`);

    // הדפדפן לא חושף למה בדיוק הוא חסם; מבדילים לפי שלב 1.
    if (reachable) {
      line('\n  השרת עונה אבל הדפדפן פוסל את התשובה — חסרות כותרות CORS.');
      line('  צריך בצד של שירה AI:');
      line(`    Access-Control-Allow-Origin: ${location.origin}`);
      line('    Access-Control-Allow-Private-Network: true   (בתשובת ה-preflight)');
    } else {
      line('\n  שתי אפשרויות, ואי אפשר להבדיל ביניהן מכאן:');
      line('    א. שירה AI לא רץ — בדוק בטרמינל שהוא מאזין על 5050');
      line('    ב. Chrome חסם את הפנייה לרשת פרטית לפני ששלח אותה');
      line('  פתח את לשונית Network וחפש את בקשת ה-OPTIONS. אם היא שם והיא');
      line('  אדומה — זו (ב), וחסרה הכותרת Access-Control-Allow-Private-Network.');
    }
    line('');
    return { ok: false, reachable, error: err.message };
  }
}

if (typeof window !== 'undefined') {
  window.checkBridge = checkBridge;
  console.log('נטען. הרץ:  checkBridge()');
}
