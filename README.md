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

**חילוץ הדיונים** משתמש ב-`ROW_RE` המועתק כמו שהוא מתוך
`hearing-agent/agent/shira.py` ברפו `SHIRA-AI`, כדי ששתי המערכות יפרשו
את אותה שורה באותו אופן. השורה האמיתית נראית כך:

```
עיון - 1597286/1, תיק ארכיב, משה אסף, מרים אסף /דהן (21:00 - 21:15) מספר תיקים בדיון: 1
```

שים לב לטקסט **אחרי** סוגר השעות — ולכן הביטוי אינו נעוץ לסוף השורה.
חלוקת השדות זהה ל-`parse_row_text` המקורי: השדה הראשון אחרי מספר התיק
הוא הנושא (`תיק ארכיב`) והשאר הם הצדדים.

היומן הוא רכיב DayPilot, וב-`config.yaml` ה-selector הוא
`#DayPilotCalendar1_events div[title]` — כלומר כל הפרטים יושבים במאפיין
`title`. הסקריפט סורק גם `title`/`alt` וגם טקסט גלוי, בלי להיתלות
ב-selector מסוים, מסנן תוכן `<script>` ומאחד כפילויות.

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


## מה כבר קיים בקוד — ולא היה במסמך התכנון

נבדק מול `eys2005-afk/SHIRA-AI` ו-`eys2005-afk/hearing-calendar`:

- **`/api/health` כבר בנוי** ב-`shira_proxy.py`, ומחזיר `{"status":"ok","shira":SHIRA}`.
  המסמך מסמן אותו "לבנייה".
- **CORS כבר מופעל** — `CORS(app)` ב-`shira_proxy.py`, בלי הגבלת מקור.
  מה שחסר הוא רק כותרת ה-PNA. שים לב שבלי הגבלת מקור *כל* דף שהקלדן
  פותח יכול לקרוא לנתוני התיקים דרך `localhost:5050`.
- **שמות נקודות הקצה במסמך אינם קיימים.** המסמך מדבר על `/api/case-brief/*`,
  אבל בקוד יש `/api/search-case`, `/api/hearings/<file_id>`, `/api/documents/...`,
  `/api/ai`, `/api/export-docx`. אין אף מסלול `case-brief`.
- **יש שלוש דרכים שונות לקרוא את היומן, ושתיים כבר כתובות:**

  | איפה | איך | תאריכים | הזדהות |
  |---|---|---|---|
  | `hearing-agent/agent/shira.py` | Playwright + פרופיל דפדפן קבוע, דף DayPilot | היום בלבד | SSO דרך הדפדפן |
  | `hearing-calendar/fetcher.py` | `requests` + SSPI, דוח SSRS `Rep001.aspx` | טווח חופשי | `HttpNegotiateAuth` |
  | המסמך מציע | `requests` + SSPI, דף DayPilot | לא פתור | `HttpNegotiateAuth` |

  `hearing-calendar/fetcher.py` כבר עושה בדיוק את מה שהמסמך מציע לבנות —
  בלי דפדפן, עם הסשן המזוהה — אבל דרך דוח ה-SSRS ולא דרך דף היומן.
  הוא גם מקבל טווח תאריכים אמיתי (`txtFromDate`/`txtToDate`) ומחזיר גם
  דיין וחדר. הוא מקובע ל-`courtid=5` (רחובות) ול-`cboAssembly=-1`.
