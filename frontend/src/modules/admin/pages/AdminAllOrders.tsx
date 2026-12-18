import { useState, useMemo, useEffect } from "react";
import { getAllSellers, Seller as SellerType } from "../../../services/api/sellerService";
import { Link } from "react-router-dom";
import {
  getAllOrders,
  type Order,
} from "../../../services/api/admin/adminOrderService";
import { useAuth } from "../../../context/AuthContext";
import OrderPaymentBadge from "../components/OrderPaymentBadge";
import OrderRowActions from "../components/OrderRowActions";
import { getPaymentModeLabel } from "../../../services/api/admin/adminOrderService";
import AssignDeliveryBoyModal from "../components/AssignDeliveryBoyModal";

type SortField =
  | "orderId"
  | "customerDetails"
  | "address"
  | "deliveryDate"
  | "orderDate"
  | "status"
  | "deliveryBoyStatus"
  | "amount";
type SortDirection = "asc" | "desc";

export default function AdminAllOrders() {
  const { isAuthenticated, token } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [seller, setSeller] = useState("All Sellers");
  const [sellers, setSellers] = useState<SellerType[]>([]);
  const [status, setStatus] = useState("All Status");
  const [entriesPerPage, setEntriesPerPage] = useState("10");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  // Fetch sellers on mount
  useEffect(() => {
    const fetchSellers = async () => {
      try {
        const res = await getAllSellers({ status: "Approved" });
        if (res.success) setSellers(res.data);
      } catch (err) {
        // Optionally handle error
      }
    };
    fetchSellers();
  }, []);

  // Fetch orders on component mount and when filters change
  useEffect(() => {
    if (!isAuthenticated || !token) {
      setLoading(false);
      return;
    }

    const fetchOrders = async () => {
      try {
        setLoading(true);
        setError(null);

        const params: any = {
          page: currentPage,
          limit: parseInt(entriesPerPage),
        };

        if (status !== "All Status" && status !== "Payment Pending") {
          params.status = status;
        }

        if (seller && seller !== "All Sellers") {
          params.seller = seller;
        }

        if (searchQuery.trim()) {
          params.search = searchQuery.trim();
        }

        if (dateFrom) {
          params.dateFrom = dateFrom;
        }

        if (dateTo) {
          params.dateTo = `${dateTo}T23:59:59.999`;
        }

        const response = await getAllOrders(params);
        if (response.success) {
          setOrders(response.data);
        }
      } catch (err: any) {
        console.error("Error fetching orders:", err);
        setError(
          err.response?.data?.message ||
          "Failed to load orders. Please try again."
        );
      } finally {
        setLoading(false);
      }
    };

    fetchOrders();
  }, [
    isAuthenticated,
    token,
    currentPage,
    entriesPerPage,
    status,
    searchQuery,
    dateFrom,
    dateTo,
    seller,
  ]);

  const handleClearDate = () => {
    setDateFrom("");
    setDateTo("");
    setCurrentPage(1);
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const handleExport = () => {
    const headers = [
      "O. Id",
      "Customer Details",
      "Address",
      "O. Date",
      "Status",
      "Delivery Boy Assign Status",
      "Amount", "Payment Method",
    ];
    const csvContent = [
      headers.join(","),
      ...filteredAndSortedOrders.map((order) =>
        [
          order.orderNumber || "",
          order.customerName || "",
          order.deliveryAddress?.address || "",
          order.orderDate || "",
          order.status || "",
          order.deliveryBoyStatus || "Not Assigned",
          `₹${order.total?.toFixed(2) || "0.00"}`,
          getPaymentModeLabel(order),
        ]
          .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
          .join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `all_orders_${new Date().toISOString().split("T")[0]}.csv`
    );
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredAndSortedOrders = useMemo(() => {
    let filtered = [...orders];

    // Sort
    if (sortField) {
      filtered.sort((a, b) => {
        let aValue: any;
        let bValue: any;

        switch (sortField) {
          case "orderId":
            aValue = a.orderNumber || "";
            bValue = b.orderNumber || "";
            break;
          case "customerDetails":
            aValue = a.customerName || "";
            bValue = b.customerName || "";
            break;
          case "address":
            aValue = a.deliveryAddress?.address || "";
            bValue = b.deliveryAddress?.address || "";
            break;

          case "orderDate":
            aValue = a.orderDate || "";
            bValue = b.orderDate || "";
            break;
          case "status":
            aValue = a.status || "";
            bValue = b.status || "";
            break;
          case "deliveryBoyStatus":
            aValue = a.deliveryBoyStatus || "";
            bValue = b.deliveryBoyStatus || "";
            break;
          case "amount":
            aValue = a.total || 0;
            bValue = b.total || 0;
            break;
          default:
            return 0;
        }

        if (typeof aValue === "string") {
          aValue = aValue.toLowerCase();
          bValue = bValue.toLowerCase();
        }

        if (aValue < bValue) return sortDirection === "asc" ? -1 : 1;
        if (aValue > bValue) return sortDirection === "asc" ? 1 : -1;
        return 0;
      });
    }

    return filtered;
  }, [orders, sortField, sortDirection]);

  const totalPages = Math.ceil(
    filteredAndSortedOrders.length / parseInt(entriesPerPage)
  );
  const startIndex = (currentPage - 1) * parseInt(entriesPerPage);
  const endIndex = startIndex + parseInt(entriesPerPage);
  const paginatedOrders = filteredAndSortedOrders.slice(startIndex, endIndex);

  const handlePreviousPage = () => {
    setCurrentPage((prev) => Math.max(1, prev - 1));
  };

  const handleNextPage = () => {
    setCurrentPage((prev) => Math.min(totalPages, prev + 1));
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "Payment Pending":
        return "bg-yellow-100 text-yellow-800";
      case "Received":
        return "bg-blue-100 text-blue-800";
      case "Processed":
        return "bg-purple-100 text-purple-800";
      case "Shipped":
        return "bg-indigo-100 text-indigo-800";
      case "Out For Delivery":
        return "bg-orange-100 text-orange-800";
      case "Delivered":
        return "bg-green-100 text-green-800";
      case "Cancelled":
        return "bg-red-100 text-red-800";
      case "Rejected":
        return "bg-red-200 text-red-900";
      default:
        return "bg-neutral-100 text-neutral-800";
    }
  };

  const getDeliveryBoyStatusColor = (status: string) => {
    switch (status) {
      case "Assigned":
        return "bg-green-100 text-green-800";
      case "Not Assigned":
        return "bg-red-100 text-red-800";
      default:
        return "bg-neutral-100 text-neutral-800";
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 -mx-3 sm:-mx-4 md:-mx-6 -mt-3 sm:-mt-4 md:-mt-6">
      {/* Header Section */}
      <div className="bg-white border-b border-neutral-200 px-3 sm:px-4 md:px-6 py-3 sm:py-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-0">
          {/* Page Title */}
          <h1 className="text-xl sm:text-2xl font-bold text-neutral-900">
            Orders List
          </h1>

          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <Link to="/admin" className="text-blue-600 hover:text-blue-700">
              Dashboard
            </Link>
            <span className="text-neutral-500">/</span>
            <span className="text-neutral-700">Orders List</span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="px-3 sm:px-4 md:px-6">
        {/* White Card Container */}
        <div className="bg-white rounded-lg shadow-sm border border-neutral-200 overflow-hidden">
          {/* Green Banner */}
          <div className="bg-green-600 text-white px-4 sm:px-6 py-2 sm:py-3">
            <h2 className="text-base sm:text-lg font-semibold">
              View Order List
            </h2>
          </div>

          {/* Filter and Action Bar */}
          <div className="px-3 sm:px-4 md:px-6 py-3 sm:py-4 border-b border-neutral-200 bg-neutral-50">
            <div className="flex flex-col lg:flex-row flex-wrap items-start lg:items-center gap-3 sm:gap-4">
              {/* Date Range Filter */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 w-full lg:w-auto">
                <label className="text-xs sm:text-sm font-medium text-neutral-700 whitespace-nowrap">
                  From - To Order Date
                </label>
                <div className="flex items-center gap-2 bg-white border border-neutral-300 rounded px-2 sm:px-3 py-1.5 sm:py-2 w-full sm:w-auto">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="text-neutral-500 flex-shrink-0">
                    <path
                      d="M8 2V6M16 2V6M3 10H21M5 4H19C20.1046 4 21 4.89543 21 6V20C21 21.1046 20.1046 22 19 22H5C3.89543 22 3 21.1046 3 20V6C3 4.89543 3.89543 4 5 4Z"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="flex-1 sm:w-40 text-xs sm:text-sm text-neutral-600 bg-transparent focus:outline-none"
                    aria-label="From order date"
                  />
                  <span className="text-neutral-400 text-xs sm:text-sm">to</span>
                  <input
                    type="date"
                    value={dateTo}
                    min={dateFrom || undefined}
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="flex-1 sm:w-40 text-xs sm:text-sm text-neutral-600 bg-transparent focus:outline-none"
                    aria-label="To order date"
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      onClick={handleClearDate}
                      className="ml-2 px-2 py-1 text-xs font-medium text-neutral-700 bg-neutral-200 hover:bg-neutral-300 rounded transition-colors flex-shrink-0">
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Sellers Filter */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 w-full lg:w-auto">
                <label className="text-xs sm:text-sm font-medium text-neutral-700 whitespace-nowrap">
                  Sellers
                </label>
                <select
                  value={seller}
                  onChange={(e) => {
                    setSeller(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto px-3 py-2 border border-neutral-300 rounded text-xs sm:text-sm text-neutral-900 bg-white focus:outline-none focus:ring-1 focus:ring-green-500 focus:border-green-500">
                  <option value="All Sellers">All Sellers</option>
                  {sellers.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.sellerName} {s.storeName ? `(${s.storeName})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 w-full lg:w-auto">
                <label className="text-xs sm:text-sm font-medium text-neutral-700 whitespace-nowrap">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto px-3 py-2 border border-neutral-300 rounded text-xs sm:text-sm text-neutral-900 bg-white focus:outline-none focus:ring-1 focus:ring-green-500 focus:border-green-500">
                  <option>All Status</option>
                  <option>Received</option>
                  <option>Pending</option>
                  <option>Processed</option>
                  <option>Shipped</option>
                  <option>Out For Delivery</option>
                  <option>Delivered</option>
                  <option>Cancelled</option>
                  <option>Rejected</option>
                </select>
              </div>
            </div>
          </div>

          {/* Table Controls */}
          <div className="px-3 sm:px-4 md:px-6 py-3 sm:py-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm text-neutral-700">Show</span>
              <select
                value={entriesPerPage}
                onChange={(e) => {
                  setEntriesPerPage(e.target.value);
                  setCurrentPage(1);
                }}
                className="px-2 py-1 border border-neutral-300 rounded text-xs sm:text-sm text-neutral-900 bg-white focus:outline-none focus:ring-1 focus:ring-green-500 focus:border-green-500"
                aria-label="Entries per page">
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
              <span className="text-xs sm:text-sm text-neutral-700">
                entries
              </span>
            </div>

            {/* Search and Action Buttons */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExport}
                  className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded text-xs sm:text-sm font-medium transition-colors flex items-center gap-1">
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg">
                    <path
                      d="M21 15V19C21 19.5304 20.7893 20.0391 20.4142 20.4142C20.0391 20.7893 19.5304 21 19 21H5C4.46957 21 3.96086 20.7893 3.58579 20.4142C3.21071 20.0391 3 19.5304 3 19V15M7 10L12 15M12 15L17 10M12 15V3"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  Export
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm text-neutral-700">
                  Search:
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 border border-neutral-300 rounded text-xs sm:text-sm text-neutral-900 bg-white focus:outline-none focus:ring-1 focus:ring-green-500 focus:border-green-500"
                  aria-label="Search orders"
                />
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-neutral-50 border-y border-neutral-200">
                <tr>
                  <th
                    onClick={() => handleSort("orderId")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      O. Id
                      {sortField === "orderId" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("customerDetails")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      Customer Details
                      {sortField === "customerDetails" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("address")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      Address
                      {sortField === "address" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("orderDate")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      O. Date
                      {sortField === "orderDate" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("status")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      Status
                      {sortField === "status" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("deliveryBoyStatus")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      Delivery Boy Assign Status
                      {sortField === "deliveryBoyStatus" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort("amount")}
                    className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider cursor-pointer hover:bg-neutral-100">
                    <div className="flex items-center gap-1">
                      Amount
                      {sortField === "amount" && (
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg">
                          {sortDirection === "asc" ? (
                            <path
                              d="M7 14L12 9L17 14"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <path
                              d="M17 10L12 15L7 10"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  </th>
                  <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider">
                    Payment
                  </th>
                  <th className="px-4 sm:px-6 py-3 text-left text-xs font-medium text-neutral-500 uppercase tracking-wider">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-neutral-200">
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 sm:px-6 py-8 text-center text-sm text-neutral-500">
                      Loading orders...
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 sm:px-6 py-8 text-center text-sm text-red-600">
                      {error}
                    </td>
                  </tr>
                ) : paginatedOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 sm:px-6 py-8 text-center text-sm text-neutral-500">
                      No data available in table
                    </td>
                  </tr>
                ) : (
                  paginatedOrders.map((order) => (
                    <tr key={order._id} className="hover:bg-neutral-50">
                      <td className="px-4 sm:px-6 py-3 text-sm text-neutral-900">
                        {order.orderNumber}
                      </td>
                      <td className="px-4 sm:px-6 py-3 text-sm text-neutral-600">
                        {order.customerName ||
                          (typeof order.customer === "object"
                            ? order.customer.name
                            : "")}
                      </td>
                      <td className="px-4 sm:px-6 py-3 text-sm text-neutral-600">
                        {order.deliveryAddress?.address || "-"}
                      </td>
                      <td className="px-4 sm:px-6 py-3 text-sm text-neutral-600">
                        {order.orderDate
                          ? new Date(order.orderDate).toLocaleDateString()
                          : "-"}
                      </td>
                      <td className="px-4 sm:px-6 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(
                            order.status
                          )}`}>
                          {order.status}
                        </span>
                      </td>
                      <td className="px-4 sm:px-6 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getDeliveryBoyStatusColor(
                            order.deliveryBoyStatus || "Not Assigned"
                          )}`}>
                          {order.deliveryBoyStatus || "Not Assigned"}
                        </span>
                      </td>
                      <td className="px-4 sm:px-6 py-3 text-sm text-neutral-900 font-medium">
                        ₹{order.total?.toFixed(2) || "0.00"}
                      </td>
                      <td className="px-4 sm:px-6 py-3">
                        <OrderPaymentBadge order={order} />
                      </td>
                      <td className="px-4 sm:px-6 py-3">
                        <div className="flex items-center gap-2">
                          {/* Assign button only appears when seller has accepted the order and order is not terminal/delivered */}
                          {order.status &&
                            !["Received", "Pending", "Cancelled", "Cancelled by Seller", "Rejected", "Returned", "Delivered"].includes(order.status) && (
                              <button
                                onClick={() => {
                                  setSelectedOrder(order);
                                  setAssignModalOpen(true);
                                }}
                                className={`px-2 py-1.5 text-xs font-medium rounded transition-colors ${
                                  order.deliveryBoy &&
                                  order.deliveryBoyStatus &&
                                  order.deliveryBoyStatus !== "Failed"
                                    ? "bg-green-100 text-green-700 hover:bg-green-200"
                                    : "bg-blue-600 text-white hover:bg-blue-700 shadow-sm"
                                }`}
                                title={
                                  order.deliveryBoy &&
                                  order.deliveryBoyStatus &&
                                  order.deliveryBoyStatus !== "Failed"
                                    ? "Re-assign delivery boy"
                                    : "Assign delivery boy"
                                }
                              >
                                {order.deliveryBoy &&
                                order.deliveryBoyStatus &&
                                order.deliveryBoyStatus !== "Failed"
                                  ? "Re-assign"
                                  : "Assign"}
                              </button>
                            )}
                          <div className="flex items-center gap-2">
                            <Link to={`/admin/orders/${order._id}`}>
                              <button
                                className="bg-teal-600 hover:bg-teal-700 text-white p-2 rounded transition-colors"
                                aria-label="View order">
                                <svg
                                  width="16"
                                  height="16"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  xmlns="http://www.w3.org/2000/svg">
                                  <path
                                    d="M1 12C1 12 5 4 12 4C19 4 23 12 23 12C23 12 19 20 12 20C5 20 1 12 1 12Z"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                  <circle
                                    cx="12"
                                    cy="12"
                                    r="3"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </button>
                            </Link>
                            <OrderRowActions
                              orderId={order._id}
                              orderNumber={order.orderNumber}
                              onDeleted={(deletedId) => setOrders((prev) => prev.filter((o) => o._id !== deletedId))}
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-4 sm:px-6 py-3 bg-neutral-50 border-t border-neutral-200 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-xs sm:text-sm text-neutral-700">
              Showing{" "}
              {filteredAndSortedOrders.length === 0 ? 0 : startIndex + 1} to{" "}
              {Math.min(endIndex, filteredAndSortedOrders.length)} of{" "}
              {filteredAndSortedOrders.length} entries
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={handlePreviousPage}
                disabled={currentPage === 1}
                className="px-2 py-1 border border-neutral-300 rounded text-xs sm:text-sm text-neutral-700 bg-white hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                aria-label="Previous page">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg">
                  <path
                    d="M15 18L9 12L15 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                onClick={handleNextPage}
                disabled={currentPage === totalPages || totalPages === 0}
                className="px-2 py-1 border border-neutral-300 rounded text-xs sm:text-sm text-neutral-700 bg-white hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                aria-label="Next page">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg">
                  <path
                    d="M9 18L15 12L9 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>

      {assignModalOpen && selectedOrder && (
        <AssignDeliveryBoyModal
          isOpen={assignModalOpen}
          onClose={() => {
            setAssignModalOpen(false);
            setSelectedOrder(null);
          }}
          orderId={selectedOrder._id}
          orderNumber={selectedOrder.orderNumber}
          currentDeliveryBoy={
            typeof selectedOrder.deliveryBoy === "string"
              ? selectedOrder.deliveryBoy
              : selectedOrder.deliveryBoy &&
                typeof selectedOrder.deliveryBoy === "object"
                ? (selectedOrder.deliveryBoy as any)._id || undefined
                : undefined
          }
          onAssignSuccess={(assignedOrder) => {
            setOrders((currentOrders) =>
              currentOrders.map((order) =>
                order._id === assignedOrder._id ? assignedOrder : order
              )
            );
            setAssignModalOpen(false);
            setSelectedOrder(null);
          }}
        />
      )}

      {/* Footer */}
      <div className="text-center py-4 text-xs sm:text-sm text-neutral-600">
        Copyright Â© 2025. Developed By{" "}
        <Link to="/" className="text-blue-600 hover:text-blue-700">
          BarodaMart - 10 Minute App
        </Link>
      </div>
    </div>
  );
}
