# UPDATEDAI

uzbek tilidagi AI chat frontend prototipi. Suhbatlar va o‘rgatilgan aniq buyruq-javob qoidalari brauzerning `localStorage` xotirasida saqlanadi. Qoidalarni sozlamalardan qo‘shish mumkin; AI modeli bo‘lmagani sababli qoidalar faqat aynan mos kelgan buyruqlarda ishlaydi.

## Ishga tushirish

```powershell
npm install
Copy-Item .env.example .env
```

`.env` faylida `YOUR_API_KEY` o‘rniga ExchangeRate-API kalitini kiriting, keyin:

```powershell
npm run dev
```

`npm run build` production build yaratadi. `.env` faylini GitHub’ga yubormang.
