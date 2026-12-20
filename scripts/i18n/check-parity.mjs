// Паритет словників uk <-> pl (ключі, ICU-плейсхолдери, plural-гілки one/few/many/other). Exit 1 при помилках.
import { checkParity } from "./lib.mjs";

const errs = checkParity();
if (errs.length) {
  console.error(`i18n: знайдено проблем: ${errs.length}`);
  for (const e of errs) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("i18n: паритет uk/pl ок");
