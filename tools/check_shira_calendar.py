#!/usr/bin/env python3
"""
בדיקת חיבור ליומן ההרכב בשירה.

מריצים את הסקריפט הזה *על מחשב בתוך בית הדין*, מהרשת הפנימית.
הוא עובר שלב-שלב על הדרך אל דף AssemblyCalendar.aspx ואומר בכל שלב
מה עבד ומה נשבר: DNS, חיבור TCP, הזדהות Windows, זיהוי הדף,
וחילוץ שורות הדיונים.

בסוף הוא מדפיס JSON במבנה שסוכם ל-GET /api/case-brief/calendar,
כדי שאפשר יהיה לראות בדיוק מה נקודת הקצה תחזיר לספרא.

    python check_shira_calendar.py --assembly 107
    python check_shira_calendar.py --assembly 107 --date 2026-09-06 --save-html
    python check_shira_calendar.py --url "http://shira2/classic/..." --json out.json
"""

from __future__ import annotations

import argparse
import html
import json
import re
import socket
import sys
from dataclasses import dataclass, field, asdict
from typing import Any
from urllib.parse import urlencode, urlparse, parse_qs, urlunparse

try:
    import requests
except ImportError:
    sys.exit("חסר requests. התקן:  pip install requests")


DEFAULT_BASE = "http://shira2"
DEFAULT_PATH = "/classic/Forms/Meeting/Calendar/AssemblyCalendar.aspx"

# שורת דיון ביומן ה-DayPilot של שירה, למשל:
#   עיון - 1597286/1, תיק ארכיב, משה אסף, מרים אסף /דהן (21:00 - 21:15) מספר תיקים בדיון: 1
#
# זה בדיוק ROW_RE מתוך hearing-agent/agent/shira.py ברפו SHIRA-AI, מועתק
# כמו שהוא כדי ששתי המערכות יפרשו את אותה שורה באותו אופן. שים לב שהוא
# משתמש ב-search ולא ב-match ואינו נעוץ לסוף השורה: אחרי סוגר השעות יש
# עוד טקסט ("מספר תיקים בדיון: 1").
HEARING_RE = re.compile(
    r"^(?P<type>.+?)\s*-\s*(?P<case>[\d/.-]+)\s*,\s*(?P<rest>.+?)\s*"
    r"\(\s*(?P<start>\d{1,2}:\d{2})\s*-\s*(?P<end>\d{1,2}:\d{2})\s*\)"
)

# רשת ביטחון: כל שורה שיש בה מספר תיק וטווח שעות, גם אם המבנה שונה.
LOOSE_RE = re.compile(
    r"(?P<case>\d{4,10}/\d{1,3}).*?\((?P<start>\d{1,2}:\d{2})\s*-\s*(?P<end>\d{1,2}:\d{2})\)"
)

# סימנים לכך שקיבלנו דף התחברות ולא את היומן.
LOGIN_MARKERS = ("login.aspx", "signin", "txtusername", "התחבר", "שם משתמש", "סיסמה")


class Report:
    """אוסף תוצאות שלב-שלב ומדפיס אותן בזמן אמת."""

    def __init__(self) -> None:
        self.failed = False

    def ok(self, step: str, detail: str = "") -> None:
        print(f"  ✓ {step}" + (f" — {detail}" if detail else ""))

    def fail(self, step: str, detail: str = "") -> None:
        self.failed = True
        print(f"  ✗ {step}" + (f" — {detail}" if detail else ""))

    def warn(self, step: str, detail: str = "") -> None:
        print(f"  ! {step}" + (f" — {detail}" if detail else ""))


@dataclass
class Hearing:
    time: str
    endTime: str
    caseNumber: str
    type: str | None = None
    parties: list[str] = field(default_factory=list)
    extra: list[str] = field(default_factory=list)
    partiesAreGuess: bool = False
    raw: str = ""


def build_url(args: argparse.Namespace) -> str:
    """בונה את כתובת היומן מהארגומנטים, ומוסיף date אם ניתן."""
    if args.url:
        url = args.url
    else:
        query = {"AssemblyID": args.assembly}
        url = f"{args.base.rstrip('/')}{DEFAULT_PATH}?{urlencode(query)}"

    if args.date:
        parts = urlparse(url)
        params = parse_qs(parts.query, keep_blank_values=True)
        # שם הפרמטר לתאריך בדף לא מתועד — שולחים כמה גרסאות נפוצות
        # ומדווחים על כך, כדי שתראה בפועל אם היומן הגיב לתאריך.
        for key in ("date", "Date", "SelectedDate"):
            params[key] = [args.date]
        url = urlunparse(parts._replace(query=urlencode(params, doseq=True)))

    return url


