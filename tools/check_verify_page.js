#!/usr/bin/env node
/* فحص صفحة التحقق العلنية ضد بصمات مرجعية (ADR-0020) — tools/check_verify_page.js
 *
 * الحالات المرجعية الثلاث مولّدة من حساب المنصة نفسها (بايثون:
 * json.dumps(sort_keys=True, ensure_ascii=False, separators=(",", ":"))
 * ثم SHA-256) — تشمل عربية، مدخلات متداخلة، أرقاماً بصيغها الأصلية
 * (1.0 و 1e-07 و 2024)، واقتباساً متعدد الأسطر بجدولات.
 *
 * التشغيل: node tools/check_verify_page.js — يفشل بخروج غير صفري عند
 * أي انحراف بين حساب الصفحة والبصمات المرجعية.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const pagePath = path.join(__dirname, "..", "docs", "verify.html");
const html = fs.readFileSync(pagePath, "utf8");

const match = html.match(/<script>([\s\S]*?)<\/script>/);
if (!match) {
  console.error("FAIL: لم يُعثر على كتلة السكربت في docs/verify.html");
  process.exit(1);
}

/* المتصفحات توفر TextEncoder عالمياً؛ سياق vm النظيف يُزوَّد بها هنا حصراً */
const ctx = vm.createContext({ console: console, TextEncoder: TextEncoder });
try {
  vm.runInContext(match[1], ctx);
} catch (err) {
  console.error("FAIL: خطأ في تنفيذ سكربت الصفحة:", err.message);
  process.exit(1);
}

const fixtures = {
  "مرساة أدبية (اقتباس متعدد الأسطر بجدولات)":
    '{"query": "SARS-CoV-2 Mpro inhibitor", "pmid": "39106202", "title": "Nirmatrelvir resistance mapping", "journal": "Nature", "pub_year": 2024, "quote": "SARS-CoV-2  main protease\\n\\nremains\\tvalidated.", "source": "SPARK — فهرس PubMed محلي (التحقق: spark verify-evidence)", "digest": "31311b2f37fd94e1c1fa6a8e38b28f240eb8ff589b2bef21c160b7cb0bbc6bc6"}',
  "إيصال Ryko (مدخلات متداخلة وأرقام 1.0 و 1e-07 و 2024)":
    '{"module": "pkpd", "op": "c90_nm", "inputs": {"pic50": 7.42, "gamma": 1.0, "label": "مرجع عربي"}, "value": 1e-07, "unit": "nM", "formula": "10**(9-10**(pic50-9))*g", "source": "Hill", "assumptions": ["theta=90%"], "extra": {"seed": 7}, "digest": "74b1d26690fd182bb18ff8ae78008ff0bf64a87d346b7d36b5e616b04bea3af4"}',
  "مرساة عربية بسنة غائبة":
    '{"query": "استعلام", "pmid": "1", "title": "عنوان", "journal": "مجلة", "pub_year": null, "quote": "«اقتباس» عربي", "source": "SPARK — فهرس PubMed محلي (التحقق: spark verify-evidence)", "digest": "1097066bb6f008773b3fb3504da0d58614332a13c5ae9ed245951293b1ef0af8"}',
};

/* مواضع العبث المقصود لكل حالة: زوج (نص أصلي، نص معدل) — تعديل حرف واحد يكفي */
const tampers = {
  "مرساة أدبية (اقتباس متعدد الأسطر بجدولات)": [["Nature", "NaturX"]],
  "إيصال Ryko (مدخلات متداخلة وأرقام 1.0 و 1e-07 و 2024)": [["Hill", "HilX"]],
  "مرساة عربية بسنة غائبة": [["عنوان", "عنوا"]],
};

let failures = 0;
for (const [name, storedText] of Object.entries(fixtures)) {
  const expectedDigest = JSON.parse(storedText).digest;
  const result = ctx.verifyReceipt(ctx.parseJsonPreservingNumbers(storedText));
  if (!result) {
    console.error(`FAIL [${name}]: لم تتعرف الصفحة على الإيصال`);
    failures++;
    continue;
  }
  if (result.computed !== expectedDigest) {
    console.error(`FAIL [${name}]: البصمة المحسوبة ${result.computed} ≠ المرجعية ${expectedDigest}`);
    failures++;
  } else if (!result.ok) {
    console.error(`FAIL [${name}]: التحقق فشل رغم تطابق البصمات`);
    failures++;
  } else {
    console.log(`OK   [${name}] → البصمة تطابق المرجع البايثوني`);
  }
  for (const [from, to] of tampers[name]) {
    const tampered = storedText.replace(from, to);
    const tv = ctx.verifyReceipt(ctx.parseJsonPreservingNumbers(tampered));
    if (!tv || tv.ok) {
      console.error(`FAIL [${name}]: العبث «${from} → ${to}» لم يُكشف`);
      failures++;
    } else {
      console.log(`OK   [${name}] → العبث «${from} → ${to}» كُشف فوراً`);
    }
  }
}

if (failures) {
  console.error(`\n${failures} فشلاً في فحص صفحة التحقق`);
  process.exit(1);
}
console.log("صفحة التحقق تطابق بصمات المنصة بايت-ببايت — الفحص سليم");
