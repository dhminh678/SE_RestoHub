import { createRequire } from 'node:module';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const require = createRequire(import.meta.url);
const FONT_REGULAR = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');

export type RevenueReportData = {
  revenue: string;
  invoices: number;
  guests: string;
  occupied_tables: number;
  series: { period: string; revenue: string; invoices: number }[];
  top_items: { item_name: string; quantity: string }[];
};

export type PeakHoursData = {
  from: string;
  to: string;
  timezone: string;
  unit: string;
  hours: { hour: number; visits: number }[];
};

export type ExportReportInput = {
  from: string;
  to: string;
  group: 'day' | 'week' | 'month';
  revenue: RevenueReportData;
  peakHours: PeakHoursData;
};

const GROUP_LABELS: Record<'day' | 'week' | 'month', string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
};

function formatVnd(amount: string | number | bigint): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(BigInt(amount));
}

function formatHourRange(hour: number): string {
  const hh = String(hour).padStart(2, '0');
  return `${hh}:00–${hh}:59`;
}

/**
 * Generates an Excel (.xlsx) workbook buffer matching the manager dashboard report.
 */
export async function buildRevenueWorkbook(input: ExportReportInput): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'RestoHub';
  workbook.created = new Date();

  const summary = workbook.addWorksheet('Doanh thu');
  summary.columns = [
    { width: 32 },
    { width: 24 },
    { width: 24 },
  ];

  summary.addRow(['Báo cáo doanh thu RestoHub']).font = { bold: true, size: 14 };
  summary.addRow([`Kỳ báo cáo: từ ${input.from} đến trước ${input.to} (giờ Việt Nam · Asia/Ho_Chi_Minh)`]);
  summary.addRow([`Nhóm theo: ${GROUP_LABELS[input.group]}`]);
  summary.addRow([]);

  const metricHeader = summary.addRow(['Chỉ số tổng hợp', 'Giá trị']);
  metricHeader.font = { bold: true };
  summary.addRow(['Tổng doanh thu (VNĐ)', Number(input.revenue.revenue)]);
  summary.addRow(['Số hóa đơn đã thanh toán', input.revenue.invoices]);
  summary.addRow(['Khách đã phục vụ', Number(input.revenue.guests)]);
  summary.addRow([]);

  const seriesHeader = summary.addRow(['Kỳ', 'Số hóa đơn', 'Doanh thu (VNĐ)']);
  seriesHeader.font = { bold: true };
  if (input.revenue.series.length === 0) {
    summary.addRow(['Không có hóa đơn đã thanh toán trong kỳ đã chọn.', 0, 0]);
  } else {
    for (const row of input.revenue.series) {
      summary.addRow([row.period, row.invoices, Number(row.revenue)]);
    }
  }
  summary.addRow([]);

  const topHeader = summary.addRow(['Món bán chạy', 'Số suất']);
  topHeader.font = { bold: true };
  if (input.revenue.top_items.length === 0) {
    summary.addRow(['Không có dữ liệu món bán chạy trong kỳ đã chọn.', 0]);
  } else {
    for (const item of input.revenue.top_items) {
      summary.addRow([item.item_name, Number(item.quantity)]);
    }
  }

  const peakSheet = workbook.addWorksheet('Khung giờ cao điểm');
  peakSheet.columns = [{ width: 22 }, { width: 20 }];
  peakSheet.addRow(['Thống kê khung giờ cao điểm (Giờ Việt Nam · Asia/Ho_Chi_Minh)']).font = { bold: true, size: 13 };
  peakSheet.addRow([`Đơn vị: ${input.peakHours.unit}`]);
  peakSheet.addRow([]);
  const peakHeader = peakSheet.addRow(['Khung giờ', 'Lượt phục vụ']);
  peakHeader.font = { bold: true };
  for (const h of input.peakHours.hours) {
    peakSheet.addRow([formatHourRange(h.hour), h.visits]);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

type CellAlign = 'left' | 'right' | 'center';

function drawTable(
  doc: PDFKit.PDFDocument,
  headers: string[],
  rows: string[][],
  widths: number[],
  aligns: CellAlign[],
) {
  const startX = doc.page.margins.left;
  const rowHeight = 22;
  const bottomLimit = doc.page.height - doc.page.margins.bottom;

  const drawRow = (cells: string[], y: number, isHeader: boolean, zebra: boolean) => {
    let x = startX;
    doc.save();
    for (let i = 0; i < cells.length; i++) {
      const w = widths[i];
      doc.rect(x, y, w, rowHeight)
        .fillAndStroke(isHeader ? '#24372f' : zebra ? '#f6f8f6' : '#ffffff', '#d7dfd9');
      doc.fillColor(isHeader ? '#ffffff' : '#1b2620')
        .font(isHeader ? 'Bold' : 'Regular')
        .fontSize(9);
      doc.text(cells[i], x + 6, y + 6, {
        width: w - 12,
        height: rowHeight - 8,
        align: aligns[i] ?? 'left',
        ellipsis: true,
      });
      x += w;
    }
    doc.restore();
  };

  let y = doc.y;
  if (y + rowHeight * 2 > bottomLimit) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  drawRow(headers, y, true, false);
  y += rowHeight;

  for (let r = 0; r < rows.length; r++) {
    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      y = doc.page.margins.top;
      drawRow(headers, y, true, false);
      y += rowHeight;
    }
    drawRow(rows[r], y, false, r % 2 === 1);
    y += rowHeight;
  }
  doc.x = startX;
  doc.y = y + 10;
}

