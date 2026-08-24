@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title התקנת שירה
color 0F

set "BRANCH=claude/recording-transcription-app-dxxk9a"
set "ZIPNAME=shira-protocol-claude-recording-transcription-app-dxxk9a"
set "URL=https://github.com/eys2005-afk/shira-protocol/archive/refs/heads/%BRANCH%.zip"

echo ============================================================
echo    התקנת מערכת שירה
echo ============================================================
echo.

REM ============================================================
REM  שלב 1 — איתור Node.js
REM ============================================================
echo [1/6] מחפש Node.js...

set "NODEDIR="
where node >nul 2>&1 && set "NODEDIR=found-in-path"
if not defined NODEDIR if exist "%ProgramFiles%\nodejs\node.exe" set "NODEDIR=%ProgramFiles%\nodejs"
if not defined NODEDIR if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODEDIR=%ProgramFiles(x86)%\nodejs"
if not defined NODEDIR if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODEDIR=%LOCALAPPDATA%\Programs\nodejs"

if not defined NODEDIR goto INSTALL_NODE
if not "%NODEDIR%"=="found-in-path" set "PATH=%NODEDIR%;%PATH%"
goto NODE_OK

:INSTALL_NODE
echo.
echo       Node.js לא מותקן במחשב. בלי זה המערכת לא יכולה לרוץ.
echo.
where winget >nul 2>&1
if errorlevel 1 goto NODE_MANUAL

echo       אפשר להתקין אותו עכשיו אוטומטית ^(לוקח כדקה^).
echo.
choice /c YN /m "להתקין את Node.js עכשיו"
if errorlevel 2 goto NODE_MANUAL

echo.
echo       מתקין Node.js...
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
echo.

if exist "%ProgramFiles%\nodejs\node.exe" set "NODEDIR=%ProgramFiles%\nodejs"
if not defined NODEDIR if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODEDIR=%LOCALAPPDATA%\Programs\nodejs"

if not defined NODEDIR (
    echo       ההתקנה הסתיימה, אבל צריך לפתוח חלון חדש כדי שהמערכת תזהה אותה.
    echo.
    echo       ^>^>  סגור את החלון הזה והרץ את הקובץ הזה שוב.
    echo.
    pause
    exit /b 0
)
set "PATH=%NODEDIR%;%PATH%"
goto NODE_OK

:NODE_MANUAL
echo.
echo       להתקנה ידנית:
echo       1. פתח את הדפדפן בכתובת   https://nodejs.org
echo       2. הורד את הגרסה שמסומנת LTS
echo       3. התקן ^(הבא ^> הבא ^> סיום^)
echo       4. סגור את החלון הזה והרץ את הקובץ הזה שוב
echo.
pause
exit /b 1

:NODE_OK
for /f "tokens=*" %%v in ('node --version 2^>nul') do set "NODEVER=%%v"
echo       ✓ Node.js %NODEVER%
echo.

REM ============================================================
REM  שלב 2 — בחירת תיקיית ההתקנה
REM ============================================================
echo [2/6] בוחר תיקיית התקנה...

REM שם התיקייה "תיקיה חדשה" מכיל תווי כיווניות בלתי נראים, ולכן מאתרים
REM אותה בחיפוש ולא בהקלדה. החיפוש נעשה ב-PowerShell עם קודי התווים
REM עצמם, כי findstr אינו אמין עם עברית, ומחרוזת עברית שעוברת בשורת
REM הפקודה משתבשת בין דפי הקוד.
set "PARENT=%USERPROFILE%\Documents"
for /f "delims=" %%d in ('powershell -NoProfile -ExecutionPolicy Bypass -Command "$t='*'+[char]0x05EA+[char]0x05D9+[char]0x05E7+'*'; Get-ChildItem -LiteralPath '%USERPROFILE%\Documents' -Directory -ErrorAction SilentlyContinue ^| Where-Object { $_.Name -like $t } ^| Select-Object -First 1 -ExpandProperty FullName" 2^>nul') do set "PARENT=%%d"

set "TARGET=%PARENT%\shira"
echo       %TARGET%
echo.

REM ============================================================
REM  שלב 3 — הורדת הקוד
REM ============================================================
echo [3/6] מוריד את הקוד מ-GitHub...

set "TMPZIP=%TEMP%\shira-download.zip"
set "TMPDIR=%TEMP%\shira-unzip"

