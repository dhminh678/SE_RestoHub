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
  summary.addRow(['Bàn đang phục vụ', input.revenue.occupied_tables]);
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

/**
 * Generates a PDF buffer with embedded Unicode fonts for Vietnamese labels.
 */
export function buildRevenuePdf(input: ExportReportInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('Regular', FONT_REGULAR);
    doc.registerFont('Bold', FONT_BOLD);

    doc.font('Bold').fontSize(16).text('Báo cáo doanh thu RestoHub');
    doc.moveDown(0.3);
    doc.font('Regular').fontSize(10)
      .text(`Kỳ báo cáo: từ ${input.from} đến trước ${input.to} (Asia/Ho_Chi_Minh)`)
      .text(`Nhóm theo: ${GROUP_LABELS[input.group]}`);

    doc.moveDown(0.8);
    doc.font('Bold').fontSize(12).text('Tổng quan');
    doc.font('Regular').fontSize(10)
      .text(`• Tổng doanh thu: ${formatVnd(input.revenue.revenue)}`)
      .text(`• Số hóa đơn đã thanh toán: ${input.revenue.invoices}`)
      .text(`• Khách đã phục vụ: ${input.revenue.guests}`)
      .text(`• Bàn đang phục vụ: ${input.revenue.occupied_tables}`);

    doc.moveDown(0.8);
    doc.font('Bold').fontSize(12).text('Doanh thu theo kỳ');
    doc.font('Regular').fontSize(10);
    if (input.revenue.series.length === 0) {
      doc.text('Không có hóa đơn đã thanh toán trong kỳ đã chọn.');
    } else {
      for (const row of input.revenue.series) {
        doc.text(`• ${row.period}: ${row.invoices} hóa đơn — ${formatVnd(row.revenue)}`);
      }
    }

    doc.moveDown(0.8);
    doc.font('Bold').fontSize(12).text('Món bán chạy');
    doc.font('Regular').fontSize(10);
    if (input.revenue.top_items.length === 0) {
      doc.text('Không có dữ liệu món bán chạy trong kỳ đã chọn.');
    } else {
      for (const item of input.revenue.top_items) {
        doc.text(`• ${item.item_name}: ${item.quantity} suất`);
      }
    }

    doc.moveDown(0.8);
    doc.font('Bold').fontSize(12).text('Khung giờ cao điểm (Asia/Ho_Chi_Minh · đơn vị: lượt phục vụ)');
    doc.font('Regular').fontSize(9.5);
    const totalVisits = input.peakHours.hours.reduce((sum, h) => sum + h.visits, 0);
    if (totalVisits === 0) {
      doc.text('Không có lượt phục vụ trong kỳ đã chọn (tất cả 24 khung giờ bằng 0).');
    }
    for (const h of input.peakHours.hours) {
      doc.text(`${formatHourRange(h.hour)}: ${h.visits} lượt`);
    }

    doc.end();
  });
}