/**
 * Generates a styled PDF buffer with embedded Unicode fonts for Vietnamese labels.
 */
export function buildRevenuePdf(input: ExportReportInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('Regular', FONT_REGULAR);
    doc.registerFont('Bold', FONT_BOLD);

    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;

    // Header banner
    doc.save();
    doc.roundedRect(left, 36, contentWidth, 58, 6).fill('#24372f');
    doc.fillColor('#ffffff').font('Bold').fontSize(15)
      .text('RestoHub · Báo cáo doanh thu', left + 14, 46, { width: contentWidth - 28 });
    doc.fillColor('#d6e6d3').font('Regular').fontSize(9.5)
      .text(
        `Kỳ báo cáo: từ ${input.from} đến trước ${input.to} (Asia/Ho_Chi_Minh)  |  Nhóm theo: ${GROUP_LABELS[input.group]}`,
        left + 14,
        69,
        { width: contentWidth - 28 },
      );
    doc.restore();

    // 3 Summary metric cards
    const cardGap = 10;
    const cardWidth = (contentWidth - cardGap * 2) / 3;
    const cardY = 108;
    const cards: [string, string][] = [
      ['Tổng doanh thu', formatVnd(input.revenue.revenue)],
      ['Hóa đơn đã thanh toán', String(input.revenue.invoices)],
      ['Khách đã phục vụ', String(input.revenue.guests)],
    ];
    doc.save();
    cards.forEach(([label, value], idx) => {
      const cx = left + idx * (cardWidth + cardGap);
      doc.roundedRect(cx, cardY, cardWidth, 48, 5).fillAndStroke('#f5f7f5', '#cfd8d1');
      doc.fillColor('#4e5d54').font('Regular').fontSize(8.5).text(label, cx + 10, cardY + 9, { width: cardWidth - 20 });
      doc.fillColor('#1b2620').font('Bold').fontSize(12.5).text(value, cx + 10, cardY + 24, { width: cardWidth - 20 });
    });
    doc.restore();

    doc.x = left;
    doc.y = cardY + 62;

    // Doanh thu theo kỳ
    doc.fillColor('#24372f').font('Bold').fontSize(11.5).text('Doanh thu theo kỳ');
    doc.moveDown(0.3);
    const seriesRows = input.revenue.series.length
      ? input.revenue.series.map((r) => [r.period, String(r.invoices), formatVnd(r.revenue)])
      : [['Không có hóa đơn đã thanh toán trong kỳ đã chọn.', '0', formatVnd(0)]];
    drawTable(
      doc,
      ['Kỳ', 'Số hóa đơn', 'Doanh thu'],
      seriesRows,
      [contentWidth * 0.45, contentWidth * 0.22, contentWidth * 0.33],
      ['left', 'right', 'right'],
    );

    // Món bán chạy
    doc.fillColor('#24372f').font('Bold').fontSize(11.5).text('Món bán chạy');
    doc.moveDown(0.3);
    const topRows = input.revenue.top_items.length
      ? input.revenue.top_items.map((item, idx) => [String(idx + 1), item.item_name, String(item.quantity)])
      : [['—', 'Không có dữ liệu món bán chạy trong kỳ đã chọn.', '0']];
    drawTable(
      doc,
      ['#', 'Tên món', 'Số suất'],
      topRows,
      [contentWidth * 0.1, contentWidth * 0.68, contentWidth * 0.22],
      ['center', 'left', 'right'],
    );

    // Khung giờ cao điểm (2 cột song song 00h-11h và 12h-23h)
    doc.fillColor('#24372f').font('Bold').fontSize(11.5)
      .text('Khung giờ cao điểm (Giờ Việt Nam · đơn vị: lượt phục vụ)');
    const totalVisits = input.peakHours.hours.reduce((sum, h) => sum + h.visits, 0);
    if (totalVisits === 0) {
      doc.fillColor('#55615b').font('Regular').fontSize(9)
        .text('Không có lượt phục vụ trong kỳ đã chọn (tất cả 24 khung giờ bằng 0).');
    }
    doc.moveDown(0.3);
    const peakRows: string[][] = [];
    for (let i = 0; i < 12; i++) {
      const am = input.peakHours.hours[i];
      const pm = input.peakHours.hours[i + 12];
      peakRows.push([
        formatHourRange(am.hour),
        `${am.visits} lượt`,
        formatHourRange(pm.hour),
        `${pm.visits} lượt`,
      ]);
    }
    drawTable(
      doc,
      ['Khung giờ (00h–11h)', 'Lượt phục vụ', 'Khung giờ (12h–23h)', 'Lượt phục vụ'],
      peakRows,
      [contentWidth * 0.28, contentWidth * 0.22, contentWidth * 0.28, contentWidth * 0.22],
      ['left', 'right', 'left', 'right'],
    );

    doc.end();
  });
}
