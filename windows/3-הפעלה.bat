@echo off
chcp 65001 >nul
setlocal
title שירה - שרת פועל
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

if not exist ".env" (
    echo [X] אין קובץ מפתחות. הרץ את 1-התקנה.bat
    pause
    exit /b 1
)

REM ממשק שלא נבנה מחזיר דף ריק במקום המערכת
if not exist "client\dist\index.html" (
    echo בונה את הממשק...
    call npm run build
    echo.
)

REM שחרור פורט 3001 משרת קודם שנשאר פתוח. בלי זה Windows מאפשר
REM לשני תהליכים להאזין לאותו פורט, והדפדפן מגיע לישן.
REM נסגר רק תהליך node — כדי שהתאמה שגויה לא תפיל תוכנה אחרת.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr "LISTENING" ^| findstr ":3001"') do (
    tasklist /fi "pid eq %%p" /nh 2>nul | findstr /i "node.exe" >nul && (
        echo סוגר שרת קודם ^(תהליך %%p^)...
        taskkill /f /pid %%p >nul 2>&1
    )
)

echo ============================================================
echo    שירה - מערכת בית הדין הרבני
echo ============================================================
echo.
echo    כתובת:  http://localhost:3001
echo.
echo    הדפדפן נפתח מיד. אל תסגור את החלון הזה -
echo    כל עוד הוא פתוח, המערכת פועלת.
echo.
echo    לעצירה: Ctrl+C או סגירת החלון.
echo ============================================================
echo.

start "" http://localhost:3001
call npm start

echo.
echo השרת נעצר.
pause