def make_session(auth_mode: str, report: Report) -> requests.Session:
    """מרכיב session עם ההזדהות המבוקשת."""
    session = requests.Session()
    session.headers["User-Agent"] = "shira-calendar-check/1.0"

    if auth_mode == "none":
        report.warn("הזדהות", "מדלג — פונה בלי אישורים")
        return session

    if auth_mode == "sspi":
        try:
            from requests_negotiate_sspi import HttpNegotiateAuth
        except ImportError:
            report.fail(
                "הזדהות Windows",
                "חסר requests-negotiate-sspi. התקן:  pip install requests-negotiate-sspi\n"
                "    (עובד רק ב-Windows. מחוץ לוינדוס הרץ עם --auth none)",
            )
            raise SystemExit(2)
        session.auth = HttpNegotiateAuth()
        report.ok("הזדהות Windows", "משתמש במשתמש המחובר (SSPI)")

    return session


def decode_body(resp: requests.Response, report: Report) -> str:
    """מפענח את גוף התשובה — דפי ASPX ותיקים לא תמיד ב-UTF-8."""
    declared = resp.encoding
    for encoding in (declared, "utf-8", "windows-1255", "cp1255"):
        if not encoding:
            continue
        try:
            text = resp.content.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
        # אם יש עברית קריאה — זה הקידוד הנכון
        if re.search(r"[א-ת]", text):
            report.ok("קידוד", f"{encoding} — עברית נקראת תקין")
            return text
    report.warn("קידוד", "לא זוהתה עברית בתשובה — ייתכן שהדף אינו היומן")
    return resp.text


def extract_candidate_lines(page: str) -> list[str]:
    """
    מוציא מהדף כל טקסט שעשוי להיות שורת דיון.

    סורק גם טקסט רגיל וגם ערכי title/alt/value — ביומני ASPX
    התיאור המלא יושב לא פעם ב-tooltip ולא בגוף הרכיב.
    """
    body = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", page)

    lines: list[str] = []

    # תיאורים שיושבים בתוך מאפיינים
    for match in re.finditer(r"""(?i)\b(?:title|alt|value)\s*=\s*(["'])(.*?)\1""", body):
        lines.append(html.unescape(match.group(2)))

    # טקסט גלוי: כל תג הופך לשבירת שורה
    text = re.sub(r"(?s)<[^>]+>", "\n", body)
    text = html.unescape(text)
    lines.extend(text.splitlines())

    cleaned = []
    seen = set()
    for line in lines:
        line = line.replace("\xa0", " ").strip()
        line = re.sub(r"\s+", " ", line)
        if not line or line in seen:
            continue
        seen.add(line)
        cleaned.append(line)
    return cleaned


def parse_hearing(line: str) -> Hearing | None:
    """מפרק שורת דיון אחת. מחזיר None אם השורה אינה דיון."""
    match = HEARING_RE.search(line.strip())
    if match:
        fields = [f.strip() for f in match.group("rest").split(",") if f.strip()]
        # השדה הראשון אחרי מספר התיק הוא הנושא ("תיק ארכיב") והשאר הצדדים.
        # זו אותה חלוקה שעושה parse_row_text ב-agent/shira.py: הוא בונה
        # case_title מ-kind + rest[0], ומציב parties = rest[1:].
        if len(fields) > 1:
            extra, parties, guess = fields[:1], fields[1:], False
        else:
            extra, parties, guess = [], fields, True
        return Hearing(
            time=match.group("start"),
            endTime=match.group("end"),
            caseNumber=match.group("case"),
            type=match.group("type").strip(),
            parties=parties,
            extra=extra,
            partiesAreGuess=guess,
            raw=line,
        )

    loose = LOOSE_RE.search(line)
    if loose:
        return Hearing(
            time=loose.group("start"),
            endTime=loose.group("end"),
            caseNumber=loose.group("case"),
            partiesAreGuess=True,
            raw=line,
        )
    return None


