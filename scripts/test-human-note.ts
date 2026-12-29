import assert from "node:assert/strict";
import { buildHumanNote, humanizeNote } from "../src/lib/gemini/human-note";

const old = "[AI APPROVED | romance | Risiko: low] Pengakuan ngefans yang wajar dan aman tanpa doxxing atau pelanggaran privasi. (gemini-3.5-flash-lite)";
assert.equal(
  humanizeNote(old, "approved"),
  "Aman untuk tayang. Pengakuan ngefans yang wajar dan aman tanpa penyebaran data pribadi atau pelanggaran privasi."
);
assert.match(humanizeNote(old, "needs_review")!, /^Terlihat aman, tinggal menunggu/);
assert.equal(
  humanizeNote("[AI REJECT RECOMMENDED | spam | Risiko: high · Slide 2] Isinya jualan. (local_privacy_filter)", "needs_review"),
  "Sebaiknya ditolak, tapi keputusannya tetap di kamu. Isinya jualan. Lihat slide 2."
);
assert.equal(humanizeNote("ada nomor HP (punya orang)", "rejected"), "ada nomor HP (punya orang)");
assert.equal(humanizeNote(null), undefined);
assert.equal(buildHumanNote("check_failed", "HTTP 503 timeout"), "Pengecekan otomatis gagal, jadi perlu kamu cek sendiri.");
console.log("human-note: ok");
