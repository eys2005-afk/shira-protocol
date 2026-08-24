@echo off
chcp 65001 >nul
setlocal
title בדיקת שירה
color 0F

cd /d "%~dp0"
if not exist "package.json" cd /d "%~dp0.."
if not exist "package.json" (
    echo [X] לא נמצאה תיקיית המערכת. הרץ קודם את 1-התקנה.bat
    pause
    exit /b 1
)

if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"

where node >nul 2>&1
if errorlevel 1 (
    echo [X] Node.js לא נמצא. הרץ את 1-התקנה.bat
    pause
    exit /b 1
)

echo ============================================================
echo    בדיקת מערכת שירה
echo ============================================================
echo.
echo הבדיקה רצה על נתוני דוגמה ולא נוגעת בתיקים האמיתיים.
echo אם הוגדר מפתח Anthropic, ייבדקו גם התדריך, ההחלטה והמשימות
echo ^(עלות של כמה סנטים^).
echo.

call npm run selftest

echo.
if errorlevel 1 (
    echo ============================================================
    echo    יש כשלים - העתק את הפלט שלמעלה ושלח אותו
    echo ============================================================
) else (
    echo ============================================================
    echo    הכול תקין. אפשר להריץ את 3-הפעלה.bat
    echo ============================================================
)
echo.
pause
