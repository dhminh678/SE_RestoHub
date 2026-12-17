export type Role = 'MANAGER' | 'WAITER' | 'CHEF' | 'CASHIER';
export type User = { id: string; full_name: string; role_code: Role };
export type Session = { token: string; user: User };

export type Employee = { id: string; username: string; full_name: string; role_code: Role; is_active: boolean };

export type MenuCategory = { id: string; name: string };
export type Menu = {
  id: string;
  code: string;
  name: string;
  category: string;
  category_id: string;
  sale_price: string;
  is_available: boolean;
};
export type MenuDetails = Menu & { description: string | null; image_url: string | null };
export type MenuImageUpload = { image_url: string };

export type Table = {
  id: string;
  table_number: string;
  capacity: number;
  display_order: number;
  status: string;
  display_status: string;
  visit_id: string | null;
};
export type Booking = {
  id: string;
  table_id: string;
  table_number: string;
  guest_name: string;
  guest_phone: string;
  guest_count: number;
  starts_at: string;
  ends_at: string;
  status: string;
  note: string | null;
};
export type ReleaseVisitBody = { reason: string; discard_drafts: boolean };
export type ReleasedVisit = {
  visit_id: string;
  table_id: string;
  closed_at: string;
  released_by: string;
  release_reason: string;
};
export type OrderItem = {
  category_id?: string;
  category?: string;
  id: string;
  order_id: string;
  visit_id: string;
  order_code: string;
  table_number: string;
  item_name: string;
  menu_item_id: string;
  quantity: number;
  unit_price: string;
  note: string | null;
  status: string;
  cancel_reason: string | null;
  version: number;
  sent_at: string | null;
};

export type InvoiceLine = { item_name: string; quantity: number; unit_price: string };
export type InvoiceAmounts = {
  table_number: string;
  items: InvoiceLine[];
  total_amount: string;
  subtotal: string;
  discount_amount: string;
};
export type Quote = InvoiceAmounts & { quote_key: string; pending: boolean };
export type Invoice = InvoiceAmounts & {
  id: string;
  code: string;
  paid_at: string;
  payment_method: string;
  cash_received: string | null;
  voucher_code?: string | null;
};

export type Ingredient = {
  id: string;
  code: string;
  name: string;
  unit: string;
  stock_qty: string;
  stock_version: string;
  safety_qty: string;
  low_stock: boolean;
  image_url: string | null;
};
export type StockLine = { ingredient_id: string; quantity: string; key: number };
export type StockMove = {
  id: string;
  code: string;
  created_at: string;
  created_by_name?: string | null;
  supplier_name?: string;
  note?: string | null;
  reason?: string;
  items: { ingredient_id: string | number; quantity: string | number; ingredient_name: string; unit: string }[];
};

export type Report = {
  revenue: string;
  invoices: number;
  guests: string;
  occupied_tables: number;
  series: { period: string; revenue: string; invoices: number }[];
  top_items: { item_name: string; quantity: string }[];
};

export type PeakHourPoint = { hour: number; visits: number };
export type PeakHoursReport = {
  from: string;
  to: string;
  timezone: string;
  unit: string;
  hours: PeakHourPoint[];
};

export type DiscountType = 'FIXED' | 'PERCENT';
export type Voucher = {
  id: string;
  code: string;
  discount_type: DiscountType;
  discount_value: string;
  min_subtotal: string;
  valid_from: string;
  valid_until: string;
  is_active: boolean;
};


export type StockCount = {
  id:string; code:string; created_at:string; updated_at:string; created_by:string; created_by_name:string;
  note:string; status:'DRAFT' | 'CONFIRMED'; version:number;
  confirmed_at:string | null; confirmed_by:string | null; confirmed_by_name:string | null;
  item_count:number; changed_count:number;
};
export type StockCountItem = {
  ingredient_id:string; ingredient_code:string; ingredient_name:string; unit:string;
  expected_qty:string; actual_qty:string; difference_qty:string; stock_version:string; reason:string;
};
export type StockCountDetails = Omit<StockCount,'item_count' | 'changed_count'> & {items:StockCountItem[]};
