export type IconName = 'overview' | 'menu' | 'tables' | 'inventory' | 'staff' | 'kitchen' | 'cashier' | 'calendar' | 'account';

const paths: Record<IconName, string> = {
  overview: 'M4 3v17h17M7 14l4-5 4 3 5-7',
  menu: 'M5 3v6m3-6v6M5 6h3M6.5 9v12M17 3c-5 4-5 10 0 10V3Zm0 10v8',
  tables: 'M4 4h16v9H4zM6 13v7m12-7v7M4 8h16',
  inventory: 'm3 7 9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7M12 11v10',
  staff: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8-7a4 4 0 0 1 0 7',
  kitchen: 'M7 15V9a4 4 0 1 1 2-7 4 4 0 0 1 6 0 4 4 0 1 1 2 7v6H7Zm0 3h10v3H7z',
  cashier: 'M4 3h16v18l-4-2-4 2-4-2-4 2V3Zm4 5h8m-8 4h8m-8 4h4',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h3m3 0h2m-8 3h3',
  account: 'M20 21a8 8 0 0 0-16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
};

export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
