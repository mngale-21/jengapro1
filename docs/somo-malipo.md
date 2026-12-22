# Somo la code la JengaPro

## Ombi la TZS 25.50 linapitaje kwenye mfumo?

Fungua [test ya browser](../e2e/expense.spec.ts). Inatumia akaunti tatu za majaribio kwenye `jengapro_test`. Engineer anatuma ombi, manager analihakiki na accountant anaingiza fedha na kulipa. Fuata ombi la mwisho la accountant kwenye source code.

1. [Operations.tsx](../apps/web/app/Operations.tsx) ina function `save`. Inasoma form, inatuma ushahidi na kutumia ID iliyopatikana kama `proofId`. Pia inatuma `expectedVersion` ili kuonyesha toleo la ombi ambalo accountant ameliona.
2. [client.ts](../apps/web/app/client.ts) inatuma HTTP request kwa `POST /api/v1/expenses/:id/post`. Sehemu ya `:id` inabadilishwa na kitambulisho cha ombi. Browser inaambatisha session cookie. Programu inatuma CSRF token na `Idempotency-Key`.
3. [app.ts](../apps/api/src/app.ts) inaunganisha Express middleware. Katika [core.ts](../apps/api/src/core.ts), API inakagua origin, session na CSRF token. Inapata company kutoka kwenye session kisha inakagua membership. Ndani ya transaction, `FOR UPDATE` inalinda rekodi ya kampuni wakati mabadiliko yanafanyika. Hivyo maombi mawili ya kampuni moja hayawezi kutumia salio la zamani kwa wakati mmoja.
4. [operations.ts](../apps/api/src/operations.ts) inakagua role ya accountant na ruhusa za mradi na site. `payment.parse(req.body)` inatumia Zod kukagua fields. `expectState` inalinganisha version na hali ya `APPROVED`. API inakagua idhini, salio, bajeti na ushahidi wa malipo.
5. `await` inasubiri matokeo ya kazi kama kusoma database. `tx` ni Prisma client ya transaction hiyo. Tukio la malipo, audit log, status mpya na jibu la kutumia kwa ombi linalorudiwa huhifadhiwa pamoja. Hitilafu ikitokea kabla ya commit, database inafanya rollback. Upload ya awali ni request tofauti na inaweza kubaki katika hali ya `PENDING`.
6. [ledger.ts](../apps/api/src/ledger.ts) inajumlisha matukio ya fedha kwa Decimal. Baada ya jibu la API, ukurasa unasoma salio jipya. Ombi lililoidhinishwa tayari lilitenga sehemu ya bajeti. Kulipa kunahamisha kiasi kutoka `committed` kwenda `spent`.

## Sehemu halisi ya diff ya test mpya

```diff
+    const paid = await after;
+    const cents = (value: string) => BigInt(value.replace(".", ""));
+    expect(cents(funded.cash) - cents(paid.cash)).toBe(2550n);
+    expect(cents(paid.spent) - cents(funded.spent)).toBe(2550n);
+    expect(cents(funded.committed) - cents(paid.committed)).toBe(2550n);
+    expect(paid.available).toBe(funded.available);
```

> **Kwa nini 2550n?** API hurejesha kiasi chenye tarakimu mbili baada ya nukta. Kwa mfano, `"25.50"` inakuwa `"2550"`. `BigInt` huibadilisha kuwa namba kamili ya aina ya `bigint`. Herufi `n` inaonyesha aina hiyo. Njia hii ya test inategemea format ya tarakimu mbili inayowekwa na `toFixed(2)` kwenye ledger.

## Zoezi

Anza na bajeti ya TZS 100, fedha za TZS 80 na ombi lililoidhinishwa la TZS 25.50. Hakuna matumizi mengine. Hesabu `cash`, `spent`, `committed` na `available` kabla na baada ya malipo. Linganisha na function `totals` ya ledger. Kisha tafuta `Promise.all` kwenye [test za operations](../apps/api/tests/operations.test.ts) ili uone kinachotokea maombi mawili ya malipo yakifika pamoja.

Ukiwa na server zote mbili na database ya test tayari, rudia jaribio la browser kutoka root ya JengaPro.

```powershell
npm.cmd run test:e2e -- e2e/expense.spec.ts
```
