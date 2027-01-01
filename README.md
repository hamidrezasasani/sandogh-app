# 💰 مدیریت صندوق گروهی (PWA)

اپلیکیشن مدیریت صندوق‌های مالی گروهی با قابلیت نصب روی موبایل (PWA) و کارکرد آفلاین.

## ✨ ویژگی‌ها

- 📊 مدیریت چند صندوق (پس‌انداز، پیاده‌روی، منزل مشهد)
- 👥 مدیریت اعضا با نقش مدیر/عضو
- 💳 پرداخت ترکیبی (Hybrid Payment): سهم ماهانه + تسویه بدهی + بازپرداخت وام در یک تراکنش
- 🏦 مدیریت وام با سود و اقساط
- 📦 مدیریت دارایی‌ها با محاسبه استهلاک
- 📈 گزارش جامع مالی + Drill-down عضو
- 📴 کارکرد آفلاین با همگام‌سازی پس‌زمینه (Offline-First)
- 📱 قابل نصب روی موبایل (Add to Home Screen)
- 🌐 تاریخ شمسی دقیق

## 🏗️ معماری


- **فرانت‌اند:** HTML5 + Tailwind CSS + JavaScript (ES6+)
- **بک‌اند:** Google Apps Script (doPost/doGet)
- **دیتابیس:** Google Sheets
- **ذخیره‌سازی محلی:** IndexedDB (صف همگام‌سازی + کش)
- **رسیدها:** Google Drive

## 📁 ساختار فایل‌ها


├── index.html # صفحه اصلی SPA
├── app.js # منطق فرانت‌اند + Offline-First
├── styles.css # استایل‌ها
├── manifest.json # مانیفست PWA
├── sw.js # Service Worker
└── icons/
├── icon-192.png
└── icon-512.png


## 🚀 نصب و راه‌اندازی

### ۱. بک‌اند (Google Apps Script)

1. یک Google Sheet بسازید
2. از منوی **Extensions** → **Apps Script**
3. کد `Code.gs` را paste کنید
4. تابع `createAllSheets()` را یک‌بار اجرا کنید
5. تابع `setupInitialData()` را یک‌بار اجرا کنید (کاربر admin / 123456)
6. **Deploy** → **New deployment** → **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
7. URL را کپی کنید

### ۲. فرانت‌اند (GitHub Pages)

1. این مخزن را Clone یا Fork کنید
2. در `app.js` خط اول، `API_URL` را با URL Deploy خود جایگزین کنید:
   ```javascript
   const API_URL = 'https://script.google.com/macros/s/YOUR_ID/exec';
   
