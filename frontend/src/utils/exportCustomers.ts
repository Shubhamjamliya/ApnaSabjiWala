import {
  getAllCustomers,
  type Customer,
  type GetCustomersParams,
} from "../services/api/admin/adminCustomerService";

const PAGE_SIZE = 200;

const csvCell = (value: unknown): string => {
  let text = String(value ?? "");
  // Names and emails come from users: stop Excel from running them as formulas
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

/** Downloads every customer matching the filters (not just the visible page) as CSV. */
export const exportCustomersCsv = async (
  filters: Pick<GetCustomersParams, "status" | "search"> = {}
): Promise<number> => {
  const customers: Customer[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const response = await getAllCustomers({ ...filters, page, limit: PAGE_SIZE });
    customers.push(...response.data);
    pages = response.pagination?.pages ?? 1;
  }

  const rows = [
    ["ID", "Name", "Email", "Phone", "Registration Date", "Status", "Ref Code", "Wallet Amount", "Total Orders", "Total Spent"],
    ...customers.map((c) => [
      c._id,
      c.name,
      c.email,
      c.phone,
      c.registrationDate ? new Date(c.registrationDate).toLocaleString() : "",
      c.status,
      c.refCode,
      (c.walletAmount || 0).toFixed(2),
      c.totalOrders || 0,
      (c.totalSpent || 0).toFixed(2),
    ]),
  ];

  // The BOM makes Excel read non-English names correctly
  const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `users_${new Date().toISOString().split("T")[0]}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  return customers.length;
};
