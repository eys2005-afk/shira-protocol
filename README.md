# בית נעים — ניהול משימות משפחתי

אפליקציית ניהול משימות משותפת לזוג: משימות טווח קצר ויעדים לטווח ארוך בתחומי הילדים,
הבית, הזוגיות והמשפחה, עם תזכורות דחיפה (push) לטלפון, חזרתיות שבועית/חודשית,
ומעקב התקדמות.

- **עורך:** https://lovable.dev/projects/a1744cb9-2b6b-4334-9b96-e36340bb5b15
- **האפליקציה:** https://id-preview--a1744cb9-2b6b-4334-9b96-e36340bb5b15.lovable.app

המפרט המלא: [`docs/SPEC.md`](docs/SPEC.md)

## מה נבנה

**סטאק:** TanStack Start + TypeScript + Tailwind + shadcn/ui, מסד נתונים PostgreSQL (Supabase).

**ניווט תחתון:** בית · משימות · **בר מצווה** · כספים · עוד (יעדים, לוח שנה, דשבורד, הגדרות).

**מסכים:** `auth` · `setup` · `home` · `tasks` · `barmitzvah` · `finance` (+ transactions,
budget, goals) · `goals` · `calendar` · `dashboard` · `settings`.

**טבלאות:** `households`, `profiles`, `tasks`, `subtasks`, `task_comments`, `task_activity`,
`notification_settings`, `push_subscriptions`, `reminder_log`, `finance_categories`,
`finance_events`, `transactions`, `recurring_transactions`, `savings_goals`, `debts`,
`event_guests`, `event_budget_lines`, `event_vendors` — כולן עם RLS מופעל.

**תזכורות:** PWA (`public/manifest.webmanifest`, `public/sw.js`) עם Web Push על VAPID.
משימת cron `dispatch-task-reminders` רצה כל 5 דקות וקוראת ל‑`/api/public/reminders/dispatch`,
שמחשב אילו תזכורות הגיע זמנן לפי אזור הזמן של המשתמש ושעות השקט שלו
(`src/lib/reminders.server.ts`).

**עיצוב:** עברית ו‑RTL מלא, פונט Heebo/Assistant, פלטת Warm Sand / Terracotta / Sage,
מצב כהה ובהיר, mobile-first.