if exist "%TMPZIP%" del /q "%TMPZIP%"
if exist "%TMPDIR%" rd /s /q "%TMPDIR%"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '%URL%' -OutFile '%TMPZIP%'"

if not exist "%TMPZIP%" (
    echo.
    echo       [X] ההורדה נכשלה. בדוק חיבור לאינטרנט ונסה שוב.
    echo.
    pause
    exit /b 1
)
echo       ✓ הורד
echo.

REM ============================================================
REM  שלב 4 — פריסה
REM ============================================================
echo [4/6] פורס קבצים...

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Expand-Archive -Path '%TMPZIP%' -DestinationPath '%TMPDIR%' -Force"

if not exist "%TMPDIR%\%ZIPNAME%\package.json" (
    echo.
    echo       [X] הפריסה נכשלה.
    echo.
    pause
    exit /b 1
)

REM שמירה על .env ועל data קיימים בעדכון חוזר
if exist "%TARGET%\.env" copy /y "%TARGET%\.env" "%TEMP%\shira-env-backup" >nul
if exist "%TARGET%\data" (
    if exist "%TEMP%\shira-data-backup" rd /s /q "%TEMP%\shira-data-backup"
    move "%TARGET%\data" "%TEMP%\shira-data-backup" >nul
)

if exist "%TARGET%" rd /s /q "%TARGET%"
if not exist "%PARENT%" mkdir "%PARENT%"
move "%TMPDIR%\%ZIPNAME%" "%TARGET%" >nul

if exist "%TEMP%\shira-env-backup" (
    move /y "%TEMP%\shira-env-backup" "%TARGET%\.env" >nul
    echo       ✓ קובץ המפתחות הקיים נשמר
)
if exist "%TEMP%\shira-data-backup" (
    move "%TEMP%\shira-data-backup" "%TARGET%\data" >nul
    echo       ✓ התיקים והדיונים הקיימים נשמרו
)

del /q "%TMPZIP%" 2>nul
rd /s /q "%TMPDIR%" 2>nul
echo       ✓ נפרס
echo.

REM ============================================================
REM  שלב 5 — התקנת ספריות
REM ============================================================
echo [5/6] מתקין ספריות ^(כמה דקות, יש הרבה טקסט - זה תקין^)...
echo.

cd /d "%TARGET%"
call npm install --no-audit --no-fund
if errorlevel 1 goto NPM_FAIL

call npm install --prefix server --no-audit --no-fund
if errorlevel 1 goto NPM_FAIL

call npm install --prefix client --no-audit --no-fund
if errorlevel 1 goto NPM_FAIL

echo.
echo       ✓ הותקנו
echo.

echo       בונה את הממשק...
call npm run build
if errorlevel 1 goto NPM_FAIL
echo       ✓ נבנה
echo.
goto ENV_STEP

:NPM_FAIL
echo.
echo       [X] התקנת הספריות נכשלה. גלול למעלה כדי לראות את השגיאה.
echo.
pause
exit /b 1

REM ============================================================
REM  שלב 6 — מפתחות API
REM ============================================================
:ENV_STEP
echo [6/6] מפתחות API...

if not exist "%TARGET%\.env" (
    copy "%TARGET%\.env.example" "%TARGET%\.env" >nul
    echo.
    echo       נוצר קובץ המפתחות. הוא ייפתח עכשיו ב-Notepad.
    echo.
    echo       יש למלא שתי שורות:
    echo         ELEVENLABS_API_KEY=      ^<-- לתמלול והפרדת דוברים
    echo         ANTHROPIC_API_KEY=       ^<-- לליטוש, תדריכים והחלטות
    echo.
    echo       לשמור ^(Ctrl+S^) ולסגור.
    echo.
    pause
    notepad "%TARGET%\.env"
) else (
    echo       ✓ קובץ מפתחות קיים
)

echo.
echo ============================================================
echo    ההתקנה הושלמה
echo ============================================================
echo.
echo    המערכת הותקנה ב:
echo    %TARGET%
echo.
echo    בתיקייה יש שני קבצים נוספים:
echo      2-בדיקה.bat    - בודק שהכול עובד
echo      3-הפעלה.bat    - מפעיל את המערכת
echo.
echo    מומלץ להריץ קודם את הבדיקה.
echo.

REM העתקת קובצי ההפעלה לתיקייה הראשית, כדי שלא יהיה צריך לחפש אותם
if exist "%TARGET%\windows" copy /y "%TARGET%\windows\*.bat" "%TARGET%\" >nul 2>&1

start "" "%TARGET%"
pause
