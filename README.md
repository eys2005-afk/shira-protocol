# shira-protocol

כלי בדיקה לחיבור בין **שירה AI** (רץ מקומית בבית הדין) לבין **ספרא** (רצה בענן),
לפי תכנית העבודה "חיבור שירה–ספרא".

הרפוזיטורי הזה לא מכיל את שירה AI עצמו — רק את הבדיקות שמאמתות
שהחוליות בשרשרת עובדות, לפני שכותבים את נקודות הקצה.

## שתי הבדיקות

| כלי | מה הוא בודק | איפה מריצים |
|---|---|---|
| `tools/check_shira_calendar.py` | שירה AI ← יומן ההרכב בשירה | מחשב בבית הדין, ברשת הפנימית |
| `tools/bridge_check.js` | ספרא (דפדפן) ← שירה AI | קונסולת הדפדפן, בלשונית של ספרא |

שתיהן חייבות לרוץ **בתוך בית הדין**. `shira2` הוא שם ברשת הפנימית ואינו
נגיש מבחוץ, ו-`localhost:5050` הוא לולאה פנימית של אותו מחשב.

## 1 · יומן ההרכב

בודק את הדרך אל `AssemblyCalendar.aspx` שלב-שלב — DNS, חיבור, הזדהות
Windows, זיהוי הדף וחילוץ שורות הדיונים — ומדפיס בסוף את ה-JSON
במבנה שסוכם ל-`GET /api/case-brief/calendar`.

```bash
pip install requests requests-negotiate-sspi
python tools/check_shira_calendar.py --assembly 107
```

אפשרויות שימושיות:

```bash
--date 2026-09-06     # תאריך מסוים
--save-html           # שומר את ה-HTML הגולמי, לבדיקת המבנה בפועל
--json out.json       # כותב את התוצאה לקובץ
--auth none           # בלי הזדהות Windows (לבדיקה מחוץ לוינדוס)
```

הפלט מסמן כל שלב ב-`✓` או ב-`✗`, וכשמשהו נכשל הוא אומר מה לבדוק.

**חילוץ הדיונים** מזהה את השורה מהמבנה שבמסמך:

```
עיון - 1597286/1, תיק ארכיב, פלוני, אלמונית (09:00 - 09:15)
```

הוא סורק גם טקסט גלוי וגם `title`/`alt` — ביומני ASPX התיאור המלא
יושב לא פעם ב-tooltip. תוכן `<script>` מסונן, וכפילויות מאוחדות.

חלוקת השדות לצדדים היא **הנחה**: השדה הראשון אחרי מספר התיק נחשב
לסטטוס/נושא והשאר לצדדים. הסקריפט מסמן זאת ומדפיס את השורות הגולמיות
לצידן, כדי שתאמת מול נתונים אמיתיים ותתקן את `parse_hearing` אם צריך.

## 2 · הגשר

פותחים את ספרא על מחשב בבית הדין, פותחים DevTools, מדביקים את תוכן
`tools/bridge_check.js` בקונסולה ומריצים:

```js
checkBridge()
```

הבדיקה מפרידה בין שני כשלים שנראים זהים בדפדפן: שרת שלא רץ,
לעומת דפדפן שחוסם פנייה לרשת פרטית. היא עושה זאת בעזרת בקשת
`no-cors` מקדימה — אם השרת ענה עליה, הבעיה היא בכותרות ולא ברשת.

חשוב להריץ מהמקור של ספרא ולא מקובץ מקומי; קובץ מקומי נותן מקור `null`
והדפדפן מתנהג אחרת.

## הכותרות שצריך בצד של שירה AI

Chrome חוסם פנייה מדף HTTPS לכתובת מקומית אלא אם תשובת ה-preflight
מכילה את `Access-Control-Allow-Private-Network`. ב-Flask:

```python
SPARA_ORIGIN = "https://<כתובת-ספרא>"

@app.after_request
def allow_spara(response):
    origin = request.headers.get("Origin")
    if origin == SPARA_ORIGIN:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        if request.method == "OPTIONS":
            # בלי זה Chrome חוסם פנייה מדף HTTPS לכתובת מקומית
            response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response
```

המקור נבדק מול ערך מדויק ולא מוחזר כמו שהוא — כל דף שהמשתמש פותח
יכול לפנות ל-`localhost` בשמו, ולכן `Access-Control-Allow-Origin: *`
כאן פותח את הנתונים לכל אתר.

## מה הבדיקות לא מכסות

- **מיפוי מזהי ההרכבים** — `AssemblyID=107` הוא הרכב אחד. את המיפוי
  בין מזהה לשם הרכב צריך לבנות בנפרד.
- **`hasBrief`** — נקבע בשירה AI מול מנוע התדריך, ולכן חוזר `null` כאן.
- **פרמטר התאריך** — שם הפרמטר בדף אינו מתועד. `--date` שולח כמה
  גרסאות נפוצות; ההשוואה בין שני תאריכים תראה אם היומן בכלל הגיב.