def main() -> int:
    parser = argparse.ArgumentParser(
        description="בודק את החיבור ליומן ההרכב בשירה ומחלץ את דיוני היום.",
    )
    parser.add_argument("--base", default=DEFAULT_BASE, help=f"כתובת הבסיס של שירה (ברירת מחדל: {DEFAULT_BASE})")
    parser.add_argument("--assembly", default="107", help="AssemblyID — מזהה ההרכב (ברירת מחדל: 107)")
    parser.add_argument("--date", help="תאריך בפורמט YYYY-MM-DD (אופציונלי)")
    parser.add_argument("--url", help="כתובת מלאה ליומן, במקום base+assembly")
    parser.add_argument(
        "--auth",
        choices=("sspi", "none"),
        default="sspi",
        help="sspi = הזדהות Windows של המשתמש המחובר (ברירת מחדל). none = בלי הזדהות.",
    )
    parser.add_argument("--timeout", type=float, default=30.0, help="פסק זמן לבקשה בשניות")
    parser.add_argument("--save-html", action="store_true", help="שומר את ה-HTML הגולמי לקובץ לבדיקה")
    parser.add_argument("--json", metavar="PATH", help="כותב את התוצאה כ-JSON לקובץ")
    args = parser.parse_args()

    report = Report()
    url = build_url(args)
    host = urlparse(url).hostname or ""
    port = urlparse(url).port or 80

    print(f"\nיומן ההרכב — בדיקת חיבור\n{url}\n")

    # 1 · DNS
    print("1. שם המארח")
    try:
        addresses = sorted({info[4][0] for info in socket.getaddrinfo(host, port)})
        report.ok(f"{host} נפתר", ", ".join(addresses))
    except socket.gaierror as exc:
        report.fail(f"{host} לא נפתר ב-DNS", str(exc))
        print("\n   אתה כנראה לא ברשת הפנימית של בית הדין. הרץ את הבדיקה ממחשב שם.\n")
        return 1

    # 2 · TCP
    print("\n2. חיבור")
    try:
        with socket.create_connection((host, port), timeout=args.timeout):
            report.ok(f"פורט {port} פתוח")
    except OSError as exc:
        report.fail(f"אין חיבור ל-{host}:{port}", str(exc))
        return 1

    # 3 · הזדהות ובקשה
    print("\n3. בקשת הדף")
    session = make_session(args.auth, report)
    try:
        resp = session.get(url, timeout=args.timeout, allow_redirects=True)
    except requests.RequestException as exc:
        report.fail("הבקשה נכשלה", str(exc))
        return 1

    report.ok(f"HTTP {resp.status_code}", f"{len(resp.content):,} בתים")
    if resp.history:
        report.warn("הופנינו מחדש", " ← ".join(str(r.status_code) for r in resp.history) + f" ← {resp.url}")

    if resp.status_code == 401:
        report.fail("הזדהות נדחתה (401)", resp.headers.get("WWW-Authenticate", ""))
        return 1
    if resp.status_code >= 400:
        report.fail(f"השרת החזיר שגיאה {resp.status_code}")
        return 1

    # 4 · זיהוי הדף
    print("\n4. זיהוי הדף")
    page = decode_body(resp, report)

    lowered = page.lower()
    hit = next((m for m in LOGIN_MARKERS if m in lowered), None)
    if hit:
        report.fail("זה נראה כמו דף התחברות ולא כמו היומן", f"נמצא: {hit!r}")
        report.warn("מה לעשות", "ודא ש-IIS מוגדר ל-Windows Authentication ושהמשתמש מורשה להרכב הזה")

    if "assemblycalendar" in lowered or "יומן" in page:
        report.ok("נראה כמו דף היומן")

    if args.save_html:
        out = f"calendar-{args.assembly}.html"
        with open(out, "w", encoding="utf-8") as fh:
            fh.write(page)
        report.ok("ה-HTML נשמר", out)

    # 5 · חילוץ הדיונים
    print("\n5. שורות הדיונים")
    lines = extract_candidate_lines(page)
    hearings = [h for h in (parse_hearing(line) for line in lines) if h]

    # הסרת כפילויות — אותו דיון מופיע גם בטקסט וגם ב-tooltip
    unique: dict[tuple[str, str, str], Hearing] = {}
    for hearing in hearings:
        unique.setdefault((hearing.caseNumber, hearing.time, hearing.endTime), hearing)
    hearings = sorted(unique.values(), key=lambda h: (h.time, h.caseNumber))

    if not hearings:
        report.fail("לא נמצאה אף שורת דיון")
        report.warn(
            "מה לעשות",
            "הרץ שוב עם --save-html ובדוק את המבנה בפועל. ייתכן שאין דיונים בתאריך הזה, "
            "או שהיומן נטען ב-JavaScript ולא ב-HTML הראשוני.",
        )
    else:
        report.ok(f"נמצאו {len(hearings)} דיונים")
        print()
        for hearing in hearings:
            parties = ", ".join(hearing.parties) if hearing.parties else "—"
            print(f"     {hearing.time}-{hearing.endTime}  {hearing.caseNumber:<14} {hearing.type or '?':<8} {parties}")

    # 6 · התשובה כפי שספרא תראה אותה
    payload: dict[str, Any] = {
        "date": args.date or "",
        "assembly": args.assembly,
        "hearings": [
            {
                "time": h.time,
                "endTime": h.endTime,
                "caseNumber": h.caseNumber,
                "type": h.type,
                "parties": h.parties,
                "hasBrief": None,  # נקבע ע"י שירה AI מול מנוע התדריך
            }
            for h in hearings
        ],
    }

    print("\n6. מה נקודת הקצה תחזיר לספרא")
    print(json.dumps(payload, ensure_ascii=False, indent=2))

    if any(h.partiesAreGuess for h in hearings):
        print(
            "\n   שים לב: פיצול הצדדים הוא הנחה — השדה הראשון אחרי מספר התיק נחשב\n"
            "   לסטטוס/נושא והשאר לצדדים. השווה מול השורות הגולמיות למטה ותקן אם צריך."
        )
        print("\n   שורות גולמיות:")
        for hearing in hearings:
            print(f"     {hearing.raw}")

    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(
                {"request": {"url": url}, "response": payload, "raw": [h.raw for h in hearings]},
                fh,
                ensure_ascii=False,
                indent=2,
            )
        print(f"\n   נשמר: {args.json}")

    print()
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
