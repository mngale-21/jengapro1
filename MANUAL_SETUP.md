# JengaPro na Evodi · hatua za local

Usiweke siri kwenye chat au Git. Tumia PowerShell na amri moja kila mstari. Node 24.18.0, npm 11.16.0 na PostgreSQL 18 zimetumika hapa. Kila mfumo una mipangilio yake.

## JengaPro

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
notepad.exe .\apps\api\.env
```

Acha DATABASE_URL na MIGRATION_URL za jengapro kwenye localhost:5432. TEST_DATABASE_URL na TEST_MIGRATION_URL ni za jengapro_test kwenye 127.0.0.1:55432 pekee. Nakili majina ya mipangilio kutoka .env.example iwapo inahitajika. Tumia SUPER_ADMIN_EMAIL na SUPER_ADMIN_PASSWORD za faili binafsi kuingia. Usitumie nenosiri la PostgreSQL. Kwa usakinishaji mpya fuata [README](README.md). Tumia db:seed:admin mara moja tu kuunda akaunti mpya, haibadili akaunti iliyopo.

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
npm.cmd run db:migrate:local
npm.cmd run dev
```

Usiwashe server nyingine ikiwa port inatumika. Fungua [login](http://localhost:3000/login). Kwenye terminal nyingine katika folder hilo jaribu `npm.cmd run test:admin`. Angalia [health](http://localhost:4000/healthz).

## Barua na malipo

1. Thibitisha domain kwenye [Resend](https://resend.com/domains), kisha unda [API key](https://resend.com/api-keys) ya kutuma barua. Tumia key tofauti kwa kila app.
2. Kwa JengaPro, weka RESEND_API_KEY na RESEND_FROM kwenye apps/api/.env. Tumia anwani ya domain iliyothibitishwa. Kwa local, APP_ORIGIN na APP_URL ziwe http://localhost:3000. Washa API upya. Kwenye Render tumia URL ya HTTPS ya preview kwenye zote mbili. Usitumie localhost kwa barua za nje.
3. Super Admin → Companies → New company. Weka barua ya majaribio inayodhibitiwa nawe. Chagua Payments → Record payment. Weka kiasi cha TZS, tarehe, miezi, njia na reference halisi ya kipekee. Hakiki fedha nje ya JengaPro kabla ya Confirm payment. Hakuna payment gateway. PDF inapatikana kwenye historia.
4. Kampuni mpya inasubiri hadi uthibitisho. Email log inaonyesha hali ya kutuma. Rekebisha mipangilio kabla ya Retry au Companies → Reissue invite. Usirekodi malipo mara mbili. Mwaliko mpya unabatilisha wa awali. Mmiliki mpya athibitishe barua na kuweka nenosiri ndani ya saa 48. Mwenye akaunti iliyopo atumie nenosiri lake.
5. Owner → Subscription kuangalia historia na siku. Muda ukiisha shughuli za kampuni zinasimama, historia ya malipo inabaki kwa Owner. Tengua malipo ya mwisho kwanza kwa sababu iliyoandikwa. Hakikisha marejesho ya fedha yamefanyika nje ya mfumo.

## Demo

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
$env:JENGAPRO_INTEREST_URL='http://127.0.0.1:8787/?interest=jengapro#contact'
npm.cmd run demo:build
npm.cmd run demo:serve
```

Fungua [demo](http://127.0.0.1:4173/). Chagua Project Manager, idhinisha ripoti na ombi la vifaa, kisha Storekeeper → Issue bags. Reset Demo hurudisha mfano. Refresh pia huanza upya. Hakuna akaunti, barua au fedha halisi.

## Portfolio

```powershell
Set-Location "$HOME\Downloads\evodi-cloudflare\evodi-cloudflare"
notepad.exe .\.dev.vars
```

Kwa local tengeneza ADMIN_PASSWORD binafsi yenye angalau herufi 12. Usitumie password ya production. Kwa majaribio acha RESEND_API_KEY, NOTIFY_FROM na NOTIFY_TO bila thamani. Usitumie --remote.

```powershell
Set-Location "$HOME\Downloads\evodi-cloudflare\evodi-cloudflare"
.\node_modules\.bin\wrangler.cmd d1 execute evodi-portfolio --local --file schema.sql --persist-to .wrangler\jengapro-preview
.\node_modules\.bin\wrangler.cmd dev --local --ip 127.0.0.1 --port 8787 --persist-to .wrangler\jengapro-preview
```

Fungua [admin ya local](http://127.0.0.1:8787/admin.html). Projects → JengaPro → Edit. Weka Demo URL http://127.0.0.1:4173/ na Client login URL http://localhost:3000/login kwa local tu. Washa vitufe baada ya kupima. Apply project changes → Save & publish huandika kwenye D1 ya local ukiwa localhost. Ongeza picha za mfano na wasifu pekee. Usipakie taarifa za wateja.

Kwa production baada ya review, mwenye akaunti ataweka secrets za portfolio kupitia Cloudflare Dashboard → Workers & Pages → evodi-technologies → Settings → Variables and Secrets. RESEND_API_KEY ni ya portfolio pekee, NOTIFY_FROM ni anwani iliyothibitishwa, NOTIFY_TO ni Gmail yako. Usiweke API key kwenye public/ au wrangler.json. Jaribu kwa anwani yako pekee. Hali accepted inamaanisha mtoa huduma amepokea ombi, thibitisha inbox pia.

## Vipimo vinavyoweza kurudiwa

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
npm.cmd run db:start
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run test:e2e
$env:PORTFOLIO_DIR="$HOME\Downloads\evodi-cloudflare\evodi-cloudflare"
npm.cmd run demo:test
```

Playwright huhitaji frontend kwenye port 3000, Chrome na akaunti za .local/test-demo.json za database ya majaribio. Demo test huhitaji build ya local hapo juu na port 4173 iwe wazi. Zima demo uliyoanzisha kwa Ctrl+C kabla ya kipimo. Jaribio la portfolio hutumia SQLite ya muda na mail stub.
