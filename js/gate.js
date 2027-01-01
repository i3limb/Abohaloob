// يُحمّل أول الصفحة: من لا يملك الدور المطلوب يُحوَّل قبل عرض أي شي.
(function () {
  var me = document.currentScript, need = me.getAttribute("data-need").split(","), base = me.src.replace(/js\/gate\.js.*$/, "");
  var s = null;
  try { s = JSON.parse(localStorage.getItem("abu-auth-v1") || "null"); } catch (e) {}
  if (s && need.indexOf(s.role) > -1) return;
  var to = !s ? "login.html" : s.role === "admin" ? "index.html" : s.role === "cashier" ? "cashier.html" : s.role === "owner" ? "owner/index.html" : "login.html";
  document.documentElement.style.display = "none";
  location.replace(base + to);
})();
