import { jsPDF } from 'jspdf';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { BRAND, formatINR } from './utils.ts';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeXml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportRowsToCSV(_title: string, rows: Record<string, unknown>[], filename: string) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ];
  triggerDownload(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `${filename}.csv`);
}

export function exportRowsToExcel(title: string, rows: Record<string, unknown>[], filename: string) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const headerXml = `<Row>${headers
    .map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('')}</Row>`;
  const bodyXml = rows
    .map(
      (r) =>
        `<Row>${headers
          .map((h) => `<Cell><Data ss:Type="String">${escapeXml(r[h] ?? '')}</Data></Cell>`)
          .join('')}</Row>`
    )
    .join('');
  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeXml(title.slice(0, 30))}">
  <Table>${headerXml}${bodyXml}</Table>
 </Worksheet>
</Workbook>`;
  triggerDownload(
    new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
    `${filename}.xls`
  );
}

export function exportRowsToPDF(title: string, rows: Record<string, unknown>[], filename: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(15);
  doc.setTextColor(30, 58, 138);
  doc.text(BRAND.name, 40, 40);
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`${title}  |  Generated: ${new Date().toLocaleDateString('en-IN')}`, 40, 60);

  if (!rows.length) {
    doc.text('No records available for the selected report.', 40, 95);
    doc.save(`${filename}.pdf`);
    return;
  }

  const headers = Object.keys(rows[0]);
  let y = 90;
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  const colWidth = Math.min(130, Math.floor(760 / Math.max(headers.length, 1)));
  headers.forEach((h, i) => {
    doc.text(String(h).slice(0, 18), 40 + i * colWidth, y);
  });
  y += 14;
  doc.setDrawColor(203, 213, 225);
  doc.line(40, y - 6, 800, y - 6);

  doc.setFont('helvetica', 'normal');
  rows.slice(0, 40).forEach((row) => {
    if (y > 540) {
      doc.addPage();
      y = 45;
    }
    headers.forEach((h, i) => {
      doc.text(String(row[h] ?? '—').slice(0, 20), 40 + i * colWidth, y);
    });
    y += 14;
  });

  doc.save(`${filename}.pdf`);
}

export function exportDisputeLetterPDF(dispute: {
  disputeCode: string;
  bureauName: string;
  bankName: string;
  loanAccountMasked: string;
  disputeLetterContent: string;
}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(14);
  doc.setTextColor(30, 58, 138);
  doc.text(BRAND.name, 48, 50);
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(BRAND.tagline, 48, 66);
  doc.text(`${BRAND.address} | Ph: ${BRAND.mobile}`, 48, 80);

  doc.setDrawColor(30, 58, 138);
  doc.line(48, 92, 547, 92);

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  const lines = doc.splitTextToSize(dispute.disputeLetterContent, 495);
  doc.text(lines, 48, 118);

  doc.save(`${dispute.disputeCode}_Dispute_Letter.pdf`);
}

export async function exportDisputeLetterDOCX(dispute: {
  disputeCode: string;
  disputeLetterContent: string;
}) {
  const paragraphs = dispute.disputeLetterContent.split('\n').map(
    (line) =>
      new Paragraph({
        children: [new TextRun({ text: line, size: 22, font: 'Calibri' })],
        spacing: { after: 120 },
      })
  );

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: BRAND.name,
                bold: true,
                size: 28,
                color: '1E3A8A',
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `${BRAND.tagline} | ${BRAND.address}`,
                size: 18,
                color: '64748B',
              }),
            ],
            spacing: { after: 280 },
          }),
          ...paragraphs,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${dispute.disputeCode}_Dispute_Letter.docx`);
}

export function exportAnalysisReportPDF(analysis: {
  analysisCode: string;
  summaryObservations: string;
  recommendations: string;
  errors?: Array<{
    issueCategory: string;
    severity: string;
    description: string;
    correctionRecommendation: string;
  }>;
}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(15);
  doc.setTextColor(30, 58, 138);
  doc.text(`${BRAND.name} — Credit Report Analysis`, 48, 48);
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Analysis Reference: ${analysis.analysisCode}  |  Advisory & Educational Assessment`, 48, 66);

  let y = 96;
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text('Analyst Observations', 48, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  const obsLines = doc.splitTextToSize(analysis.summaryObservations, 495);
  doc.text(obsLines, 48, y);
  y += obsLines.length * 14 + 16;

  doc.setFont('helvetica', 'bold');
  doc.text('Correction Recommendations', 48, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  const recLines = doc.splitTextToSize(analysis.recommendations, 495);
  doc.text(recLines, 48, y);
  y += recLines.length * 14 + 20;

  if (analysis.errors && analysis.errors.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.text('Identified Reporting Discrepancies', 48, y);
    y += 18;
    doc.setFont('helvetica', 'normal');
    analysis.errors.forEach((err, idx) => {
      if (y > 740) {
        doc.addPage();
        y = 48;
      }
      doc.setFont('helvetica', 'bold');
      doc.text(`${idx + 1}. ${err.issueCategory} (${err.severity.toUpperCase()})`, 48, y);
      y += 14;
      doc.setFont('helvetica', 'normal');
      const dLines = doc.splitTextToSize(`${err.description} -> Action: ${err.correctionRecommendation}`, 485);
      doc.text(dLines, 58, y);
      y += dLines.length * 13 + 10;
    });
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Disclaimer: Credit scores are governed solely by licensed credit bureaus. MyscoreIndia provides advisory & dispute assistance without guaranteed score outcomes.',
    48,
    800
  );
  doc.save(`${analysis.analysisCode}_Analysis_Report.pdf`);
}

export function exportInvoicePDF(invoice: {
  invoiceNumber: string;
  subtotal: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalAmount: string;
  status: string;
  issuedAt: string;
  customerName?: string;
}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(16);
  doc.setTextColor(30, 58, 138);
  doc.text(BRAND.name, 48, 52);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(BRAND.address, 48, 68);
  doc.text(`Mobile: ${BRAND.mobile} | Web: ${BRAND.website}`, 48, 82);

  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(`TAX INVOICE: ${invoice.invoiceNumber}`, 48, 122);
  doc.setFontSize(10);
  doc.text(`Billed To: ${invoice.customerName || 'Valued Client'}`, 48, 144);
  doc.text(`Issued Date: ${new Date(invoice.issuedAt).toLocaleDateString('en-IN')}`, 48, 160);
  doc.text(`Status: ${invoice.status.toUpperCase()}`, 48, 176);

  doc.line(48, 196, 547, 196);
  doc.text(`Subtotal (Taxable Value): ${formatINR(invoice.subtotal)}`, 48, 220);
  doc.text(`CGST (9%): ${formatINR(invoice.cgstAmount)}`, 48, 238);
  doc.text(`SGST (9%): ${formatINR(invoice.sgstAmount)}`, 48, 256);
  doc.text(`IGST (18%): ${formatINR(invoice.igstAmount)}`, 48, 274);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Grand Total: ${formatINR(invoice.totalAmount)}`, 48, 304);

  doc.save(`${invoice.invoiceNumber}.pdf`);
}
