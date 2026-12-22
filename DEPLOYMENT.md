# JengaPro · mipaka ya deployment

Hakuna deployment mpya iliyothibitishwa. URL zilizotolewa za [portfolio](https://evodi-technologies.evodi.workers.dev/) na [admin](https://evodi-technologies.evodi.workers.dev/admin.html) ni za mfumo uliopo. Hazithibitishi kuwa mabadiliko ya local yamechapishwa. Hakuna URL iliyothibitishwa ya JengaPro ya production au demo ya umma.

## Mpangilio uliopo

- Demo ni Next.js static export ya pekee. Worker jengapro-demo haina API, D1, PostgreSQL, token au binding za portfolio.
- JengaPro hutumia jengapro-preview kwa UI na proxy, Cloudflare Access kwa majaribio binafsi na Express/Prisma kwenye Render ikitumia Neon PostgreSQL. Tumia database mpya jengapro_preview. [Hyperdrive na Neon](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/) zinaweza kutumika kwa Worker inayounganisha moja kwa moja na PostgreSQL. Hapa Node API ndiyo inayotumia pool. Usihamishe rekodi kwenda D1. [Render Free](https://render.com/docs/free) ina mipaka ya SMTP na hifadhi. Tumia Resend HTTP.
- Preview ni ya data za mfano tu. Uploads katika preview zimefungwa. Kabla ya production thibitisha private storage, file scanning, backup na restore, mipaka ya huduma, URL za wateja, permissions na barua. Usitangaze preview kama Client Login ya production.
- Portfolio ina Worker na D1 zake. Hakuna amri ya kubadilisha portfolio ya umma hapa. Kwanza mmiliki akague mabadiliko ya local na kuidhinisha release yake tofauti.

## Demo ya umma · mwenye akaunti tu

Kwanza hakikisha portfolio ya umma inafungua fomu ya JengaPro kupitia ?interest=jengapro#contact. Ikiwa bado, subiri release ya portfolio. Angalia jina jengapro-demo halitumiwi na mradi mwingine. Tumia terminal mpya.

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
npx.cmd --yes wrangler@4.176.0 whoami
$env:JENGAPRO_INTEREST_URL='https://evodi-technologies.evodi.workers.dev/?interest=jengapro#contact'
npm.cmd run demo:build
npx.cmd --yes wrangler@4.176.0 deploy --dry-run --config deploy/demo/wrangler.jsonc
```

Baada ya ukaguzi wa build na jina, mmiliki anaweza kuchapisha demo kwa amri hii. Usitumie build ya local yenye kiungo cha 127.0.0.1.

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
npx.cmd --yes wrangler@4.176.0 deploy --config deploy/demo/wrangler.jsonc
```

Jaribu URL iliyorudishwa na Wrangler, Reset Demo na I'm Interested. Weka URL hiyo kwenye CMS baada ya kuthibitisha. Acha Client Login imezimwa hadi URL ya production ithibitishwe.

## Preview binafsi

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
npm.cmd run preview:api:build
npm.cmd run preview:web:build
npm.cmd run preview:test
npm.cmd run preview:smoke
npx.cmd --yes wrangler@4.176.0 deploy --dry-run --config deploy/cloudflare/wrangler.jsonc
```

Fuata [mwongozo wa Neon, Render, Access na Worker](docs/cloudflare-preview.md) kwa mpangilio. Tumia preview:setup -- init mara moja tu. Jaza siri kwenye faili binafsi nje ya workspace. preview:setup -- check, migrate na seed ni kwa Neon ya majaribio pekee. API_ORIGIN ni HTTPS ya Render. ORIGIN_SECRET lazima ilingane pande zote. Hakikisha /healthz ni 200 na API ya moja kwa moja inakataa ombi lisiloidhinishwa. Usibadilishe CORS kuwa *. Usiondoe ulinzi wa Access.

## Rollback

Zima viungo vilivyoathirika kwenye CMS. Hakikisha jina na toleo kabla ya kurejesha. Tumia config husika pekee.

```powershell
Set-Location "$HOME\OneDrive\Desktop\jengapro"
npx.cmd --yes wrangler@4.176.0 deployments list --config deploy/demo/wrangler.jsonc
npx.cmd --yes wrangler@4.176.0 rollback --config deploy/demo/wrangler.jsonc
```

Kwa preview tumia deploy/cloudflare/wrangler.jsonc. Rudisha pia build ya Render iliyothibitishwa kuwa inaoana na schema. Usirudishe msimbo wa zamani unaoruhusu activation bila malipo. Usifute migrations au data. Backup ya source haitoshi kwa database. Tumia backup ya Neon iliyothibitishwa au [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) kwa mpango wa urejeshaji ulioidhinishwa tofauti. Usifanye restore ya production wakati wa majaribio.
