// PDF da passagem gerado no servidor (anexo do e-mail da compra quitada).
// Usa o mesmo desenho do botão "Baixar" da página da passagem (sistema/js/passagem-pdf.js).
import { jsPDF } from "jspdf";
import qrcode from "qrcode-generator";
import { desenharPassagens } from "../../sistema/js/passagem-pdf.js";
import { urlPassagem } from "./passagem.js";

/** Matriz do QR Code com o link da passagem (o mesmo código lido na conferência de embarque) */
export function matrizQR(token) {
  const q = qrcode(0, "M");
  q.addData(urlPassagem(token));
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, l) => Array.from({ length: n }, (_, c) => q.isDark(l, c)));
}

/** dados = passagensDoPedido(...) → Buffer do PDF (uma página por viajante) */
export function pdfPassagens(dados) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setProperties({ title: `Passagens · ${dados.excursao.destino}`, author: dados.agencia.nome, creator: "Garbosa System" });
  desenharPassagens(doc, dados, dados.passagens, matrizQR);
  return Buffer.from(doc.output("arraybuffer"));
}
