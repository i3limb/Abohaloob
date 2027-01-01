// تطبيق المسؤول هو المرجع: ما يحذفه المسؤول يُلغى بالسيرفر
import { rpc } from "./auth.js";

export const ridsOf = (rows) => (rows || []).map((x) => x.rid).filter(Boolean);

export async function cancelOnServer(receipts, expenses) {
  try {
    for (const [name, ids] of [["cancel_receipt", receipts], ["cancel_expense", expenses]]) {
      for (const id of ids || []) if (!(await rpc(name, { p_id: id })).ok) return false;
    }
    return true;
  } catch (_) { return false; }
}
export const CANCEL_FAIL = "ما انحذف، تأكد من الإنترنت وحاول مرة ثانية";
